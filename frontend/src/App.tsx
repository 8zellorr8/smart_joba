import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { FormEvent } from "react";
import { api, ApiError } from "./api";
import type { Role, Session, User, Workspace } from "./api";
import { Icon } from "./icons";
import { messages as t } from "./locales/kk";
import { ImportPage } from "./ImportPage";
import { CalendarPage } from "./CalendarPage";
import { EditorPage } from "./EditorPage";
import { PlanningPage } from "./PlanningPage";
import { VersionsPage } from "./VersionsPage";
import { PublicationsPage } from "./PublicationsPage";
import { vm } from "./locales/publication.kk";
import { pm } from "./locales/planning.kk";
import { wb } from "./locales/workbench.kk";
import { WorkbenchHome } from "./WorkbenchHome";
import { SubjectsPage, subjectsLabel } from "./SubjectOverview";
import { portal } from "./locales/portal.kk";
import { jm } from "./locales/journal.kk";
import type { LessonSummary } from "./lesson-api";
import { PasswordForm } from "./PasswordForm";
import { am, pw } from "./locales/accounts.kk";
import { PageHeading } from "./ui/PageHeading";
import { cleanParams, parseRoute, routeUrl, viewAllowed } from "./routes";
import type { Route, View } from "./routes";
const AccountsPage = lazy(() =>
  import("./AccountsPage").then((module) => ({ default: module.AccountsPage })),
);
const CoursesPage = lazy(() =>
  import("./CoursesPage").then((module) => ({ default: module.CoursesPage })),
);

const JournalSetupPage = lazy(() =>
  import("./JournalSetupPage").then((module) => ({
    default: module.JournalSetupPage,
  })),
);
const JournalReadPage = lazy(() =>
  import("./JournalReadPage").then((module) => ({
    default: module.JournalReadPage,
  })),
);

type Screen = "loading" | "login" | "password" | "workspace" | "error";
const roleNames: Record<Role, string> = {
  admin: t.roleAdmin,
  scheduler: t.roleScheduler,
  approver: t.roleApprover,
  teacher: t.roleTeacher,
  student: t.roleStudent,
};
const permissionNames: Record<string, string> = {
  "course.read": "Курс материалдарын оқу",
  "course.manage": "Өз курсына тақырыптар мен материалдар қосу",
  "course.submit": "Тапсырма жауабын жіберу",
  "journal.setup": jm.setup,
  "journal.read": "Журналдың топ құрамын қарау",
  "journal.read.own": "Тағайындалған журналдардың топ құрамын қарау",
  "journal.read.self": jm.profile,
  "journal.write.own":
    "Тағайындалған сабақтың тақырыбын, қатысуын және бағасын енгізу",
  "accounts.prepare": "Аккаунттарды дайындау",
  "catalog.manage": "Анықтамалықтарды басқару",
  "calendar.manage": "Оқу күнтізбесін басқару",
  "import.source.read": "Бастапқы деректерді қарау",
  "import.write": "Деректерді импорттау",
  "draft.read": "Кесте жобасын қарау",
  "draft.edit": "Кесте жобасын өңдеу",
  "generator.run": "Кестені автоматты құрастыру",
  "draft.submit": "Жобаны келісуге жіберу",
  "draft.approve": "Кесте жобасын бекіту",
  "draft.reject": "Жобаны түзетуге қайтару",
  "draft.publish": "Бекітілген кестені жариялау",
  "publication.read": "Жарияланған кестені қарау",
  "publication.export": "Жарияланған кестені жүктеу",
  "publication.read.own": "Өз сабақ кестесін қарау",
  "publication.export.own": "Өз сабақ кестесін жүктеу",
  "publication.read.group": "Өз тобының кестесін қарау",
  "publication.export.group": "Өз тобының кестесін жүктеу",
};

function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return t.serverError;
  if (error.status === 0) return t.connectionError;
  if (error.status === 429) return t.rateLimited;
  if (error.code === "AUTH_INVALID_CREDENTIALS") return t.invalidCredentials;
  if (error.code === "CSRF_INVALID") return t.sessionError;
  if (error.status === 403) return t.noAccess;
  return t.serverError;
}

