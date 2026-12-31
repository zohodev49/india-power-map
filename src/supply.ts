// Where a supplier gets its power, and how to add it up. No map or page code here.
import { FUELS, type Fuel } from './plants';

export interface SupplyItem {
  name: string;
  kind: 'plant' | 'group' | 'trader' | 'exchange' | 'other';
  fuel: Fuel | '';
  mu: number; // million units (kWh) in the year
  share: number; // 0 to 1
  at: [number, number] | null; // longitude, latitude
  approx: boolean;
  plant: string;
  label: string;
  note: string;
  bucket: string; // a heading for power with no known fuel
}

export interface Supply {
  headline: string;
  estimate?: boolean; // worked out by our model, not read from an order
  period: string;
  area: string;
  total: number;
  sourceName: string;
  sourceUrl: string;
  items: SupplyItem[];
}

export type SupplyBook = Record<string, Supply>;

export interface Part {
  label: string;
  share: number;
  color: string; // '' means the fuel is not known
}

// A fixed order, so the bar doesn't reshuffle as the hours change.
const ORDER = ['Mixed renewables', 'Power exchange', 'Bought through traders', 'Short-term purchases', 'Storage', 'Not itemised'];

/** Known fuels first, then everything nobody can trace to a fuel. Adds up to 1. */
export function parts(supply: Supply): Part[] {
  const add = (test: (i: SupplyItem) => boolean) => supply.items.filter(test).reduce((t, i) => t + i.share, 0);
  const fuels = (Object.keys(FUELS) as Fuel[]).map((f) => ({ label: FUELS[f].label, share: add((i) => i.fuel === f), color: FUELS[f].color }));
  const buckets = [...new Set(supply.items.map((i) => i.bucket).filter(Boolean))]
    .map((label) => ({ label, share: add((i) => i.bucket === label), color: '' }))
    .sort((a, b) => ORDER.indexOf(a.label) - ORDER.indexOf(b.label));
  // Keep a fuel this supplier uses even when it is at zero, like solar at night, so the list doesn't jump.
  const uses = new Set(supply.items.map((i) => (i.fuel ? FUELS[i.fuel].label : i.bucket)));
  return [...fuels, ...buckets].filter((p) => uses.has(p.label));
}

export const namedPlants = (supply: Supply) => supply.items.filter((i) => i.kind === 'plant');

export function percent(share: number): string {
  const p = share * 100;
  return p >= 10 ? `${p.toFixed(0)}%` : p === 0 ? '0%' : p < 0.05 ? 'under 0.1%' : `${p.toFixed(1)}%`;
}
