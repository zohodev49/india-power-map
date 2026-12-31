// Finds the likely path from a place to each plant, along real transmission lines.
// No map or page code here.
import type { Fuel } from './plants';
import type { SupplyItem } from './supply';

type Point = [number, number]; // longitude, latitude
type Kind = number | 'substation' | 'gap'; // a number is the line's voltage in kV

export interface Network {
  nodes: Point[];
  edges: [from: number, to: number, km: number, cost: number, kind: Kind, shape: number[]][]; // shape: longitude, latitude... in thousandths of a degree; empty means straight
}

export interface Stretch {
  line: Point[];
  share: number; // of the supplier's power, added up over every plant that uses this stretch
  fuel: Fuel; // the fuel with the biggest share here
  dashed: boolean; // a hole in the map data, or an approximate place
}

/** One plant's whole way to the place, for the moving sparks. It always runs plant first, place last. */
export interface Path {
  plant: string;
  fuel: Fuel;
  share: number;
  line: Point[];
}

export interface Trace {
  stretches: Stretch[];
  paths: Path[];
  km: Map<string, number>; // item name -> kilometres along the lines
  gapKm: Map<string, number>; // how much of that is guessed
}

const FAR = 200; // km: beyond this, don't pretend there is a connection

export function km(a: Point, b: Point): number {
  const squeeze = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((a[1] - b[1]) * 110.6, (a[0] - b[0]) * 111.3 * squeeze);
}

/** A queue that always hands back the cheapest entry first (a binary heap). */
class Cheapest {
  private heap: [cost: number, node: number][] = [];
  get size() {
    return this.heap.length;
  }
  push(cost: number, node: number) {
    const h = this.heap;
    let i = h.push([cost, node]) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (h[up][0] <= h[i][0]) break;
      [h[up], h[i]] = [h[i], h[up]];
      i = up;
    }
  }
  pop(): [number, number] {
    const h = this.heap;
    const top = h[0];
    const last = h.pop()!;
    if (h.length) {
      h[0] = last;
      for (let i = 0; ; ) {
        let small = i;
        for (const child of [2 * i + 1, 2 * i + 2]) if (child < h.length && h[child][0] < h[small][0]) small = child;
        if (small === i) break;
        [h[small], h[i]] = [h[i], h[small]];
        i = small;
      }
    }
    return top;
  }
}

export class Router {
  private links: { to: number; edge: number }[][];
  private nearestSeen = new Map<string, number>();
  private spreadSeen?: { start: number; cameBy: number[] };

  constructor(private net: Network) {
    this.links = net.nodes.map(() => []);
    net.edges.forEach(([a, b], edge) => {
      this.links[a].push({ to: b, edge });
      this.links[b].push({ to: a, edge });
    });
  }

  private nearest(at: Point): number {
    const key = at.join();
    const seen = this.nearestSeen.get(key);
    if (seen !== undefined) return seen;
    let best = 0;
    let bestKm = Infinity;
    this.net.nodes.forEach((n, i) => {
      const d = km(at, n);
      if (d < bestKm) [best, bestKm] = [i, d];
    });
    this.nearestSeen.set(key, best);
    return best;
  }

  /** Dijkstra: spread out from one node, always from the cheapest point reached so far. */
  private spread(start: number) {
    if (this.spreadSeen?.start === start) return this.spreadSeen.cameBy; // same place, another hour
    const cost = this.net.nodes.map(() => Infinity);
    const cameBy = this.net.nodes.map(() => -1);
    const queue = new Cheapest();
    cost[start] = 0;
    queue.push(0, start);
    while (queue.size) {
      const [soFar, node] = queue.pop();
      if (soFar > cost[node]) continue; // we found a cheaper way since
      for (const { to, edge } of this.links[node]) {
        const next = soFar + this.net.edges[edge][3];
        if (next < cost[to]) {
          cost[to] = next;
          cameBy[to] = edge;
          queue.push(next, to);
        }
      }
    }
    this.spreadSeen = { start, cameBy };
    return cameBy;
  }

  private shape(edge: number): Point[] {
    const [from, to, , , , flat] = this.net.edges[edge];
    if (!flat.length) return [this.net.nodes[from], this.net.nodes[to]];
    const line: Point[] = [];
    for (let i = 0; i < flat.length; i += 2) line.push([flat[i] / 1000, flat[i + 1] / 1000]);
    return line;
  }

  /** Every line at or above a voltage, for the quiet web behind the opening page. */
  backbone(minKv: number): Point[][] {
    return this.net.edges.flatMap(([, , length, , kind], i) => (typeof kind === 'number' && kind >= minKv && length > 1 ? [this.shape(i)] : []));
  }

  /** One spread from the place gives the path to every plant. Shared stretches are added together. */
  trace(place: Point, items: SupplyItem[]): Trace {
    const start = this.nearest(place);
    const cameBy = this.spread(start);
    const load = new Map<number, Map<Fuel, number>>();
    const result: Trace = { stretches: [], paths: [], km: new Map(), gapKm: new Map() };
    const nodes = this.net.nodes;
    if (km(place, nodes[start]) > FAR) return result; // the islands have no line to the mainland

    for (const item of items) {
      if (!item.at || !item.fuel) continue;
      let node = this.nearest(item.at);
      const toGrid = km(item.at, nodes[node]);
      if (toGrid > FAR) continue;
      let total = toGrid + km(place, nodes[start]);
      let guessed = item.approx ? toGrid : 0;
      const way: Point[] = [item.at];
      if (toGrid > 0.3) result.stretches.push({ line: [item.at, nodes[node]], share: item.share, fuel: item.fuel, dashed: item.approx || toGrid > 3 });

      while (node !== start && cameBy[node] >= 0) {
        const edge = cameBy[node];
        const [a, b, length, , kind] = this.net.edges[edge];
        const fuels = load.get(edge) ?? new Map<Fuel, number>();
        fuels.set(item.fuel, (fuels.get(item.fuel) ?? 0) + item.share);
        load.set(edge, fuels);
        total += length;
        if (kind === 'gap') guessed += length;
        const shape = this.shape(edge);
        way.push(...(node === a ? shape : shape.reverse()));
        node = node === a ? b : a;
      }
      if (node === start && item.share > 0) result.paths.push({ plant: item.name, fuel: item.fuel, share: item.share, line: [...way, nodes[start], place] });
      result.km.set(item.name, total);
      result.gapKm.set(item.name, guessed);
    }

    for (const [edge, fuels] of load) {
      const kind = this.net.edges[edge][4];
      const line = this.shape(edge);
      const ranked = [...fuels].sort((x, y) => y[1] - x[1]);
      result.stretches.push({ line, share: ranked.reduce((t, [, s]) => t + s, 0), fuel: ranked[0][0], dashed: kind === 'gap' });
    }
    if (km(place, nodes[start]) > 0.3 && load.size) result.stretches.push({ line: [nodes[start], place], share: 0.05, fuel: 'other', dashed: true });
    result.stretches = result.stretches.filter((s) => s.share > 0); // nothing flows from solar at night
    result.stretches.sort((a, b) => a.share - b.share); // big ones drawn last, on top
    return result;
  }
}
