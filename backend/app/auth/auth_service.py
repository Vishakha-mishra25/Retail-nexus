
from __future__ import annotations

import hashlib
import hmac
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from jose import JWTError, jwt

from backend.app.core.config import get_settings

ALGORITHM = "HS256"
PBKDF2_ITERATIONS = 310_000


class AuthenticationError(Exception):
    pass


class AuthService:
    def __init__(self):
        self.settings = get_settings()
        self.db_path = Path(self.settings.auth_db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._initialize()
        self._bootstrap_admin()

    def _connect(self):
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        return conn

    def _initialize(self):
        with self._connect() as conn:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    full_name TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    password_salt TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT 'MANAGER',
                    is_active INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS revoked_tokens (
                    jti TEXT PRIMARY KEY,
                    expires_at TEXT NOT NULL,
                    revoked_at TEXT NOT NULL
                )
            """)
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_revoked_expiry ON revoked_tokens(expires_at)"
            )

    @staticmethod
    def _hash_password(password: str, salt: bytes | None = None) -> tuple[str, str]:
        salt = salt or secrets.token_bytes(16)
        digest = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt,
            PBKDF2_ITERATIONS,
        )
        return digest.hex(), salt.hex()

    @staticmethod
    def _verify_password(password: str, expected_hash: str, salt_hex: str) -> bool:
        actual, _ = AuthService._hash_password(
            password,
            bytes.fromhex(salt_hex),
        )
        return hmac.compare_digest(actual, expected_hash)

    # FIX: Atomic admin bootstrap to prevent duplicate email insertion.
    def _bootstrap_admin(self):
        email = (
            self.settings.auth_bootstrap_admin_email or ""
        ).strip().lower()

        password_secret = self.settings.auth_bootstrap_admin_password

        if not email or not password_secret:
            return

        password = password_secret.get_secret_value()

        if len(password) < 12:
            raise RuntimeError(
                "AUTH_BOOTSTRAP_ADMIN_PASSWORD must contain at least 12 characters."
            )

        password_hash, salt = self._hash_password(password)
        now = datetime.now(timezone.utc).isoformat()

        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")

            conn.execute(
                """
                INSERT INTO users (
                    id,
                    email,
                    full_name,
                    password_hash,
                    password_salt,
                    role,
                    is_active,
                    created_at,
                    updated_at
                )
                VALUES (?, ?, ?, ?, ?, 'ADMIN', 1, ?, ?)
                ON CONFLICT(email) DO NOTHING
                """,
                (
                    str(uuid4()),
                    email,
                    self.settings.auth_bootstrap_admin_name,
                    password_hash,
                    salt,
                    now,
                    now,
                ),
            )

    def authenticate(self, email: str, password: str) -> dict[str, Any]:
        normalized = email.strip().lower()

        with self._connect() as conn:
            user = conn.execute(
                "SELECT * FROM users WHERE email = ?",
                (normalized,),
            ).fetchone()

        if user is None or not self._verify_password(
            password,
            user["password_hash"],
            user["password_salt"],
        ):
            raise AuthenticationError("Invalid email or password.")

        if not user["is_active"]:
            raise AuthenticationError(
                "This account is inactive. Contact your administrator."
            )

        now = datetime.now(timezone.utc)
        expires = now + timedelta(
            minutes=self.settings.auth_token_expire_minutes
        )

        jti = secrets.token_urlsafe(24)

        claims = {
            "sub": user["id"],
            "email": user["email"],
            "name": user["full_name"],
            "role": user["role"],
            "jti": jti,
            "iat": now,
            "exp": expires,
        }

        token = jwt.encode(
            claims,
            self.settings.auth_secret_key.get_secret_value(),
            algorithm=ALGORITHM,
        )

        return {
            "access_token": token,
            "token_type": "bearer",
            "expires_at": expires.isoformat(),
            "user": self._public_user(user),
        }

    @staticmethod
    def _public_user(user) -> dict[str, Any]:
        return {
            "id": user["id"],
            "email": user["email"],
            "full_name": user["full_name"],
            "role": user["role"],
            "is_active": bool(user["is_active"]),
        }

    def verify_token(self, token: str) -> dict[str, Any]:
        try:
            claims = jwt.decode(
                token,
                self.settings.auth_secret_key.get_secret_value(),
                algorithms=[ALGORITHM],
                options={
                    "require_sub": True,
                    "require_exp": True,
                    "require_jti": True,
                },
            )
        except JWTError as exc:
            raise AuthenticationError(
                "Invalid or expired access token."
            ) from exc

        with self._connect() as conn:
            revoked = conn.execute(
                "SELECT jti FROM revoked_tokens WHERE jti = ?",
                (claims["jti"],),
            ).fetchone()

            user = conn.execute(
                "SELECT * FROM users WHERE id = ?",
                (claims["sub"],),
            ).fetchone()

        if revoked:
            raise AuthenticationError("This session has been logged out.")

        if user is None or not user["is_active"]:
            raise AuthenticationError("User account is unavailable.")

        return self._public_user(user) | {
            "jti": claims["jti"],
            "expires_at": claims["exp"],
        }

    def logout(self, token: str):
        try:
            claims = jwt.decode(
                token,
                self.settings.auth_secret_key.get_secret_value(),
                algorithms=[ALGORITHM],
                options={
                    "require_sub": True,
                    "require_exp": True,
                    "require_jti": True,
                },
            )
        except JWTError as exc:
            raise AuthenticationError(
                "Invalid or expired access token."
            ) from exc

        exp = datetime.fromtimestamp(
            int(claims["exp"]),
            tz=timezone.utc,
        ).isoformat()

        now = datetime.now(timezone.utc).isoformat()

        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR IGNORE INTO revoked_tokens
                (jti, expires_at, revoked_at)
                VALUES (?, ?, ?)
                """,
                (claims["jti"], exp, now),
            )

            conn.execute(
                "DELETE FROM revoked_tokens WHERE expires_at < ?",
                (now,),
            )
