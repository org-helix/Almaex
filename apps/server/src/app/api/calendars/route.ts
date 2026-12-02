import { calendarCreateSchema, type CalendarSub } from '@helix-study/shared';
import { asc, eq } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { authed, body, HttpError } from '../../../lib/http';
import { fetchCalendar, readEvents } from '../../../lib/ical';

const { calendars } = schema;
const columns = { id: calendars.id, name: calendars.name, url: calendars.url };

export const GET = authed(async (_req, user): Promise<CalendarSub[]> =>
  db().select(columns).from(calendars).where(eq(calendars.userId, user.id)).orderBy(asc(calendars.createdAt)),
);

/** Adds an outside calendar, once its address is checked to serve iCal. */
export const POST = authed(async (req, user): Promise<CalendarSub> => {
  const input = await body(req, calendarCreateSchema);
  try {
    readEvents(await fetchCalendar(input.url), '', new Date(), new Date());
  } catch (e) {
    throw new HttpError(422, `Calendar unreadable: ${e instanceof Error ? e.message : e}`);
  }
  const [row] = await db().insert(calendars).values({ ...input, userId: user.id }).returning(columns);
  return row!;
});
