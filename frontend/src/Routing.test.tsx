import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { Session, Workspace } from "./api";
import { am, pw } from "./locales/accounts.kk";
import { wb } from "./locales/workbench.kk";
import { parseRoute, routeUrl } from "./routes";

const admin = {
  id: "admin-1",
  email: "admin@example.test",
  display_name: "Синтетикалық әкімші",
  home_scope_id: "scope-1",
  grants: [
    {
      role: "admin" as const,
      scope_id: "scope-1",
      scope_name: "Үлгі аймақ",
      is_demo: true,
      group_id: null,
      teacher_id: null,
    },
  ],
};
const session: Session = { user: admin, csrf_token: "csrf-1" };
const workspace: Workspace = {
  scope: { id: "scope-1", name: "Үлгі аймақ", is_demo: true },
  role_codes: ["admin"],
  // The real admin role set (backend/app/domain/permissions.py).
  permissions: [
    "accounts.prepare",
    "calendar.manage",
    "catalog.manage",
    "import.source.read",
    "journal.setup",
    "publication.export",
    "publication.read",
  ],
  stage: 1,
};
const catalog = { accounts: [], groups: [], teachers: [] };
const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("Routes", () => {
  it("round-trips a section with parameters and drops unknown paths", () => {
    const url = routeUrl({
      view: "publications",
      params: { id: "p 1", date: "2026-12-20" },
    });
    expect(url).toBe("/publications?id=p+1&date=2026-12-20");
    window.history.replaceState(null, "", url);
    expect(parseRoute()).toEqual({
      view: "publications",
      params: { id: "p 1", date: "2026-12-20" },
    });
    window.history.replaceState(null, "", "/nowhere");
    expect(parseRoute()).toEqual({ view: "overview", params: {} });
  });

  it("opens the section from the address after a refresh", async () => {
    window.history.replaceState(null, "", "/accounts");
    fetchMock.mockImplementation(async (input) =>
      json(
        String(input).endsWith("/workspace")
          ? workspace
          : String(input).endsWith("/accounts")
            ? catalog
            : session,
      ),
    );
    render(<App />);
    expect(
      await screen.findByRole("heading", { level: 1, name: am.title }),
    ).toBeVisible();
    expect(window.location.pathname).toBe("/accounts");
  });

  it("replaces a section the role cannot open with the home page", async () => {
    window.history.replaceState(null, "", "/versions");
    fetchMock.mockImplementation(async (input) =>
      json(String(input).endsWith("/workspace") ? workspace : session),
    );
    render(<App />);
    await screen.findByRole("heading", { name: wb.overview });
    expect(window.location.pathname).toBe("/");
  });

  it("follows the browser back button between sections", async () => {
    fetchMock.mockImplementation(async (input) =>
      json(
        String(input).endsWith("/workspace")
          ? workspace
          : String(input).endsWith("/accounts")
            ? catalog
            : session,
      ),
    );
    render(<App />);
    await screen.findByRole("heading", { name: wb.overview });
    // jsdom has no showModal; the staff menu button exists inside the closed dialog.
    fireEvent.click(screen.getByRole("button", { name: am.nav, hidden: true }));
    await screen.findByRole("heading", { level: 1, name: am.title });
    expect(window.location.pathname).toBe("/accounts");
    act(() => {
      window.history.replaceState(null, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(
      await screen.findByRole("heading", { name: wb.overview }),
    ).toBeVisible();
  });
});

describe("Temporary password", () => {
  it("requires a new password before loading the workspace", async () => {
    const pending = {
      ...session,
      user: { ...admin, must_change_password: true },
    };
    fetchMock
      .mockResolvedValueOnce(json(pending))
      .mockResolvedValueOnce(json({ ...session, csrf_token: "csrf-2" }))
      .mockResolvedValueOnce(json(workspace));
    const user = userEvent.setup();
    render(<App />);
    expect(
      await screen.findByRole("heading", { name: pw.forcedTitle }),
    ).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await user.type(
      screen.getByLabelText(pw.currentTemporary),
      "TempSecret123",
    );
    await user.type(screen.getByLabelText(pw.next), "my-own-password");
    await user.type(screen.getByLabelText(pw.confirm), "my-own-password");
    await user.click(screen.getByRole("button", { name: pw.save }));
    expect(
      await screen.findByRole("heading", { name: wb.overview }),
    ).toBeVisible();
    const [path, init] = fetchMock.mock.calls[1];
    expect(path).toBe("/api/auth/password");
    expect(new Headers(init?.headers).get("X-CSRF-Token")).toBe("csrf-1");
    await waitFor(() =>
      expect(String(fetchMock.mock.calls[2][0])).toContain("/workspace"),
    );
  });
});
