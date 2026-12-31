"""Make data-raw/basemap.json: India's outline, and the lines between its states.

You only need this if the boundaries change. It is the one script here that needs
extra packages:  pip install shapely pyshp

First download https://github.com/datameet/maps, then run from the project folder:
  python scripts/condense_boundaries.py path/to/maps/States/Admin2

The outline follows the Survey of India: all of Jammu and Kashmir, Ladakh
(with Gilgit-Baltistan and Aksai Chin) and Arunachal Pradesh are inside it.
Only lines between two states are kept, so no line of control is drawn.
"""
import json
import sys
from pathlib import Path

import shapefile
import shapely
from shapely.geometry import mapping, shape

OUT = Path(__file__).resolve().parent.parent / "data-raw" / "basemap.json"
TOLERANCE = 0.008  # degrees, about 800 m: smooth on screen, small to download
SPECK = 0.00002  # square degrees, about 0.2 sq km: smaller gaps are drawing slips
ISLAND = 0.01  # square degrees, about 110 sq km


def rounded(geometry):
    """GeoJSON with 3 decimals, about 100 m."""
    return json.loads(json.dumps(mapping(geometry)), parse_float=lambda n: round(float(n), 3))


def without_slivers(polygon):
    return shapely.Polygon(polygon.exterior, [h for h in polygon.interiors if shapely.Polygon(h).area > 0.01])


def main():
    reader = shapefile.Reader(sys.argv[1], encoding="utf-8", encodingErrors="replace")
    names, areas = [], []
    for item in reader.iterShapeRecords():
        names.append(item.record["ST_NM"])
        areas.append(shapely.make_valid(shape(item.shape.__geo_interface__)))

    # Small islands would lose their shape below, so they keep more detail.
    islands = [p.simplify(0.001) for a in areas for p in shapely.get_parts(a) if SPECK < p.area < ISLAND]

    # Simplify all states together, so neighbours keep sharing one line.
    areas = shapely.coverage_simplify(shapely.set_precision(areas, 0.0001), TOLERANCE)
    # Growing then shrinking a little closes hairline gaps between states.
    land = shapely.union_all(shapely.buffer(areas, 0.002, join_style="mitre")).buffer(-0.002, join_style="mitre")
    land = [without_slivers(p) for p in land.simplify(0.002).geoms if p.area > SPECK]
    land = shapely.MultiPolygon(shapely.get_parts(shapely.union_all(land + islands)).tolist())

    lines = []
    for i, name in enumerate(names):
        for j in range(i + 1, len(names)):
            shared = shapely.intersection(areas[i].boundary, areas[j].buffer(0.002))
            parts = [p for p in shapely.get_parts(shared) if p.geom_type == "LineString"]
            if sum(p.length for p in parts) > 0.02:
                line = shapely.line_merge(shapely.MultiLineString(parts))
                lines.append({"type": "Feature", "properties": {"between": [name, names[j]]}, "geometry": rounded(line)})

    outline = {"type": "Feature", "properties": {}, "geometry": rounded(land)}
    OUT.write_text(json.dumps({
        "india": {"type": "FeatureCollection", "features": [outline]},
        "states": {"type": "FeatureCollection", "features": lines},
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(names)} states and union territories, {len(lines)} shared borders, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
