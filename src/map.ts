// Everything that talks to MapLibre.
import {
  AttributionControl, Map, Marker, NavigationControl, setWorkerUrl,
  type ExpressionSpecification, type GeoJSONSource,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre does heavy work in a background thread. Vite needs its address.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { FUELS, FUEL_KEYS, type PlantCollection, type PlantFeature } from './plants';
import { Flow } from './flow';
import type { Path, Stretch, Trace } from './route';
import { skyAt } from './sky';
import type { SupplyItem } from './supply';
import { fuelHex, theme } from './theme';

setWorkerUrl(workerUrl);

const INDIA: [number, number, number, number] = [67.5, 6.3, 97.6, 37.3]; // west, south, east, north

const CITIES: [string, number, number][] = [
  ['Delhi', 77.21, 28.61], ['Mumbai', 72.88, 19.08], ['Ahmedabad', 72.57, 23.02],
  ['Kolkata', 88.36, 22.57], ['Chennai', 80.27, 13.08], ['Bengaluru', 77.59, 12.97],
  ['Hyderabad', 78.49, 17.39], ['Guwahati', 91.74, 26.14],
];

// "match" is a lookup: if fuel is 'coal' use this colour, if 'gas' that one…
const fuelMatch = () => [
  'match', ['get', 'fuel'],
  ...FUEL_KEYS.flatMap((key) => [key, fuelHex(key)]),
  fuelHex('other'),
] as unknown as ExpressionSpecification;

// Square root, so a circle's AREA matches its megawatts. Using MW as the radius
// would make a plant twice as big look four times as big.
const size = (scale: number, min: number) =>
  ['max', min, ['*', scale, ['sqrt', ['get', 'mw']]]] as ExpressionSpecification;

const radius: ExpressionSpecification = [
  'interpolate', ['exponential', 1.5], ['zoom'],
  4, size(0.2, 1.8),
  7, size(0.42, 3.5),
  12, size(1.1, 7),
];

// A camera expression must be on the outside, so the halo repeats the radius steps at 2.4 times the size.
const glow: ExpressionSpecification = ['interpolate', ['exponential', 1.5], ['zoom'], 4, size(0.48, 4), 7, size(1, 8), 12, size(2.4, 15)];

// Hollow = the size is an estimate, or the plant isn't running.
const plantOpacity: ExpressionSpecification = [
  'case', ['any', ['get', 'estimated'], ['!=', ['get', 'status'], 'operating'], ['!', ['get', 'hasMw']]], 0.2, 0.78,
];

let flow: Flow;
const small = matchMedia('(max-width: 760px)');

/** How much of the window the panel and the dock cover, so the map can centre on the rest. */
function room(extra = 0) {
  const view = document.body.dataset.view;
  const base = small.matches
    ? (view === 'home' ? { top: 64, right: 10, bottom: innerHeight * 0.46, left: 10 } : { top: 60, right: 14, bottom: 30, left: 14 })
    : view === 'home' ? { top: 70, right: 30, bottom: 40, left: innerWidth * 0.42 }
    : { top: 76, right: 40, bottom: view !== 'place' ? 40 : document.body.classList.contains('day-folded') ? 116 : innerWidth <= 1100 ? 236 : 200, left: innerWidth <= 1100 ? 380 : 450 };
  return { top: base.top + extra * 0.4, bottom: base.bottom + extra * 0.2, left: base.left + extra, right: base.right + extra };
}

export function createMap(container: string): Map {
  const map = new Map({
    container,
    // No outside map tiles: just a background and India's own boundaries.
    style: { version: 8, sources: {}, layers: [{ id: 'sea', type: 'background', paint: { 'background-color': '#0b1033' } }] },
    bounds: INDIA,
    fitBoundsOptions: { padding: room() },
    minZoom: 3,
    maxZoom: 14,
    dragRotate: false,
    pitchWithRotate: false,
    attributionControl: false,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new AttributionControl({ compact: false, customAttribution: '© OpenStreetMap contributors · DataMeet' }));
  flow = new Flow(map);
  map.on('moveend', () => {
    map.getContainer().classList.remove('settling');
    tidyLabels(map);
  });
  for (const [name, lon, lat] of CITIES) {
    const el = document.createElement('div');
    el.className = name === 'Bengaluru' ? 'city west' : 'city'; // west: label sits left of the dot, clear of Chennai
    el.textContent = name;
    new Marker({ element: el, anchor: name === 'Bengaluru' ? 'right' : 'left' }).setLngLat([lon, lat]).addTo(map);
  }
  return map;
}

export function addLayers(map: Map, india: GeoJSON.FeatureCollection, states: GeoJSON.FeatureCollection, plants: PlantCollection, backbone: GeoJSON.Position[][]) {
  const fuelColor = fuelMatch();
  // A source is data. A layer is a way to draw a source.
  map.addSource('india', { type: 'geojson', data: india });
  map.addSource('states', { type: 'geojson', data: states });
  const slow = { duration: 900, delay: 0 }; // the sky fades from one hour to the next
  map.setPaintProperty('sea', 'background-color-transition', slow);
  // The glow follows a much simpler coast. Around every small bay, a wide line would turn into spikes.
  map.addSource('india-rough', { type: 'geojson', data: india, tolerance: 14 });
  map.addLayer({ id: 'coast-glow', type: 'line', source: 'india-rough', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#5a6cb4', 'line-width': 26, 'line-blur': 26, 'line-opacity': 0.5, 'line-color-transition': slow } });
  map.addLayer({ id: 'land', type: 'fill', source: 'india', paint: { 'fill-color': '#141c47', 'fill-color-transition': slow } });
  map.addLayer({ id: 'borders', type: 'line', source: 'states', paint: { 'line-color': '#2c3768', 'line-width': 0.8, 'line-color-transition': slow } });
  map.addLayer({ id: 'coast', type: 'line', source: 'india', paint: { 'line-color': '#5a6cb4', 'line-width': 1.1, 'line-color-transition': slow } });

  // The national grid, 400 kV and above, as a quiet web.
  map.addSource('backbone', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: backbone } } });
  map.addLayer({ id: 'backbone', type: 'line', source: 'backbone', paint: { 'line-color': '#b9c6ff', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.5, 8, 1], 'line-opacity': 0.26, 'line-opacity-transition': slow } });

  map.addSource('plants', { type: 'geojson', data: plants });
  // Supply lines sit under the plants. They start empty and are filled by showSupply().
  map.addSource('supply', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const lineWidth = ['interpolate', ['linear'], ['get', 'share'], 0, 1.4, 0.05, 2.6, 0.5, 8] as ExpressionSpecification;
  map.addLayer({
    id: 'supply-glow', type: 'line', source: 'supply',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': fuelColor, 'line-width': ['interpolate', ['linear'], ['get', 'share'], 0, 6, 0.05, 11, 0.5, 26], 'line-blur': 9, 'line-opacity': 0 },
  });
  map.addLayer({
    id: 'supply-lines', type: 'line', source: 'supply', filter: ['==', ['get', 'dashed'], false],
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': fuelColor, 'line-width': lineWidth, 'line-opacity': 0 },
  });
  map.addLayer({
    id: 'supply-gaps', type: 'line', source: 'supply', filter: ['==', ['get', 'dashed'], true],
    paint: { 'line-color': fuelColor, 'line-width': lineWidth, 'line-opacity': 0, 'line-dasharray': [2, 1.6] },
  });

  map.addLayer({
    id: 'plants-glow', type: 'circle', source: 'plants',
    paint: { 'circle-radius': glow, 'circle-color': fuelColor, 'circle-blur': 1, 'circle-opacity': 0.22 },
  });
  map.addLayer({
    id: 'plants', type: 'circle', source: 'plants',
    layout: { 'circle-sort-key': ['-', 0, ['get', 'mw']] }, // big first, so small ones sit on top
    paint: {
      'circle-radius': radius,
      'circle-color': fuelColor,
      'circle-opacity': plantOpacity,
      'circle-stroke-color': fuelColor,
      'circle-stroke-width': 1,
    },
  });
  map.addLayer({
    id: 'selected', type: 'circle', source: 'plants', filter: ['==', ['get', 'id'], ''],
    paint: { 'circle-radius': radius, 'circle-color': 'transparent', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 },
  });
}

export function showPlants(map: Map, features: PlantFeature[]) {
  map.getSource<GeoJSONSource>('plants')?.setData({ type: 'FeatureCollection', features });
}

let placeMarker: Marker | undefined;

/** Put the diamond on the chosen place. Pass nothing to remove it. */
export function showPlace(map: Map, place?: { lon: number; lat: number; label: string }) {
  placeMarker?.remove();
  placeMarker = undefined;
  if (!place) return;
  const el = document.createElement('div');
  el.className = 'place-pin';
  const name = document.createElement('b');
  name.textContent = place.label;
  el.append(document.createElement('i'), name);
  placeMarker = new Marker({ element: el }).setLngLat([place.lon, place.lat]).addTo(map);
}

/** Paint the map for an hour of the day. The page takes its colours from the same sky. */
export function showSky(map: Map, hour: number) {
  const sky = skyAt(hour, theme() === 'light');
  map.setPaintProperty('sea', 'background-color', sky.sea);
  map.setPaintProperty('land', 'fill-color', sky.land);
  map.setPaintProperty('borders', 'line-color', sky.border);
  map.setPaintProperty('coast', 'line-color', sky.coast);
  map.setPaintProperty('coast-glow', 'line-color', sky.coast);
  document.documentElement.style.setProperty('--sea', sky.sea);
  document.documentElement.style.setProperty('--land', sky.land);
  document.querySelector('meta[name="theme-color"]')!.setAttribute('content', sky.sea);
}

/** Repaint what the sky does not cover: the fuels, the grid and the ring around a chosen plant. */
export function showTheme(map: Map) {
  const fuel = fuelMatch();
  for (const layer of ['supply-glow', 'supply-lines', 'supply-gaps']) map.setPaintProperty(layer, 'line-color', fuel);
  for (const layer of ['plants-glow', 'plants']) map.setPaintProperty(layer, 'circle-color', fuel);
  map.setPaintProperty('plants', 'circle-stroke-color', fuel);
  map.setPaintProperty('backbone', 'line-color', theme() === 'dark' ? '#b9c6ff' : '#4c58a8');
  map.setPaintProperty('selected', 'circle-stroke-color', theme() === 'dark' ? '#ffffff' : '#161a40');
}

const supplyOpacity = (map: Map, on: boolean) => {
  map.setPaintProperty('supply-glow', 'line-opacity', on ? 0.28 : 0);
  map.setPaintProperty('supply-lines', 'line-opacity', on ? 0.92 : 0);
  map.setPaintProperty('supply-gaps', 'line-opacity', on ? 0.92 : 0);
};

/** Current on the opening page: a few big plants to a few big cities, from the same estimates. */
export function showIdle(map: Map, paths: Path[]) {
  flow.show(paths, { most: 2, base: true });
  map.setPaintProperty('backbone', 'line-opacity', paths.length ? 0.26 : 0.1);
}

export function pointOut(name: string) {
  for (const { el } of supplyLabels) el.classList.toggle('hot', el.dataset.name === name);
}

let supplyLabels: { marker: Marker; el: HTMLElement }[] = [];

/** Draw the traced lines and a dot for each plant, and fade the other plants. */
export function showSupply(map: Map, place?: { lon: number; lat: number }, items: SupplyItem[] = [], trace?: Trace, fresh = true) {
  const stretches: Stretch[] = trace?.stretches ?? [];
  supplyLabels.forEach(({ marker }) => marker.remove());
  supplyLabels = [];
  map.getSource<GeoJSONSource>('supply')?.setData({
    type: 'FeatureCollection',
    features: stretches.map(({ line, ...properties }) => ({
      type: 'Feature', geometry: { type: 'LineString', coordinates: line }, properties,
    })),
  });

  const placed = items.filter((i) => i.at);
  const tracing = placed.length > 0;
  const quiet = document.body.dataset.view !== 'plants';
  map.setPaintProperty('plants', 'circle-opacity', tracing ? 0.07 : quiet ? 0.2 : plantOpacity);
  map.setPaintProperty('plants', 'circle-stroke-opacity', tracing ? 0.14 : quiet ? 0.3 : 1);
  map.setPaintProperty('plants-glow', 'circle-opacity', tracing ? 0 : quiet ? 0.1 : 0.24);
  map.setPaintProperty('backbone', 'line-opacity', tracing ? 0.1 : quiet ? 0.26 : 0.12);
  map.getContainer().classList.toggle('tracing', tracing); // hides the city names
  if (!place || !tracing) {
    supplyOpacity(map, false);
    flow.show([]);
    placeMarker?.getElement().classList.add('lit');
    return;
  }
  if (fresh) {
    // Lines grow out of the plants. When they arrive, the still lines take over and the lamp comes on.
    const lamp = placeMarker?.getElement();
    lamp?.classList.remove('lit');
    supplyOpacity(map, false);
    flow.show(trace?.paths ?? [], { reveal: () => {
      supplyOpacity(map, true);
      lamp?.classList.add('lit');
    } });
  } else {
    supplyOpacity(map, true);
    flow.show(trace?.paths ?? []);
  }

  // Items arrive biggest first. Add them in reverse, so the biggest dot ends up on top.
  for (const i of [...placed].reverse()) {
    const el = document.createElement('div');
    el.className = i.approx ? 'supply-dot approx' : 'supply-dot';
    el.dataset.name = i.name;
    if (!i.share) el.classList.add('asleep'); // solar at night
    el.style.setProperty('--fuel', FUELS[i.fuel || 'other'].color);
    if (i.label) {
      const text = document.createElement('span');
      text.textContent = i.label;
      el.append(text);
    }
    supplyLabels.unshift({ marker: new Marker({ element: el }).setLngLat(i.at!).addTo(map), el });
  }
  if (fresh) fitSupply(map, place, placed);
  else tidyLabels(map);
}

/** Show as many plant names as fit. Bigger suppliers get their name first. */
export function tidyLabels(map: Map) {
  const taken: DOMRect[] = [...map.getContainer().querySelectorAll('.place-pin b')].map((e) => e.getBoundingClientRect());
  for (const { el } of supplyLabels) {
    const text = el.querySelector('span');
    if (!text) continue;
    text.style.visibility = 'visible';
    const box = text.getBoundingClientRect();
    const clash = taken.some((t) => box.left < t.right + 4 && box.right > t.left - 4 && box.top < t.bottom && box.bottom > t.top);
    text.style.visibility = clash ? 'hidden' : 'visible';
    if (!clash) taken.push(box);
  }
}

export function fitSupply(map: Map, place: { lon: number; lat: number }, items: SupplyItem[]) {
  const points = [[place.lon, place.lat], ...items.flatMap((i) => (i.at ? [i.at] : []))];
  const lons = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  map.resize();
  map.getContainer().classList.add('settling'); // names wait until the map stops
  map.fitBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], { padding: room(small.matches ? 24 : 50), duration: 1500 }); // the extra leaves room for the labels
}

export function goTo(map: Map, at: [number, number], zoom = 8) {
  map.resize();
  const r = room();
  map.flyTo({ center: at, zoom, offset: [(r.left - r.right) / 2, (r.top - r.bottom) / 2] });
}

export function showIndia(map: Map) {
  map.resize(); // on a phone, the map is taller on the opening page
  map.fitBounds(INDIA, { padding: room(), duration: 1300 });
}

export function highlight(map: Map, id: string) {
  map.setFilter('selected', ['==', ['get', 'id'], id]);
}

export function isInIndia(map: Map, point: { x: number; y: number }): boolean {
  return map.queryRenderedFeatures([point.x, point.y], { layers: ['land'] }).length > 0;
}

/** Ids of the plants under the pointer, topmost first. A small box makes tiny dots easy to hit. */
export function plantsAt(map: Map, point: { x: number; y: number }): string[] {
  const r = 4;
  const hits = map.queryRenderedFeatures([[point.x - r, point.y - r], [point.x + r, point.y + r]], { layers: ['plants'] });
  return [...new Set(hits.map((h) => String(h.properties.id)))];
}
