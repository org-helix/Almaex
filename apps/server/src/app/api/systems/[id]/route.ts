import { systemPatchSchema, type SystemDetail } from '@helix-study/shared';
import { and, desc, eq } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed, body, HttpError, uuidParam } from '../../../../lib/http';
import { runColumns, systemColumns, toRun } from '../../../../lib/rows';

const { systems, runs } = schema;
const mine = (id: string | undefined, userId: string) => and(eq(systems.id, uuidParam(id)), eq(systems.userId, userId));
const HISTORY = 100;

/** The system with its last runs, newest first. */
export const GET = authed(async (_req, user, { id }): Promise<SystemDetail> => {
  const [system] = await db().select(systemColumns).from(systems).where(mine(id, user.id)).limit(1);
  if (!system) throw new HttpError(404, 'System not found');
  const history = (
    await db().select(runColumns).from(runs).where(eq(runs.systemId, system.id)).orderBy(desc(runs.startedAt)).limit(HISTORY)
  ).map(toRun);
  return {
    ...system,
    history,
    runs: history.filter((r) => r.finishedAt).length,
    lastRunAt: history[0]?.startedAt ?? null,
  };
});

/** Edits keep past runs: their answers stay attached to the step ids that still exist. */
export const PATCH = authed(async (req, user, { id }) => {
  const changes = await body(req, systemPatchSchema);
  const [row] = await db().update(systems).set(changes).where(mine(id, user.id)).returning(systemColumns);
  if (!row) throw new HttpError(404, 'System not found');
  return row;
});

/** Deletes the system and its runs. */
export const DELETE = authed(async (_req, user, { id }) => {
  const deleted = await db().delete(systems).where(mine(id, user.id)).returning({ id: systems.id });
  if (!deleted.length) throw new HttpError(404, 'System not found');
});