function Brand({
  inverse = false,
  compact = false,
}: {
  inverse?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={`brand ${inverse ? "brand--inverse" : ""}`}>
      <span className="brand-mark">
        <img src="/favicon.svg?v=2" alt="" width="47" height="47" />
      </span>
      <span>
        <strong>{t.appName}</strong>
        <span className="brand-caption">
          {compact ? portal.title : t.appDescription}
        </span>
      </span>
    </div>
  );
}

function Login({
  session,
  notice,
  onSuccess,
  onRefresh,
}: {
  session: Session;
  notice: string;
  onSuccess: (session: Session) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (error && !busy) passwordRef.current?.focus();
  }, [error, busy]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setInvalid(false);
    try {
      const result = await api.login(
        email.trim(),
        password,
        session.csrf_token,
      );
      setPassword("");
      await onSuccess(result);
    } catch (problem) {
      setPassword("");
      setVisible(false);
      setError(errorMessage(problem));
      setInvalid(
        problem instanceof ApiError &&
          problem.code === "AUTH_INVALID_CREDENTIALS",
      );
      if (problem instanceof ApiError && problem.code === "CSRF_INVALID") {
        try {
          await onRefresh();
        } catch {
          setError(t.connectionError);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-layout">
      <aside className="login-story" aria-label={t.appDescription}>
        <Brand inverse />
        <div className="story-content">
          <p className="eyebrow story-eyebrow">{t.loginEyebrow}</p>
          <h1>{t.loginTitle}</h1>
          <p className="story-intro">{t.loginDescription}</p>
          <div className="story-steps">
            {(
              [
                ["file", t.featureData, t.featureDataBody],
                ["calendar", t.featureSchedule, t.featureScheduleBody],
                ["layers", t.featurePublish, t.featurePublishBody],
              ] as const
            ).map(([icon, title, body], i) => (
              <div className="story-step" key={title}>
                <span className="story-step-icon">
                  <Icon name={icon} size={23} />
                </span>
                <div>
                  <strong>{title}</strong>
                  <p>{body}</p>
                </div>
                <span className="step-number">0{i + 1}</span>
              </div>
            ))}
          </div>
          <p className="story-roadmap">{t.roadmapHint}</p>
        </div>
        <span className="story-footer">
          <span className="local-dot" />
          {t.local}
        </span>
        <div className="story-decoration" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </aside>
      <main id="main" className="login-main">
        <div className="login-top">
          <span className="mobile-brand">
            <img src="/favicon.svg?v=2" alt="" width="32" height="32" />
            {t.appName}
          </span>
          <span className="language-label">
            Ққ <span>{t.language}</span>
          </span>
        </div>
        <div className="login-form-wrap">
          <span className="form-emblem">
            <Icon name="lock" size={25} />
          </span>
          <h2>{t.signInTitle}</h2>
          <p className="form-description">{t.signInDescription}</p>
          {notice && (
            <p className="notice" role="status">
              {notice}
            </p>
          )}
          <form onSubmit={submit} aria-busy={busy}>
            <div className="field">
              <label htmlFor="email">{t.email}</label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t.emailPlaceholder}
                required
                disabled={busy}
                aria-invalid={invalid}
                aria-describedby={error ? "login-error" : undefined}
              />
            </div>
            <div className="field">
              <label htmlFor="password">{t.password}</label>
              <div className="password-control">
                <input
                  ref={passwordRef}
                  id="password"
                  name="password"
                  type={visible ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  disabled={busy}
                  aria-invalid={invalid}
                  aria-describedby={error ? "login-error" : undefined}
                />
                <button
                  className="password-toggle"
                  type="button"
                  onClick={() => setVisible((v) => !v)}
                  aria-label={visible ? t.hidePassword : t.showPassword}
                  aria-pressed={visible}
                  disabled={busy}
                >
                  <Icon name={visible ? "eyeOff" : "eye"} size={21} />
                </button>
              </div>
            </div>
            <div className="form-message" aria-live="polite" aria-atomic="true">
              {error && (
                <p className="error-message" id="login-error">
                  <Icon name="alert" size={19} />
                  <span>{error}</span>
                </p>
              )}
            </div>
            <button
              type="submit"
              className="button button-primary login-submit"
              disabled={busy}
            >
              {busy ? (
                <>
                  <span className="spinner" />
                  {t.signingIn}
                </>
              ) : (
                <>
                  {t.signIn}
                  <Icon name="arrow" size={20} />
                </>
              )}
            </button>
          </form>
          <p className="account-help">{t.accountHelp}</p>
          <div className="secure-caption">
            <Icon name="lock" size={15} />
            {t.secureSession}
          </div>
        </div>
        <footer className="login-footer">
          <span>{t.footer}</span>
        </footer>
      </main>
    </div>
  );
}

function WorkspaceScreen({
  user,
  workspace,
  onLogout,
  busy,
  error,
  csrfToken,
  onExpired,
  onSessionChanged,
}: {
  user: User;
  workspace: Workspace;
  onLogout: () => Promise<void>;
  busy: boolean;
  error: string;
  csrfToken: string;
  onExpired: () => void;
  onSessionChanged: (session: Session) => void;
}) {
  const home: Route = { view: "overview", params: {} };
  const [route, setRoute] = useState<Route>(() => {
    const requested = parseRoute();
    return viewAllowed(requested.view, workspace) ? requested : home;
  });
  // Bumped on every navigation so the opened page remounts with its URL parameters.
  const [visit, setVisit] = useState(0);
  // An agenda event is not serializable into the URL; it only survives in-app navigation.
  const agendaEvent = useRef<{ journal: string; event: LessonSummary }>(
    undefined,
  );
  const view = route.view;
  const params = route.params;
  const [planningDirty, setPlanningDirty] = useState(false);
  const navigationDialog = useRef<HTMLDialogElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  function leaveBlocked() {
    return (
      (view === "planning" ||
        view === "versions" ||
        view === "journal-setup" ||
        view === "journals" ||
        view === "courses" ||
        view === "accounts") &&
      planningDirty &&
      !window.confirm(pm.leaveDirty)
    );
  }
  function show(target: Route) {
    setPlanningDirty(false);
    setRoute(target);
    setVisit((value) => value + 1);
    if (navigationDialog.current?.open) navigationDialog.current.close();
    requestAnimationFrame(() => document.getElementById("main")?.focus());
  }
  function setView(
    next: View,
    nextParams: Record<string, string | undefined> = {},
  ) {
    if (leaveBlocked()) return;
    const target = { view: next, params: cleanParams(nextParams) };
    window.history.pushState(null, "", routeUrl(target));
    show(target);
  }
  // A selection inside a page updates the address without remounting the page.
  function updateParams(next: Record<string, string | undefined>) {
    const target = { view, params: cleanParams({ ...params, ...next }) };
    window.history.replaceState(null, "", routeUrl(target));
    setRoute(target);
  }
  const latest = useRef({ route, leaveBlocked, workspace, show });
  latest.current = { route, leaveBlocked, workspace, show };
  useEffect(() => {
    // An unknown or unavailable requested section is replaced by the home page.
    window.history.replaceState(null, "", routeUrl(latest.current.route));
    function onPop() {
      const now = latest.current;
      if (now.leaveBlocked()) {
        window.history.pushState(null, "", routeUrl(now.route));
        return;
      }
      const next = parseRoute();
      now.show(viewAllowed(next.view, now.workspace) ? next : home);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const activeRoles = workspace.role_codes;
  const isReader =
    activeRoles.length > 0 &&
    activeRoles.every((r) => r === "student" || r === "teacher");
  const nextDescription = isReader
    ? t.noPublishedBody
    : activeRoles.includes("scheduler")
      ? t.nextStepDescription
      : activeRoles.includes("admin")
        ? t.nextAdminDescription
        : t.nextApproverDescription;
  const canReadCalendar =
    workspace.permissions.includes("calendar.manage") ||
    workspace.permissions.includes("draft.read");
  const canReadEditor =
    workspace.permissions.includes("draft.read") ||
    workspace.permissions.includes("catalog.manage");
  const canUseStaffTools =
    workspace.permissions.includes("import.source.read") ||
    canReadCalendar ||
    canReadEditor;
  const upcomingItems = [
    { title: t.export, icon: "download", permission: "publication.export" },
  ] as const;
  const availableUpcoming = upcomingItems.filter((item) =>
    workspace.permissions.includes(item.permission),
  );
  return (
    <div className="workspace-layout workbench-layout portal-layout">
      <dialog
        ref={navigationDialog}
        id="portal-tools"
        className="portal-drawer"
        onKeyDown={(event) => {
          if (event.key === "Escape") event.stopPropagation();
        }}
        aria-labelledby="portal-menu-title"
        onClose={() => setMenuOpen(false)}
      >
        <aside className="sidebar">
          <div className="portal-drawer-heading">
            <h2 id="portal-menu-title">{portal.sections}</h2>
            <button
              className="button button-quiet"
              onClick={() => navigationDialog.current?.close()}
              aria-label={portal.closeMenu}
            >
              <Icon name="close" size={22} />
            </button>
          </div>
          <div className="sidebar-divider" />
          <nav aria-label={t.navTitle}>
            <p className="nav-heading">{t.navTitle}</p>
            <a
              href="#main"
              className={view === "overview" ? "nav-current" : "import-nav"}
              aria-current={view === "overview" ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                setView("overview");
              }}
            >
              <Icon name="grid" size={20} />
              {t.overview}
              {view === "overview" && <span className="nav-dot" />}
            </a>
            {workspace.permissions.includes("import.source.read") && (
              <button
                className="import-nav"
                aria-label={t.import}
                aria-current={view === "import" ? "page" : undefined}
                onClick={() => setView("import")}
              >
                <Icon name="file" size={20} />
                {wb.nav.import}
              </button>
            )}
            {workspace.permissions.includes("journal.setup") && (
              <button
                className="import-nav"
                aria-current={view === "journal-setup" ? "page" : undefined}
                onClick={() => setView("journal-setup")}
              >
                <Icon name="book" size={20} />
                {jm.setup}
              </button>
            )}
            {workspace.permissions.includes("accounts.prepare") && (
              <button
                className="import-nav"
                aria-current={view === "accounts" ? "page" : undefined}
                onClick={() => setView("accounts")}
              >
                <Icon name="user" size={20} />
                {am.nav}
              </button>
            )}
            {canReadCalendar && (
              <button
                className="import-nav"
                aria-label={t.calendar}
                aria-current={view === "calendar" ? "page" : undefined}
                onClick={() => setView("calendar")}
              >
                <Icon name="clock" size={20} />
                {wb.nav.calendar}
              </button>
            )}
            {canReadEditor && (
              <button
                className="import-nav"
                aria-label={
                  workspace.permissions.includes("draft.read")
                    ? t.editor
                    : t.rooms
                }
                aria-current={view === "editor" ? "page" : undefined}
                onClick={() => setView("editor")}
              >
                <Icon name="calendar" size={20} />
                {workspace.permissions.includes("draft.read")
                  ? wb.nav.editor
                  : t.rooms}
              </button>
            )}
            {canReadEditor && (
              <button
                className="import-nav"
                aria-label={
                  workspace.permissions.includes("catalog.manage")
                    ? pm.conditions
                    : pm.title
                }
                aria-current={view === "planning" ? "page" : undefined}
                onClick={() => setView("planning")}
              >
                <Icon name="spark" size={20} />
                {workspace.permissions.includes("catalog.manage")
                  ? pm.conditions
                  : wb.nav.planning}
              </button>
            )}
            {workspace.permissions.includes("draft.read") && (
              <button
                className="import-nav"
                aria-label={t.publication}
                aria-current={view === "versions" ? "page" : undefined}
                onClick={() => setView("versions")}
              >
                <Icon name="layers" size={20} />
                {wb.nav.versions}
              </button>
            )}
            {workspace.permissions.some((p) =>
              p.startsWith("publication.read"),
            ) && (
              <button
                className="import-nav"
                aria-label={vm.publication}
                aria-current={view === "publications" ? "page" : undefined}
                onClick={() => setView("publications")}
              >
                <Icon name="calendar" size={20} />
                {wb.nav.publications}
              </button>
            )}
            {availableUpcoming.length > 0 && (
              <>
                <p className="nav-heading next-nav-heading">{t.nextTitle}</p>
                <div className="upcoming-nav">
                  {availableUpcoming.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      disabled
                      title={t.upcoming}
                    >
                      <Icon name={item.icon} size={19} />
                      <span>
                        {item.title}
                        <small>{t.upcoming}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </nav>
        </aside>
      </dialog>
      <div className="workspace-body">
        <header className="workspace-header portal-header">
          <Brand compact />

          <div
            className={`portal-account ${canUseStaffTools ? "portal-account--staff" : ""}`}
          >
            {canUseStaffTools && (
              <button
                className="portal-menu-toggle"
                aria-label={portal.sections}
                aria-haspopup="dialog"
                aria-expanded={menuOpen}
                aria-controls="portal-tools"
                onClick={() => {
                  navigationDialog.current?.showModal();
                  setMenuOpen(true);
                }}
              >
                <Icon name="list" size={19} />
                <span>{portal.sections}</span>
              </button>
            )}
            <span className="portal-avatar" aria-hidden="true">
              {user.display_name.trim().slice(0, 1)}
            </span>
            <div className="portal-account-name">
              <strong>{user.display_name}</strong>
              <span>
                {activeRoles
                  .map((role) => roleNames[role] ?? t.unknownRole)
                  .join(", ")}
              </span>
            </div>
            <span className="language-label" aria-label={t.language}>
              ҚҚ
            </span>
            <button
              className="button button-quiet workbench-logout"
              onClick={() => {
                if (leaveBlocked()) return;
                void onLogout();
              }}
              disabled={busy}
            >
              <Icon name="logout" size={18} />
              <span>{busy ? t.signingOut : t.signOut}</span>
            </button>
          </div>
          <nav className="portal-primary-nav" aria-label={portal.navigation}>
            <a
              href="#main"
              aria-current={view === "overview" ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                setView("overview");
              }}
            >
              <Icon name="grid" size={20} />
              {portal.home}
            </a>
            {workspace.permissions.some((permission) =>
              permission.startsWith("publication.read"),
            ) && (
              <>
                <button
                  aria-current={view === "subjects" ? "page" : undefined}
                  onClick={() => setView("subjects")}
                >
                  <Icon name="layers" size={20} />
                  {subjectsLabel(workspace)}
                </button>
                <button
                  aria-current={view === "publications" ? "page" : undefined}
                  onClick={() => setView("publications")}
                >
                  <Icon name="calendar" size={20} />
                  {portal.schedule}
                </button>
              </>
            )}
            {workspace.permissions.includes("course.read") && (
              <button
                aria-current={view === "courses" ? "page" : undefined}
                onClick={() => setView("courses")}
              >
                <Icon name="book" size={20} />
                Курстар
              </button>
            )}
            {workspace.permissions.some(
              (p) => p === "journal.read" || p === "journal.read.own",
            ) && (
              <button
                aria-current={view === "journals" ? "page" : undefined}
                onClick={() => setView("journals")}
              >
                <Icon name="book" size={20} />
                {jm.title}
              </button>
            )}
            {workspace.role_codes.includes("student") && (
              <button
                aria-current={view === "study-profile" ? "page" : undefined}
                onClick={() => setView("study-profile")}
              >
                <Icon name="user" size={20} />
                {jm.profile}
              </button>
            )}
          </nav>
        </header>
        <div className="portal-context">
          <span className="portal-context-role">
            {t.roleLabel}:{" "}
            {activeRoles
              .map((role) => roleNames[role] ?? t.unknownRole)
              .join(", ")}
          </span>
          <Icon name="grid" size={15} />
          <span>{workspace.scope.name}</span>
        </div>
        <main id="main" className="workspace-main" tabIndex={-1}>
          {error && (
            <p role="alert" className="error-message workspace-error">
              {error}
            </p>
          )}
          <Fragment key={visit}>
            {view === "accounts" ? (
              <Suspense fallback={<p role="status">{jm.loading}</p>}>
                <AccountsPage
                  scope={workspace.scope.id}
                  csrfToken={csrfToken}
                  onExpired={onExpired}
                  onDirtyChange={setPlanningDirty}
                />
              </Suspense>
            ) : view === "password" ? (
              <div className="journal-page">
                <PageHeading
                  id="password-title"
                  eyebrow={wb.account}
                  title={pw.title}
                  description={user.email}
                />
                <PasswordForm
                  csrfToken={csrfToken}
                  onChanged={onSessionChanged}
                  onExpired={onExpired}
                />
              </div>
            ) : view === "courses" ? (
              <Suspense fallback={<p role="status">{jm.loading}</p>}>
                <CoursesPage
                  scope={workspace.scope.id}
                  initialFocus={
                    params.course && params.task
                      ? {
                          course: params.course,
                          task: params.task,
                          submission: params.submission ?? "",
                        }
                      : undefined
                  }
                  csrfToken={csrfToken}
                  onExpired={onExpired}
                  onDirtyChange={setPlanningDirty}
                />
              </Suspense>
            ) : view === "journal-setup" ? (
              <Suspense fallback={<p role="status">{jm.loading}</p>}>
                <JournalSetupPage
                  key={workspace.scope.id}
                  scope={workspace.scope.id}
                  csrfToken={csrfToken}
                  onExpired={onExpired}
                  onDirtyChange={setPlanningDirty}
                />
              </Suspense>
            ) : view === "journals" || view === "study-profile" ? (
              <Suspense fallback={<p role="status">{jm.loading}</p>}>
                <JournalReadPage
                  scope={workspace.scope.id}
                  personal={view === "study-profile"}
                  initialDate={params.date ?? ""}
                  initialJournalId={params.journal}
                  initialLessonId={params.lesson}
                  initialEvent={
                    !params.lesson &&
                    agendaEvent.current?.journal === params.journal
                      ? agendaEvent.current?.event
                      : undefined
                  }
                  onSchedule={() => setView("publications")}
                  onExpired={onExpired}
                  csrfToken={csrfToken}
                  onDirtyChange={setPlanningDirty}
                />
              </Suspense>
            ) : view === "subjects" ? (
              <SubjectsPage
                workspace={workspace}
                onExpired={onExpired}
                initialSubjectKey={params.subject ?? ""}
                onOpenPublication={(id, date, group) =>
                  setView("publications", { id, date, group })
                }
              />
            ) : view === "versions" ? (
              <VersionsPage
                initialVersionId={params.version}
                onSelectedVersion={(id) => updateParams({ version: id })}
                scope={workspace.scope.id}
                userId={user.id}
                csrfToken={csrfToken}
                canSubmit={workspace.permissions.includes("draft.submit")}
                canApprove={workspace.permissions.includes("draft.approve")}
                canReject={workspace.permissions.includes("draft.reject")}
                canPublish={workspace.permissions.includes("draft.publish")}
                canEdit={workspace.permissions.includes("draft.edit")}
                onExpired={onExpired}
                onDirtyChange={setPlanningDirty}
                onOpenDraft={(id) => setView("editor", { draft: id })}
              />
            ) : view === "publications" ? (
              <PublicationsPage
                initialMode="week"
                initialPublicationId={params.id}
                initialDate={params.date}
                initialResourceId={params.group ?? ""}
                scope={workspace.scope.id}
                onExpired={onExpired}
              />
            ) : view === "planning" ? (
              <PlanningPage
                onDirtyChange={setPlanningDirty}
                scope={workspace.scope.id}
                csrfToken={csrfToken}
                canRun={workspace.permissions.includes("generator.run")}
                canRead={workspace.permissions.includes("draft.read")}
                canManage={workspace.permissions.includes("catalog.manage")}
                onExpired={onExpired}
                onOpenDraft={(id) => setView("editor", { draft: id })}
              />
            ) : view === "editor" ? (
              <EditorPage
                initialMode="week"
                onOpenVersion={(id) => setView("versions", { version: id })}
                initialDraftId={params.draft}
                scope={workspace.scope.id}
                csrfToken={csrfToken}
                canRead={workspace.permissions.includes("draft.read")}
                canEdit={workspace.permissions.includes("draft.edit")}
                canManageRooms={workspace.permissions.includes(
                  "catalog.manage",
                )}
                onExpired={onExpired}
              />
            ) : view === "calendar" ? (
              <CalendarPage
                scope={workspace.scope.id}
                csrfToken={csrfToken}
                canWrite={workspace.permissions.includes("calendar.manage")}
                onExpired={onExpired}
              />
            ) : view === "import" ? (
              <ImportPage
                scope={workspace.scope.id}
                csrfToken={csrfToken}
                canWrite={workspace.permissions.includes("import.write")}
                onExpired={onExpired}
              />
            ) : (
              <>
                <WorkbenchHome
                  workspace={workspace}
                  onOpenSubject={(key) => setView("subjects", { subject: key })}
                  onNavigate={(next) => setView(next)}
                  onOpenJournalDate={(date) => setView("journals", { date })}
                  onOpenTask={(course, task, submission) =>
                    setView("courses", { course, task, submission })
                  }
                  onOpenLesson={(journal, lesson) =>
                    setView("journals", { journal, lesson })
                  }
                  onOpenAgendaLesson={(journal, event) => {
                    agendaEvent.current = { journal, event };
                    setView("journals", { journal });
                  }}
                  onExpired={onExpired}
                  onOpenDraft={(id) => setView("editor", { draft: id })}
                  onOpenPublication={(id, date, group) =>
                    setView("publications", { id, date, group })
                  }
                />
                <details className="account-disclosure">
                  <summary>{wb.account}</summary>
                  <p>
                    {user.email} · {t.secureSession}
                  </p>
                  <button
                    className="button button-quiet"
                    onClick={() => setView("password")}
                  >
                    <Icon name="lock" size={18} />
                    {pw.open}
                  </button>
                  <div className="workspace-columns">
                    <section
                      className="panel permissions-panel"
                      aria-labelledby="permissions-title"
                    >
                      <div className="panel-heading">
                        <span className="panel-icon">
                          <Icon name="lock" size={21} />
                        </span>
                        <div>
                          <h2 id="permissions-title">{t.accessTitle}</h2>
                          <p>{t.accessDescription}</p>
                        </div>
                      </div>
                      {workspace.permissions.length > 0 ? (
                        <ul className="permission-list">
                          {workspace.permissions.map((permission) => (
                            <li key={permission}>
                              <span className="permission-check">
                                <Icon name="check" size={15} />
                              </span>
                              <span>
                                {permissionNames[permission] ??
                                  t.unknownPermission}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="empty-message">{t.noPermissions}</p>
                      )}
                      <div className="panel-footnote">
                        <Icon name="lock" size={14} />
                        {t.secureSession}
                      </div>
                    </section>
                    <div className="right-column">
                      <section className="panel stage-panel">
                        <span className="mini-kicker">{t.stageLabel}</span>
                        <h2>{t.currentStageTitle}</h2>
                        <ul className="stage-list">
                          {t.currentStageItems.map((item) => (
                            <li key={item}>
                              <Icon name="check" size={17} />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </section>
                      <section className="next-step">
                        <span className="next-step-icon">
                          <Icon
                            name={isReader ? "calendar" : "file"}
                            size={22}
                          />
                        </span>
                        <div>
                          <h2>
                            {isReader ? t.noPublishedTitle : t.nextStepTitle}
                          </h2>
                          <p>{nextDescription}</p>
                          {isReader ? (
                            <button
                              className="button button-quiet"
                              onClick={() => setView("publications")}
                            >
                              {vm.publication}
                            </button>
                          ) : (
                            <span className="upcoming-label">
                              <Icon name="clock" size={14} />
                              {t.export} · {t.upcoming}
                            </span>
                          )}
                        </div>
                      </section>
                    </div>
                  </div>
                </details>
              </>
            )}
          </Fragment>
        </main>
      </div>
    </div>
  );
}

// Changes whenever the account, scope or a confirmed binding changes; the client then resets.
function workspaceKey(user: User, workspace: Workspace) {
  return JSON.stringify([
    user.id,
    workspace.scope.id,
    user.grants
      .filter((grant) => grant.scope_id === workspace.scope.id)
      .map((grant) =>
        JSON.stringify([
          grant.role,
          grant.group_id,
          grant.teacher_id,
          grant.student_id,
        ]),
      )
      .sort(),
  ]);
}

export function App() {
  const [screen, setScreen] = useState<Screen>("loading");
  const [session, setSession] = useState<Session>({
    user: null,
    csrf_token: "",
  });
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const shownKey = useRef("");

  const receiveSession = useCallback(async (result: Session) => {
    setSession(result);
    if (!result.user) {
      setWorkspace(null);
      setScreen("login");
      return;
    }
    if (result.user.must_change_password) {
      // Every other API refuses until the temporary password is replaced.
      setWorkspace(null);
      setScreen("password");
      return;
    }
    try {
      const loaded = await api.workspace(result.user.home_scope_id);
      const key = workspaceKey(result.user, loaded);
      // A changed account, scope or binding starts on the home page, not the previous URL.
      if (shownKey.current && shownKey.current !== key)
        window.history.replaceState(null, "", "/");
      shownKey.current = key;
      setWorkspace(loaded);
      setError("");
      setNotice("");
      setScreen("workspace");
    } catch (problem) {
      setWorkspace(null);
      if (problem instanceof ApiError && problem.status === 401) {
        const refreshed = await api.session();
        setSession({ user: null, csrf_token: refreshed.csrf_token });
        setNotice(t.sessionExpired);
        setScreen("login");
      } else {
        setError(errorMessage(problem));
        setScreen("error");
      }
    }
  }, []);

  const bootstrap = useCallback(async () => {
    setScreen("loading");
    setError("");
    try {
      await receiveSession(await api.session());
    } catch (problem) {
      setError(errorMessage(problem));
      setScreen("error");
    }
  }, [receiveSession]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Re-check the server session after returning to a tab; no local role is authoritative.
  useEffect(() => {
    function check() {
      if (document.visibilityState === "visible" && screen === "workspace")
        void api
          .session()
          .then(receiveSession)
          .catch((problem) => setError(errorMessage(problem)));
    }
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [screen, receiveSession]);

  async function logout() {
    setBusy(true);
    setError("");
    try {
      try {
        await api.logout(session.csrf_token);
      } catch (problem) {
        if (!(problem instanceof ApiError) || problem.code !== "CSRF_INVALID")
          throw problem;
        const refreshed = await api.session();
        setSession(refreshed);
        if (refreshed.user) await api.logout(refreshed.csrf_token);
      }
      setSession({ user: null, csrf_token: "" });
      setWorkspace(null);
      // The next account must not land on the previous user's page.
      window.history.replaceState(null, "", "/");
      await bootstrap();
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401)
        await bootstrap();
      else setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <a className="skip-link" href="#main">
        {t.skipLink}
      </a>
      {screen === "loading" && (
        <main id="main" className="state-screen">
          <Brand />
          <div className="loading-box" role="status">
            <span className="spinner" />
            {t.loading}
          </div>
        </main>
      )}
      {screen === "error" && (
        <main id="main" className="state-screen">
          <Brand />
          <div className="error-box">
            <Icon name="alert" size={28} />
            <p role="alert">{error}</p>
            <button
              className="button button-primary"
              onClick={() => void bootstrap()}
            >
              {t.retry}
            </button>
          </div>
        </main>
      )}
      {screen === "login" && (
        <Login
          session={session}
          notice={notice}
          onSuccess={receiveSession}
          onRefresh={async () => {
            const refreshed = await api.session();
            setSession({ user: null, csrf_token: refreshed.csrf_token });
          }}
        />
      )}
      {screen === "password" && (
        <main id="main" className="state-screen">
          <Brand />
          <div className="password-required">
            <h1>{pw.forcedTitle}</h1>
            <p className="form-description">{pw.forcedBody}</p>
            <PasswordForm
              csrfToken={session.csrf_token}
              temporary
              onChanged={(result) => void receiveSession(result)}
              onExpired={() => void bootstrap()}
            />
            <button
              className="button button-quiet"
              onClick={() => void logout()}
              disabled={busy}
            >
              <Icon name="logout" size={18} />
              {busy ? t.signingOut : t.signOut}
            </button>
          </div>
        </main>
      )}
      {screen === "workspace" && session.user && workspace && (
        <WorkspaceScreen
          key={workspaceKey(session.user, workspace)}
          user={session.user}
          workspace={workspace}
          onLogout={logout}
          busy={busy}
          error={error}
          csrfToken={session.csrf_token}
          onExpired={() => void bootstrap()}
          onSessionChanged={setSession}
        />
      )}
    </>
  );
}
