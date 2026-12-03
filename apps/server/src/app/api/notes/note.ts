import { noteLinks, type Block, type Note, type NoteSummary } from '@helix-study/shared';
import { and, eq, isNull, type SQL } from 'drizzle-orm';
import { db, schema } from '../../../db';

const { notes } = schema;

export const summaryColumns = {
  id: notes.id,
  title: notes.title,
  folderId: notes.folderId,
  updatedAt: notes.updatedAt,
  pinned: notes.pinned,
  preview: notes.preview,
};

export const noteColumns = { ...summaryColumns, blocks: notes.blocks };

export const toSummary = <T extends Omit<NoteSummary, 'updatedAt'> & { updatedAt: Date }>(row: T) => ({
  ...row,
  updatedAt: row.updatedAt.toISOString(),
});
export const toNote = (row: Omit<Note, 'updatedAt'> & { updatedAt: Date }): Note => toSummary(row);

/** The user's note, if it isn't in the trash. */
export const liveNote = (id: string, userId: string): SQL =>
  and(eq(notes.id, id), eq(notes.userId, userId), isNull(notes.deletedAt))!;

/** Rebuilds the [[Title]] links of a note from its blocks. */
export async function saveLinks(userId: string, sourceId: string, blocks: Block[]): Promise<void> {
  const titles = [...new Set(noteLinks(blocks).map((t) => t.toLowerCase()))];
  await db().transaction(async (tx) => {
    await tx.delete(schema.noteLinks).where(eq(schema.noteLinks.sourceId, sourceId));
    if (titles.length) await tx.insert(schema.noteLinks).values(titles.map((title) => ({ userId, sourceId, title })));
  });
}
