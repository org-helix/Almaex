import { taskCreateSchema, type Task } from '@helix-study/shared';
import { asc, eq, sql } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { authed, body } from '../../../lib/http';
import { mustOwn } from '../../../lib/owner';
import { taskColumns as columns, toTask } from '../../../lib/rows';

const { tasks } = schema;


/** Every task: open ones by due date (undated last), then done ones. */
export const GET = authed(async (_req, user): Promise<Task[]> => {
  const rows = await db()
    .select(columns)
    .from(tasks)
    .where(eq(tasks.userId, user.id))
    .orderBy(asc(tasks.done), sql`${tasks.due} asc nulls last`, asc(tasks.createdAt));
  return rows.map(toTask);
});

export const POST = authed(async (req, user): Promise<Task> => {
  const input = await body(req, taskCreateSchema);
  await mustOwn(schema.goals, user.id, input.goalId);
  const [row] = await db().insert(tasks).values({ ...input, userId: user.id }).returning(columns);
  return toTask(row!);
});
