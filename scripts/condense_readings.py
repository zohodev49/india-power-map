"""Stage 5, part 1: shrink over a million readings into two small tables.

You only need this to refresh the data. The results are already in data-raw/day.
Download the "power-map-india" repository first, then run:

  python scripts/condense_readings.py path/to/power-map-india

  data/generation/merit_rt.csv.gz  ->  data-raw/day/national_by_hour.csv
  data/tn_grid/vp_blocks.csv.gz    ->  data-raw/day/gujarat_demand.csv  (every reading, for the lessons)
                                   ->  data-raw/day/state_demand_by_hour.csv  (every state, cleaned)
"""
import csv
import gzip
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from statistics import mean, median

OUT = Path(__file__).resolve().parent.parent / "data-raw" / "day"
FIRST, LAST = "2026-01-01", "2026-12-30"  # nearly a whole year, so every season counts once
INDIA = timedelta(hours=5, minutes=30)    # the readings are stamped in UTC


def rows(path):
    with gzip.open(path, "rt", encoding="utf-8", newline="") as f:
        yield from csv.DictReader(f)


def main(source):
    OUT.mkdir(parents=True, exist_ok=True)

    # Average each hour of each day first, then average the days. Otherwise a day
    # that happened to be read more often would count for more.
    days = defaultdict(list)
    for r in rows(source / "data/generation/merit_rt.csv.gz"):
        when = datetime.fromisoformat(r["ts"]) + INDIA
        if r["mw"] and FIRST <= when.date().isoformat() <= LAST:
            mw = float(r["mw"])
            if mw < 0:
                if r["series"] != "solar":
                    continue  # a negative reading is a fault...
                mw = 0.0      # ...except solar at night, which sits just around zero
            days[r["series"], when.hour, when.date()].append(mw)
    hours = defaultdict(list)
    for (series, hour, _), values in days.items():
        hours[series, hour].append(mean(values))
    with open(OUT / "national_by_hour.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["series", "hour", "average_mw", "days"])
        for (series, hour), values in sorted(hours.items()):
            w.writerow([series, hour, round(mean(values)), len(values)])

    everywhere = defaultdict(dict)
    for r in rows(source / "data/tn_grid/vp_blocks.csv.gz"):
        if r["demand_mw"] and not r["state"].startswith("__"):
            everywhere[r["state"]][r["block"][:10], r["block"][11:16]] = float(r["demand_mw"])
    seen = {k: round(mw) for k, mw in everywhere["Gujarat"].items()}
    with open(OUT / "state_demand_by_hour.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["state", "hour", "median_mw", "readings"])
        for state, readings in sorted(everywhere.items()):
            # Drop zeros, and a value that a stuck feed repeats four times or more in one day.
            repeats = Counter((day, mw) for (day, _), mw in readings.items())
            by_hour = defaultdict(list)
            for (day, time), mw in readings.items():
                if mw > 0 and repeats[day, mw] < 4:
                    by_hour[int(time[:2])].append(mw)
            for hour in range(24):
                if by_hour[hour]:
                    w.writerow([state, hour, round(median(by_hour[hour]), 1), len(by_hour[hour])])
    with open(OUT / "gujarat_demand.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["date", "time", "demand_mw"])
        w.writerows([d, t, mw] for (d, t), mw in sorted(seen.items()))
    print(f"{len(hours)} national hours, {len(seen)} Gujarat readings")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
