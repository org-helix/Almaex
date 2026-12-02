import { eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { db, schema } from '../../../../db';
import { authed } from '../../../../lib/http';

const { users } = schema;
const feedUrl = (req: Request, token: string) => `${new URL(req.url).origin}/api/feed/${token}.ics`;

async function setToken(userId: string): Promise<string> {
  const token = randomBytes(24).toString('base64url');
  await db().update(users).set({ calendarToken: token }).where(eq(users.id, userId));
  return token;
}

/** The private address of the user's iCal feed, created the first time. */
export const GET = authed(async (req, user) => ({ url: feedUrl(req, user.calendarToken ?? (await setToken(user.id))) }));

/** A new address: the old one stops working (if it was shared by mistake). */
export const POST = authed(async (req, user) => ({ url: feedUrl(req, await setToken(user.id)) }));
