// Light or dark. The choice is remembered on this computer. Until you choose, it follows your system.
import { FUEL_KEYS, type Fuel } from './plants';

export type Theme = 'light' | 'dark';

const SAVED = 'india-power-map-theme';
const system = matchMedia('(prefers-color-scheme: light)');
const listeners: (() => void)[] = [];

// Each set was tested for colour-blind readers against its own map, at night, dawn and noon.
const FUEL_COLORS: Record<Theme, Record<Fuel, string>> = {
  dark: { coal: '#fe590b', gas: '#ffb2bd', nuclear: '#b85bfd', hydro: '#6db3fd', solar: '#fce430', wind: '#00a077', other: '#a9b4d0' },
  light: { coal: '#b8160a', gas: '#e936ab', nuclear: '#7323a4', hydro: '#2574ef', solar: '#a77d00', wind: '#1a6458', other: '#66708f' },
};

function saved(): Theme | undefined {
  try {
    const value = localStorage.getItem(SAVED);
    return value === 'light' || value === 'dark' ? value : undefined;
  } catch {
    return undefined; // some browsers block storage
  }
}

let current: Theme = saved() ?? (system.matches ? 'light' : 'dark');

export const theme = () => current;

/** For the canvas and the map, which need the colour itself. The page uses var(--coal) and so on. */
export const fuelHex = (fuel: Fuel) => FUEL_COLORS[current][fuel];

export const onTheme = (listener: () => void) => void listeners.push(listener);

function apply() {
  const root = document.documentElement;
  root.dataset.theme = current;
  for (const fuel of FUEL_KEYS) root.style.setProperty(`--${fuel}`, fuelHex(fuel));
  const button = document.getElementById('theme')!;
  button.setAttribute('aria-label', current === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme');
  button.querySelector('span')!.textContent = current === 'dark' ? 'Light' : 'Dark';
  listeners.forEach((listener) => listener());
}

function change(to: Theme) {
  if (to === current) return;
  current = to;
  apply();
}

export function setUpTheme() {
  apply();
  document.getElementById('theme')!.addEventListener('click', () => {
    change(current === 'dark' ? 'light' : 'dark');
    try {
      localStorage.setItem(SAVED, current);
    } catch {
      // It still changes, it just won't be remembered.
    }
  });
  system.addEventListener('change', () => {
    if (!saved()) change(system.matches ? 'light' : 'dark');
  });
}
