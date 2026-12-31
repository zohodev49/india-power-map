// Everything that draws the side panel.
import { FUELS, FUEL_KEYS, countedMw, formatMw, type Fuel, type PlantFeature } from './plants';
import type { Place } from './places';
import type { Trace } from './route';
import { namedPlants, parts, percent, type Part, type Supply, type SupplyItem } from './supply';

const byId = (id: string) => document.getElementById(id)!;

/** Make an element. Text goes in as text, never as HTML, so odd names can't break the page. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function dot(fuel: Fuel) {
  const d = el('span', 'dot');
  d.style.background = FUELS[fuel].color;
  return d;
}

const sum = (list: PlantFeature[]) => list.reduce((total, f) => total + countedMw(f.properties), 0);
const words = (s: string) => s.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());

export function drawSummary(visible: PlantFeature[]) {
  byId('summary').textContent =
    `${visible.length.toLocaleString('en-IN')} plants on the map, ${formatMw(sum(visible))} running`;
}

export function drawFuels(all: PlantFeature[], active: Set<Fuel>, onToggle: (f: Fuel) => void, onOnly: (f: Fuel) => void) {
  const items = FUEL_KEYS.map((fuel) => {
    const mine = all.filter((f) => f.properties.fuel === fuel);
    const li = el('li', active.has(fuel) ? '' : 'off');
    const label = el('label');
    const box = el('input');
    box.type = 'checkbox';
    box.dataset.fuel = fuel;
    box.checked = active.has(fuel);
    box.addEventListener('change', () => onToggle(fuel));
    label.append(box, dot(fuel), el('span', 'name', FUELS[fuel].label), el('span', 'num', formatMw(sum(mine))));
    const only = el('button', 'link', 'Only');
    only.type = 'button';
    only.dataset.only = fuel;
    only.setAttribute('aria-label', `Show only ${FUELS[fuel].label}`);
    only.addEventListener('click', () => onOnly(fuel));
    li.append(label, only);
    return li;
  });
  byId('fuels').replaceChildren(...items);
}

function plantButton(f: PlantFeature, onPick: (id: string) => void) {
  const p = f.properties;
  const b = el('button', 'plant');
  b.type = 'button';
  b.append(dot(p.fuel), el('span', 'name', p.name), el('span', 'num', p.hasMw ? formatMw(p.mw) : 'Not listed'));
  b.addEventListener('click', () => onPick(p.id));
  return b;
}

export function drawLargest(visible: PlantFeature[], onPick: (id: string) => void) {
  const top = [...visible].sort((a, b) => b.properties.mw - a.properties.mw).slice(0, 10);
  byId('largest').replaceChildren(...top.map((f) => {
    const li = el('li');
    li.append(plantButton(f, onPick));
    return li;
  }));
}

/** The label that follows the pointer. Pass nothing to hide it. */
export function drawTip(f?: PlantFeature, x = 0, y = 0) {
  const box = byId('tip');
  box.hidden = !f;
  if (!f) return;
  box.style.left = `${x}px`;
  box.style.top = `${y}px`;
  const p = f.properties;
  box.replaceChildren(p.name, el('small', '', `${FUELS[p.fuel].label}, ${p.hasMw ? formatMw(p.mw) : 'size not listed'}`));
}

export function drawPlace(place: Place | undefined, label: string, near: boolean, areas: string[], onClear: () => void) {
  const box = byId('place');
  box.hidden = !place;
  if (!place) return box.replaceChildren();
  const heading = el('h2', '', `${near ? 'Near ' : ''}${label} `);
  heading.append(el('span', '', place.pin));
  const all = el('button', 'link', 'Back to all India');
  all.type = 'button';
  all.addEventListener('click', onClear);
  box.replaceChildren(all, heading, el('p', 'where', /district$/i.test(place.district) ? `${place.district}, ${place.state}` : `${place.district} district, ${place.state}`));

  const more = el('details');
  more.append(el('summary', '', 'More about this place'));
  if (place.supplier && place.other) {
    box.append(el('p', 'supplier', `${place.supplier} or ${place.other}`), el('p', 'note', `${place.reason} The name on your electricity bill settles it.`));
  } else if (place.supplier) {
    box.append(el('p', 'supplier', place.supplier));
    if (place.about) box.append(el('p', 'note', place.about));
    more.append(el('p', 'note', `${place.reason} Not checked address by address.`));
  } else {
    box.append(el('p', 'supplier', `One of ${place.companies.length} companies`), el('p', 'note', `${place.companies.join(', ')}. The name on your electricity bill settles it.`));
  }
  const others = areas.filter((a) => a !== label);
  if (others.length) more.append(el('p', 'note', `Same pincode: ${others.slice(0, 6).join(', ')}${others.length > 6 ? ` and ${others.length - 6} more` : ''}.`));
  if (more.childElementCount > 1) box.append(more);
}

