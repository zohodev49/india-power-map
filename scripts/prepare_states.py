"""All India: estimate where each state's electricity comes from.

Run from the project folder, after prepare_supply.py:  python scripts/prepare_states.py
Needs only Python 3. No extra packages.

  data-raw/states/station_year.csv  (what each power station made, April 2025 to March 2026)
  data-raw/states/state_year.csv    (what each state used, and its solar and wind, same year)
                                    ->  adds every state to public/data/supply.json

India has no single list of which plant supplies which state. This is a MODEL:
  1. A state uses its own plants first: state-owned, private, and its own solar and wind.
  2. If they make more than it uses, the rest goes to its region's shared pool.
     Central plants, and solar and wind sold between states, go straight to that pool.
  3. States that still need power draw on their region's pool, in proportion to need.
  4. What is left in all five pools forms a national pool. Remaining need draws on that.
"""
import csv
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data-raw" / "states"
DATA = ROOT / "public" / "data"
PERIOD = "April 2025 to March 2026"

# Plants use some of their own output. Roughly how much leaves the gate:
LEAVES = {"coal": 0.93, "gas": 0.97, "nuclear": 0.90, "hydro": 0.99, "import": 1.0}
# Private plants built from the start to serve several states.
MANY_STATES = {"SASAN UMTPP", "MUNDRA UMTPP"}
# Grid-India counts these together, or not at all.
MERGE = {"Ladakh": "Jammu and Kashmir"}
DVC_SPLIT = {"Jharkhand": 0.5, "West Bengal": 0.5}  # the Damodar Valley Corporation serves parts of both
ISLANDS = {"Andaman and Nicobar Islands", "Lakshadweep"}
SMALL = 0.004  # sources under 0.4% are added together

# Stations whose name does not match our plant list. Latitude, longitude.
PLACE = {
    "AKALTARA TPS": (21.9679, 82.4228),
    "NORTH CHENNAI TPS": (13.2653, 80.3273),
    "THAMMINAPATNAM TPS": (14.2218, 80.0870),
    "GH TPS (LEH.MOH.)": (30.266, 75.164),
    "LOWER SUBANSIRI HEP": (27.553, 94.259),
    "GANDHI NAGAR TPS": (23.2512, 72.6758),
}
FUEL_NAME = {"solar": "Solar", "wind": "Wind", "other": "Biomass and small hydro", "coal": "Coal", "gas": "Gas and diesel",
             "hydro": "Hydro", "nuclear": "Nuclear"}


