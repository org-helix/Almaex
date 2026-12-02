import { noteCreateSchema, notePreview, type Note } from '@helix-study/shared';
import { db, schema } from '../../../db';
import { authed, body } from '../../../lib/http';
import { ownFolder } from '../../../lib/owner';
import { noteColumns, toNote } from './note';

export const POST = authed(async (req, user): Promise<Note> => {
  const input = await body(req, noteCreateSchema);
  await ownFolder(user.id, input.folderId);
  const [row] = await db()
    .insert(schema.notes)
    .values({ ...input, preview: notePreview(input.blocks), userId: user.id })
    .returning(noteColumns);
  return toNote(row!);
});