/** When a place has two possible suppliers, let the reader choose. */
export function drawPick(choices: string[], current: string, onPick: (name: string) => void) {
  const box = byId('pick');
  box.hidden = choices.length < 2;
  box.replaceChildren(...choices.map((name) => {
    const b = el('button', '', name);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(name === current));
    b.addEventListener('click', () => onPick(name));
    return b;
  }));
}

let expanded = ''; // the supplier whose full plant list is open
let mix: { key: string; list: HTMLElement } | undefined; // kept between hours, so the bars can slide

function drawMix(key: string, list: Part[]) {
  const labels = `${key}|${list.map((p) => p.label).join()}`;
  if (mix?.key !== labels) {
    const ul = el('ul', 'mix');
    for (const p of list) {
      const li = el('li');
      const track = el('span', 'track');
      const fill = el('span', p.color ? 'fill' : 'fill unknown');
      if (p.color) fill.style.background = p.color;
      fill.style.transform = 'scaleX(0)';
      track.append(fill);
      li.append(el('span', 'name', p.label), el('span', 'num'), track);
      ul.append(li);
    }
    mix = { key: labels, list: ul };
  }
  const { list: ul } = mix;
  const apply = () => list.forEach((p, i) => {
    ul.children[i].querySelector<HTMLElement>('.fill')!.style.transform = `scaleX(${p.share})`;
    ul.children[i].querySelector('.num')!.textContent = percent(p.share);
  });
  requestAnimationFrame(() => requestAnimationFrame(apply)); // after it is on the page, or it would not slide
  return ul;
}

/** "Mostly coal: 62%" when one source is over half, otherwise "Biggest source: hydro, 38%". */
function lead(list: Part[]): string {
  const top = [...list].sort((a, b) => b.share - a.share)[0];
  const name = top.label.toLowerCase();
  return top.share > 0.5 ? `Mostly ${name}: ${percent(top.share)}` : `Biggest source: ${name}, ${percent(top.share)}`;
}

