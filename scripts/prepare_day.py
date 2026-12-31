"""Stage 5, part 2: estimate a typical day for each supplier and each state.

Run from the project folder, after prepare_states.py:  python scripts/prepare_day.py
Needs only Python 3. No extra packages.

  data-raw/day/*.csv, public/data/supply.json  ->  public/data/day.json

Nobody publishes this hourly mix, so this is an ESTIMATE:
  1. Demand follows the state's own measured shape.
  2. Solar, wind and hydro follow India's measured shapes. Nuclear and biomass run flat.
  3. Everything that can be turned up or down (coal, gas, the exchange...) fills the rest.
Each source still adds up to its yearly figure.
"""
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data-raw" / "day"
DATA = ROOT / "public" / "data"
FLAT = [1.0] * 24


def rows(name):
    with open(RAW / name, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def shape(values):
    """Scale 24 numbers so that they average 1. Now they say 'how much more or less than usual'."""
    average = sum(values) / 24
    return [v / average for v in values]


def gujarat_shape():
    readings = [(r["date"], int(r["time"][:2]), int(r["demand_mw"])) for r in rows("gujarat_demand.csv")]
    # Two kinds of fault: a zero, and a stuck meter that repeats one number all day.
    same_day = Counter((date, mw) for date, _, mw in readings)
    good = [r for r in readings if r[2] > 0 and same_day[r[0], r[2]] == 1]
    print(f"Gujarat demand: {len(good):,} good readings, {len(readings) - len(good)} faulty ones dropped, "
          f"{min(r[0] for r in good)} to {max(r[0] for r in good)}")
    hours = defaultdict(list)
    for _, hour, mw in good:
        hours[hour].append(mw)
    assert min(len(hours[h]) for h in range(24)) >= 30, "Too few readings in some hour"
    return shape([median(hours[h]) for h in range(24)])


NAMES = {"Jammu Kashmir": "Jammu and Kashmir"}


def state_shapes():
    hours = defaultdict(lambda: [0.0] * 24)
    for r in rows("state_demand_by_hour.csv"):
        if int(r["readings"]) >= 20:
            hours[NAMES.get(r["state"], r["state"])][int(r["hour"])] = float(r["median_mw"])
    return {state: shape(v) for state, v in hours.items() if min(v) > 0}


def main():
    national = defaultdict(lambda: [0.0] * 24)
    for r in rows("national_by_hour.csv"):
        national[r["series"]][int(r["hour"])] = float(r["average_mw"])
    gujarat = gujarat_shape()
    states = state_shapes()
    india = shape(national["demand"])
    solar, wind, hydro = (shape(national[s]) for s in ("solar", "wind", "hydro"))
    known = {
        "solar": solar, "wind": wind, "hydro": hydro, "nuclear": FLAT, "other": FLAT,
        "Mixed renewables": [(s + w) / 2 for s, w in zip(solar, wind)],
    }

    supply = json.loads((DATA / "supply.json").read_text(encoding="utf-8"))
    out = {}
    for supplier, about in supply.items():
        share = defaultdict(float)
        for i in about["items"]:
            share[i["fuel"] or i["bucket"]] += i["share"]
        fixed = [sum(share[k] * known[k][h] for k in share if k in known) for h in range(24)]
        demand = gujarat if supplier in ("Torrent Power", "UGVCL", "Gujarat") else states.get(supplier, india)
        rest = [demand[h] - fixed[h] for h in range(24)]
        note = ""
        if min(rest) < 0.02:
            # More sun and wind than this state uses in that hour. Keep a sliver of other power on.
            note = "In some hours the hydro, sun and wind in these sums make more than is used here. The extra would be sold to other states."
            rest = [max(r, 0.02) for r in rest]
        fill = shape(rest) if sum(rest) else FLAT
        factors = {k: [round(f, 3) for f in known.get(k, fill)] for k in share}
        # Size the fill so that a year still adds up. Each hour's total is then what is supplied in that hour.
        demand = [sum(share[k] * factors[k][h] for k in share) for h in range(24)]

        # Check: each source's 24 hours must average to its yearly share.
        for k in share:
            assert abs(sum(factors[k]) / 24 - 1) < 0.01, f"{supplier}: {k} does not average to 1"
        out[supplier] = {
            "averageGw": round(about["total"] / 8760, 3),  # million units a year to GW
            "demand": [round(d, 3) for d in demand],
            "factors": factors,
            "note": note,
        }
        thermal = shape(national["thermal"])
        if not note and share.get("coal", 0) > 0.1 and min(fill) < 0.75 * min(thermal):
            hour = fill.index(min(fill))
            out[supplier]["note"] = (
                f"Around {hour % 12 or 12} {'am' if hour < 12 else 'pm'} these sums leave coal at {min(fill):.0%} of its usual level. "
                f"Across India it only falls to {min(thermal):.0%}. "
                + ("So some of this solar would really be stored, sold or switched off." if 8 <= hour <= 16
                   else "In practice the state would trade the difference with others."))
        low, high = rest.index(min(rest)), rest.index(max(rest))
        if supplier not in ("Torrent Power", "UGVCL"):
            continue
        print(f"{supplier}: average {out[supplier]['averageGw']:.1f} GW. Flexible power is lowest at {low}:00 "
              f"({fill[low]:.2f} of its average) and highest at {high}:00 ({fill[high]:.2f})")

    print(f"For comparison, India's measured coal: lowest {min(thermal):.2f}, highest {max(thermal):.2f}")
    print(f"{len(out)} days made. {sum(bool(d['note']) for d in out.values())} carry a warning")
    path = DATA / "day.json"
    path.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"{path.relative_to(ROOT)}: {path.stat().st_size // 1024 + 1} KB")


if __name__ == "__main__":
    main()
