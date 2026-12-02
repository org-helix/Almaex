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

type Owned = typeof schema.goals | typeof schema.tasks | typeof schema.systems;

/** Throws 404 unless the row exists and belongs to the user (a goal of a task, a task of a block…). */
export async function mustOwn(table: Owned, userId: string, id: string | null | undefined): Promise<void> {
  if (id == null) return;
  const [row] = await db()
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.id, id), eq(table.userId, userId)))
    .limit(1);
  if (!row) throw new HttpError(404, 'Not found');
}

export const iso = (d: Date | null): string | null => d?.toISOString() ?? null;
