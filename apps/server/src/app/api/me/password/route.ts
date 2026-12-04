import { passwordChangeSchema } from '@helix-study/shared';
import { and, eq, ne } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { bearer, hashPassword, hashToken, verifyPassword } from '../../../../lib/auth';
import { authed, body, HttpError } from '../../../../lib/http';

/** Changes the password; the user's other devices are signed out. */
export const POST = authed(async (req, user) => {
  const { current, next } = await body(req, passwordChangeSchema);
  // 403, not 401: the apps sign out on 401.
  if (!(await verifyPassword(current, user.passwordHash))) throw new HttpError(403, 'Wrong password');
  const { users, sessions } = schema;
  await db().update(users).set({ passwordHash: await hashPassword(next) }).where(eq(users.id, user.id));
  await db()
    .delete(sessions)
    .where(and(eq(sessions.userId, user.id), ne(sessions.tokenHash, hashToken(bearer(req)!))));
});
