import { useState } from "react";
import type { FormEvent } from "react";
import { ApiError } from "./api";
import type { Session } from "./api";
import { accountsApi } from "./accounts-api";
import { pw } from "./locales/accounts.kk";
import { Icon } from "./icons";
import "./accounts.css";

const MIN_LENGTH = 10;

function problemText(error: unknown): string {
  if (!(error instanceof ApiError)) return pw.error;
  return (
    {
      PASSWORD_TOO_SHORT: pw.tooShort,
      PASSWORD_WEAK: pw.weak,
      PASSWORD_UNCHANGED: pw.unchanged,
      PASSWORD_CURRENT_INVALID: pw.currentInvalid,
      AUTH_RATE_LIMITED: pw.rateLimited,
    }[error.code] ?? pw.error
  );
}

export function PasswordForm({
  csrfToken,
  temporary = false,
  onChanged,
  onExpired,
}: {
  csrfToken: string;
  temporary?: boolean;
  onChanged: (session: Session) => void;
  onExpired: () => void;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setSaved(false);
    if (next.length < MIN_LENGTH) return setError(pw.tooShort);
    if (next !== confirm) return setError(pw.mismatch);
    setBusy(true);
    setError("");
    try {
      const session = await accountsApi.changePassword(
        csrfToken,
        current,
        next,
      );
      setCurrent("");
      setNext("");
      setConfirm("");
      setSaved(true);
      onChanged(session);
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401) onExpired();
      else setError(problemText(problem));
    } finally {
      setBusy(false);
    }
  }

  const field = (
    id: string,
    label: string,
    value: string,
    set: (value: string) => void,
    autoComplete: string,
  ) => (
    <label htmlFor={id}>
      {label}
      <input
        id={id}
        type="password"
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => set(e.target.value)}
        required
        maxLength={256}
        disabled={busy}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "password-error" : "password-rule"}
      />
    </label>
  );

  return (
    <form className="panel journal-form password-form" onSubmit={submit}>
      <fieldset>
        <p id="password-rule" className="journal-note">
          {pw.description}
        </p>
        {field(
          "password-current",
          temporary ? pw.currentTemporary : pw.current,
          current,
          setCurrent,
          "current-password",
        )}
        {field("password-next", pw.next, next, setNext, "new-password")}
        {field(
          "password-confirm",
          pw.confirm,
          confirm,
          setConfirm,
          "new-password",
        )}
        <div aria-live="polite" aria-atomic="true">
          {error && (
            <p className="error-message" id="password-error">
              <Icon name="alert" size={19} />
              <span>{error}</span>
            </p>
          )}
          {saved && !temporary && (
            <p className="success-message" role="status">
              {pw.saved}
            </p>
          )}
        </div>
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? pw.saving : pw.save}
        </button>
      </fieldset>
    </form>
  );
}
