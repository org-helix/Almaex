import type { Note } from '@helix-study/shared';
import { and, eq, isNotNull } from 'drizzle-orm';
import { db, schema } from '../../../../../db';
import { authed, HttpError, uuidParam } from '../../../../../lib/http';
import { noteColumns, toNote } from '../../note';

const { notes } = schema;

/** Takes a note out of the trash, into its folder (or the top level if the folder is gone). */
export const POST = authed(async (_req, user, { id }): Promise<Note> => {
  const [row] = await db()
    .update(notes)
    .set({ deletedAt: null })
    .where(and(eq(notes.id, uuidParam(id)), eq(notes.userId, user.id), isNotNull(notes.deletedAt)))
    .returning(noteColumns);
  if (!row) throw new HttpError(404, 'Note not found in the trash');
  return toNote(row);
});
