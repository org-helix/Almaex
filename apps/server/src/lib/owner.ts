import { and, eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { HttpError } from './http';

/** The folder, if it belongs to the user: a parent or a note's folder can't be someone else's. */
export async function ownFolder(userId: string, folderId: string | null) {
  if (folderId === null) return null;
  const { folders } = schema;
  const [row] = await db()
    .select({ id: folders.id, name: folders.name, parentId: folders.parentId })
    .from(folders)
    .where(and(eq(folders.id, folderId), eq(folders.userId, userId)))
    .limit(1);
  if (!row) throw new HttpError(404, 'Folder not found');
  return row;
}
