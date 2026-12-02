import { rangeSchema, type CalendarEvents } from '@helix-study/shared';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed, query } from '../../../../lib/http';
import { fetchCalendar, readEvents } from '../../../../lib/ical';

/** Events of every outside calendar in [from, to). One unreadable calendar doesn't hide the others. */
export const GET = authed(async (req, user): Promise<CalendarEvents> => {
  const { from, to } = query(req, rangeSchema);
  const subs = await db().select().from(schema.calendars).where(eq(schema.calendars.userId, user.id));
  const results = await Promise.allSettled(
    subs.map(async (c) => readEvents(await fetchCalendar(c.url), c.id, new Date(from), new Date(to))),
  );
  const out: CalendarEvents = { events: [], failed: [] };
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') out.events.push(...r.value);
    else out.failed.push({ calendarId: subs[i]!.id, error: r.reason instanceof Error ? r.reason.message : String(r.reason) });
  });
  out.events.sort((a, b) => a.start.localeCompare(b.start));
  return out;
});
