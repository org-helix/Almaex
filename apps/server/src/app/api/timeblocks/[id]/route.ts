import { timeblockPatchSchema, type Timeblock } from '@helix-study/shared';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed, body, HttpError, uuidParam } from '../../../../lib/http';
import { mustOwn } from '../../../../lib/owner';
import { blockColumns, toBlock } from '../../../../lib/rows';

const { timeblocks } = schema;
const mine = (id: string | undefined, userId: string) =>
  and(eq(timeblocks.id, uuidParam(id)), eq(timeblocks.userId, userId));

export const PATCH = authed(async (req, user, { id }): Promise<Timeblock> => {
  const { start, end, ...changes } = await body(req, timeblockPatchSchema);
  await mustOwn(schema.tasks, user.id, changes.taskId);
  const [current] = await db().select(blockColumns).from(timeblocks).where(mine(id, user.id)).limit(1);
  if (!current) throw new HttpError(404, 'Block not found');
  const s = start ? new Date(start) : current.start;
  const e = end ? new Date(end) : current.end;
  // Checked against the stored bounds too, when only one of them changes.
  if (e <= s || e.getTime() - s.getTime() > 24 * 3600_000) throw new HttpError(400, 'end: must be after start, within 24 hours');
  const [row] = await db()
    .update(timeblocks)
    .set({ ...changes, start: s, end: e })
    .where(mine(id, user.id))
    .returning(blockColumns);
  return toBlock(row!);
});

export const DELETE = authed(async (_req, user, { id }) => {
  const deleted = await db().delete(timeblocks).where(mine(id, user.id)).returning({ id: timeblocks.id });
  if (!deleted.length) throw new HttpError(404, 'Block not found');
});
