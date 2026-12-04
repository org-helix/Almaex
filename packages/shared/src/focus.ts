/**
 * The focus timer (as on the computer): a pomodoro, a stopwatch or a timer. Plain data and pure
 * functions; the clock (`now`, in seconds) comes from the caller.
 */

export type FocusMode = 'pomodoro' | 'chrono' | 'timer';

export const FOCUS_SECONDS = 25 * 60;
export const BREAK_SECONDS = 5 * 60;
export const LONG_BREAK_SECONDS = 15 * 60;

export interface Focus {
  mode: FocusMode;
  /** The timer's length, in minutes. */
  minutes: number;
  /** Focus rounds done; every fourth break is a long one. */
  rounds: number;
  onBreak: boolean;
  /** Seconds counted before the last start. */
  banked: number;
  /** When it was last started, while it runs. */
  started: number | null;
}

export const newFocus = (): Focus => ({ mode: 'pomodoro', minutes: 10, rounds: 0, onBreak: false, banked: 0, started: null });

export const focusElapsed = (f: Focus, now: number) => f.banked + (f.started === null ? 0 : now - f.started);

/** The length of the current phase; null for the stopwatch. */
export function focusLength(f: Focus): number | null {
  if (f.mode === 'chrono') return null;
  if (f.mode === 'timer') return f.minutes * 60;
  if (!f.onBreak) return FOCUS_SECONDS;
  return f.rounds % 4 === 0 ? LONG_BREAK_SECONDS : BREAK_SECONDS;
}

/** Ends the phase if its time is up: a pomodoro goes on to the next one, a timer stops. */
export function focusAdvance(f: Focus, now: number): { focus: Focus; ended: boolean } {
  const len = focusLength(f);
  if (len === null || f.started === null || focusElapsed(f, now) < len) return { focus: f, ended: false };
  if (f.mode !== 'pomodoro') return { focus: { ...f, banked: 0, started: null }, ended: true };
  const end = now - (focusElapsed(f, now) - len);
  return { focus: { ...f, rounds: f.onBreak ? f.rounds : f.rounds + 1, onBreak: !f.onBreak, banked: 0, started: end }, ended: true };
}

export const focusToggle = (f: Focus, now: number): Focus =>
  f.started === null ? { ...f, started: now } : { ...f, banked: f.banked + now - f.started, started: null };

export const focusReset = (f: Focus): Focus => ({ ...f, rounds: 0, onBreak: false, banked: 0, started: null });

export const focusMode = (f: Focus, mode: FocusMode): Focus => (mode === f.mode ? f : { ...focusReset(f), mode });

/** What the clock shows: the time left of a countdown, the time spent on the stopwatch. */
export function focusClock(f: Focus, now: number): string {
  const len = focusLength(f);
  const elapsed = focusElapsed(f, now);
  const s = len === null ? Math.floor(elapsed) : Math.ceil(Math.max(0, len - elapsed));
  const two = (n: number) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}