export function drawSupply(
  supplier: string, supply: Supply | undefined, trace: Trace | undefined, when: string,
  on: { pick: (item: SupplyItem) => void; all: () => void; point: (name: string) => void },
) {
  const box = byId('supply');
  box.hidden = !supplier;
  if (!supplier) return box.replaceChildren();
  if (!supply) {
    return box.replaceChildren(el('h2', 'lead', 'Where the power comes from'), el('p', 'note', `No figures for ${supplier} yet.`));
  }
  const plants = namedPlants(supply);
  const named = plants.reduce((t, i) => t + i.share, 0);
  const list = parts(supply);

  const top = el('div', 'row');
  const all = el('button', 'link', 'See all lines');
  all.type = 'button';
  all.addEventListener('click', on.all);
  top.append(el('h3', '', 'Named plants'), all);

  const rows = plants.map((i) => {
    const b = el(i.at ? 'button' : 'div', 'plant');
    if (i.at) {
      b.addEventListener('click', () => on.pick(i));
      for (const event of ['mouseenter', 'focus']) b.addEventListener(event, () => on.point(i.name));
      for (const event of ['mouseleave', 'blur']) b.addEventListener(event, () => on.point(''));
    }
    const name = el('span', 'name', i.name);
    const far = trace?.km.get(i.name);
    const guessed = trace?.gapKm.get(i.name) ?? 0;
    const facts = [i.note, far ? `About ${roundKm(far)} km of line${guessed >= 5 ? `, ${roundKm(guessed)} km of it guessed` : ''}.` : ''];
    if (facts.some(Boolean)) name.append(el('small', '', facts.filter(Boolean).join(' ')));
    b.append(dot(i.fuel || 'other'), name, el('span', 'num', percent(i.share)));
    return b;
  });

  const rest = el('div');
  rest.hidden = expanded !== supplier; // stays open while the hours change
  rest.append(...rows.slice(6));
  const more = el('button', 'link', `Show ${rows.length - 6} more`);
  more.type = 'button';
  more.addEventListener('click', () => {
    expanded = supplier;
    rest.hidden = false;
    more.remove();
  });

  const source = el('p', 'note', `The figures are for ${supply.area}. `);
  const a = el('a', '', supply.sourceName);
  a.href = supply.sourceUrl;
  a.target = '_blank';
  a.rel = 'noreferrer';
  source.append(a);

  const how = el('details');
  const wasOpen = box.querySelector('details')?.open ?? false;
  how.open = wasOpen;
  how.append(
    el('summary', '', 'How we worked this out'),
    el('p', 'note', list.some((p) => p.label === 'Power exchange')
      ? "On the power exchange, every seller's power goes into one pool. Nobody can say which plant it came from."
      : 'India publishes no list of which plant supplies which state. We give each state its own plants first, then a share of its region\'s, then the nation\'s.'),
    el('p', 'note', 'Lines show a likely path along mapped transmission lines. Real power spreads over every line at once. Dashed parts are guesses, where the map has a hole or a place is approximate. Where plants share a line, the colour is the biggest fuel.'),
    source,
  );

  box.replaceChildren(
    el('h2', 'lead', lead(list)),
    el('p', 'note', `${supply.headline}. ${when || `${supply.period}.`}`),
    drawMix(supplier, list),
    ...(supply.estimate ? [el('p', 'flag', 'Estimate. The fuel mix is fairly good. Any single plant may be wrong.')] : []),
    top, el('p', 'note', `${percent(named)} comes from plants we can name.`),
    ...rows.slice(0, 6), ...(rows.length > 6 ? (rest.hidden ? [more, rest] : [rest]) : []),
    how,
  );
}

const roundKm = (km: number) => (km < 20 ? Math.max(1, Math.round(km)) : Math.round(km / 10) * 10).toLocaleString('en-IN');

const POSITION: Record<string, string> = {
  npp: 'National Power Portal',
  osm: 'OpenStreetMap',
  exact: 'Checked by the data authors',
  approx: 'Approximate',
};
const SECTOR: Record<string, string> = { state: 'State government', central: 'Central government', pvt: 'Private' };

export function drawDetail(f: PlantFeature | undefined, nearby: PlantFeature[], onPick: (id: string) => void, onClose: () => void) {
  const box = byId('detail');
  box.hidden = !f;
  if (!f) return box.replaceChildren();
  const p = f.properties;
  const rows: [string, string][] = [
    ['Type', words(p.kind)],
    ['Capacity', p.hasMw ? `${formatMw(p.mw)}${p.estimated ? ' (estimate)' : ''}` : 'Not listed'],
    ['State', p.state],
    ['Status', words(p.status)],
    ['Owner', SECTOR[p.sector] ?? 'Not listed'],
    ['Position from', POSITION[p.position] ?? p.position],
  ];
  const dl = el('dl');
  for (const [k, v] of rows) dl.append(el('dt', '', k), el('dd', '', v));
  const heading = el('h2', 'plant-name');
  heading.append(dot(p.fuel), el('span', '', p.name));
  box.replaceChildren(heading, dl);

  if (p.estimated) box.append(el('p', 'note', 'Size worked out from the area of the panels, about 2 hectares per MW.'));
  if (p.issue) box.append(el('p', 'note', p.issue));
  if (p.area) box.append(el('p', 'note', 'A group of wind farms, placed at one point.'));
  if (p.overlap) box.append(el('p', 'note', 'Probably part of a larger record, so it is left out of the totals.'));
  if (/^(node|way|relation)\/\d+$/.test(p.osm)) {
    const a = el('a', '', 'See it on OpenStreetMap');
    a.href = `https://www.openstreetmap.org/${p.osm}`;
    a.target = '_blank';
    a.rel = 'noreferrer';
    box.append(a);
  }
  if (nearby.length) box.append(el('h3', '', 'Also at this spot'), ...nearby.slice(0, 6).map((n) => plantButton(n, onPick)));
  const close = el('button', 'chip', 'Close');
  close.type = 'button';
  close.addEventListener('click', onClose);
  box.append(el('div'), close);
}
