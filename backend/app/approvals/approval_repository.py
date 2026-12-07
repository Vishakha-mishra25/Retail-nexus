
import sqlite3
from pathlib import Path
from typing import Any
from datetime import datetime, timezone

from backend.app.core.config import get_settings


class ApprovalRepository:
    """Persistent SQLite repository for approval records and audit history."""

    def __init__(self, database_path: str | None = None):
        configured_path = database_path or get_settings().approval_db_path

        self.database_path = Path(configured_path)
        self.database_path.parent.mkdir(parents=True, exist_ok=True)

        self.initialize_database()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.database_path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        return connection

    def initialize_database(self) -> None:
        with self._connect() as connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS approvals (
                    decision_id TEXT PRIMARY KEY,
                    status TEXT NOT NULL
                        CHECK(status IN ('PENDING', 'APPROVED', 'REJECTED')),
                    reviewer_id TEXT,
                    reviewer_comment TEXT,
                    created_at TEXT NOT NULL,
                    reviewed_at TEXT
                )
                """
            )

            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS approval_audit (
                    audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    decision_id TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    previous_status TEXT,
                    new_status TEXT NOT NULL,
                    reviewer_id TEXT NOT NULL,
                    comment TEXT,
                    event_timestamp TEXT NOT NULL,
                    FOREIGN KEY(decision_id)
                        REFERENCES approvals(decision_id)
                )
                """
            )

            connection.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_approval_audit_decision
                ON approval_audit(decision_id)
                """
            )

    def get_approval(self, decision_id: str) -> dict[str, Any] | None:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT * FROM approvals WHERE decision_id = ?",
                (decision_id,),
            ).fetchone()

        return dict(row) if row else None
    
    
    @staticmethod
    def _timestamp() -> str:
        return datetime.now(timezone.utc).isoformat()

    def create_pending(self, decision_id: str) -> dict[str, Any]:
        if not decision_id or not decision_id.strip():
            raise ValueError("Decision ID is required.")

        timestamp = self._timestamp()

        with self._connect() as connection:
            connection.execute(
                """
                INSERT OR IGNORE INTO approvals (
                    decision_id,
                    status,
                    created_at
                )
                VALUES (?, 'PENDING', ?)
                """,
                (decision_id, timestamp),
            )

            row = connection.execute(
                "SELECT * FROM approvals WHERE decision_id = ?",
                (decision_id,),
            ).fetchone()

            if row is None:
                raise RuntimeError("Unable to create approval record.")

            if row["created_at"] == timestamp:
                connection.execute(
                    """
                    INSERT INTO approval_audit (
                        decision_id,
                        event_type,
                        previous_status,
                        new_status,
                        reviewer_id,
                        comment,
                        event_timestamp
                    )
                    VALUES (?, 'REQUEST_CREATED', NULL, 'PENDING',
                            'SYSTEM', NULL, ?)
                    """,
                    (decision_id, timestamp),
                )

        return dict(row)

    def record_review(
        self,
        decision_id: str,
        reviewer_id: str,
        status: str,
        comment: str | None = None,
    ) -> dict[str, Any]:
        status = status.strip().upper()
        reviewer_id = reviewer_id.strip()

        if status not in {"APPROVED", "REJECTED"}:
            raise ValueError("Review status must be APPROVED or REJECTED.")

        if not reviewer_id:
            raise ValueError("Reviewer ID is required.")

        timestamp = self._timestamp()

        with self._connect() as connection:
            row = connection.execute(
                "SELECT * FROM approvals WHERE decision_id = ?",
                (decision_id,),
            ).fetchone()

            if row is None:
                raise ValueError("Approval request not found.")

            previous_status = row["status"]

            if previous_status != "PENDING":
                raise ValueError(
                    f"Cannot review an approval with status {previous_status}."
                )

            cursor = connection.execute(
                """
                UPDATE approvals
                SET status = ?,
                    reviewer_id = ?,
                    reviewer_comment = ?,
                    reviewed_at = ?
                WHERE decision_id = ?
                  AND status = 'PENDING'
                """,
                (status, reviewer_id, comment, timestamp, decision_id),
            )

            if cursor.rowcount != 1:
                raise ValueError("Approval was already reviewed.")

            connection.execute(
                """
                INSERT INTO approval_audit (
                    decision_id,
                    event_type,
                    previous_status,
                    new_status,
                    reviewer_id,
                    comment,
                    event_timestamp
                )
                VALUES (?, 'REVIEW_SUBMITTED', ?, ?, ?, ?, ?)
                """,
                (
                    decision_id,
                    previous_status,
                    status,
                    reviewer_id,
                    comment,
                    timestamp,
                ),
            )

            updated = connection.execute(
                "SELECT * FROM approvals WHERE decision_id = ?",
                (decision_id,),
            ).fetchone()

        return dict(updated)


    def get_audit_history(self, decision_id: str) -> list[dict[str, Any]]:
        with self._connect() as connection:
            rows = connection.execute(
                """
                SELECT *
                FROM approval_audit
                WHERE decision_id = ?
                ORDER BY audit_id ASC
                """,
                (decision_id,),
            ).fetchall()

        return [dict(row) for row in rows]

    def list_approvals(
        self,
        status: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        with self._connect() as connection:
            if status:
                rows = connection.execute(
                    """
                    SELECT * FROM approvals
                    WHERE status = ?
                    ORDER BY created_at DESC
                    LIMIT ? OFFSET ?
                    """,
                    (status, limit, offset),
                ).fetchall()
            else:
                rows = connection.execute(
                    """
                    SELECT * FROM approvals
                    ORDER BY created_at DESC
                    LIMIT ? OFFSET ?
                    """,
                    (limit, offset),
                ).fetchall()

        return [dict(row) for row in rows]
