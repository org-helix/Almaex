import { setupSchema, type Session } from '@helix-study/shared';
import { db, schema } from '../../../db';
import { createSession, hashPassword, toUser } from '../../../lib/auth';
import { body, HttpError, route } from '../../../lib/http';

/**
 * Creates the owner's account on a fresh instance, from the app. It works once: the
 * `instance` row is the lock, inserted in the same transaction as the account.
 */
export const POST = route(async (req): Promise<Session> => {
  const input = await body(req, setupSchema);
  const passwordHash = await hashPassword(input.password);
  const user = await db().transaction(async (tx) => {
    const claimed = await tx.insert(schema.instance).values({ id: 1 }).onConflictDoNothing().returning();
    if (claimed.length === 0) throw new HttpError(409, 'This server is already set up');
    const [row] = await tx
      .insert(schema.users)
      .values({ name: input.name, email: input.email, passwordHash, isAdmin: true })
      .returning();
    return row!;
  });
  return { token: await createSession(user.id), user: toUser(user) };
});
