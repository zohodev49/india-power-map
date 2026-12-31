"""Pincodes for all India, and who supplies them.

Run from the project folder:  python scripts/prepare_places.py
Needs only Python 3. No extra packages.

  data-raw/post_offices_india.csv      (India Post, one row per post office)
  data-raw/suppliers.csv               (Ahmedabad and Gandhinagar, made by hand: edit this one)
  data-raw/states/state_companies.csv  (the companies in each state)
  data-raw/states/company_districts.csv  (which company serves each district; * means all the others)
  data-raw/states/company_pincodes.csv   (exceptions inside a district; the first match wins)
  data-raw/states/company_names.csv      (what the short names mean)
      ->  public/data/places.json  (one row per pincode)
      ->  public/data/areas.json   (every post office name, loaded only when you search)
"""
import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data-raw"
DATA = ROOT / "public" / "data"
OFFICE_ORDER = {"HO": 0, "PO": 1, "SO": 1, "BO": 2}

# Names people search for that no post office uses. Add your own.
# The first one becomes the pincode's main name.
EXTRA_AREAS = {
    "380015": ["Satellite", "Vastrapur", "Prahlad Nagar"], "380007": ["Vasna"], "380001": ["Ahmedabad"],
    "400001": ["Mumbai"], "110001": ["New Delhi", "Delhi"], "560001": ["Bengaluru", "Bangalore"], "700001": ["Kolkata"],
    "600001": ["Chennai"], "500001": ["Hyderabad"], "411001": ["Pune"], "302001": ["Jaipur"], "226001": ["Lucknow"],
    "208001": ["Kanpur"], "440001": ["Nagpur"], "452001": ["Indore"], "462001": ["Bhopal"], "800001": ["Patna"],
    "390001": ["Vadodara"], "395003": ["Surat"], "360001": ["Rajkot"], "682001": ["Kochi"], "695001": ["Thiruvananthapuram"],
    "641001": ["Coimbatore"], "530001": ["Visakhapatnam"], "520001": ["Vijayawada"], "751001": ["Bhubaneswar"],
    "781001": ["Guwahati"], "834001": ["Ranchi"], "492001": ["Raipur"], "248001": ["Dehradun"], "171001": ["Shimla"],
    "160017": ["Chandigarh"], "190001": ["Srinagar"], "180001": ["Jammu"], "194101": ["Leh"], "403001": ["Panaji"],
    "122001": ["Gurugram", "Gurgaon"], "201301": ["Noida"], "221001": ["Varanasi"], "282001": ["Agra"], "143001": ["Amritsar"],
    "570001": ["Mysuru", "Mysore"], "575001": ["Mangaluru", "Mangalore"], "605001": ["Puducherry"], "737101": ["Gangtok"],
}

# Filed under the wrong district in the post office data. Found by comparing each pincode with its neighbours.
DISTRICT_FIX = {"224172": "Ayodhya", "243638": "Budaun", "246761": "Bijnor", "521212": "Ntr"}
SPELLING = {"Ahmadabad": "Ahmedabad"}


