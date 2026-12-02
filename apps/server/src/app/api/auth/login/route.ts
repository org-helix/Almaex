import { loginSchema, type Session } from '@helix-study/shared';
import { and, count, eq, gt } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { createSession, hashPassword, toUser, verifyPassword } from '../../../../lib/auth';
import { body, HttpError, route } from '../../../../lib/http';

const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60_000;
// Unknown emails are checked against this, so they take as long as wrong passwords.
const decoy = hashPassword('decoy password');

export const POST = route(async (req): Promise<Session> => {
  const { email, password } = await body(req, loginSchema);
  const { loginAttempts, users } = schema;

  const [failures] = await db()
    .select({ n: count() })
    .from(loginAttempts)
    .where(and(eq(loginAttempts.email, email), gt(loginAttempts.at, new Date(Date.now() - WINDOW_MS))));
  if (failures!.n >= MAX_FAILURES) throw new HttpError(429, 'Too many attempts, try again in 15 minutes');

  const [user] = await db().select().from(users).where(eq(users.email, email)).limit(1);
  const ok = await verifyPassword(password, user?.passwordHash ?? (await decoy));
  if (!user || !ok) {
    await db().insert(loginAttempts).values({ email });
    throw new HttpError(401, 'Wrong email or password');
  }
  return { token: await createSession(user.id), user: toUser(user) };
});
