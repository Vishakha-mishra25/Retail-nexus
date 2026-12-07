
import json
from typing import Any

from backend.app.data_access.catalog_repository import CatalogRepository


class DecisionService:
    """Business service for Retail Nexus decision records."""

    def __init__(self, repository: CatalogRepository | None = None):
        self.repository = repository or CatalogRepository()

    @staticmethod
    def _serialize_decision(
        decision: dict[str, Any]
    ) -> dict[str, Any]:
        result = dict(decision)

        evidence = result.get("evidence")

        if isinstance(evidence, str):
            try:
                result["evidence"] = json.loads(evidence)
                result["evidence_parse_status"] = "parsed"
            except (json.JSONDecodeError, TypeError):
                result["evidence_parse_status"] = "raw"
        elif isinstance(evidence, dict):
            result["evidence_parse_status"] = "parsed"
        else:
            result["evidence_parse_status"] = "unavailable"

        return result

    def list_decisions(
        self,
        filters: dict[str, str],
        limit: int = 25,
        offset: int = 0,
    ) -> dict[str, Any]:
        if not 1 <= limit <= 100:
            raise ValueError("Limit must be between 1 and 100.")

        if offset < 0:
            raise ValueError("Offset cannot be negative.")

        records = self.repository.get_decisions(
            filters=filters,
            limit=limit,
            offset=offset,
        )

        items = [
            self._serialize_decision(record)
            for record in records
        ]

        return {
            "items": items,
            "limit": limit,
            "offset": offset,
            "returned": len(items),
        }

    def get_decision(self, decision_id: str) -> dict[str, Any] | None:
        record = self.repository.get_decision_by_id(decision_id)

        if record is None:
            return None

        return self._serialize_decision(record)

    def get_summary(self) -> dict[str, Any]:
        return self.repository.get_decision_summary()
