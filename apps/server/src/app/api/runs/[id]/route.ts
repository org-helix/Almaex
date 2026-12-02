import { runPatchSchema, type Run } from '@helix-study/shared';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed, body, HttpError, uuidParam } from '../../../../lib/http';
import { runColumns, toRun } from '../../../../lib/rows';

const { runs } = schema;
const mine = (id: string | undefined, userId: string) => and(eq(runs.id, uuidParam(id)), eq(runs.userId, userId));

/** Saves the answers so far; `finished` closes the run (or reopens it with false). */
export const PATCH = authed(async (req, user, { id }): Promise<Run> => {
  const { answers, finished } = await body(req, runPatchSchema);
  const [row] = await db()
    .update(runs)
    .set({
      ...(answers ? { answers } : {}),
      ...(finished === undefined ? {} : { finishedAt: finished ? new Date() : null }),
    })
    .where(mine(id, user.id))
    .returning(runColumns);
  if (!row) throw new HttpError(404, 'Run not found');
  return toRun(row);
});

export const DELETE = authed(async (_req, user, { id }) => {
  const deleted = await db().delete(runs).where(mine(id, user.id)).returning({ id: runs.id });
  if (!deleted.length) throw new HttpError(404, 'Run not found');
});
