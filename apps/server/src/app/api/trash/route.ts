import { TRASH_DAYS, type TrashedNote } from '@helix-study/shared';
import { and, desc, eq, isNotNull, lt } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { authed } from '../../../lib/http';

const { notes } = schema;
const trashed = (userId: string) => and(eq(notes.userId, userId), isNotNull(notes.deletedAt));

/** The notes in the trash, newest first. Those older than 30 days are deleted first. */
export const GET = authed(async (_req, user): Promise<TrashedNote[]> => {
  const expired = new Date(Date.now() - TRASH_DAYS * 864e5);
  await db().delete(notes).where(and(trashed(user.id), lt(notes.deletedAt, expired)));
  const rows = await db()
    .select({ id: notes.id, title: notes.title, preview: notes.preview, deletedAt: notes.deletedAt })
    .from(notes)
    .where(trashed(user.id))
    .orderBy(desc(notes.deletedAt));
  return rows.map((r) => ({ ...r, deletedAt: r.deletedAt!.toISOString() }));
});

/** Empties the trash, for good. */
export const DELETE = authed(async (_req, user) => {
  const deleted = await db().delete(notes).where(trashed(user.id)).returning({ id: notes.id });
  return { deleted: deleted.length };
});
