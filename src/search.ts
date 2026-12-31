// The search box and its list. It follows the standard "combobox" keyboard pattern:
// arrows move, Enter picks, Escape closes.
import type { Match, Place, PlaceBook } from './places';

export function setUpSearch(places: PlaceBook, loadAreas: () => Promise<void>, onPick: (place: Place, label: string) => void) {
  const input = document.getElementById('search') as HTMLInputElement;
  const list = document.getElementById('results')!;
  const status = document.getElementById('search-status')!;
  let matches: Match[] = [];
  let active = 0;
  let timer = 0;

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function mark() {
    [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    input.setAttribute('aria-activedescendant', `result-${active}`);
  }

  function pick(i: number) {
    const match = matches[i];
    if (!match) return;
    input.value = '';
    close();
    onPick(match.place, match.label);
  }

  function draw() {
    matches = places.search(input.value);
    active = 0;
    const typed = input.value.trim();
    status.textContent = typed && !matches.length ? `Nothing found for "${typed}". Try the pincode, or click the map.` : '';
    if (!matches.length) {
      list.replaceChildren();
      return close();
    }
    list.replaceChildren(...matches.map(({ place, label }, i) => {
      const li = document.createElement('li');
      li.id = `result-${i}`;
      li.setAttribute('role', 'option');
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = label;
      const pin = document.createElement('span');
      pin.className = 'num';
      pin.textContent = `${place.pin}, ${place.district}`;
      li.append(name, pin);
      // mousedown fires before the input loses focus, so the list is still open
      li.addEventListener('mousedown', (e) => {
        e.preventDefault();
        pick(i);
      });
      return li;
    }));
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    mark();
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(draw, 60); // wait for a pause in typing
  });
  input.addEventListener('focus', () => {
    // Fetch the 160,000 smaller names only when someone is about to search.
    loadAreas().then(() => input.value && document.activeElement === input && draw());
    if (input.value) draw();
  });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return close();
    if (e.key === 'Enter') {
      clearTimeout(timer);
      draw(); // don't pick from an old list
    }
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
      mark();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(active);
    }
  });
}
