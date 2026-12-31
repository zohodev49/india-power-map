"""Stage 4: turn loose transmission lines into one network the browser can route over.

Run from the project folder:  python scripts/prepare_network.py
Needs only Python 3. No extra packages. Takes about a minute.

  data-raw/grid/*.geojson   (OpenStreetMap lines and substations)
                            ->  public/data/network.json
"""
import json
import math
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GRID = ROOT / "data-raw" / "grid"
DATA = ROOT / "public" / "data"

# Big lines carry bulk power, so a kilometre on them "costs" less. These weights are our choice.
# 110 and 132 kV lines are left out: they would triple the download and rarely carry power far.
COST = {765: 0.7, 400: 0.8, 220: 1.2}
SUBSTATION_KM = 1.0    # a line ending this close to a substation is taken to enter it
SUBSTATION_COST = 3.0  # changing lines costs a little, so routes don't zigzag
GAP_KM = 15.0          # the longest hole in the map we are willing to bridge
GAP_COST = 5.0         # and a bridge is expensive, so it is a last resort


def km(a, b):
    """Good enough over short distances: treat the Earth as flat, but squeeze longitude."""
    return math.hypot((a[1] - b[1]) * 110.6, (a[0] - b[0]) * 111.3 * math.cos(math.radians((a[1] + b[1]) / 2)))


