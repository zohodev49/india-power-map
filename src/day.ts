// The typical day: what each hour looks like. No map or page code here.
import type { Part, Supply } from './supply';

export interface Day {
  averageGw: number;
  demand: number[]; // 24 numbers: 1 is the yearly average
  factors: Record<string, number[]>; // the same, for each fuel or bucket
  note: string;
}

export type DayBook = Record<string, Day>;

/** The same supply list, with each share worked out for one hour. Everything else can stay unaware of time. */
export function atHour(supply: Supply, day: Day, hour: number): Supply {
  const items = supply.items.map((i) => ({
    ...i,
    share: (i.share * day.factors[i.fuel || i.bucket][hour]) / day.demand[hour],
  }));
  return { ...supply, items };
}

export function hourName(hour: number): string {
  const name = (h: number) => (h % 24 === 0 ? 'midnight' : h === 12 ? 'noon' : `${h % 12} ${h < 12 ? 'am' : 'pm'}`);
  return `${name(hour)} to ${name(hour + 1)}`;
}

/** The column chart: for each hour, its parts from bottom to top. Power we can't trace is one block. */
export function columns(day: Day, partsAt: (hour: number) => Part[]): { color: string; from: number; to: number }[][] {
  return day.demand.map((height, hour) => {
    let from = 0;
    const blocks: { color: string; from: number; to: number }[] = [];
    for (const p of partsAt(hour)) {
      const to = from + p.share * height;
      const last = blocks.at(-1);
      if (last && last.color === p.color) last.to = to;
      else blocks.push({ color: p.color, from, to });
      from = to;
    }
    return blocks;
  });
}
