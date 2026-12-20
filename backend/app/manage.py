"""Operator commands for a real deployment: the first college scope and staff accounts.

  python -m backend.app.manage create-scope "Колледж атауы"
  python -m backend.app.manage create-account --scope ID --email E --name "Аты-жөні" --role admin
  python -m backend.app.manage reset-password --email E

In Docker prefix with `docker compose run --rm migrate`. A temporary password is printed
once; the user must replace it at first sign-in. Teacher and student accounts are
normally issued by the college admin in the portal (Аккаунттар).
"""
import argparse
import sys
import uuid
from datetime import UTC, datetime

from sqlalchemy import select

from .application.auth import AuthService
from .config import Settings
from .infrastructure.database import create_database
from .infrastructure.models import RoleGrant, Scope, User
from .infrastructure.security import PASSWORDS, temporary_password


def create_scope(db, args):
    scope = Scope(name=args.name.strip(), is_demo=False)
    db.add(scope)
    db.flush()
    return f"Scope created: {scope.id}"


def create_account(db, args):
    scope_id = uuid.UUID(args.scope)
    if db.get(Scope, scope_id) is None:
        raise SystemExit("Unknown scope id.")
    email = args.email.strip().casefold()
    if db.scalar(select(User.id).where(User.email == email)):
        raise SystemExit("An account with this email already exists; use reset-password.")
    password = temporary_password()
    user = User(email=email, display_name=args.name.strip(), password_hash=PASSWORDS.hash(password), home_scope_id=scope_id,
                is_active=True, must_change_password=True)
    db.add(user)
    db.flush()
    # Database constraints reject a teacher without --teacher-id, a student without --group-id
    # and --can-publish on anything but an approver.
    db.add(RoleGrant(user_id=user.id, scope_id=scope_id, role=args.role, can_publish=args.can_publish,
                     group_id=uuid.UUID(args.group_id) if args.group_id else None,
                     teacher_id=uuid.UUID(args.teacher_id) if args.teacher_id else None))
    db.flush()
    return f"Account created: {email}\nTemporary password (shown once): {password}"


def reset_password(db, args):
    user = db.scalar(select(User).where(User.email == args.email.strip().casefold()).with_for_update())
    if user is None:
        raise SystemExit("Unknown email.")
    password = temporary_password()
    user.password_hash, user.must_change_password, user.is_active = PASSWORDS.hash(password), True, True
    AuthService.revoke_sessions(db, user.id, datetime.now(UTC))
    return f"Password reset: {user.email}\nTemporary password (shown once): {password}"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    scope = commands.add_parser("create-scope")
    scope.add_argument("name")
    scope.set_defaults(run=create_scope)
    account = commands.add_parser("create-account")
    account.add_argument("--scope", required=True)
    account.add_argument("--email", required=True)
    account.add_argument("--name", required=True)
    account.add_argument("--role", required=True, choices=["admin", "scheduler", "approver", "teacher", "student"])
    account.add_argument("--teacher-id")
    account.add_argument("--group-id")
    account.add_argument("--can-publish", action="store_true")
    account.set_defaults(run=create_account)
    reset = commands.add_parser("reset-password")
    reset.add_argument("--email", required=True)
    reset.set_defaults(run=reset_password)
    args = parser.parse_args(argv)
    _, factory = create_database(Settings().database_url)
    try:
        with factory.begin() as db:
            message = args.run(db, args)
    except ValueError:
        raise SystemExit("Invalid id format.") from None
    except SystemExit:
        raise
    except Exception as error:
        # Database messages can echo row values; show only the kind of failure.
        raise SystemExit(f"Failed: {type(error).__name__}. Check the role requirements and ids.") from None
    print(message)


if __name__ == "__main__":
    sys.exit(main())
