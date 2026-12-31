// Pincodes, suppliers, and how a search or a click finds them. No map or page code here.
import { km } from './route';

export interface Place {
  pin: string;
  name: string;
  district: string;
  state: string;
  lat: number;
  lon: number;
  supplier: string; // '' when we only know the state's companies
  other: string; // a second possible supplier, or ''
  about: string;
  reason: string;
  companies: string[]; // every company in the state
}

export interface Match {
  place: Place;
  label: string; // the area name that matched, or the place's main name
}

interface PlaceFile {
  districts: [district: string, state: string, company: string][]; // company is '' when the state has only one
  rows: [pin: number, name: string, district: number, lat: number, lon: number][];
  special: Record<string, [supplier: string, other: string, reason: string]>;
  companies: Record<string, string[]>;
  about: Record<string, string>; // what a company's short name means
}

export class PlaceBook {
  readonly all: Place[];
  private byPin = new Map<string, Place>();
  private areas: Record<string, string[]> = {};
  private names: { place: Place; label: string; lower: string; main: boolean }[] = [];

  constructor(file: PlaceFile) {
    this.all = file.rows.map(([pin, name, d, lat, lon]) => {
      const [district, state, company] = file.districts[d];
      const companies = file.companies[state];
      // An exception for this pincode comes first, then the district's company, then the state's only one.
      const [supplier, other, reason] = file.special[pin] ?? (company
        ? [company, '', `The company for ${district}${/district$/i.test(district) ? '' : ' district'}.`]
        : companies.length === 1 ? [companies[0], '', `The main company in ${state}.`] : ['', '', '']);
      return { pin: String(pin), name, district, state, lat, lon, supplier, other, reason, about: file.about[supplier] ?? '', companies };
    });
    for (const p of this.all) this.byPin.set(p.pin, p);
    this.index();
  }

  /** Add the smaller post offices. They come in a second file, so the page can open sooner. */
  addAreas(areas: Record<string, string[]>) {
    this.areas = areas;
    this.index();
  }

  private index() {
    this.names = this.all.flatMap((place) =>
      [place.name, ...(this.areas[place.pin] ?? [])].map((label, i) => ({ place, label, lower: label.toLowerCase(), main: i === 0 })));
  }

  get(pin: string) {
    return this.byPin.get(pin);
  }

  areasOf(place: Place): string[] {
    return [place.name, ...(this.areas[place.pin] ?? [])];
  }

  /** The pincode whose centre is closest. Good enough to know the state and district. */
  nearest(lon: number, lat: number): { place: Place; km: number } {
    let best = this.all[0];
    let bestKm = Infinity;
    for (const p of this.all) {
      if (Math.abs(p.lat - lat) > 2 || Math.abs(p.lon - lon) > 2) continue; // far away: skip the slower sum
      const d = km([lon, lat], [p.lon, p.lat]);
      if (d < bestKm) [best, bestKm] = [p, d];
    }
    return { place: best, km: bestKm };
  }

  /** Match the start of a pincode, or the start of any word in an area name. */
  search(text: string, limit = 7): Match[] {
    const query = text.trim().toLowerCase();
    if (!query) return [];
    if (/^\d+$/.test(query)) {
      return this.all.filter((p) => p.pin.startsWith(query)).slice(0, limit).map((place) => ({ place, label: place.name }));
    }
    const best = new Map<Place, Match & { rank: number }>();
    for (const { place, label, lower, main } of this.names) {
      let rank = lower === query ? 0 : lower.startsWith(query) ? 2 : lower.includes(` ${query}`) ? 4 : -1;
      if (rank < 0) continue;
      if (!main) rank += 1; // a pincode's main name comes before a small branch office
      const old = best.get(place);
      if (!old || rank < old.rank) best.set(place, { place, label, rank });
    }
    return [...best.values()].sort((a, b) => a.rank - b.rank || a.label.length - b.label.length || a.label.localeCompare(b.label)).slice(0, limit);
  }
}

/** Which entry of supply.json to show for each choice of supplier. */
export function supplyKeys(place: Place): { name: string; key: string }[] {
  if (place.state !== 'Gujarat') return [{ name: place.state, key: place.state === 'Ladakh' ? 'Jammu and Kashmir' : place.state }];
  return [place.supplier, place.other].filter(Boolean).map((name) => ({ name, key: /^[UMDP]GVCL$/.test(name) ? 'UGVCL' : name }));
}
