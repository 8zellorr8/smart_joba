import uuid

from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.infrastructure.models import Teacher, User
from backend.app.manage import main as manage
from backend.app.seed import DEMO_GROUP_ID, DEMO_SCOPE_ID
from .conftest import csrf, login

SCOPE = f"/api/scopes/{DEMO_SCOPE_ID}"
NEW_PASSWORD = "synthetic-new-pass-42"


def new_client(app):
    return TestClient(app, base_url="http://127.0.0.1:8000")


def sign_in(client, email, password):
    return client.post("/api/auth/login", headers=csrf(client), json={"email": email, "password": password})


def change(client, current, new):
    return client.post("/api/auth/password", headers=csrf(client), json={"current_password": current, "new_password": new})


def create_student(client, email="new.student@example.test"):
    return client.post(f"{SCOPE}/accounts", headers=csrf(client),
                       json={"email": email, "display_name": "Синтетикалық студент", "role": "student", "group_id": str(DEMO_GROUP_ID)})


def account_id(client, email):
    return next(a["id"] for a in client.get(f"{SCOPE}/accounts").json()["accounts"] if a["email"] == email)


def test_admin_issues_student_account_that_must_change_its_temporary_password(client, app):
    login(client, app, "admin")
    created = create_student(client, "New.Student@Example.test")
    assert created.status_code == 200, created.text
    body = created.json()
    assert body["account"]["email"] == "new.student@example.test"
    assert body["account"]["must_change_password"] is True
    temporary = body["temporary_password"]

    student = new_client(app)
    signed = sign_in(student, "new.student@example.test", temporary)
    assert signed.status_code == 200 and signed.json()["user"]["must_change_password"] is True
    # Every other API refuses until the temporary password is replaced.
    blocked = student.get(f"{SCOPE}/workspace")
    assert blocked.status_code == 403 and blocked.json()["error"]["code"] == "PASSWORD_CHANGE_REQUIRED"
    assert student.get("/api/auth/session").json()["user"]["must_change_password"] is True

    assert change(student, "wrong-temporary-value", NEW_PASSWORD).json()["error"]["code"] == "PASSWORD_CURRENT_INVALID"
    assert change(student, temporary, "short").json()["error"]["code"] == "PASSWORD_TOO_SHORT"
    assert change(student, temporary, "new.student@example.test").json()["error"]["code"] == "PASSWORD_WEAK"
    changed = change(student, temporary, NEW_PASSWORD)
    assert changed.status_code == 200 and changed.json()["user"]["must_change_password"] is False
    assert student.get(f"{SCOPE}/workspace").status_code == 200

    assert sign_in(new_client(app), "new.student@example.test", temporary).status_code == 401
    assert sign_in(new_client(app), "new.student@example.test", NEW_PASSWORD).status_code == 200


def test_password_change_keeps_this_session_and_revokes_the_others(client, app):
    account = app.state.test_accounts["teacher"]
    login(client, app, "teacher")
    other = new_client(app)
    assert sign_in(other, account["email"], account["password"]).status_code == 200
    assert change(client, account["password"], account["password"]).json()["error"]["code"] == "PASSWORD_UNCHANGED"
    assert change(client, account["password"], NEW_PASSWORD).status_code == 200
    assert client.get("/api/me").status_code == 200
    assert other.get("/api/me").status_code == 401


def test_admin_reset_revokes_sessions_and_issues_a_new_temporary_password(client, app):
    account = app.state.test_accounts["teacher"]
    teacher = new_client(app)
    assert sign_in(teacher, account["email"], account["password"]).status_code == 200
    login(client, app, "admin")
    reset = client.post(f"{SCOPE}/accounts/{account_id(client, account['email'])}/password-reset", headers=csrf(client))
    assert reset.status_code == 200, reset.text
    assert teacher.get("/api/me").status_code == 401
    assert sign_in(new_client(app), account["email"], account["password"]).status_code == 401
    fresh = new_client(app)
    assert sign_in(fresh, account["email"], reset.json()["temporary_password"]).json()["user"]["must_change_password"] is True


