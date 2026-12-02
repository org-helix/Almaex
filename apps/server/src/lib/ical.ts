/**
 * iCal in both directions: read the events of outside calendars (Google Calendar, Apple,
 * Outlook… all publish an iCal address), and write the user's time blocks as a feed those
 * apps can subscribe to. No OAuth: nothing to register with Google to self-host.
 */
import type { CalendarEvent, Timeblock } from '@helix-study/shared';
import ICAL from 'ical.js';

type IcalTime = InstanceType<typeof ICAL.Time>;
type IcalEvent = InstanceType<typeof ICAL.Event>;

// A rule like "every day since 2005" is walked from its start: this bounds the walk.
const MAX_STEPS = 50_000;

/** Events of an iCal document that overlap [from, to), with recurring events expanded. */
export function readEvents(ics: string, calendarId: string, from: Date, to: Date): CalendarEvent[] {
  const root = new ICAL.Component(ICAL.parse(ics));
  for (const tz of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz);

  const events: IcalEvent[] = [];
  const exceptions: IcalEvent[] = [];
  for (const component of root.getAllSubcomponents('vevent')) {
    const event = new ICAL.Event(component);
    (event.isRecurrenceException() ? exceptions : events).push(event);
  }
  // Moved or edited occurrences replace theirs in the series.
  for (const exception of exceptions) events.find((e) => e.uid === exception.uid)?.relateException(exception);

  const out: CalendarEvent[] = [];
  const add = (title: string, start: IcalTime, end: IcalTime) => {
    const s = start.toJSDate();
    const e = end.compare(start) > 0 ? end.toJSDate() : s;
    if (e < from || s >= to || (e.getTime() === s.getTime() && s < from)) return;
    const allDay = start.isDate;
    out.push({
      calendarId,
      title: title || '—',
      allDay,
      start: allDay ? start.toString() : s.toISOString(),
      end: allDay ? end.toString() : e.toISOString(),
    });
  };

  const until = ICAL.Time.fromJSDate(to, true);
  for (const event of events) {
    if (!event.isRecurring()) {
      add(event.summary, event.startDate, event.endDate);
      continue;
    }
    const it = event.iterator();
    for (let step = 0, next = it.next(); next && step < MAX_STEPS; step++, next = it.next()) {
      if (next.compare(until) >= 0) break;
      const occurrence = event.getOccurrenceDetails(next);
      add(occurrence.item.summary, occurrence.startDate, occurrence.endDate);
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** The user's time blocks as an iCal feed. */
export function writeFeed(blocks: Timeblock[], name: string): string {
  const calendar = new ICAL.Component(['vcalendar', [], []]);
  calendar.updatePropertyWithValue('prodid', '-//Helix//Helix Study//EN');
  calendar.updatePropertyWithValue('version', '2.0');
  calendar.updatePropertyWithValue('x-wr-calname', name);
  const now = ICAL.Time.fromJSDate(new Date(), true);
  for (const block of blocks) {
    const component = new ICAL.Component('vevent');
    const event = new ICAL.Event(component);
    event.uid = `${block.id}@helix-study`;
    event.summary = block.title;
    event.startDate = ICAL.Time.fromJSDate(new Date(block.start), true);
    event.endDate = ICAL.Time.fromJSDate(new Date(block.end), true);
    component.updatePropertyWithValue('dtstamp', now);
    calendar.addSubcomponent(component);
  }
  return calendar.toString();
}

const MAX_BYTES = 5_000_000;
const CACHE_MS = 10 * 60_000;
const cache = new Map<string, { at: number; text: string }>();

/** Downloads an iCal document, kept 10 minutes per server instance. */
export async function fetchCalendar(url: string): Promise<string> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.text;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error('calendar too large');
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('not an iCal calendar');
  cache.set(url, { at: Date.now(), text });
  return text;
}
