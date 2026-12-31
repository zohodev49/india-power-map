// Draws the typical day: columns, a slider and a play button.
import { atHour, columns, hourName, type Day } from './day';
import { isDaylight } from './sky';
import { parts, type Supply } from './supply';

const SVG = 'http://www.w3.org/2000/svg';
const WIDTH = 300;
const HEIGHT = 96;
const FOLDED = 'india-power-map-day-folded';

export interface DayPanel {
  /** Show a supplier, or nothing. Goes back to the whole year. */
  show(supply?: Supply, day?: Day): void;
}

export function setUpDay(onHour: (hour: number | null) => void): DayPanel {
  const box = document.getElementById('day')!;
  const chart = box.querySelector('svg')!;
  const slider = box.querySelector<HTMLInputElement>('input')!;
  const readout = box.querySelector<HTMLElement>('#day-readout')!;
  const note = box.querySelector<HTMLElement>('#day-note')!;
  const play = box.querySelector<HTMLButtonElement>('#day-play')!;
  const year = box.querySelector<HTMLButtonElement>('#day-year')!;
  const fold = box.querySelector<HTMLButtonElement>('#day-fold')!;

  function setFolded(folded: boolean) {
    document.body.classList.toggle('day-folded', folded);
    fold.setAttribute('aria-expanded', String(!folded));
    fold.setAttribute('aria-label', folded ? 'Show the typical day chart' : 'Hide the typical day chart');
    fold.title = folded ? 'Show the chart' : 'Hide the chart';
  }
  fold.addEventListener('click', () => {
    const folded = !document.body.classList.contains('day-folded');
    setFolded(folded);
    try {
      localStorage.setItem(FOLDED, folded ? 'yes' : 'no');
    } catch {
      // It still folds, it just won't be remembered.
    }
  });
  let remembered = '';
  try {
    remembered = localStorage.getItem(FOLDED) ?? '';
  } catch {
    // Storage is blocked: start with the chart open.
  }
  setFolded(remembered === 'yes');

  let day: Day | undefined;
  let area = '';
  let timer = 0;

  function stop() {
    clearInterval(timer);
    timer = 0;
    play.classList.remove('playing');
    play.setAttribute('aria-label', 'Play the day');
  }

  function set(hour: number | null) {
    chart.querySelectorAll('g[data-hour]').forEach((g) => g.classList.toggle('faded', hour !== null && g.getAttribute('data-hour') !== String(hour)));
    year.hidden = hour === null;
    slider.value = String(hour ?? 12);
    box.classList.toggle('night', !isDaylight(Number(slider.value)));
    slider.setAttribute('aria-valuetext', hour === null ? 'Whole year' : hourName(hour));
    readout.textContent = hour === null || !day
      ? 'Press play to watch it change.'
      : `${hourName(hour).replace(/^./, (c) => c.toUpperCase())}: ${(day.averageGw * day.demand[hour]).toFixed(1)} GW${area}`;
    onHour(hour);
  }

  function draw(supply: Supply, d: Day) {
    const top = Math.max(...d.demand);
    const step = WIDTH / 24;
    chart.querySelectorAll('g[data-hour]').forEach((g) => g.remove());
    columns(d, (hour) => parts(atHour(supply, d, hour))).forEach((blocks, hour) => {
      const g = document.createElementNS(SVG, 'g');
      const stack = document.createElementNS(SVG, 'g'); // grows from the ground when a new place is picked
      stack.setAttribute('class', 'grow');
      stack.setAttribute('style', `animation-delay:${hour * 22}ms`);
      g.append(stack);
      g.setAttribute('data-hour', String(hour));
      for (const b of blocks) {
        const rect = document.createElementNS(SVG, 'rect');
        rect.setAttribute('x', String(hour * step + 0.75));
        rect.setAttribute('width', String(step - 1.5));
        rect.setAttribute('y', String(HEIGHT * (1 - b.to / top)));
        rect.setAttribute('height', String((HEIGHT * (b.to - b.from)) / top));
        rect.style.fill = b.color || 'url(#hatch)';
        stack.append(rect);
      }
      // An invisible full-height strip, so short columns are as easy to click as tall ones.
      const hit = document.createElementNS(SVG, 'rect');
      hit.setAttribute('x', String(hour * step));
      hit.setAttribute('width', String(step));
      hit.setAttribute('height', String(HEIGHT));
      hit.setAttribute('fill', 'transparent');
      g.append(hit);
      g.addEventListener('click', () => {
        stop();
        set(hour);
      });
      chart.append(g);
    });
  }

  slider.addEventListener('input', () => {
    stop();
    set(Number(slider.value));
  });
  year.addEventListener('click', () => {
    stop();
    set(null);
    slider.focus();
  });
  play.addEventListener('click', () => {
    if (timer) return stop();
    play.classList.add('playing');
    play.setAttribute('aria-label', 'Pause');
    let hour = year.hidden ? 0 : Number(slider.value);
    set(hour);
    timer = window.setInterval(() => {
      hour = (hour + 1) % 24;
      set(hour);
    }, 900);
  });

  return {
    show(supply, d) {
      stop();
      day = d;
      area = supply ? ` for ${supply.area.replace(/, because.*/, '')}` : '';
      box.hidden = !supply || !d;
      if (!supply || !d) return;
      draw(supply, d);
      note.textContent = d.note;
      note.hidden = !d.note;
      slider.value = '12';
      set(null);
    },
  };
}