def rows(name):
    with open(RAW / name, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def model(stations, states):
    """Returns {state: {source key: million units}}. A key is (kind, name, state it is in, fuel)."""
    used = {s["state"]: float(s["used_million_units"] or 0) for s in states if s["state"] not in MERGE}
    for state, part in DVC_SPLIT.items():
        used[state] += used["DVC"] * part
    del used["DVC"]
    region = {s["state"]: s["region"] for s in states if s["region"]}

    own = defaultdict(dict)
    pool = defaultdict(lambda: defaultdict(float))
    for s in stations:
        state = MERGE.get(s["state"], s["state"])
        key = ("plant", s["station"], state, s["fuel"])
        mu = float(s["million_units"]) * LEAVES[s["fuel"]]
        shared = s["sector"] == "central" or s["station"] in MANY_STATES
        if s["fuel"] == "import":
            pool["Eastern"]["import", "Hydro from Bhutan", "Bhutan", "hydro"] += mu
        elif shared and state not in ISLANDS:
            pool[s["region"]][key] += mu
        else:
            own[state][key] = own[state].get(key, 0) + mu
    for s in states:
        state = MERGE.get(s["state"], s["state"])
        for column, fuel in (("own_solar", "solar"), ("own_wind", "wind"), ("own_other_res", "other")):
            if float(s[column]):
                own[state]["group", f"{FUEL_NAME[fuel]} in {state}", state, fuel] = float(s[column])
        for column, fuel in (("shared_solar", "solar"), ("shared_wind", "wind")):
            if float(s[column]):
                pool[region[state]]["group", f"{FUEL_NAME[fuel]} parks in {state}", state, fuel] += float(s[column])

    result, need = {}, {}
    for state in sorted(set(used) | ISLANDS):
        total = sum(own[state].values())
        use = used.get(state) or total  # the islands have no meter reading here: they use what they make
        keep = min(1, use / total) if total else 0
        result[state] = {k: v * keep for k, v in own[state].items()}
        need[state] = use - total * keep
        if keep < 1:
            for k, v in own[state].items():
                pool[region[state]][k] += v * (1 - keep)

    def draw(pool, members):
        want, have = sum(need[m] for m in members), sum(pool.values())
        if not want or not have:
            return
        part = min(1, have / want)
        for m in members:
            for k, v in pool.items():
                result[m][k] = result[m].get(k, 0) + v * part * need[m] / have if have else 0
            need[m] -= need[m] * part
        for k in pool:
            pool[k] *= 1 - want * part / have

    for r in list(pool):
        draw(pool[r], [s for s in need if region.get(s) == r])
    national = defaultdict(float)
    for r in pool.values():
        for k, v in r.items():
            national[k] += v
    draw(national, list(need))
    return result, need, sum(national.values())


def main():
    stations, states = rows("station_year.csv"), rows("state_year.csv")
    result, need, spare = model(stations, states)
    features = json.loads((DATA / "plants.geojson").read_text(encoding="utf-8"))["features"]
    plants = {f["properties"]["id"]: f for f in features}
    about = {(s["station"], MERGE.get(s["state"], s["state"])): s for s in stations}

    supply = json.loads((DATA / "supply.json").read_text(encoding="utf-8"))
    for state, sources in result.items():
        total = sum(sources.values()) + need[state]
        items, small = [], defaultdict(float)
        for (kind, name, home, fuel), mu in sources.items():
            if mu / total < SMALL:
                small[fuel] += mu
                continue
            station = about.get((name, home), {})
            plant = plants.get(station.get("plant_id"))
            at = plant["geometry"]["coordinates"] if plant else list(PLACE[name][::-1]) if name in PLACE else None
            label = plant["properties"]["name"] if plant else name.title() if kind == "plant" else name
            items.append({
                "name": label, "kind": "plant" if kind == "plant" else "group", "fuel": fuel, "mu": round(mu, 1), "share": 0,
                "at": at, "approx": False, "plant": station.get("plant_id", ""), "label": short(label) if at else "",
                "note": "" if home == state else f"In {home}." if home != "Bhutan" else "", "bucket": "",
            })
        for fuel, mu in small.items():
            if mu / total < 0.0005:
                continue
            items.append({"name": f"Many smaller sources: {FUEL_NAME[fuel].lower()}", "kind": "group", "fuel": fuel, "mu": round(mu, 1), "share": 0,
                          "at": None, "approx": False, "plant": "", "label": "", "note": "", "bucket": ""})
        if need[state] / total > 0.001:
            items.append({"name": "Not traced", "kind": "other", "fuel": "", "mu": round(need[state], 1), "share": 0,
                          "at": None, "approx": False, "plant": "", "label": "", "note": "", "bucket": "Not itemised"})
        items.sort(key=lambda i: -i["mu"])
        for i in items:
            i["share"] = round(i["mu"] / total, 5)
        assert abs(sum(i["share"] for i in items) - 1) < 0.002, state
        supply[state] = {
            "headline": f"Power used in {state}" + (" and Ladakh" if state == "Jammu and Kashmir" else ""), "period": f"Our estimate, {PERIOD}", "area": f"all of {state}",
            "sourceName": "CEA daily generation reports", "sourceUrl": "https://npp.gov.in/dgrReports",
            "estimate": True, "total": round(total, 1), "items": items,
        }
    path = DATA / "supply.json"
    path.write_text(json.dumps(supply, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(result)} states. Unmet: {sum(need.values()):,.0f} million units. Left over: {spare:,.0f} of {sum(float(s['used_million_units'] or 0) for s in states):,.0f}")
    print(f"{path.relative_to(ROOT)}: {path.stat().st_size // 1024} KB")


def short(name):
    """'Vindhyachal STPS' -> 'Vindhyachal', for the map."""
    drop = {"tps", "stps", "tpp", "stpp", "umtpp", "hps", "ccpp", "hep", "limited", "adani", "power", "tpp-iii", "nuclear", "project", "thermal", "station"}
    words = [w for w in name.split("(")[0].split() if w.lower().strip(")") not in drop]
    return " ".join(words[:2]) or name


if __name__ == "__main__":
    main()
