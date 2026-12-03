import { notePatchSchema, notePreview, type Note } from '@helix-study/shared';
import { db, schema } from '../../../../db';
import { authed, body, HttpError, uuidParam } from '../../../../lib/http';
import { ownFolder } from '../../../../lib/owner';
import { liveNote, noteColumns, saveLinks, toNote } from '../note';

const { notes } = schema;

export const GET = authed(async (_req, user, { id }): Promise<Note> => {
  const [row] = await db().select(noteColumns).from(notes).where(liveNote(uuidParam(id), user.id)).limit(1);
  if (!row) throw new HttpError(404, 'Note not found');
  return toNote(row);
});

export const PATCH = authed(async (req, user, { id }): Promise<Note> => {
  const changes = await body(req, notePatchSchema);
  if (changes.folderId !== undefined) await ownFolder(user.id, changes.folderId);
  const preview = changes.blocks ? { preview: notePreview(changes.blocks) } : {};
  // Pinning or moving a note doesn't make it "modified".
  const touched = changes.blocks !== undefined || changes.title !== undefined ? { updatedAt: new Date() } : {};
  const [row] = await db()
    .update(notes)
    .set({ ...changes, ...preview, ...touched })
    .where(liveNote(uuidParam(id), user.id))
    .returning(noteColumns);
  if (!row) throw new HttpError(404, 'Note not found');
  if (changes.blocks) await saveLinks(user.id, row.id, changes.blocks);
  return toNote(row);
});

/** Moves the note to the trash; it is deleted for good after 30 days (see /api/trash). */
export const DELETE = authed(async (_req, user, { id }) => {
  const moved = await db()
    .update(notes)
    .set({ deletedAt: new Date() })
    .where(liveNote(uuidParam(id), user.id))
    .returning({ id: notes.id });
  if (!moved.length) throw new HttpError(404, 'Note not found');
});