class Near:
    """Finds points near a point, by sorting them into squares first."""
    def __init__(self, points, size=0.15):
        self.size, self.squares = size, defaultdict(list)
        for p in points:
            self.squares[self.key(p)].append(p)

    def key(self, p):
        return int(p[0] // self.size), int(p[1] // self.size)

    def within(self, p, limit):
        x, y = self.key(p)
        r = int(limit / 100 / self.size) + 1
        for i in range(x - r, x + r + 1):
            for j in range(y - r, y + r + 1):
                for q in self.squares.get((i, j), ()):
                    d = km(p, q)
                    if d <= limit:
                        yield d, q


class Groups:
    """Union-find: which points are already joined up?"""
    def __init__(self):
        self.parent = {}

    def find(self, p):
        root = p
        while self.parent.setdefault(root, root) != root:
            root = self.parent[root]
        while self.parent[p] != root:
            self.parent[p], p = root, self.parent[p]
        return root

    def join(self, a, b):
        a, b = self.find(a), self.find(b)
        self.parent[a] = b
        return a != b


def simplify(line, limit=0.008):
    """Douglas-Peucker: drop points that barely change the shape."""
    if len(line) < 3:
        return line
    (x1, y1), (x2, y2) = line[0], line[-1]
    length = math.hypot(x2 - x1, y2 - y1) or 1e-9
    far, at = max((abs((x2 - x1) * (y1 - y) - (x1 - x) * (y2 - y1)) / length if length > 1e-9
                   else math.hypot(x - x1, y - y1), i) for i, (x, y) in enumerate(line[1:-1], 1))
    if far <= limit:
        return [line[0], line[-1]]
    return simplify(line[:at + 1], limit)[:-1] + simplify(line[at:], limit)


def main():
    # 1. Read the lines. Two lines touch if they share a point.
    ways = []
    for volts in COST:
        for f in json.loads((GRID / f"grid_lines_{volts}.geojson").read_text(encoding="utf-8"))["features"]:
            g = f["geometry"]
            for part in [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]:
                line = [tuple(round(c, 5) for c in p[:2]) for p in part]
                if len(line) > 1:
                    ways.append((volts, line))
    uses = defaultdict(int)
    for _, line in ways:
        for p in set(line):
            uses[p] += 1
        uses[line[0]] += 1  # an end is always a junction
        uses[line[-1]] += 1

    # 2. Cut the lines at every junction. What is left is a graph.
    edges = []  # (from, to, km, cost, kind, shape)
    for volts, line in ways:
        start = 0
        for i in range(1, len(line)):
            if uses[line[i]] > 1 or i == len(line) - 1:
                piece = line[start:i + 1]
                d = sum(km(a, b) for a, b in zip(piece, piece[1:]))
                if piece[0] != piece[-1]:
                    edges.append((piece[0], piece[-1], d, d * COST[volts], volts, piece))
                start = i
    print(f"{len(ways):,} lines cut into {len(edges):,} pieces")

    groups = Groups()
    degree = defaultdict(int)
    for a, b, *_ in edges:
        groups.join(a, b)
        degree[a] += 1
        degree[b] += 1
    ends = {p for _, line in ways for p in (line[0], line[-1])}
    print(f"Joined only by shared points: {len({groups.find(p) for p in degree}):,} separate networks")

    # 3. Lines stop at a substation's fence, not at each other. Join them through its centre.
    stations = Near([tuple(round(c, 5) for c in f["geometry"]["coordinates"][:2]) for f in
                     json.loads((GRID / "grid_substations.geojson").read_text(encoding="utf-8"))["features"]
                     if f["geometry"]["type"] == "Point"])
    for p in ends:
        hit = min(stations.within(p, SUBSTATION_KM), default=None)
        if hit and hit[1] != p:
            edges.append((p, hit[1], hit[0], hit[0] + SUBSTATION_COST / 2, "substation", [p, hit[1]]))
            groups.join(p, hit[1])
            degree[p] += 1
            degree[hit[1]] += 1
    print(f"Joined through substations too: {len({groups.find(p) for p in degree}):,}")

    # 4. The map has holes. Bridge from loose ends, shortest bridge first, only where it joins something new.
    loose = [p for p in degree if degree[p] == 1]
    points = Near(degree)
    bridges = sorted((d, p, q) for p in loose for d, q in points.within(p, GAP_KM) if groups.find(p) != groups.find(q))
    count = 0
    for d, p, q in bridges:
        if groups.join(p, q):
            edges.append((p, q, d, d * GAP_COST + 5, "gap", [p, q]))
            count += 1
    sizes = defaultdict(int)
    for p in degree:
        sizes[groups.find(p)] += 1
    main_group = max(sizes, key=sizes.get)
    print(f"{count:,} gaps bridged. The biggest network now holds {sizes[main_group] / len(degree):.0%} of all points")
    # Loose ends that nearly touch the same network also get a short bridge, or routes make silly detours.
    for p in loose:
        for d, q in sorted(points.within(p, 2.0))[1:2]:
            edges.append((p, q, d, d * GAP_COST + 5, "gap", [p, q]))

    edges = [e for e in edges if groups.find(e[0]) == main_group]
    # 5. Where a point only joins two pieces of the same line, merge them. Fewer pieces, faster routes.
    touching = defaultdict(set)
    for i, (a, b, *_) in enumerate(edges):
        touching[a].add(i)
        touching[b].add(i)
    for p in list(touching):
        if len(touching[p]) != 2:
            continue
        i, j = touching[p]
        e, f = edges[i], edges[j]
        if e[4] != f[4] or e[4] in ("gap", "substation"):
            continue
        start = e[1] if e[0] == p else e[0]
        end = f[1] if f[0] == p else f[0]
        if start == end:
            continue
        first = e[5] if e[5][-1] == p else e[5][::-1]
        second = f[5] if f[5][0] == p else f[5][::-1]
        edges[i] = (start, end, e[2] + f[2], e[3] + f[3], e[4], first + second[1:])
        edges[j] = None
        touching[end].discard(j)
        touching[end].add(i)
        del touching[p]
    edges = [e for e in edges if e]

    ids = {}
    out = []
    for a, b, d, cost, kind, shape in edges:
        # A straight link needs no shape: its two ends are enough.
        flat = [] if kind in ("gap", "substation") else [round(c * 1000) for p in simplify(shape) for c in p]
        out.append([ids.setdefault(a, len(ids)), ids.setdefault(b, len(ids)), round(d, 1), round(cost, 1), kind, flat])
    path = DATA / "network.json"
    path.write_text(json.dumps({"nodes": [[round(c, 3) for c in p] for p in ids], "edges": out}, separators=(",", ":")), encoding="utf-8")
    print(f"{path.relative_to(ROOT)}: {len(ids):,} points, {len(out):,} pieces, {path.stat().st_size // 1024:,} KB")


if __name__ == "__main__":
    main()
