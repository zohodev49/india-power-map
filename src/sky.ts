// The colour of the map at each hour. No map or page code here.

export interface Sky {
  sea: string;
  land: string;
  border: string;
  coast: string;
}

type Rgb = [number, number, number];
// The hours in between are mixed.
const DARK: [hour: number, sky: Sky][] = [
  [0, { sea: '#0b1033', land: '#141c47', border: '#2c3768', coast: '#5a6cb4' }],
  [4.5, { sea: '#0d1238', land: '#181f4d', border: '#323c70', coast: '#6474bb' }],
  [6.5, { sea: '#2a2050', land: '#45305a', border: '#6d4f7c', coast: '#f0a58c' }],
  [9, { sea: '#0d2f5b', land: '#123f6b', border: '#2f6190', coast: '#8cc4ef' }],
  [15.5, { sea: '#0d2f5b', land: '#123f6b', border: '#2f6190', coast: '#8cc4ef' }],
  [18, { sea: '#2b1c4b', land: '#472e55', border: '#734d72', coast: '#f79a6b' }],
  [20, { sea: '#0f1239', land: '#1a1f4c', border: '#343c70', coast: '#6a73bb' }],
  [24, { sea: '#0b1033', land: '#141c47', border: '#2c3768', coast: '#5a6cb4' }],
];

const LIGHT: [hour: number, sky: Sky][] = [
  [0, { sea: '#c6cdec', land: '#e4e7f8', border: '#b3bbe0', coast: '#5562b3' }],
  [4.5, { sea: '#cbd0ec', land: '#e7e8f8', border: '#b8bee0', coast: '#5f68b5' }],
  [6.5, { sea: '#f2d0cd', land: '#fdeee9', border: '#e2bdb9', coast: '#c0563f' }],
  [9, { sea: '#c2e0f5', land: '#f1f8fd', border: '#b3cfe4', coast: '#2c7ab3' }],
  [15.5, { sea: '#c2e0f5', land: '#f1f8fd', border: '#b3cfe4', coast: '#2c7ab3' }],
  [18, { sea: '#efcbd3', land: '#fbe9e4', border: '#dcb8bf', coast: '#b8506a' }],
  [20, { sea: '#cdcfec', land: '#e8e8f8', border: '#babee0', coast: '#6165b3' }],
  [24, { sea: '#c6cdec', land: '#e4e7f8', border: '#b3bbe0', coast: '#5562b3' }],
];

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};

export function skyAt(hour: number, light = false): Sky {
  const STOPS = light ? LIGHT : DARK;
  const next = STOPS.findIndex(([h]) => h > hour);
  const [fromHour, from] = STOPS[next - 1];
  const [toHour, to] = STOPS[next];
  const t = (hour - fromHour) / (toHour - fromHour);
  return { sea: mix(from.sea, to.sea, t), land: mix(from.land, to.land, t), border: mix(from.border, to.border, t), coast: mix(from.coast, to.coast, t) };
}

export const isDaylight = (hour: number) => hour >= 6 && hour < 18;

/** The hour in India now, whatever the reader's own clock says. */
export function hourInIndia(now = new Date()): number {
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes() + 330; // India is 5½ hours ahead
  return (minutes / 60) % 24;
}
