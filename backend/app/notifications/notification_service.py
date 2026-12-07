from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from backend.app.core.config import get_settings


class NotificationService:
    """Persistent in-app notifications stored alongside local auth data."""

    def __init__(self, db_path: str | Path | None = None):
        settings = get_settings()
        self.db_path = Path(db_path or settings.auth_db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._initialize()

    def _connect(self):
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        return conn

    def _initialize(self):
        with self._connect() as conn:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS notifications (
                    id TEXT PRIMARY KEY,
                    user_id TEXT,
                    event_type TEXT NOT NULL,
                    title TEXT NOT NULL,
                    message TEXT NOT NULL,
                    severity TEXT NOT NULL DEFAULT 'INFO',
                    target_url TEXT,
                    is_read INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    read_at TEXT
                )
            """)
            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_notifications_user_created
                ON notifications(user_id, created_at)
            """)

    @staticmethod
    def _serialize(row: sqlite3.Row) -> dict[str, Any]:
        item = dict(row)
        item["is_read"] = bool(item["is_read"])
        return item

    def create(
        self,
        *,
        event_type: str,
        title: str,
        message: str,
        severity: str = "INFO",
        target_url: str | None = None,
        user_id: str | None = None,
    ) -> dict[str, Any]:
        severity = severity.strip().upper()
        if severity not in {"INFO", "SUCCESS", "WARNING", "CRITICAL"}:
            raise ValueError("Invalid notification severity.")
        now = datetime.now(timezone.utc).isoformat()
        notification_id = str(uuid4())
        with self._connect() as conn:
            conn.execute(
                """INSERT INTO notifications
                (id,user_id,event_type,title,message,severity,target_url,is_read,created_at)
                VALUES (?,?,?,?,?,?,?,?,?)""",
                (notification_id, user_id, event_type, title, message, severity,
                 target_url, 0, now),
            )
            row = conn.execute(
                "SELECT * FROM notifications WHERE id = ?", (notification_id,)
            ).fetchone()
        return self._serialize(row)

    def list_for_user(
        self, user_id: str, *, limit: int = 30, offset: int = 0,
        unread_only: bool = False,
    ) -> dict[str, Any]:
        if not 1 <= limit <= 100 or offset < 0:
            raise ValueError("Invalid notification pagination.")
        conditions = "(user_id = ? OR user_id IS NULL)"
        params: list[Any] = [user_id]
        if unread_only:
            conditions += " AND is_read = 0"
        with self._connect() as conn:
            unread_count = conn.execute(
                f"SELECT COUNT(*) FROM notifications WHERE {conditions} AND is_read = 0",
                params,
            ).fetchone()[0]
            rows = conn.execute(
                f"""SELECT * FROM notifications WHERE {conditions}
                ORDER BY created_at DESC LIMIT ? OFFSET ?""",
                [*params, limit, offset],
            ).fetchall()
            total = conn.execute(
                f"SELECT COUNT(*) FROM notifications WHERE {conditions}", params
            ).fetchone()[0]
        return {
            "items": [self._serialize(row) for row in rows],
            "total": total,
            "unread_count": unread_count,
            "limit": limit,
            "offset": offset,
        }

    def mark_read(self, notification_id: str, user_id: str) -> dict[str, Any] | None:
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                """UPDATE notifications SET is_read=1, read_at=?
                WHERE id=? AND (user_id=? OR user_id IS NULL)""",
                (now, notification_id, user_id),
            )
            row = conn.execute(
                """SELECT * FROM notifications WHERE id=?
                AND (user_id=? OR user_id IS NULL)""",
                (notification_id, user_id),
            ).fetchone()
        return self._serialize(row) if row else None

    def mark_all_read(self, user_id: str) -> int:
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            cursor = conn.execute(
                """UPDATE notifications SET is_read=1, read_at=?
                WHERE is_read=0 AND (user_id=? OR user_id IS NULL)""",
                (now, user_id),
            )
            return cursor.rowcount
