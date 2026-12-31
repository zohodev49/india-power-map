// Start here. This file loads the data and connects the map to the panel.
import './style.css';
import { addLayers, createMap, fitSupply, goTo, highlight, isInIndia, plantsAt, pointOut, showIdle, showIndia, showPlace, showPlants, showSky, showSupply, showTheme } from './map';
import { drawDetail, drawFuels, drawLargest, drawPick, drawPlace, drawSummary, drawSupply, drawTip } from './panel';
import { atHour, hourName, type DayBook } from './day';
import { setUpDay } from './dayPanel';
import { PlaceBook, supplyKeys, type Place } from './places';
import { Router, type Network, type Path } from './route';
import { setUpSearch } from './search';
import { hourInIndia } from './sky';
import { onTheme, setUpTheme } from './theme';
import { namedPlants, type SupplyBook } from './supply';
import { FUEL_KEYS, isVisible, type Filters, type Fuel, type PlantCollection } from './plants';

// "Surprise me" picks from these, and the opening page sends current to the first eight.
const CITIES = [
  '110001', '400001', '700001', '560001', '600001', '500001', '380015', '226001', '781001', '302001', '800001', '751001',
  '682001', '462001', '834001', '190001', '171001', '793001', '641001', '530001', '440001', '221001', '403001', '570001',
];

const element = (id: string) => document.getElementById(id)!;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

