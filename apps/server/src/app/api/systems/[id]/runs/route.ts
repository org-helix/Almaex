import type { Run } from '@helix-study/shared';
import { db, schema } from '../../../../../db';
import { authed, uuidParam } from '../../../../../lib/http';
import { mustOwn } from '../../../../../lib/owner';
import { runColumns, toRun } from '../../../../../lib/rows';

/** Starts a run of the system. */
export const POST = authed(async (_req, user, { id }): Promise<Run> => {
  const systemId = uuidParam(id);
  await mustOwn(schema.systems, user.id, systemId);
  const [row] = await db().insert(schema.runs).values({ systemId, userId: user.id }).returning(runColumns);
  return toRun(row!);
});
