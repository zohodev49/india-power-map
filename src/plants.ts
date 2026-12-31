// What a plant looks like, and every rule about which plants to show.
// Nothing here touches the map or the page, so it is easy to read and test.

// Each theme fills in these colours: see theme.ts.
export const FUELS = {
  coal: { label: 'Coal and lignite', color: 'var(--coal)' },
  gas: { label: 'Gas and diesel', color: 'var(--gas)' },
  nuclear: { label: 'Nuclear', color: 'var(--nuclear)' },
  hydro: { label: 'Hydro', color: 'var(--hydro)' },
  solar: { label: 'Solar', color: 'var(--solar)' },
  wind: { label: 'Wind', color: 'var(--wind)' },
  other: { label: 'Biomass, waste, battery', color: 'var(--other)' },
} as const;

export type Fuel = keyof typeof FUELS;
export const FUEL_KEYS = Object.keys(FUELS) as Fuel[];

export interface Plant {
  id: string;
  name: string;
  fuel: Fuel;
  kind: string;
  state: string;
  mw: number;
  hasMw: boolean;
  estimated: boolean;
  status: string;
  sector: string;
  position: string;
  area: boolean;
  overlap: string;
  issue: string;
  osm: string;
}

export type PlantCollection = GeoJSON.FeatureCollection<GeoJSON.Point, Plant>;
export type PlantFeature = PlantCollection['features'][number];

export interface Filters {
  fuels: Set<Fuel>;
  estimated: boolean;
  other: boolean; // planned, closed, or no capacity listed
}

export function isVisible(p: Plant, f: Filters): boolean {
  if (!f.fuels.has(p.fuel)) return false;
  if (p.estimated && !f.estimated) return false;
  if ((p.status !== 'operating' || !p.hasMw) && !f.other) return false;
  return true;
}

/** Megawatts that are really running and not already counted in another record. */
export function countedMw(p: Plant): number {
  return p.status === 'operating' && !p.overlap ? p.mw : 0;
}

export function formatMw(mw: number): string {
  if (mw >= 1000) return `${(mw / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} GW`;
  return `${mw.toLocaleString('en-IN', { maximumFractionDigits: mw < 10 ? 1 : 0 })} MW`;
}