async function loadJson<T>(path: string): Promise<T> {
  const response = await fetch(import.meta.env.BASE_URL + path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

async function start() {
  setView(viewFromAddress()); // before the map, so it opens in the right spot
  const map = createMap('map');
  const mapReady = new Promise<void>((resolve) => map.once('load', () => resolve()));
  // Load every file at the same time, while the map itself is starting.
  const [plants, india, states, placeFile, supplies, network, days] = await Promise.all([
    loadJson<PlantCollection>('data/plants.geojson'),
    loadJson<GeoJSON.FeatureCollection>('data/india.geojson'),
    loadJson<GeoJSON.FeatureCollection>('data/states.geojson'),
    loadJson<ConstructorParameters<typeof PlaceBook>[0]>('data/places.json'),
    loadJson<SupplyBook>('data/supply.json'),
    loadJson<Network>('data/network.json'),
    loadJson<DayBook>('data/day.json'),
    mapReady,
  ]);
  const router = new Router(network);
  const idleRouter = new Router(network); // its own, so it can't push out the chosen place's saved routes
  const places = new PlaceBook(placeFile);
  let areasLoading: Promise<void> | undefined;
  const loadAreas = () => (areasLoading ??= loadJson<Record<string, string[]>>('data/areas.json').then((a) => places.addAreas(a)));
  const byId = new Map(plants.features.map((f) => [f.properties.id, f]));

  // The app's whole state. Every change edits this, then calls update().
  const filters: Filters = { fuels: new Set(FUEL_KEYS), estimated: true, other: false };
  let selected = '';

  addLayers(map, india, states, plants, router.backbone(400));
  showTheme(map);
  showSky(map, hourInIndia());

  function update() {
    const visible = plants.features.filter((f) => isVisible(f.properties, filters));
    // Fuel rows ignore the fuel boxes, so an unticked fuel still shows its size.
    const anyFuel = plants.features.filter((f) => isVisible(f.properties, { ...filters, fuels: new Set(FUEL_KEYS) }));
    if (!visible.some((f) => f.properties.id === selected)) select('');
    showPlants(map, visible);
    drawSummary(visible);
    drawFuels(anyFuel, filters.fuels, toggleFuel, (fuel) => setFuels([fuel]));
    drawLargest(visible, flyTo);
  }

  function select(id: string, nearby: string[] = []) {
    selected = id;
    highlight(map, id);
    drawDetail(byId.get(id), nearby.map((n) => byId.get(n)!), (other) => select(other, [id, ...nearby.filter((n) => n !== other)]), () => select(''));
  }

  function flyTo(id: string) {
    select(id);
    const [lon, lat] = byId.get(id)!.geometry.coordinates;
    goTo(map, [lon, lat], Math.max(map.getZoom(), 7));
  }

  function toggleFuel(fuel: Fuel) {
    if (!filters.fuels.delete(fuel)) filters.fuels.add(fuel);
    update();
    document.querySelector<HTMLInputElement>(`[data-fuel="${fuel}"]`)?.focus(); // the list was redrawn
  }

  function setFuels(fuels: Fuel[]) {
    filters.fuels = new Set(fuels);
    update();
    if (fuels.length === 1) document.querySelector<HTMLButtonElement>(`[data-only="${fuels[0]}"]`)?.focus();
  }

  const checkbox = (id: string, apply: (on: boolean) => void) =>
    document.getElementById(id)!.addEventListener('change', (e) => {
      apply((e.target as HTMLInputElement).checked);
      update();
    });
  checkbox('show-estimated', (on) => (filters.estimated = on));
  checkbox('show-other', (on) => (filters.other = on));
  document.getElementById('all-fuels')!.addEventListener('click', () => setFuels(FUEL_KEYS));

  map.on('click', (e) => {
    const hits = plantsAt(map, e.point);
    const [first = '', ...rest] = hits;
    // On the plants page, or on a plant that is being traced, a click means "tell me about this plant".
    const wanted = document.body.dataset.view === 'plants' || tracedPlants.has(first);
    select(wanted ? first : '', wanted ? rest : []);
    if (wanted) return;
    if (!isInIndia(map, e.point)) return;
    label = '';
    location.hash = `${e.lngLat.lat.toFixed(4)},${e.lngLat.lng.toFixed(4)}`; // fires "hashchange" below
  });
  map.on('mousemove', (e) => {
    const [id] = plantsAt(map, e.point);
    map.getCanvas().style.cursor = id || isInIndia(map, e.point) ? 'pointer' : '';
    drawTip(byId.get(id), e.originalEvent.clientX, e.originalEvent.clientY);
  });
  map.on('mouseout', () => drawTip());

  // The chosen place lives in the address: a pincode (…/#380015) or a point (…/#23.02,72.53).
  // So it can be bookmarked, shared, and reached with the Back button.
  let label = '';
  let tracedPlants = new Set<string>();
  function placeFromAddress() {
    setView(viewFromAddress());
    const address = decodeURIComponent(location.hash.slice(1));
    const point = /^(-?\d+\.?\d*),(-?\d+\.?\d*)$/.exec(address);
    let place = places.get(address);
    if (point) {
      const [lat, lon] = [Number(point[1]), Number(point[2])];
      const near = places.nearest(lon, lat);
      if (near.km < 150) place = { ...near.place, lat, lon }; // this exact spot, with the nearest pincode's details
    }
    const areas = place ? places.areasOf(place) : [];
    const name = areas.includes(label) ? label : (place?.name ?? '');
    drawPlace(place, name, !!point, areas, () => {
      location.hash = '';
      element('search').focus();
    });
    showPlace(map, place && { ...place, label: name });
    if (!place && document.body.dataset.view === 'place') setView('home'); // an address we don't know
    element('scroll').scrollTop = 0;
    select('');
    drawSource(place, place ? supplyKeys(place)[0].name : '');
    if (!place) {
      showIndia(map);
      showIdle(map, document.body.dataset.view === 'home' ? idle : []);
    }
  }

  // Current for the opening page. Worked out one city at a time, in the gaps, so nothing stutters.
  const idle: Path[] = [];
  async function wakeUp() {
    if (calm.matches) return;
    for (const pin of CITIES.slice(0, 8)) {
      const city = places.get(pin)!;
      const big = namedPlants(supplies[supplyKeys(city)[0].key]).sort((a, b) => b.share - a.share).slice(0, 7);
      await new Promise((next) => setTimeout(next, 60));
      idle.push(...idleRouter.trace([city.lon, city.lat], big).paths);
      if (document.body.dataset.view === 'home') showIdle(map, idle);
    }
  }

  // What is on show: a place, one of its suppliers, and an hour (or null for the whole year).
  let hourShown: number | null = null;
  onTheme(() => {
    showTheme(map);
    showSky(map, hourShown === null ? hourInIndia() : hourShown + 0.5);
  });
  let shown: { place?: Place; name: string; key: string } = { name: '', key: '' };
  const dayPanel = setUpDay((hour) => drawHour(hour, false));

  function drawSource(place: Place | undefined, name: string) {
    const choices = place ? supplyKeys(place) : [];
    const key = choices.find((c) => c.name === name)?.key ?? '';
    shown = { place, name, key };
    drawPick(choices.filter((c) => supplies[c.key]).map((c) => c.name), name, (other) => {
      drawSource(place, other);
      document.querySelector<HTMLButtonElement>('.pick [aria-pressed="true"]')?.focus();
    });
    tracedPlants = new Set(supplies[key]?.items.map((i) => i.plant).filter(Boolean));
    dayPanel.show(supplies[key], days[key]);
    drawHour(null, true);
    // Nothing to trace: no figures, or an island with no line to the mainland.
    if (place && !supplies[key]?.items.some((i) => i.at)) goTo(map, [place.lon, place.lat]);
  }

  function drawHour(hour: number | null, fresh: boolean) {
    if (hour !== hourShown || fresh) showSky(map, hour === null ? hourInIndia() : hour + 0.5);
    hourShown = hour;
    const { place, name, key } = shown;
    const year = supplies[key];
    const supply = year && hour !== null ? atHour(year, days[key], hour) : year;
    const plants = supply ? namedPlants(supply) : [];
    const trace = place && supply ? router.trace([place.lon, place.lat], plants) : undefined;
    drawSupply(name, supply, trace, hour === null ? '' : `Estimate for ${hourName(hour)} on a typical day.`, {
      pick: (item) => (item.plant ? flyTo(item.plant) : goTo(map, item.at!)),
      all: () => fitSupply(map, place!, plants),
      point: pointOut,
    });
    showSupply(map, place, plants, trace, fresh);
  }
  setUpSearch(places, loadAreas, (place, picked) => {
    label = picked;
    if (location.hash === `#${place.pin}`) placeFromAddress(); // same pincode, different area
    else location.hash = place.pin; // fires "hashchange" below
  });
  window.addEventListener('hashchange', placeFromAddress);

  element('surprise').addEventListener('click', () => {
    label = '';
    location.hash = CITIES[Math.floor(Math.random() * CITIES.length)];
  });
  element('locate').addEventListener('click', () => {
    const say = (text: string) => (element('search-status').textContent = text);
    say('Finding you…');
    // The spot stays in your browser: it is only used to look up the nearest pincode.
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const near = places.nearest(coords.longitude, coords.latitude);
      if (near.km > 60) return say('You seem to be outside India. Search for a place instead.');
      say('');
      label = '';
      location.hash = `${coords.latitude.toFixed(3)},${coords.longitude.toFixed(3)}`;
    }, () => say('Your browser did not share a location. Type your pincode instead.'));
  });

  select('');
  update();
  placeFromAddress();
  void wakeUp();
}

type View = 'home' | 'place' | 'plants';

function viewFromAddress(): View {
  const address = location.hash.slice(1);
  return address === 'plants' ? 'plants' : address ? 'place' : 'home';
}

function setView(view: View) {
  document.body.dataset.view = view;
  element('tab-trace').setAttribute('aria-current', view !== 'plants' ? 'page' : 'false');
  element('tab-plants').setAttribute('aria-current', view === 'plants' ? 'page' : 'false');
}

element('open-about').addEventListener('click', () => (element('about') as HTMLDialogElement).showModal());

setUpTheme();
start().catch((error) => {
  console.error(error);
  // The map is drawn with WebGL 2, so without it a reload won't help.
  const canDraw = document.createElement('canvas').getContext('webgl2');
  element('search-status').textContent = canDraw
    ? 'The map could not load. Check your internet connection, then reload the page.'
    : 'Your browser can\'t draw this map. Turn on hardware acceleration (WebGL) in its settings, or try another browser.';
});