def test_admin_cannot_touch_staff_or_its_own_account(client, app):
    login(client, app, "admin")
    accounts = {a["email"]: a for a in client.get(f"{SCOPE}/accounts").json()["accounts"]}
    for role in ("admin", "scheduler", "approver"):
        target = accounts[app.state.test_accounts[role]["email"]]
        assert target["manageable"] is False
        for path, body in (("password-reset", None), ("active", {"active": False})):
            response = client.post(f"{SCOPE}/accounts/{target['id']}/{path}", headers=csrf(client), json=body)
            assert response.status_code == 403, (role, path)
    assert accounts[app.state.test_accounts["student"]["email"]]["manageable"] is True
    assert client.post(f"{SCOPE}/accounts/{uuid.uuid4()}/password-reset", headers=csrf(client)).status_code == 403


def test_only_admin_reads_or_issues_accounts(client, app):
    for role in ("scheduler", "approver", "teacher", "student"):
        session = new_client(app)
        login(session, app, role)
        assert session.get(f"{SCOPE}/accounts").status_code == 403, role
        assert create_student(session).status_code == 403, role


def test_deactivated_account_cannot_sign_in_until_reactivated(client, app):
    account = app.state.test_accounts["student"]
    login(client, app, "admin")
    target = account_id(client, account["email"])
    assert client.post(f"{SCOPE}/accounts/{target}/active", headers=csrf(client), json={"active": False}).status_code == 200
    assert sign_in(new_client(app), account["email"], account["password"]).status_code == 401
    assert client.post(f"{SCOPE}/accounts/{target}/active", headers=csrf(client), json={"active": True}).status_code == 200
    assert sign_in(new_client(app), account["email"], account["password"]).status_code == 200


def test_duplicate_email_and_teacher_binding_are_rejected(client, app):
    login(client, app, "admin")
    assert create_student(client, app.state.test_accounts["student"]["email"].upper()).json()["error"]["code"] == "ACCOUNT_EMAIL_TAKEN"
    with app.state.session_factory() as db:
        demo_teacher = db.scalar(select(Teacher.id).where(Teacher.scope_id == DEMO_SCOPE_ID))
    taken = client.post(f"{SCOPE}/accounts", headers=csrf(client), json={"email": "second.teacher@example.test", "display_name": "Екінші", "role": "teacher", "teacher_id": str(demo_teacher)})
    assert taken.status_code == 409 and taken.json()["error"]["code"] == "ACCOUNT_TEACHER_TAKEN"
    assert create_student(client, "not-an-email").json()["error"]["code"] == "ACCOUNT_EMAIL_INVALID"


def test_operator_cli_creates_scope_and_staff_account(app, capsys, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", app.state.settings.database_url)
    monkeypatch.setenv("APP_SECRET", app.state.settings.app_secret)
    manage(["create-scope", "Синтетикалық колледж"])
    scope_id = capsys.readouterr().out.split(": ")[1].strip()
    manage(["create-account", "--scope", scope_id, "--email", "Operator.Admin@example.test", "--name", "Әкімші", "--role", "admin"])
    temporary = capsys.readouterr().out.rsplit(": ", 1)[1].strip()
    client = new_client(app)
    assert sign_in(client, "operator.admin@example.test", temporary).json()["user"]["must_change_password"] is True
    manage(["reset-password", "--email", "operator.admin@example.test"])
    assert client.get("/api/auth/session").json()["user"] is None
    with app.state.session_factory() as db:
        assert db.scalar(select(User.must_change_password).where(User.email == "operator.admin@example.test")) is True


def test_portal_sections_serve_the_app_and_unknown_paths_do_not(client):
    # The frontend may not be built in CI's backend job: both outcomes prove the route is the app shell.
    assert client.get("/courses").status_code == client.get("/").status_code
    assert client.get("/not-a-section").status_code == 404
    assert client.get("/api/not-a-route").status_code == 404
