"""Turn the raw open data into the small files the map loads.

Run from the project folder:  python scripts/prepare_data.py
Needs only Python 3. No extra packages.

  data-raw/plants_master.csv  ->  public/data/plants.geojson
  data-raw/basemap.json       ->  public/data/india.geojson   (land, filled)
                              ->  public/data/states.geojson  (borders, lines)
"""
import csv
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data-raw"
OUT = ROOT / "public" / "data"

# The source has 12 plant types. Twelve colours are impossible to tell apart
# on a map, so they are grouped into seven. The original type is kept as "kind".
FUEL_GROUP = {
    "coal": "coal", "lignite": "coal",
    "gas": "gas", "diesel": "gas",
    "nuclear": "nuclear",
    "hydro": "hydro", "pumped_storage": "hydro",
    "solar": "solar",
    "wind": "wind",
    "biomass": "other", "waste": "other", "battery": "other",
}

# The source spells this state two ways.
STATE_FIX = {"Chhatisgarh": "Chhattisgarh"}

# Records that look like part of a bigger record. They stay on the map but are
# left out of totals, so the same megawatts are not counted twice.
# This one is OUR judgement: the source does not link the two records.
LIKELY_OVERLAP = {"Muppandal Wind Farm": "Muppandal wind belt"}


# Figures we know are wrong in the source. The number is left as published,
# and the plant's panel says what is wrong.
# Positions that are clearly wrong in the source, by 80 to 780 km. These come from
# OpenStreetMap, matched by name and by capacity. Order: latitude, longitude.
POSITION_FIX = {
    "korba-stps": (22.387, 82.683),
    "korba-west-tps": (22.414, 82.683),
    "adani-power-limited-mundra-tpp-i-ii": (22.8194, 69.5513),
    "adani-power-limited-mundra-tpp-iii": (22.8194, 69.5513),
    "nigri-tpp": (24.1509, 81.9114),
    "adani-power-limited-tiroda-tpp": (21.4101, 79.9754),
    "hasdeobango-hps": (22.604, 82.597),
}

KNOWN_ISSUE = {
    "Adani Power Limited Raipur TPP": "The source puts this in Raigarh, next to another Adani plant. The real site is elsewhere in Chhattisgarh.",
}


def newer_capacities():
    """The daily generation report has newer sizes: Kakrapar is 1,840 MW there, not 440."""
    sizes = defaultdict(float)
    with open(RAW / "states" / "station_year.csv", encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            sizes[r["plant_id"]] += float(r["capacity_mw"])
    return sizes


def read_plants():
    features = []
    newer = newer_capacities()
    with open(RAW / "plants_master.csv", encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            capacity = newer.get(row["id"]) or float(row["cap"] or 0)
            lat, lon = float(row["lat"]), float(row["lon"])
            lat, lon = POSITION_FIX.get(row["id"], (lat, lon))
            assert 6 < lat < 37.5 and 68 < lon < 97.5, f"Outside India: {row['name']}"

            overlap = "Listed by the source" if row["part_of"] else LIKELY_OVERLAP.get(row["name"], "")
            features.append({
                "type": "Feature",
                # GeoJSON order is longitude first, then latitude.
                "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
                "properties": {
                    "id": row["id"],
                    "name": row["name"],
                    "fuel": FUEL_GROUP[row["type"]],   # KeyError here = a new type to handle
                    "kind": row["type"],
                    "state": STATE_FIX.get(row["state"], row["state"]),
                    # 0 in the source means "not listed", which is not the same as 0 MW.
                    "mw": capacity,
                    "hasMw": capacity > 0,
                    "estimated": bool(row["cap_est"]),
                    "status": row["status"],
                    "sector": row["sector"],
                    "position": "osm" if row["id"] in POSITION_FIX else row["q"],
                    "area": bool(row["cluster"]),       # a wind belt, not one plant
                    "overlap": overlap,
                    "issue": KNOWN_ISSUE.get(row["name"], ""),
                    "osm": row["osm"],
                },
            })
    return features


def write(name, features):
    path = OUT / name
    path.write_text(json.dumps({"type": "FeatureCollection", "features": features},
                               ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{path.relative_to(ROOT)}: {len(features):,} features, {path.stat().st_size // 1024} KB")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    plants = read_plants()
    write("plants.geojson", plants)
    base = json.loads((RAW / "basemap.json").read_text(encoding="utf-8"))
    write("india.geojson", base["india"]["features"])
    write("states.geojson", base["states"]["features"])

    totals = defaultdict(lambda: [0, 0.0, 0.0])
    for plant in plants:
        p = plant["properties"]
        if p["status"] == "operating" and p["hasMw"] and not p["overlap"]:
            t = totals[p["fuel"]]
            t[0] += 1
            t[1] += p["mw"]
            t[2] += p["mw"] if p["estimated"] else 0
    print("\nOperating plants with a capacity, overlaps left out:")
    for fuel, (count, mw, est) in sorted(totals.items(), key=lambda kv: -kv[1][1]):
        print(f"  {fuel:8} {count:5,} plants {mw / 1000:7.1f} GW  ({est / 1000:.1f} GW estimated)")


if __name__ == "__main__":
    main()
