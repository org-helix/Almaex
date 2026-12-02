import { and, eq, isNotNull } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed, HttpError, uuidParam } from '../../../../lib/http';

const { notes } = schema;

/** Deletes one note of the trash, for good. Notes outside the trash can't be deleted this way. */
export const DELETE = authed(async (_req, user, { id }) => {
  const deleted = await db()
    .delete(notes)
    .where(and(eq(notes.id, uuidParam(id)), eq(notes.userId, user.id), isNotNull(notes.deletedAt)))
    .returning({ id: notes.id });
  if (!deleted.length) throw new HttpError(404, 'Note not found in the trash');
});
