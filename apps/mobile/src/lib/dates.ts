/** Local dates for the planning, in the phone's time zone. */
import { dayKey } from '@helix-study/shared';

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const fromKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
};
export const todayKey = () => dayKey(new Date());
/** The Monday of `d`'s week. */
export const weekStart = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));
/** The 42 days (6 weeks from a Monday) that show `d`'s month. */
export const monthGrid = (d: Date) => {
  const first = weekStart(new Date(d.getFullYear(), d.getMonth(), 1));
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
};
export const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);

export const timeLabel = (d: Date, lang: string) => d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
export const dayLabel = (d: Date, lang: string) => d.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' });
export const shortDay = (key: string, lang: string) => fromKey(key).toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short' });

/** "Today", "Tomorrow", or the date. */
export function dueLabel(key: string, lang: string, t: { today: string; tomorrow: string }): string {
  const today = todayKey();
  if (key === today) return t.today;
  if (key === dayKey(addDays(new Date(), 1))) return t.tomorrow;
  return shortDay(key, lang);
}

/** The next full hour from now, for a block planned "today". */
export function nextHour(): Date {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
}
