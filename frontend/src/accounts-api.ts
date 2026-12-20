import { request } from "./api";
import type { Session } from "./api";

export interface AccountRole {
  role: "admin" | "scheduler" | "approver" | "teacher" | "student";
  group_id: string | null;
  teacher_id: string | null;
}
export interface Account {
  id: string;
  email: string;
  display_name: string;
  is_active: boolean;
  must_change_password: boolean;
  manageable: boolean;
  roles: AccountRole[];
}
export interface AccountCatalog {
  accounts: Account[];
  groups: { id: string; code: string; data_kind: string }[];
  teachers: { id: string; display_name: string; data_kind: string }[];
}
export interface IssuedPassword {
  account: Account;
  temporary_password: string;
}
export interface NewAccount {
  email: string;
  display_name: string;
  role: "teacher" | "student";
  group_id?: string;
  teacher_id?: string;
}

const base = (scope: string) =>
  `/api/scopes/${encodeURIComponent(scope)}/accounts`;
const post = (csrf: string, body?: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const accountsApi = {
  list: (scope: string) => request<AccountCatalog>(base(scope)),
  create: (scope: string, csrf: string, body: NewAccount) =>
    request<IssuedPassword>(base(scope), post(csrf, body)),
  resetPassword: (scope: string, csrf: string, id: string) =>
    request<IssuedPassword>(
      `${base(scope)}/${encodeURIComponent(id)}/password-reset`,
      post(csrf),
    ),
  setActive: (scope: string, csrf: string, id: string, active: boolean) =>
    request<{ account: Account }>(
      `${base(scope)}/${encodeURIComponent(id)}/active`,
      post(csrf, { active }),
    ),
  changePassword: (csrf: string, current: string, next: string) =>
    request<Session>(
      "/api/auth/password",
      post(csrf, { current_password: current, new_password: next }),
    ),
};
