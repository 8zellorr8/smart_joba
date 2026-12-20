import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountsPage } from "./AccountsPage";
import { PasswordForm } from "./PasswordForm";
import type { AccountCatalog } from "./accounts-api";
import { am, pw } from "./locales/accounts.kk";

const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const error = (code: string, status: number) =>
  json({ error: { code, params: {}, request_id: "test" } }, status);

const student = {
  id: "student-1",
  email: "student@example.test",
  display_name: "Синтетикалық студент",
  is_active: true,
  must_change_password: false,
  manageable: true,
  roles: [{ role: "student" as const, group_id: "group-1", teacher_id: null }],
};
const approver = {
  ...student,
  id: "approver-1",
  email: "approver@example.test",
  display_name: "Синтетикалық бекітуші",
  manageable: false,
  roles: [{ role: "approver" as const, group_id: null, teacher_id: null }],
};
const catalog: AccountCatalog = {
  accounts: [student, approver],
  groups: [{ id: "group-1", code: "SYN-101", data_kind: "synthetic" }],
  teachers: [
    { id: "teacher-1", display_name: "Оқытушы", data_kind: "synthetic" },
  ],
};

function renderPage(onExpired = vi.fn()) {
  render(
    <AccountsPage
      scope="scope-1"
      csrfToken="csrf-1"
      onExpired={onExpired}
      onDirtyChange={vi.fn()}
    />,
  );
}

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

describe("Admin accounts", () => {
  it("lists accounts and offers actions only on manageable ones", async () => {
    fetchMock.mockResolvedValueOnce(json(catalog));
    renderPage();
    const studentRow = (await screen.findByText(student.display_name)).closest(
      "tr",
    )!;
    expect(within(studentRow).getByText(/SYN-101/)).toBeVisible();
    expect(
      within(studentRow).getByRole("button", { name: am.reset }),
    ).toBeVisible();
    const approverRow = screen.getByText(approver.display_name).closest("tr")!;
    expect(within(approverRow).queryByRole("button")).not.toBeInTheDocument();
  });

  it("creates a student account and shows the temporary password once", async () => {
    const created = {
      ...student,
      id: "student-2",
      email: "new@example.test",
      display_name: "Жаңа студент",
      must_change_password: true,
    };
    fetchMock
      .mockResolvedValueOnce(json(catalog))
      .mockResolvedValueOnce(
        json({ account: created, temporary_password: "TempSecret123" }),
      );
    const user = userEvent.setup();
    renderPage();
    await screen.findByText(student.display_name);
    await user.type(screen.getByLabelText(am.name), "Жаңа студент");
    await user.type(screen.getByLabelText(am.email), "new@example.test");
    await user.selectOptions(screen.getByLabelText(am.group), "group-1");
    await user.click(screen.getByRole("button", { name: am.create }));
    expect(await screen.findByText("TempSecret123")).toBeVisible();
    const [path, init] = fetchMock.mock.calls[1];
    expect(path).toBe("/api/scopes/scope-1/accounts");
    expect(new Headers(init?.headers).get("X-CSRF-Token")).toBe("csrf-1");
    expect(JSON.parse(String(init?.body))).toEqual({
      display_name: "Жаңа студент",
      email: "new@example.test",
      role: "student",
      group_id: "group-1",
    });
    expect(screen.getAllByText(am.pending).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: am.hide }));
    expect(screen.queryByText("TempSecret123")).not.toBeInTheDocument();
  });

  it("resets a password only after confirmation", async () => {
    fetchMock.mockResolvedValueOnce(json(catalog)).mockResolvedValueOnce(
      json({
        account: { ...student, must_change_password: true },
        temporary_password: "ResetSecret456",
      }),
    );
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: am.reset }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: am.reset }));
    expect(await screen.findByText("ResetSecret456")).toBeVisible();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe(
      "/api/scopes/scope-1/accounts/student-1/password-reset",
    );
  });

  it("explains a taken email without losing the form", async () => {
    fetchMock
      .mockResolvedValueOnce(json(catalog))
      .mockResolvedValueOnce(error("ACCOUNT_EMAIL_TAKEN", 409));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText(student.display_name);
    await user.type(screen.getByLabelText(am.name), "Қайталанған");
    await user.type(screen.getByLabelText(am.email), "student@example.test");
    await user.selectOptions(screen.getByLabelText(am.group), "group-1");
    await user.click(screen.getByRole("button", { name: am.create }));
    expect(await screen.findByText(am.emailTaken)).toBeVisible();
    expect(screen.getByLabelText(am.name)).toHaveValue("Қайталанған");
  });

  it("clears account data when access is withdrawn", async () => {
    fetchMock
      .mockResolvedValueOnce(json(catalog))
      .mockResolvedValueOnce(error("ACCESS_DENIED", 403));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = userEvent.setup();
    renderPage();
    await user.click(
      await screen.findByRole("button", { name: am.deactivate }),
    );
    expect(await screen.findByText(am.denied)).toBeVisible();
    expect(screen.queryByText(student.display_name)).not.toBeInTheDocument();
  });

  it("asks the shell to sign in again on 401", async () => {
    const onExpired = vi.fn();
    fetchMock.mockResolvedValueOnce(error("AUTH_REQUIRED", 401));
    renderPage(onExpired);
    await waitFor(() => expect(onExpired).toHaveBeenCalled());
  });
});

describe("Password change form", () => {
  function renderForm(onChanged = vi.fn()) {
    render(
      <PasswordForm
        csrfToken="csrf-1"
        onChanged={onChanged}
        onExpired={vi.fn()}
      />,
    );
    return onChanged;
  }
  async function fill(current: string, next: string, again = next) {
    const user = userEvent.setup();
    for (const [label, value] of [
      [pw.current, current],
      [pw.next, next],
      [pw.confirm, again],
    ]) {
      await user.clear(screen.getByLabelText(label));
      await user.type(screen.getByLabelText(label), value);
    }
    await user.click(screen.getByRole("button", { name: pw.save }));
  }

  it("checks length and confirmation before sending anything", async () => {
    renderForm();
    await fill("old-password", "short");
    expect(screen.getByText(pw.tooShort)).toBeVisible();
    await fill("old-password", "long-enough-pass", "different-pass");
    expect(screen.getByText(pw.mismatch)).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows the server reason for a wrong current password", async () => {
    fetchMock.mockResolvedValueOnce(error("PASSWORD_CURRENT_INVALID", 422));
    renderForm();
    await fill("wrong-current", "long-enough-pass");
    expect(await screen.findByText(pw.currentInvalid)).toBeVisible();
  });

  it("returns the refreshed session after a successful change", async () => {
    const session = { user: null, csrf_token: "csrf-2" };
    fetchMock.mockResolvedValueOnce(json(session));
    const onChanged = renderForm();
    await fill("current-pass", "long-enough-pass");
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(session));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      current_password: "current-pass",
      new_password: "long-enough-pass",
    });
    expect(screen.getByText(pw.saved)).toBeVisible();
    expect(screen.getByLabelText(pw.next)).toHaveValue("");
  });
});
