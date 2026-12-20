// Portal sections as real URLs, so back/forward, refresh and shared links work.
// Keep the paths in sync with SPA_PAGES in backend/app/adapters/http.py.
export const viewPaths = {
  overview: "/",
  subjects: "/subjects",
  courses: "/courses",
  "journal-setup": "/journal-setup",
  journals: "/journals",
  "study-profile": "/study-profile",
  import: "/import",
  calendar: "/calendar",
  editor: "/editor",
  planning: "/planning",
  versions: "/versions",
  publications: "/publications",
  accounts: "/accounts",
  password: "/password",
} as const;

export type View = keyof typeof viewPaths;
export type RouteParams = Record<string, string>;
export interface Route {
  view: View;
  params: RouteParams;
}

const byPath = new Map<string, View>(
  Object.entries(viewPaths).map(([view, path]) => [path, view as View]),
);

export function parseRoute(location: Location = window.location): Route {
  const view = byPath.get(location.pathname.replace(/\/+$/, "") || "/");
  if (!view) return { view: "overview", params: {} };
  return {
    view,
    params: Object.fromEntries(new URLSearchParams(location.search)),
  };
}

export function routeUrl({ view, params }: Route): string {
  const query = new URLSearchParams(
    Object.entries(params).filter(([, value]) => value !== ""),
  ).toString();
  return viewPaths[view] + (query ? `?${query}` : "");
}

export function cleanParams(
  params: Record<string, string | undefined>,
): RouteParams {
  return Object.fromEntries(
    Object.entries(params).filter(
      (entry): entry is [string, string] => !!entry[1],
    ),
  );
}

export function viewAllowed(
  view: View,
  workspace: { permissions: string[]; role_codes: string[] },
): boolean {
  const has = (permission: string) =>
    workspace.permissions.includes(permission);
  switch (view) {
    case "overview":
    case "password":
      return true;
    case "subjects":
    case "publications":
      return workspace.permissions.some((p) =>
        p.startsWith("publication.read"),
      );
    case "courses":
      return has("course.read");
    case "journals":
      return has("journal.read") || has("journal.read.own");
    case "study-profile":
      return workspace.role_codes.includes("student");
    case "journal-setup":
      return has("journal.setup");
    case "accounts":
      return has("accounts.prepare");
    case "import":
      return has("import.source.read");
    case "calendar":
      return has("calendar.manage") || has("draft.read");
    case "editor":
    case "planning":
      return has("draft.read") || has("catalog.manage");
    case "versions":
      return has("draft.read");
  }
}
