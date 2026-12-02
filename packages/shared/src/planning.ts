/**
 * Planning: tasks, goals they serve, time blocks on the day, and outside calendars read
 * from their iCal address (Google Calendar, Apple, Outlook all publish one). The blocks go
 * back out the same way: a private iCal feed any calendar app can subscribe to.
 */
import { z } from 'zod';

const id = z.uuid();
/** A calendar day, `YYYY-MM-DD`, in the user's own time zone. */
const day = z.iso.date();
const instant = z.iso.datetime({ offset: true });
const title = z.string().trim().min(1).max(300);

export const goalCreateSchema = z.object({
  title,
  description: z.string().max(2_000).default(''),
  targetDate: day.nullable().default(null),
});
export const goalPatchSchema = z.object({
  title: title.optional(),
  description: z.string().max(2_000).optional(),
  targetDate: day.nullable().optional(),
  done: z.boolean().optional(),
});

export const taskCreateSchema = z.object({
  title,
  due: day.nullable().default(null),
  goalId: id.nullable().default(null),
});
export const taskPatchSchema = z.object({
  title: title.optional(),
  due: day.nullable().optional(),
  goalId: id.nullable().optional(),
  done: z.boolean().optional(),
});

const MAX_BLOCK_MS = 24 * 3600_000;
const validSpan = (b: { start?: string; end?: string }) =>
  !b.start || !b.end || (Date.parse(b.end) > Date.parse(b.start) && Date.parse(b.end) - Date.parse(b.start) <= MAX_BLOCK_MS);
const spanError = { message: 'end must be after start, within 24 hours', path: ['end'] };

export const timeblockCreateSchema = z
  .object({ title: z.string().trim().min(1).max(200), start: instant, end: instant, taskId: id.nullable().default(null) })
  .refine(validSpan, spanError);
export const timeblockPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    start: instant.optional(),
    end: instant.optional(),
    taskId: id.nullable().optional(),
  })
  .refine(validSpan, spanError);

export const calendarCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  // webcal:// is how calendars hand out these addresses; it is plain https underneath.
  url: z
    .string()
    .trim()
    .max(2_000)
    .transform((u) => u.replace(/^webcal:\/\//i, 'https://'))
    .pipe(z.url({ protocol: /^https?$/ })),
});

/** `from` and `to` of a range query: instants, at most 62 days apart. */
export const rangeSchema = z
  .object({ from: instant, to: instant })
  .refine((r) => Date.parse(r.to) > Date.parse(r.from) && Date.parse(r.to) - Date.parse(r.from) <= 62 * 86_400_000, {
    message: 'to must be after from, within 62 days',
  });

export interface Goal {
  id: string;
  title: string;
  description: string;
  targetDate: string | null;
  done: boolean;
  tasksTotal: number;
  tasksDone: number;
}

export interface Task {
  id: string;
  title: string;
  due: string | null;
  goalId: string | null;
  done: boolean;
  doneAt: string | null;
}

export interface Timeblock {
  id: string;
  title: string;
  start: string;
  end: string;
  taskId: string | null;
}

export interface CalendarSub {
  id: string;
  name: string;
  url: string;
}

/** An event of an outside calendar. All-day events have dates (`YYYY-MM-DD`, end exclusive). */
export interface CalendarEvent {
  calendarId: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
}

export interface CalendarEvents {
  events: CalendarEvent[];
  /** Calendars that could not be read, with why. */
  failed: { calendarId: string; error: string }[];
}

// ── Day view layout ─────────────────────────────────────────────────────────

export interface Placed<T> {
  item: T;
  /** Column of the item, and how many columns its group of overlapping items needs. */
  column: number;
  columns: number;
}

/**
 * Lays out timed items side by side where they overlap, as calendar apps do: each takes the
 * first free column, and every item of a group of overlapping items shares its width.
 */
export function layoutDay<T extends { start: string; end: string }>(items: T[]): Placed<T>[] {
  const sorted = items
    .map((item) => ({ item, s: Date.parse(item.start), e: Date.parse(item.end) }))
    .sort((a, b) => a.s - b.s || b.e - a.e);
  const out: Placed<T>[] = [];
  let group: { placed: Placed<T>; e: number }[] = [];
  let groupEnd = -Infinity;
  const close = () => {
    const columns = Math.max(1, ...group.map((g) => g.placed.column + 1));
    for (const g of group) g.placed.columns = columns;
    group = [];
  };
  for (const { item, s, e } of sorted) {
    // Nothing still running: the previous group is complete.
    if (group.length && s >= groupEnd) close();
    groupEnd = group.length ? Math.max(groupEnd, e) : e;
    const taken = new Set(group.filter((g) => g.e > s).map((g) => g.placed.column));
    let column = 0;
    while (taken.has(column)) column++;
    const placed = { item, column, columns: 1 };
    out.push(placed);
    group.push({ placed, e });
  }
  close();
  return out;
}

/** `YYYY-MM-DD` of a local date. */
export function dayKey(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** Where a task goes in the list, for a given today (`YYYY-MM-DD`). */
export function taskSection(task: Task, today: string): 'late' | 'today' | 'upcoming' | 'someday' | 'done' {
  if (task.done) return 'done';
  if (!task.due) return 'someday';
  if (task.due < today) return 'late';
  return task.due === today ? 'today' : 'upcoming';
}
