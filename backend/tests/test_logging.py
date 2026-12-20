import logging

from fastapi.testclient import TestClient


def test_request_is_logged_with_id_path_and_status(client, caplog):
    caplog.set_level(logging.INFO, logger="oqujol.api")
    response = client.get("/api/auth/session?email=someone@example.com")
    assert response.status_code == 200
    line = next(r.getMessage() for r in caplog.records if r.getMessage().startswith("request "))
    assert f"id={response.headers['X-Request-ID']}" in line
    assert "path=/api/auth/session status=200" in line
    assert "someone@example.com" not in line


def test_rejected_request_is_logged(client, caplog):
    caplog.set_level(logging.INFO, logger="oqujol.api")
    assert client.post("/api/auth/login", json={}).status_code == 403
    assert any("path=/api/auth/login status=403" in r.getMessage() for r in caplog.records)


def test_unhandled_error_logs_type_and_frames_without_message(app, caplog):
    def boom():
        value = "secret-" + "student-name"
        raise RuntimeError(value)

    app.add_api_route("/api/test-boom", boom)
    caplog.set_level(logging.INFO, logger="oqujol.api")
    with TestClient(app, base_url="http://127.0.0.1:8000", raise_server_exceptions=False) as client:
        assert client.get("/api/test-boom").json()["error"]["code"] == "INTERNAL_ERROR"
    text = "\n".join(r.getMessage() for r in caplog.records)
    assert "failure id=" in text and "type=RuntimeError" in text and "in boom" in text
    assert "secret-student-name" not in text
    assert "path=/api/test-boom status=500" in text
