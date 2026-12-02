import { goalCreateSchema, type Goal } from '@helix-study/shared';
import { asc, eq, sql } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { authed, body } from '../../../lib/http';
import { goalColumns } from '../../../lib/rows';

const { goals, tasks } = schema;

/** Goals with how many of their tasks are done, open ones first. */
export const GET = authed(async (_req, user): Promise<Goal[]> =>
  db()
    .select({
      ...goalColumns,
      tasksTotal: sql<number>`count(${tasks.id})::int`,
      tasksDone: sql<number>`count(${tasks.id}) filter (where ${tasks.done})::int`,
    })
    .from(goals)
    .leftJoin(tasks, eq(tasks.goalId, goals.id))
    .where(eq(goals.userId, user.id))
    .groupBy(goals.id)
    .orderBy(asc(goals.done), asc(goals.createdAt)),
);

export const POST = authed(async (req, user): Promise<Goal> => {
  const input = await body(req, goalCreateSchema);
  const [row] = await db().insert(goals).values({ ...input, userId: user.id }).returning(goalColumns);
  return { ...row!, tasksTotal: 0, tasksDone: 0 };
});
