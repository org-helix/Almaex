import { taskPatchSchema, type Task } from '@helix-study/shared';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed, body, HttpError, uuidParam } from '../../../../lib/http';
import { mustOwn } from '../../../../lib/owner';
import { taskColumns, toTask } from '../../../../lib/rows';

const { tasks } = schema;
const mine = (id: string | undefined, userId: string) => and(eq(tasks.id, uuidParam(id)), eq(tasks.userId, userId));

export const PATCH = authed(async (req, user, { id }): Promise<Task> => {
  const changes = await body(req, taskPatchSchema);
  await mustOwn(schema.goals, user.id, changes.goalId);
  const doneAt = changes.done === undefined ? {} : { doneAt: changes.done ? new Date() : null };
  const [row] = await db()
    .update(tasks)
    .set({ ...changes, ...doneAt })
    .where(mine(id, user.id))
    .returning(taskColumns);
  if (!row) throw new HttpError(404, 'Task not found');
  return toTask(row);
});

export const DELETE = authed(async (_req, user, { id }) => {
  const deleted = await db().delete(tasks).where(mine(id, user.id)).returning({ id: tasks.id });
  if (!deleted.length) throw new HttpError(404, 'Task not found');
});
