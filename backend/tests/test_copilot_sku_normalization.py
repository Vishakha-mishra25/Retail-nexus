from backend.app.copilot.copilot_service import CopilotService


def test_extracts_unhyphenated_sku_from_question():
    assert CopilotService._extract_sku_and_store(
        "Investigate SKU01549: Purchase order exception.", {}
    ) == ("SKU01549", None)


def test_extracts_hyphenated_sku_from_question():
    assert CopilotService._extract_sku_and_store(
        "Investigate SKU-4069 at STORE010.", {}
    ) == ("SKU4069", "STORE010")


def test_explicit_question_sku_takes_precedence_over_selected_finding():
    assert CopilotService._extract_sku_and_store(
        "Investigate SKU01549 purchase order exception.",
        {"decision_id": "PO-8001", "evidence": {"product_id": "SKU-4069", "store_id": "STORE010"}},
    ) == ("SKU01549", None)


def test_context_sku_is_used_when_question_has_no_sku():
    assert CopilotService._extract_sku_and_store(
        "Investigate this selected finding.",
        {"evidence": {"product_id": "SKU-4069", "store_id": "STORE010"}},
    ) == ("SKU4069", "STORE010")
