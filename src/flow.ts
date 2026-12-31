// The moving sparks. MapLibre draws the still lines; this draws current on a canvas above them.
import type { Map } from 'maplibre-gl';
import type { Fuel } from './plants';
import type { Path } from './route';
import { fuelHex, onTheme, theme } from './theme';

interface Track {
  plant: string;
  fuel: Fuel;
  color: string;
  xy: Float64Array; // x, y, x, y... on the world map, from 0 to 1
  at: Float64Array; // how far along each point is, on the same scale
  length: number;
  sparks: number[]; // where each spark is, 0 at the plant to 1 at the place
}

const REVEAL = 1700; // milliseconds for the lines to grow
const still = matchMedia('(prefers-reduced-motion: reduce)');

// The sums MapLibre uses to flatten the globe ("Web Mercator").
const worldX = (lon: number) => (lon + 180) / 360;
const worldY = (lat: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);

function track(path: Path, sparks: number): Track {
  const xy = new Float64Array(path.line.length * 2);
  const at = new Float64Array(path.line.length);
  path.line.forEach(([lon, lat], i) => {
    xy[2 * i] = worldX(lon);
    xy[2 * i + 1] = worldY(lat);
    if (i) at[i] = at[i - 1] + Math.hypot(xy[2 * i] - xy[2 * i - 2], xy[2 * i + 1] - xy[2 * i - 1]);
  });
  const offset = Math.random();
  return {
    plant: path.plant, fuel: path.fuel, color: fuelHex(path.fuel), xy, at, length: at[at.length - 1],
    sparks: Array.from({ length: sparks }, (_, i) => (i + offset) / sparks),
  };
}

export class Flow {
  private canvas = document.createElement('canvas');
  private ink: CanvasRenderingContext2D;
  private tracks: Track[] = [];
  private frame = 0;
  private last = 0;
  private base = false;
  private started = 0; // when the reveal began, or 0 when it is over
  private whenRevealed?: () => void;

  constructor(private map: Map) {
    this.canvas.className = 'flow';
    this.canvas.setAttribute('aria-hidden', 'true');
    map.getCanvas().after(this.canvas); // above the map, below the markers
    this.ink = this.canvas.getContext('2d')!;
    still.addEventListener('change', () => this.run());
    onTheme(() => this.tracks.forEach((t) => (t.color = fuelHex(t.fuel))));
  }

  /** Show sparks on these paths. With "reveal", the lines first grow out of the plants. */
  show(paths: Path[], options: { reveal?: () => void; most?: number; base?: boolean } = {}) {
    // More power, more sparks. Everyone gets one, so small plants still show.
    const before = new globalThis.Map(this.tracks.map((t) => [t.plant, t]));
    this.tracks = paths.filter((p) => p.line.length > 1).map((p) => {
      const t = track(p, Math.min(options.most ?? 7, 1 + Math.round(p.share * 45)));
      // When only the hour changes, sparks already on the line carry on from where they are.
      const old = options.reveal ? undefined : before.get(p.plant);
      if (old && Math.abs(old.length - t.length) < 1e-9) t.sparks = t.sparks.map((s, i) => old.sparks[i] ?? s);
      return t;
    });
    this.base = !!options.base; // draw the line itself too, faintly
    this.whenRevealed?.(); // a new place was picked before the last one finished
    this.whenRevealed = options.reveal;
    this.started = options.reveal ? performance.now() : 0;
    this.run();
  }

  private run() {
    cancelAnimationFrame(this.frame);
    this.last = 0;
    if (still.matches || !this.tracks.length) {
      this.ink.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.finish();
      return;
    }
    this.frame = requestAnimationFrame((t) => this.draw(t));
  }

  private finish() {
    const done = this.whenRevealed;
    this.whenRevealed = undefined;
    this.started = 0;
    done?.();
  }

