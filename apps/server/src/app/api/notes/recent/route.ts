import type { NoteSummary } from '@helix-study/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed } from '../../../../lib/http';
import { summaryColumns, toSummary } from '../note';

const { notes, folders } = schema;
const LIMIT = 50;

/** The last notes written, from every folder, pinned ones first. */
export const GET = authed(async (_req, user): Promise<NoteSummary[]> => {
  const rows = await db()
    .select({ ...summaryColumns, folderName: folders.name })
    .from(notes)
    .leftJoin(folders, eq(folders.id, notes.folderId))
    .where(and(eq(notes.userId, user.id), isNull(notes.deletedAt)))
    .orderBy(desc(notes.pinned), desc(notes.updatedAt))
    .limit(LIMIT);
  return rows.map(toSummary);
});
