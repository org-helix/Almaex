import { and, eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { db, schema } from '../../../../../../db';
import { hashPassword } from '../../../../../../lib/auth';
import { adminOnly, HttpError, uuidParam } from '../../../../../../lib/http';

/** A temporary password for a student who forgot theirs; their devices are signed out. */
export const POST = adminOnly(async (_req, _admin, { id }): Promise<{ password: string }> => {
  const { users, sessions } = schema;
  const password = randomBytes(9).toString('base64url');
  const updated = await db()
    .update(users)
    .set({ passwordHash: await hashPassword(password) })
    .where(and(eq(users.id, uuidParam(id)), eq(users.isAdmin, false)))
    .returning({ id: users.id });
  if (!updated.length) throw new HttpError(404, 'Account not found');
  await db().delete(sessions).where(eq(sessions.userId, id));
  return { password };
});