  private draw(now: number) {
    this.frame = requestAnimationFrame((t) => this.draw(t));
    const passed = Math.min(60, this.last ? now - this.last : 16);
    this.last = now;

    const { clientWidth: w, clientHeight: h } = this.map.getContainer();
    const sharp = Math.min(2, devicePixelRatio);
    if (this.canvas.width !== Math.round(w * sharp) || this.canvas.height !== Math.round(h * sharp)) {
      this.canvas.width = Math.round(w * sharp);
      this.canvas.height = Math.round(h * sharp);
    }
    // The map never turns or tilts, so one scale and one shift turn world into screen.
    const zero = this.map.project([0, 0]);
    const scale = (this.map.project([90, 0]).x - zero.x) * 4;
    const left = zero.x - scale / 2;
    const top = zero.y - scale / 2;
    const ink = this.ink;
    ink.setTransform(sharp, 0, 0, sharp, 0, 0);
    ink.clearRect(0, 0, w, h);
    ink.lineCap = ink.lineJoin = 'round';
    const core = theme() === 'dark' ? '#ffffff' : '#161a40'; // sparks glow at night, and are ink on a light map

    const grown = this.started ? Math.min(1, (now - this.started) / REVEAL) : 1;
    const front = 1 - (1 - grown) ** 3; // fast first, then settling

    if (this.base) for (const t of this.tracks) this.stroke(t, 0, 1, scale, left, top, t.color, 1.3, 0.6);
    for (const t of this.tracks) {
      const size = t.length * scale; // its length in pixels
      if (size < 4) continue;
      if (this.started) {
        this.stroke(t, 0, front, scale, left, top, t.color, 1.8, 0.95);
        this.head(t, front, scale, left, top, t.color, 3.2);
        continue;
      }
      const tail = Math.min(0.5, 34 / size);
      for (let i = 0; i < t.sparks.length; i++) {
        // 75 pixels a second, whatever the zoom, so it never races or crawls.
        t.sparks[i] = (t.sparks[i] + (passed * 0.075) / size) % (1 + tail);
        const s = t.sparks[i];
        this.stroke(t, Math.max(0, s - tail), Math.min(1, s), scale, left, top, t.color, 3, 0.35);
        this.stroke(t, Math.max(0, s - tail * 0.45), Math.min(1, s), scale, left, top, core, 1.5, 0.85);
        if (s <= 1) this.head(t, s, scale, left, top, t.color, 2.2);
      }
    }
    if (this.started && grown === 1) this.finish();
  }

  /** The last point at or before this distance (a binary search). */
  private index(t: Track, far: number): number {
    let low = 0;
    let high = t.at.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (t.at[mid] <= far) low = mid;
      else high = mid - 1;
    }
    return low;
  }

  private spot(t: Track, part: number): [number, number, number] {
    const far = part * t.length;
    const i = Math.min(this.index(t, far), t.at.length - 2);
    const step = t.at[i + 1] - t.at[i];
    const f = step ? (far - t.at[i]) / step : 0;
    return [t.xy[2 * i] + (t.xy[2 * i + 2] - t.xy[2 * i]) * f, t.xy[2 * i + 1] + (t.xy[2 * i + 3] - t.xy[2 * i + 1]) * f, i];
  }

  private stroke(t: Track, from: number, to: number, scale: number, left: number, top: number, color: string, width: number, alpha: number) {
    if (to <= from) return;
    const [x0, y0, i0] = this.spot(t, from);
    const [x1, y1, i1] = this.spot(t, to);
    const ink = this.ink;
    ink.beginPath();
    let px = x0 * scale + left;
    let py = y0 * scale + top;
    ink.moveTo(px, py);
    for (let i = i0 + 1; i <= i1; i++) {
      const x = t.xy[2 * i] * scale + left;
      const y = t.xy[2 * i + 1] * scale + top;
      if (Math.abs(x - px) + Math.abs(y - py) < 1.2) continue; // too close to see
      ink.lineTo((px = x), (py = y));
    }
    ink.lineTo(x1 * scale + left, y1 * scale + top);
    ink.strokeStyle = color;
    ink.lineWidth = width;
    ink.globalAlpha = alpha;
    ink.stroke();
    ink.globalAlpha = 1;
  }

  private head(t: Track, part: number, scale: number, left: number, top: number, color: string, r: number) {
    const [x, y] = this.spot(t, part);
    const ink = this.ink;
    ink.beginPath();
    ink.arc(x * scale + left, y * scale + top, r, 0, 7);
    ink.fillStyle = '#ffffff';
    ink.strokeStyle = color;
    ink.lineWidth = r;
    ink.globalAlpha = 0.5;
    ink.stroke();
    ink.globalAlpha = 1;
    ink.fill();
  }
}
