import { notePatchSchema, type Note } from '@helix-study/shared';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed, body, HttpError, uuidParam } from '../../../../lib/http';
import { ownFolder } from '../../../../lib/owner';
import { noteColumns, toNote } from '../note';

const { notes } = schema;
const mine = (id: string, userId: string) => and(eq(notes.id, uuidParam(id)), eq(notes.userId, userId));

export const GET = authed(async (_req, user, { id }): Promise<Note> => {
  const [row] = await db().select(noteColumns).from(notes).where(mine(id!, user.id)).limit(1);
  if (!row) throw new HttpError(404, 'Note not found');
  return toNote(row);
});

export const PATCH = authed(async (req, user, { id }): Promise<Note> => {
  const changes = await body(req, notePatchSchema);
  if (changes.folderId !== undefined) await ownFolder(user.id, changes.folderId);
  const [row] = await db()
    .update(notes)
    .set({ ...changes, updatedAt: new Date() })
    .where(mine(id!, user.id))
    .returning(noteColumns);
  if (!row) throw new HttpError(404, 'Note not found');
  return toNote(row);
});

export const DELETE = authed(async (_req, user, { id }) => {
  const deleted = await db().delete(notes).where(mine(id!, user.id)).returning({ id: notes.id });
  if (!deleted.length) throw new HttpError(404, 'Note not found');
});
