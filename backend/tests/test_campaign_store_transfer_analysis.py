from backend.app.services.campaign_investigation_service import CampaignInvestigationService


def test_same_sku_store_with_surplus_and_earlier_transfer_eta_is_a_feasible_candidate():
    campaign = {"planned_start_date": "2027-02-08"}
    donor_rows = [{
        "product_id": "SKU01549",
        "store_id": "STORE009",
        "stock_quantity": 100,
        "avg_daily_units_28d": 5,
        "safety_stock": 10,
        "snapshot_date": "2027-02-01",
        "transfer_lead_time_days": 2,
        "distance_km": 4.2,
        "store_name": "Central Store",
    }]
    result = CampaignInvestigationService._store_transfer_options(
        donor_rows, "SKU01549", "STORE003", campaign, 7, 42,
        "2027-02-01", "2027-02-10",
    )
    candidate = result["best_feasible_candidate"]
    assert result["status"] == "FEASIBLE_CANDIDATE_FOUND"
    assert candidate["store_id"] == "STORE009"
    assert candidate["verified_surplus_units"] == 55
    assert candidate["recommended_transfer_units"] == 42
    assert candidate["transfer_eta"] == "2027-02-03"
    assert result["supplier_eta_comparison"] == "TRANSFER_BEFORE_SUPPLIER"


def test_same_sku_store_without_transfer_eta_is_not_recommended_as_ready():
    campaign = {"planned_start_date": "2027-02-08"}
    donor_rows = [{
        "product_id": "SKU01549",
        "store_id": "STORE009",
        "stock_quantity": 100,
        "avg_daily_units_28d": 5,
        "safety_stock": 10,
        "snapshot_date": "2027-02-01",
    }]
    result = CampaignInvestigationService._store_transfer_options(
        donor_rows, "SKU01549", "STORE003", campaign, 7, 42,
        "2027-02-01", "2027-02-10",
    )
    assert result["best_feasible_candidate"] is None
    assert result["candidate_stores"][0]["status"] == "ETA_NOT_SUPPLIED"


def test_store_transfer_does_not_take_stock_needed_for_donor_store():
    campaign = {"planned_start_date": "2027-02-08"}
    donor_rows = [{
        "product_id": "SKU01549",
        "store_id": "STORE009",
        "stock_quantity": 40,
        "avg_daily_units_28d": 5,
        "safety_stock": 10,
        "snapshot_date": "2027-02-01",
        "transfer_lead_time_days": 2,
    }]
    result = CampaignInvestigationService._store_transfer_options(
        donor_rows, "SKU01549", "STORE003", campaign, 7, 42,
        "2027-02-01", "2027-02-10",
    )
    assert result["best_feasible_candidate"] is None
    assert result["candidate_stores"][0]["status"] == "NO_SURPLUS"
