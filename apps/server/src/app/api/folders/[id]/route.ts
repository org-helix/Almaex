import { folderPatchSchema, type Folder, type FolderContent } from '@helix-study/shared';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed, body, HttpError, uuidParam } from '../../../../lib/http';
import { ownFolder } from '../../../../lib/owner';
import { summaryColumns, toSummary } from '../../notes/note';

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
      .select(summaryColumns)
      .from(notes)
      .where(
        and(eq(notes.userId, user.id), isNull(notes.deletedAt), folderId ? eq(notes.folderId, folderId) : isNull(notes.folderId)),
      )
      .orderBy(desc(notes.pinned), desc(notes.updatedAt)),
  ]);
  return {
    folder,
    folders: subfolders,
    notes: noteList.map(toSummary),
  };
});

export const PATCH = authed(async (req, user, { id }): Promise<Folder> => {
  const changes = await body(req, folderPatchSchema);
  const folderId = uuidParam(id);
  return db().transaction(async (tx) => {
    if (changes.parentId !== undefined && changes.parentId !== null) {
      // Serialize moves for an account, including two moves that together would form a cycle.
      await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, user.id)).for('update');
      const tree = await tx.select({ id: folders.id, parentId: folders.parentId })
        .from(folders).where(eq(folders.userId, user.id));
      const parents = new Map(tree.map((folder) => [folder.id, folder.parentId]));
      let parent: string | null = changes.parentId;
      while (parent !== null) {
        if (parent === folderId) throw new HttpError(400, 'A folder cannot contain itself');
        const next = parents.get(parent);
        if (next === undefined) throw new HttpError(404, 'Folder not found');
        parent = next;
      }
    }
    const [row] = await tx.update(folders).set(changes)
      .where(and(eq(folders.id, folderId), eq(folders.userId, user.id)))
      .returning({ id: folders.id, name: folders.name, parentId: folders.parentId });
    if (!row) throw new HttpError(404, 'Folder not found');
    return row;
  });
});

/**
 * Deletes the folder and its subfolders. Their notes go to the trash first, at the top level,
 * so deleting a folder never loses a note for good.
 */
export const DELETE = authed(async (_req, user, { id }) => {
  const folderId = uuidParam(id);
  await ownFolder(user.id, folderId);
  const trashed = await db().transaction(async (tx) => {
    const moved = await tx.execute<{ id: string }>(sql`
      with recursive tree(id) as (
        select ${folderId}::uuid
        union all
        select f.id from ${folders} f join tree on f.parent_id = tree.id
      )
      update ${notes}
      set folder_id = null, deleted_at = coalesce(deleted_at, now())
      where user_id = ${user.id} and folder_id in (select id from tree)
      returning id`);
    await tx.delete(folders).where(and(eq(folders.id, folderId), eq(folders.userId, user.id)));
    return moved;
  });
  // postgres-js returns the rows as an array, PGlite (dev, tests) as { rows }.
  const rows = Array.isArray(trashed) ? trashed : (trashed as unknown as { rows: unknown[] }).rows;
  return { trashed: rows.length };
});
