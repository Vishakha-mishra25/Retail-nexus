"""Presentation labels for the synthetic US retail demo.

Store IDs remain the source-system keys. This mapping changes only the demo-facing
store labels; it does not alter sales, inventory, purchase orders, or financial data.
"""

US_STORE_LOCATIONS = {
    "STORE001": {"store_name": "Retail Nexus New York", "city": "New York", "region": "New York"},
    "STORE002": {"store_name": "Retail Nexus Los Angeles", "city": "Los Angeles", "region": "California"},
    "STORE003": {"store_name": "Retail Nexus Chicago", "city": "Chicago", "region": "Illinois"},
    "STORE004": {"store_name": "Retail Nexus Houston", "city": "Houston", "region": "Texas"},
    "STORE005": {"store_name": "Retail Nexus Miami", "city": "Miami", "region": "Florida"},
    "STORE006": {"store_name": "Retail Nexus Seattle", "city": "Seattle", "region": "Washington"},
    "STORE007": {"store_name": "Retail Nexus Phoenix", "city": "Phoenix", "region": "Arizona"},
    "STORE008": {"store_name": "Retail Nexus Boston", "city": "Boston", "region": "Massachusetts"},
    "STORE009": {"store_name": "Retail Nexus Dallas", "city": "Dallas", "region": "Texas"},
    "STORE010": {"store_name": "Retail Nexus San Francisco", "city": "San Francisco", "region": "California"},
    "STORE011": {"store_name": "Retail Nexus Atlanta", "city": "Atlanta", "region": "Georgia"},
    "STORE012": {"store_name": "Retail Nexus Denver", "city": "Denver", "region": "Colorado"},
    "STORE013": {"store_name": "Retail Nexus Las Vegas", "city": "Las Vegas", "region": "Nevada"},
    "STORE014": {"store_name": "Retail Nexus Philadelphia", "city": "Philadelphia", "region": "Pennsylvania"},
    "STORE015": {"store_name": "Retail Nexus Detroit", "city": "Detroit", "region": "Michigan"},
    "STORE016": {"store_name": "Retail Nexus Portland", "city": "Portland", "region": "Oregon"},
    "STORE017": {"store_name": "Retail Nexus San Diego", "city": "San Diego", "region": "California"},
}


def store_location(store_id: str, fallback: dict | None = None) -> dict:
    """Return US demo labels for a known store ID, otherwise preserve source labels."""
    fallback = fallback or {}
    mapped = US_STORE_LOCATIONS.get(str(store_id or "").strip().upper())
    if mapped:
        return {"store_name": mapped["store_name"], "city": mapped["city"], "region": mapped["region"]}
    return {
        "store_name": str(fallback.get("store_name") or store_id or ""),
        "city": str(fallback.get("city") or ""),
        "region": str(fallback.get("region") or ""),
    }
