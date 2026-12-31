"""Stage 3: where each supplier gets its power.

Run from the project folder:  python scripts/prepare_supply.py
Needs only Python 3. No extra packages. Run prepare_network.py afterwards.

  data-raw/torrent_purchases.csv, data-raw/ugvcl_purchases.csv  (copied from the regulator's orders)
  public/data/plants.geojson                                    (from stage 1, for the positions)
                                  ->  public/data/supply.json

To add a supplier: make its CSV, then add a block to SUPPLIERS.
"""
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
FUELS = {"coal", "gas", "nuclear", "hydro", "solar", "wind", "other"}
KINDS = {
    "plant",     # one named plant
    "group",     # we know the fuel, but not one place
    "trader",    # we know who sold it, or how, but not which plant made it
    "exchange",  # bought from the shared pool
    "other",     # storage, mixed or not itemised
}

# "check" holds totals printed in the order. Our rows must add up to them, or we copied something wrongly.
SUPPLIERS = {
    "Torrent Power": {
        "file": "torrent_purchases.csv",
        "headline": "What Torrent Power bought",
        "period": "Actual figures, April 2024 to March 2025",
        "area": "Ahmedabad, Gandhinagar and Surat together",
        "sourceName": "GERC tariff order, Case 2585 of 2025",
        "sourceUrl": "https://gercin.org/viewdocument/T3JkZXJzX2ZpbGVzXzU2NjFfMjctMDctMjAyNl81MDA4MjU4",
        "slack": 0.02,  # the order rounds to 0.01
        "check": {
            "wind": (729.96, lambda r: r["fuel"] == "wind"),
            "solar": (624.33, lambda r: r["fuel"] == "solar"),
            "traders and exchange": (6398.93, lambda r: r["kind"] in ("trader", "exchange")),
            "everything": (13661.63, lambda r: True),
        },
    },
    "UGVCL": {
        "file": "ugvcl_purchases.csv",
        "headline": "What Gujarat's state companies plan to use",
        "period": "Approved plan, April 2026 to March 2027",
        "area": "all four state companies together, because GUVNL buys for them as one",
        "sourceName": "GERC tariff order, Case 2584 of 2025, Table 5-23",
        "sourceUrl": "https://gercin.org/viewdocument/T3JkZXJzX2ZpbGVzXzU2NjBfMjctMDctMjAyNl80NDcyODQ5",
        "slack": 3,  # the order rounds each row to a whole unit
        "check": {
            "state plants (GSECL)": (13416, lambda r: r["order_row"].startswith("GSECL")),
            "central plants": (39275, lambda r: r["order_row"].startswith(("NTPC", "NPC", "NHPC", "Nabinagar", "Sardar"))),
            "everything": (135371, lambda r: True),
        },
    },
}


def main():
    plants = {f["properties"]["id"]: f["geometry"]["coordinates"]
              for f in json.loads((DATA / "plants.geojson").read_text(encoding="utf-8"))["features"]}
    out = {}
    for supplier, about in SUPPLIERS.items():
        with open(ROOT / "data-raw" / about["file"], encoding="utf-8", newline="") as f:
            rows = list(csv.DictReader(f))
        print(supplier)
        for r in rows:
            r["mu"] = float(r["million_units"])
            assert r["kind"] in KINDS, f"{r['name']}: unknown kind {r['kind']!r}"
            assert r["fuel"] in FUELS if r["kind"] in ("plant", "group") else r["bucket"], f"{r['name']}: needs a fuel or a bucket"
            assert not r["plant_id"] or r["plant_id"] in plants, f"{r['name']}: no plant {r['plant_id']!r}"
        for label, (published, test) in about["check"].items():
            ours = sum(r["mu"] for r in rows if test(r))
            assert abs(ours - published) <= about["slack"], f"{label}: rows add to {ours:.2f}, the order says {published}"
            print(f"  OK  {label}: {ours:,.2f} (order: {published:,})")

        # One plant can have several rows, one for each set of units. Add them up.
        total = sum(r["mu"] for r in rows)
        items = {}
        for r in rows:
            if r["name"] in items:
                items[r["name"]]["mu"] = round(items[r["name"]]["mu"] + r["mu"], 2)
                continue
            at = plants[r["plant_id"]] if r["plant_id"] else [float(r["lon"]), float(r["lat"])] if r["lat"] else None
            assert (at is None) == (r["position"] == "none"), f"{r['name']}: position and coordinates disagree"
            items[r["name"]] = {
                "name": r["name"], "kind": r["kind"], "fuel": r["fuel"], "mu": r["mu"], "share": 0,
                "at": at, "approx": r["position"] == "area", "plant": r["plant_id"],
                "label": r["map_label"], "note": r["note"], "bucket": r["bucket"],
            }
        items = sorted(items.values(), key=lambda i: -i["mu"])
        for i in items:
            i["share"] = round(i["mu"] / total, 5)
        out[supplier] = {k: about[k] for k in ("headline", "period", "area", "sourceName", "sourceUrl")}
        out[supplier] |= {"total": round(total, 2), "items": items}
        named = sum(i["share"] for i in items if i["kind"] == "plant")
        print(f"  {len(rows)} rows, {len(items)} sources, {named:.1%} from named plants, {sum(i['at'] is not None for i in items)} on the map")

    path = DATA / "supply.json"
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{path.relative_to(ROOT)}: {path.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
