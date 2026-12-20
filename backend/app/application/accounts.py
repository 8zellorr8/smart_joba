"""Admin-issued teacher and student accounts with temporary passwords.

Lock order follows journal setup: scope, actor user/session/grants, then the target user.
An admin manages only accounts whose every grant is a teacher or student grant in a scope
that admin administers, so staff, approver and admin credentials stay out of reach.
Staff accounts are issued by the server operator (`python -m backend.app.manage`).
"""
import re
import uuid
from collections import defaultdict
from datetime import UTC, datetime

from sqlalchemy import select

from .auth import ApiError, audit
from .journal_setup import JournalSetupService, required
from ..infrastructure.models import Group, RoleGrant, Teacher, User
from ..infrastructure.security import PASSWORDS, temporary_password

MANAGED_ROLES = {"teacher", "student"}
EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")


class AccountService:
    def __init__(self, factory, auth):
        self.factory, self.auth = factory, auth
        self.catalog = JournalSetupService(factory, auth)

    def _actor(self, db, token, scope_id, write=False):
        user, _, _ = self.catalog.access(db, token, scope_id, "accounts.prepare", write=write)
        admin_scopes = set(db.scalars(select(RoleGrant.scope_id).where(RoleGrant.user_id == user.id, RoleGrant.role == "admin")))
        return user, admin_scopes

    @staticmethod
    def _manageable(actor, admin_scopes, target_id, grants) -> bool:
        return target_id != actor.id and bool(grants) and all(g.role in MANAGED_ROLES and g.scope_id in admin_scopes for g in grants)

    @staticmethod
    def dto(user, grants, scope_id, manageable):
        return {"id": str(user.id), "email": user.email, "display_name": user.display_name, "is_active": user.is_active,
                "must_change_password": user.must_change_password, "manageable": manageable,
                "roles": [{"role": g.role, "group_id": str(g.group_id) if g.group_id else None,
                           "teacher_id": str(g.teacher_id) if g.teacher_id else None}
                          for g in sorted(grants, key=lambda g: g.role) if g.scope_id == scope_id]}

    def list(self, token, scope_id):
        with self.factory.begin() as db:
            actor, admin_scopes = self._actor(db, token, scope_id)
            # shortcut: one unpaginated list; fine for a college of a few thousand accounts, page it beyond that.
            users = db.scalars(select(User).where(User.id.in_(select(RoleGrant.user_id).where(RoleGrant.scope_id == scope_id)))
                               .order_by(User.display_name, User.id)).all()
            grants = defaultdict(list)
            for grant in db.scalars(select(RoleGrant).where(RoleGrant.user_id.in_([u.id for u in users]))):
                grants[grant.user_id].append(grant)
            return {
                "accounts": [self.dto(u, grants[u.id], scope_id, self._manageable(actor, admin_scopes, u.id, grants[u.id])) for u in users],
                "groups": [{"id": str(g.id), "code": g.code, "data_kind": g.data_kind}
                           for g in db.scalars(select(Group).where(Group.scope_id == scope_id).order_by(Group.code, Group.id))],
                "teachers": [{"id": str(t.id), "display_name": t.display_name, "data_kind": t.data_kind}
                             for t in db.scalars(select(Teacher).where(Teacher.scope_id == scope_id).order_by(Teacher.display_name, Teacher.id))],
            }

    def create(self, token, scope_id, body, request_id):
        email = body["email"].strip().casefold()
        if not EMAIL.fullmatch(email):
            raise ApiError("ACCOUNT_EMAIL_INVALID", 422)
        name = required(body["display_name"], "display_name")
        role = body["role"]
        with self.factory.begin() as db:
            actor, admin_scopes = self._actor(db, token, scope_id, write=True)
            group_id = teacher_id = None
            if role == "student":
                if not body.get("group_id"):
                    raise ApiError("JOURNAL_REQUIRED", 422, {"field": "group_id"})
                group_id = self.catalog.scoped(db, Group, body["group_id"], scope_id).id
            else:
                if not body.get("teacher_id"):
                    raise ApiError("JOURNAL_REQUIRED", 422, {"field": "teacher_id"})
                teacher_id = self.catalog.scoped(db, Teacher, body["teacher_id"], scope_id).id
                if db.scalar(select(RoleGrant.id).where(RoleGrant.scope_id == scope_id, RoleGrant.teacher_id == teacher_id)):
                    raise ApiError("ACCOUNT_TEACHER_TAKEN", 409)
            # The scope write lock serializes creations in this scope; logins match the casefolded address.
            if db.scalar(select(User.id).where(User.email == email)):
                raise ApiError("ACCOUNT_EMAIL_TAKEN", 409)
            password = temporary_password()
            user = User(email=email, display_name=name, password_hash=PASSWORDS.hash(password), home_scope_id=scope_id,
                        is_active=True, must_change_password=True)
            db.add(user)
            db.flush()
            grant = RoleGrant(user_id=user.id, scope_id=scope_id, role=role, group_id=group_id, teacher_id=teacher_id)
            db.add(grant)
            audit(db, "accounts.create", "success", request_id, actor.id)
            return {"account": self.dto(user, [grant], scope_id, True), "temporary_password": password}

    def _target(self, db, token, scope_id, user_id):
        actor, admin_scopes = self._actor(db, token, scope_id, write=True)
        target = db.scalar(select(User).where(User.id == uuid.UUID(str(user_id))).with_for_update())
        grants = db.scalars(select(RoleGrant).where(RoleGrant.user_id == target.id)).all() if target else []
        if not any(g.scope_id == scope_id for g in grants) or not self._manageable(actor, admin_scopes, target.id, grants):
            raise ApiError("ACCESS_DENIED", 403)
        return actor, target, grants

    def reset_password(self, token, scope_id, user_id, request_id):
        with self.factory.begin() as db:
            actor, target, grants = self._target(db, token, scope_id, user_id)
            password = temporary_password()
            target.password_hash, target.must_change_password = PASSWORDS.hash(password), True
            self.auth.revoke_sessions(db, target.id, datetime.now(UTC))
            audit(db, "accounts.reset_password", "success", request_id, actor.id)
            return {"account": self.dto(target, grants, scope_id, True), "temporary_password": password}

    def set_active(self, token, scope_id, user_id, active, request_id):
        with self.factory.begin() as db:
            actor, target, grants = self._target(db, token, scope_id, user_id)
            target.is_active = active
            if not active:
                self.auth.revoke_sessions(db, target.id, datetime.now(UTC))
            audit(db, "accounts.activate" if active else "accounts.deactivate", "success", request_id, actor.id)
            return {"account": self.dto(target, grants, scope_id, True)}
