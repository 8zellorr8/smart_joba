import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiError } from "./api";
import { accountsApi } from "./accounts-api";
import type { Account, AccountCatalog, IssuedPassword } from "./accounts-api";
import { am } from "./locales/accounts.kk";
import { PageHeading } from "./ui/PageHeading";
import "./journal.css";
import "./accounts.css";

function saveProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return am.saveError;
  if (error.status === 403) return am.denied;
  return (
    {
      ACCOUNT_EMAIL_TAKEN: am.emailTaken,
      ACCOUNT_EMAIL_INVALID: am.emailInvalid,
      ACCOUNT_TEACHER_TAKEN: am.teacherTaken,
    }[error.code] ?? am.saveError
  );
}

export function AccountsPage({
  scope,
  csrfToken,
  onExpired,
  onDirtyChange,
}: {
  scope: string;
  csrfToken: string;
  onExpired: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [catalog, setCatalog] = useState<AccountCatalog | null>(null);
  const [error, setError] = useState("");
  const [issued, setIssued] = useState<IssuedPassword | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    display_name: "",
    email: "",
    role: "student" as "student" | "teacher",
    group_id: "",
    teacher_id: "",
  });
  const issuedRef = useRef<HTMLElement>(null);
  const expired = useRef(onExpired);
  expired.current = onExpired;

  const fail = useCallback((problem: unknown, fallback: string) => {
    if (problem instanceof ApiError && problem.status === 401) {
      setCatalog(null);
      expired.current();
    } else if (problem instanceof ApiError && problem.status === 403) {
      // A revoked admin grant must not leave account data on screen.
      setCatalog(null);
      setError(am.denied);
    } else setError(fallback);
  }, []);

  const load = useCallback(() => {
    accountsApi
      .list(scope)
      .then((result) => {
        setCatalog(result);
        setError("");
      })
      .catch((problem: unknown) => fail(problem, am.loadError));
  }, [scope, fail]);
  useEffect(load, [load]);

  const dirty = Boolean(form.display_name || form.email);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useEffect(() => {
    if (issued) issuedRef.current?.focus();
  }, [issued]);

  function replace(account: Account) {
    setCatalog(
      (value) =>
        value && {
          ...value,
          accounts: value.accounts.some((a) => a.id === account.id)
            ? value.accounts.map((a) => (a.id === account.id ? account : a))
            : [...value.accounts, account],
        },
    );
  }

  async function run<T>(action: () => Promise<T>, done: (result: T) => void) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      done(await action());
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 403)
        fail(problem, am.denied);
      else if (problem instanceof ApiError && problem.status === 401)
        fail(problem, "");
      else setError(saveProblem(problem));
    } finally {
      setBusy(false);
    }
  }

  function create(event: FormEvent) {
    event.preventDefault();
    const body =
      form.role === "student"
        ? { ...form, teacher_id: undefined }
        : { ...form, group_id: undefined };
    void run(
      () => accountsApi.create(scope, csrfToken, body),
      (result) => {
        replace(result.account);
        setIssued(result);
        setForm((value) => ({ ...value, display_name: "", email: "" }));
      },
    );
  }

  if (!catalog)
    return (
      <div className="journal-page">
        <PageHeading
          id="accounts-title"
          eyebrow={am.eyebrow}
          title={am.title}
          description={am.description}
        />
        <p
          role={error ? "alert" : "status"}
          className={error ? "error-message" : undefined}
        >
          {error || am.loading}
        </p>
      </div>
    );

  const groups = new Map(catalog.groups.map((g) => [g.id, g.code]));
  const teachers = new Map(catalog.teachers.map((t) => [t.id, t.display_name]));
  const needle = query.trim().toLocaleLowerCase("kk");
  const visible = catalog.accounts.filter(
    (a) =>
      !needle ||
      a.display_name.toLocaleLowerCase("kk").includes(needle) ||
      a.email.includes(needle),
  );

  return (
    <div className="journal-page accounts-page">
      <PageHeading
        id="accounts-title"
        eyebrow={am.eyebrow}
        title={am.title}
        description={am.description}
      />
      <p className="journal-note">{am.note}</p>
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
      {issued && (
        <section
          ref={issuedRef}
          tabIndex={-1}
          className="panel accounts-issued"
          aria-labelledby="accounts-issued-title"
        >
          <h2 id="accounts-issued-title">{am.issuedTitle}</h2>
          <p>
            <strong>{issued.account.display_name}</strong> ·{" "}
            {issued.account.email}
          </p>
          <p className="accounts-secret">
            <code>{issued.temporary_password}</code>
          </p>
          <p className="journal-note">{am.issuedBody}</p>
          <div className="accounts-actions">
            <button
              type="button"
              className="button button-quiet"
              onClick={() =>
                void navigator.clipboard?.writeText(issued.temporary_password)
              }
            >
              {am.copy}
            </button>
            <button
              type="button"
              className="button button-quiet"
              onClick={() => setIssued(null)}
            >
              {am.hide}
            </button>
          </div>
        </section>
      )}
      <div className="journal-layout">
        <section className="panel" aria-labelledby="accounts-list-title">
          <div className="journal-section-title">
            <h2 id="accounts-list-title">{am.listTitle}</h2>
            <input
              type="search"
              aria-label={am.search}
              placeholder={am.search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {visible.length === 0 ? (
            <p>{am.empty}</p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">{am.name}</th>
                    <th scope="col">{am.role}</th>
                    <th scope="col">{am.status}</th>
                    <th scope="col">{am.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((account) => (
                    <tr key={account.id}>
                      <th scope="row">
                        {account.display_name}
                        <small className="accounts-email">
                          {account.email}
                        </small>
                      </th>
                      <td>
                        {account.roles
                          .map(
                            (r) =>
                              am.roleNames[r.role] +
                              (r.group_id
                                ? ` · ${groups.get(r.group_id) ?? ""}`
                                : "") +
                              (r.teacher_id
                                ? ` · ${teachers.get(r.teacher_id) ?? ""}`
                                : ""),
                          )
                          .join(", ")}
                      </td>
                      <td>
                        <span
                          className={`status-badge ${!account.is_active ? "status-badge--danger" : account.must_change_password ? "status-badge--warning" : "status-badge--success"}`}
                        >
                          {!account.is_active
                            ? am.disabled
                            : account.must_change_password
                              ? am.pending
                              : am.active}
                        </span>
                      </td>
                      <td>
                        {account.manageable && (
                          <div className="accounts-actions">
                            <button
                              type="button"
                              className="button button-quiet"
                              disabled={busy}
                              onClick={() => {
                                if (!window.confirm(am.confirmReset)) return;
                                void run(
                                  () =>
                                    accountsApi.resetPassword(
                                      scope,
                                      csrfToken,
                                      account.id,
                                    ),
                                  (result) => {
                                    replace(result.account);
                                    setIssued(result);
                                  },
                                );
                              }}
                            >
                              {am.reset}
                            </button>
                            <button
                              type="button"
                              className="button button-quiet"
                              disabled={busy}
                              onClick={() => {
                                if (
                                  account.is_active &&
                                  !window.confirm(am.confirmDeactivate)
                                )
                                  return;
                                void run(
                                  () =>
                                    accountsApi.setActive(
                                      scope,
                                      csrfToken,
                                      account.id,
                                      !account.is_active,
                                    ),
                                  (result) => replace(result.account),
                                );
                              }}
                            >
                              {account.is_active ? am.deactivate : am.activate}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <form
          className="panel journal-form"
          onSubmit={create}
          aria-labelledby="accounts-create-title"
        >
          <fieldset disabled={busy}>
            <h2 id="accounts-create-title">{am.createTitle}</h2>
            <label>
              {am.role}
              <select
                value={form.role}
                onChange={(e) =>
                  setForm({
                    ...form,
                    role: e.target.value as "student" | "teacher",
                  })
                }
              >
                <option value="student">{am.student}</option>
                <option value="teacher">{am.teacher}</option>
              </select>
            </label>
            <label>
              {am.name}
              <input
                value={form.display_name}
                maxLength={160}
                required
                onChange={(e) =>
                  setForm({ ...form, display_name: e.target.value })
                }
              />
            </label>
            <label>
              {am.email}
              <input
                type="email"
                value={form.email}
                maxLength={254}
                required
                autoComplete="off"
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </label>
            {form.role === "student" ? (
              <label>
                {am.group}
                <select
                  value={form.group_id}
                  required
                  onChange={(e) =>
                    setForm({ ...form, group_id: e.target.value })
                  }
                >
                  <option value="">{am.choose}</option>
                  {catalog.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.code}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label>
                {am.teacherRecord}
                <select
                  value={form.teacher_id}
                  required
                  onChange={(e) =>
                    setForm({ ...form, teacher_id: e.target.value })
                  }
                >
                  <option value="">{am.choose}</option>
                  {catalog.teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.display_name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {form.role === "student" && (
              <p className="journal-note">{am.studentBinding}</p>
            )}
            <button type="submit" className="button button-primary">
              {busy ? am.creating : am.create}
            </button>
          </fieldset>
        </form>
      </div>
    </div>
  );
}
