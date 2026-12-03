import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../../../db';
import { authed, HttpError, query } from '../../../../lib/http';

const { notes } = schema;

/** The note a [[Title]] link opens: same title without case, the latest one if several. */
export const GET = authed(async (req, user): Promise<{ id: string }> => {
  const { title } = query(req, z.object({ title: z.string().trim().min(1).max(200) }));
  const [row] = await db()
    .select({ id: notes.id })
    .from(notes)
    .where(and(eq(notes.userId, user.id), isNull(notes.deletedAt), eq(sql`lower(${notes.title})`, title.toLowerCase())))
    .orderBy(desc(notes.updatedAt))
    .limit(1);
  if (!row) throw new HttpError(404, 'Note not found');
  return row;
});
