import { goalPatchSchema } from '@helix-study/shared';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed, body, HttpError, uuidParam } from '../../../../lib/http';
import { goalColumns } from '../../../../lib/rows';

const { goals } = schema;
const mine = (id: string | undefined, userId: string) => and(eq(goals.id, uuidParam(id)), eq(goals.userId, userId));

export const PATCH = authed(async (req, user, { id }) => {
  const changes = await body(req, goalPatchSchema);
  const [row] = await db().update(goals).set(changes).where(mine(id, user.id)).returning(goalColumns);
  if (!row) throw new HttpError(404, 'Goal not found');
  return row;
});

/** Deletes the goal; its tasks stay, without a goal. */
export const DELETE = authed(async (_req, user, { id }) => {
  const deleted = await db().delete(goals).where(mine(id, user.id)).returning({ id: goals.id });
  if (!deleted.length) throw new HttpError(404, 'Goal not found');
});
