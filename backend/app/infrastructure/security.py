import hashlib
import hmac
import secrets
import time

from pwdlib import PasswordHash

PASSWORDS = PasswordHash.recommended()
# Computed once so an unknown address still incurs a real Argon2 verification.
DUMMY_HASH = PASSWORDS.hash(secrets.token_urlsafe(32))


MIN_PASSWORD_LENGTH = 10


def temporary_password() -> str:
    # 96 random bits; shown once to the issuer and replaced by the user at first sign-in.
    return secrets.token_urlsafe(12)


def password_problem(password: str, email: str) -> str | None:
    if len(password) < MIN_PASSWORD_LENGTH:
        return "PASSWORD_TOO_SHORT"
    if password.strip().casefold() in {email.casefold(), email.split("@")[0].casefold()}:
        return "PASSWORD_WEAK"
    return None


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def sign_csrf(secret: str, session_token: str = "") -> str:
    payload = f"{int(time.time())}.{secrets.token_urlsafe(32)}"
    signature = hmac.new(secret.encode(), f"{session_token}|{payload}".encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{signature}"


def valid_csrf(token: str, cookie: str, secret: str, session_token: str = "") -> bool:
    if not token or len(token) > 256 or not token.isascii() or not cookie.isascii() or not hmac.compare_digest(token, cookie):
        return False
    try:
        timestamp, nonce, signature = token.split(".")
        age = time.time() - int(timestamp)
    except (ValueError, TypeError):
        return False
    expected = hmac.new(secret.encode(), f"{session_token}|{timestamp}.{nonce}".encode(), hashlib.sha256).hexdigest()
    return 0 <= age <= 3600 and hmac.compare_digest(signature, expected)
