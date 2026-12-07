from backend.app.api import simulator


class FakeService:
    def get_inputs(self, sku, store_id=None, po_id=None):
        return {"selected_sku": sku, "selected_store_id": store_id, "selected_po_id": po_id}


def test_simulator_inputs_pass_exact_selected_po(monkeypatch):
    monkeypatch.setattr(simulator, "RecommendationSimulatorService", FakeService)
    result = simulator.get_simulator_inputs("SKU-1", "STORE-1", "PO-1")
    assert result == {"selected_sku": "SKU-1", "selected_store_id": "STORE-1", "selected_po_id": "PO-1"}
