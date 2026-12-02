import { folderPatchSchema, type Folder, type FolderContent } from '@helix-study/shared';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed, body, HttpError, uuidParam } from '../../../../lib/http';
import { ownFolder } from '../../../../lib/owner';

const { folders, notes } = schema;

/** The subfolders and notes of a folder; `root` is the top level. */
export const GET = authed(async (_req, user, { id }): Promise<FolderContent> => {
  const folderId = id === 'root' ? null : uuidParam(id);
  const folder = await ownFolder(user.id, folderId);
  const [subfolders, noteList] = await Promise.all([
    db()
      .select({ id: folders.id, name: folders.name, parentId: folders.parentId })
      .from(folders)
      .where(and(eq(folders.userId, user.id), folderId ? eq(folders.parentId, folderId) : isNull(folders.parentId)))
      .orderBy(asc(folders.name)),
    db()
      .select({ id: notes.id, title: notes.title, folderId: notes.folderId, updatedAt: notes.updatedAt })
      .from(notes)
      .where(and(eq(notes.userId, user.id), folderId ? eq(notes.folderId, folderId) : isNull(notes.folderId)))
      .orderBy(desc(notes.updatedAt)),
  ]);
  return {
    folder,
    folders: subfolders,
    notes: noteList.map((n) => ({ ...n, updatedAt: n.updatedAt.toISOString() })),
  };
});

export const PATCH = authed(async (req, user, { id }): Promise<Folder> => {
  const changes = await body(req, folderPatchSchema);
  const [row] = await db()
    .update(folders)
    .set(changes)
    .where(and(eq(folders.id, uuidParam(id)), eq(folders.userId, user.id)))
    .returning({ id: folders.id, name: folders.name, parentId: folders.parentId });
  if (!row) throw new HttpError(404, 'Folder not found');
  return row;
});

/** Deletes the folder with everything in it (the foreign keys cascade). */
export const DELETE = authed(async (_req, user, { id }) => {
  const deleted = await db()
    .delete(folders)
    .where(and(eq(folders.id, uuidParam(id)), eq(folders.userId, user.id)))
    .returning({ id: folders.id });
  if (!deleted.length) throw new HttpError(404, 'Folder not found');
});
