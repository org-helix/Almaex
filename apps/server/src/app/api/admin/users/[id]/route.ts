import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../../../../db';
import { adminOnly, HttpError, uuidParam } from '../../../../../lib/http';

/** Deletes an account and everything in it (the tables cascade). Never the admin's own. */
export const DELETE = adminOnly(async (_req, _admin, { id }) => {
  const { users } = schema;
  const removed = await db()
    .delete(users)
    .where(and(eq(users.id, uuidParam(id)), eq(users.isAdmin, false)))
    .returning({ id: users.id });
  if (!removed.length) throw new HttpError(404, 'Account not found');
});
