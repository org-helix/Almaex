import { systemCreateSchema, type System } from '@helix-study/shared';
import { asc, eq, sql } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { authed, body } from '../../../lib/http';
import { systemColumns } from '../../../lib/rows';

const { systems, runs } = schema;

/** The user's systems, with how many runs were finished and when the last one started. */
export const GET = authed(async (_req, user): Promise<System[]> => {
  const rows = await db()
    .select({
      ...systemColumns,
      runs: sql<number>`count(${runs.finishedAt})::int`,
      lastRunAt: sql<string | null>`max(${runs.startedAt})`,
    })
    .from(systems)
    .leftJoin(runs, eq(runs.systemId, systems.id))
    .where(eq(systems.userId, user.id))
    .groupBy(systems.id)
    .orderBy(asc(systems.createdAt));
  // max() comes back as the database's text for a timestamp: make it ISO like every other date.
  return rows.map((r) => ({ ...r, lastRunAt: r.lastRunAt ? new Date(r.lastRunAt).toISOString() : null }));
});

export const POST = authed(async (req, user): Promise<System> => {
  const input = await body(req, systemCreateSchema);
  const [row] = await db().insert(systems).values({ ...input, userId: user.id }).returning(systemColumns);
  return { ...row!, runs: 0, lastRunAt: null };
});
