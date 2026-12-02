import { and, asc, eq, gt } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { writeFeed } from '../../../../lib/ical';
import { blockColumns, toBlock } from '../../../../lib/rows';

const { users, timeblocks } = schema;
const HISTORY_DAYS = 60;

/**
 * The user's time blocks as iCal, for Google Calendar, Apple Calendar… to subscribe to.
 * Public by design, like their own "secret address": the token in the path is the key.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const token = (await params).token.replace(/\.ics$/, '');
  const [user] = token
    ? await db().select({ id: users.id, name: users.name }).from(users).where(eq(users.calendarToken, token)).limit(1)
    : [];
  if (!user) return new Response('Not found', { status: 404 });
  const rows = await db()
    .select(blockColumns)
    .from(timeblocks)
    .where(and(eq(timeblocks.userId, user.id), gt(timeblocks.end, new Date(Date.now() - HISTORY_DAYS * 864e5))))
    .orderBy(asc(timeblocks.start));
  return new Response(writeFeed(rows.map(toBlock), `Helix Study · ${user.name}`), {
    headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=300' },
  });
}