def rows(name):
    with open(RAW / name, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def clean(office):
    """'Vadaj SO' -> 'Vadaj'. SO, BO and HO are kinds of post office."""
    office = re.sub(r"\s+(S\.?O|B\.?O|H\.?O|P\.?O)\.?(\s*\(?[A-Z][A-Za-z ]+\)?)?$", "", office.strip())
    office = re.sub(r"\b([A-Z]) (?=[A-Z]\b)", r"\1", office)  # "O N G C" -> "ONGC"
    return office.title() if office.isupper() and len(office) > 5 else office


def state_name(raw):
    words = raw.title().removeprefix("The ").split()
    return " ".join(w.lower() if w == "And" else w for w in words)


def pin_ranges(text):
    """'208001-208003 209101' -> the ranges to test a pincode against."""
    for part in text.split():
        first, _, last = part.partition("-")
        yield int(first), int(last or first)


def company_by_district(districts):
    """One company per district. Stops if a district is missing, listed twice or misspelt."""
    table, rest = {}, {}
    for r in rows("states/company_districts.csv"):
        if r["districts"] == "*":
            rest[r["state"]] = r["company"]
            continue
        for d in r["districts"].split("|"):
            key = (d.lower(), r["state"])
            assert key not in table, f"Listed twice: {key}"
            table[key] = r["company"]
    real = {(d.lower(), s) for d, s in districts}
    assert table.keys() <= real, f"Not a district in the pincode list: {sorted(table.keys() - real)}"
    split = {s for _, s in table} | rest.keys()
    out = {}
    for d, s in districts:
        out[d, s] = table.get((d.lower(), s)) or rest.get(s, "")
        assert out[d, s] or s not in split, f"No company for {d}, {s}"
    return out


def main():
    offices = defaultdict(list)
    for r in rows("post_offices_india.csv"):
        offices[r["pincode"]].append(r)
    by_hand = {r["pincode"]: r for r in rows("suppliers.csv")}
    missing = by_hand.keys() - offices.keys()
    assert not missing, f"In suppliers.csv but not a real pincode: {sorted(missing)}"

    exceptions = [{**r, "ranges": list(pin_ranges(r["pincodes"]))} for r in rows("states/company_pincodes.csv")]
    districts, out, areas, special = {}, [], {}, {}
    skipped = Counter()
    for pin, group in sorted(offices.items()):
        good = [o for o in group if o["latitude"]]
        states = Counter(o["state"] for o in group if o["state"])
        if not good or not states or not re.fullmatch(r"[1-8]\d{5}", pin):
            skipped["no position" if not good else "no state, or an army pincode"] += 1
            continue
        state = state_name(states.most_common(1)[0][0])
        district = Counter(o["district"] for o in group if o["state"]).most_common(1)[0][0].title()
        district = DISTRICT_FIX.get(pin) or SPELLING.get(district, district)
        # The middle office, not the average: one wrong position can't drag it away.
        lat, lon = median(float(o["latitude"]) for o in good), median(float(o["longitude"]) for o in good)
        if not (6 < lat < 37.5 and 68 < lon < 97.6):
            skipped["outside India"] += 1
            continue
        group.sort(key=lambda o: OFFICE_ORDER.get(o["officetype"], 3))
        names = list(dict.fromkeys(EXTRA_AREAS.get(pin, []) + [clean(o["officename"]) for o in group]))
        d = districts.setdefault((district, state), len(districts))
        out.append([int(pin), names[0], d, round(lat, 3), round(lon, 3)])
        if len(names) > 1:
            areas[pin] = names[1:]

        if pin in by_hand:
            s = by_hand[pin]
            special[pin] = [s["supplier"], s["could_also_be"], s["reason"]]
        elif pin.startswith("395"):
            special[pin] = ["Torrent Power", "DGVCL", "Torrent Power supplies Surat city. DGVCL supplies the areas around it."]
        else:
            for r in exceptions:
                if r["state"] == state and any(a <= int(pin) <= b for a, b in r["ranges"]):
                    special[pin] = [r["supplier"], r["could_also_be"], r["reason"]]
                    r["used"] = True
                    break

    companies = {r["state"]: r["companies"].split("|") for r in rows("states/state_companies.csv")}
    unknown = {s for _, s in districts} - companies.keys()
    assert not unknown, f"No companies listed for {unknown}"
    unused = [r["pincodes"] for r in exceptions if not r.get("used")]
    assert not unused, f"In company_pincodes.csv but matched nothing: {unused}"
    serves = company_by_district(districts)
    unsure = sorted({s for (d, s), c in serves.items() if not c and len(companies[s]) > 1} - {"Delhi"})
    assert not unsure, f"Several companies but no district list: {unsure}"
    about = {r["company"]: r["about"] for r in rows("states/company_names.csv")}
    (DATA / "places.json").write_text(json.dumps({
        "districts": [[*k, serves[k]] for k in districts], "rows": out, "special": special, "companies": companies, "about": about,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DATA / "areas.json").write_text(json.dumps(areas, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(out):,} pincodes in {len({s for _, s in districts})} states and territories, {len(districts)} districts. Skipped: {dict(skipped)}")
    for name in ("places.json", "areas.json"):
        print(f"  {name}: {(DATA / name).stat().st_size // 1024:,} KB")


if __name__ == "__main__":
    main()
