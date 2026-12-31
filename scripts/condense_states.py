"""One year for every power station and state, April 2025 to March 2026.

You only need this to refresh the data. The results are already in data-raw/states.
Download the "power-map-india" repository first, then run:

  python scripts/condense_states.py path/to/power-map-india

  data/generation/dgr_stations.csv.gz      CEA's daily report for each station
  data/generation/res_stations_daily.csv   CEA's list of solar and wind plants on the national grid (one day)
  data/generation/merit_state_daily.csv    all solar and wind in each state (the same day)
  data-raw/states/official_2025_26.csv     typed from two government reports (see README)
  data-raw/states/station_plants.csv       our matching of station names to plants on the map
      ->  data-raw/states/station_year.csv
      ->  data-raw/states/state_year.csv
"""
import csv
import gzip
import re
import sys
from collections import defaultdict
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data-raw" / "states"
YEAR_END = "2026-03-31"
SECTOR = {"CENTRAL SECTOR": "central", "STATE SECTOR": "state", "PVT SECTOR": "pvt"}


def rows(path):
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8", newline="") as f:
        yield from csv.DictReader(f)


def number(text):
    return float(text) if text else 0.0


def save(name, header, lines):
    with open(OUT / name, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(header)
        w.writerows(lines)
    print(f"{name}: {len(lines)} rows")


def stations(source, region):
    """The report carries a running total since 1 April. Take the last one, then add the days after it."""
    running, daily, facts = {}, defaultdict(dict), {}
    for r in rows(source / "data/generation/dgr_stations.csv.gz"):
        if r["station"].startswith("__") or r["date"] > YEAR_END:
            continue
        name = re.sub(r"\s+", " ", r["station"]).strip()  # the same station is spelt with one space or two
        if r["ytd_actual_mu"]:
            if r["date"] >= running.get(name, ("",))[0]:
                running[name] = (r["date"], number(r["ytd_actual_mu"]))
        daily[name][r["date"]] = number(r["gen_actual_mu"])
        facts[name] = {"sector": SECTOR.get(r["sector"], "unknown"),
                       "mw": max(number(r["cap_mw"]), facts.get(name, {}).get("mw", 0))}
    out = []
    for p in rows(OUT / "station_plants.csv"):
        name = p["station"]
        if name not in facts:
            continue
        last, total = running.get(name, ("", 0.0))
        total += sum(mu for day, mu in daily[name].items() if day > last)
        if total > 0:
            f = facts[name]
            out.append([name, p["state"], "Import" if p["fuel"] == "import" else region.get(p["state"], ""), f["sector"], p["fuel"], f["mw"], round(total, 1), p["plant_id"]])
    return sorted(out, key=lambda r: -r[6])


def shared_part(source):
    """How much of each state's solar and wind feeds the national grid instead of the state's own. Judged from one day."""
    shared, everything = defaultdict(float), {}
    for r in rows(source / "data/generation/res_stations_daily.csv"):
        if r["type"] in ("Solar", "Wind"):
            shared[r["state"], r["type"].lower()] += number(r["gen_today_mu"])
    for r in rows(source / "data/generation/merit_state_daily.csv"):
        if r["metric"] == "energy_mu":
            for fuel in ("solar", "wind"):
                everything[r["state"], fuel] = number(r[fuel])
    return {k: min(0.95, mu / everything[k]) for k, mu in shared.items() if everything.get(k)}


def main(source):
    official = list(rows(OUT / "official_2025_26.csv"))
    region = {r["state"]: r["region"] for r in official} | {"Ladakh": "Northern"}
    save("station_year.csv", "station state region sector fuel capacity_mw million_units plant_id".split(), stations(source, region))
    part = shared_part(source)
    out = []
    for r in official:
        # No region means islands. They have no line to the mainland, so they use what they make.
        line = [r["state"], r["region"], r["energy_supplied"] if r["region"] else ""]
        solar, wind = (number(r[f]) for f in ("solar", "wind"))
        s, w = part.get((r["state"], "solar"), 0), part.get((r["state"], "wind"), 0)
        out.append(line + [round(solar * (1 - s), 1), round(wind * (1 - w), 1), round(number(r["bio"]) + number(r["small_hydro"]), 1), round(solar * s, 1), round(wind * w, 1)])
    out.append(["Ladakh", "", "", 0, 0, 0, 0, 0])  # counted with Jammu and Kashmir
    save("state_year.csv", "state region used_million_units own_solar own_wind own_other_res shared_solar shared_wind".split(), sorted(out))
    print("Shared:", ", ".join(f"{s} {f} {x:.0%}" for (s, f), x in sorted(part.items())))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
