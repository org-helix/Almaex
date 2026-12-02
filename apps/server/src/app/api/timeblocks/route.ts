import { rangeSchema, timeblockCreateSchema, type Timeblock } from '@helix-study/shared';
import { and, asc, eq, gt, lt } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { authed, body, query } from '../../../lib/http';
import { mustOwn } from '../../../lib/owner';
import { blockColumns, toBlock } from '../../../lib/rows';

const { timeblocks } = schema;


/** The blocks that overlap [from, to). */
export const GET = authed(async (req, user): Promise<Timeblock[]> => {
  const { from, to } = query(req, rangeSchema);
  const rows = await db()
    .select(blockColumns)
    .from(timeblocks)
    .where(and(eq(timeblocks.userId, user.id), lt(timeblocks.start, new Date(to)), gt(timeblocks.end, new Date(from))))
    .orderBy(asc(timeblocks.start));
  return rows.map(toBlock);
});

export const POST = authed(async (req, user): Promise<Timeblock> => {
  const input = await body(req, timeblockCreateSchema);
  await mustOwn(schema.tasks, user.id, input.taskId);
  const [row] = await db()
    .insert(timeblocks)
    .values({ ...input, start: new Date(input.start), end: new Date(input.end), userId: user.id })
    .returning(blockColumns);
  return toBlock(row!);
});
