import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed, HttpError, uuidParam } from '../../../../lib/http';

const { attachments } = schema;

const own = (id: string, userId: string) => and(eq(attachments.id, uuidParam(id)), eq(attachments.userId, userId));

/** The image's bytes. */
export const GET = authed(async (_req, user, { id }) => {
  const [row] = await db()
    .select({ mimeType: attachments.mimeType, data: attachments.data })
    .from(attachments)
    .where(own(id, user.id))
    .limit(1);
  if (!row) throw new HttpError(404, 'Image not found');
  return new Response(new Uint8Array(row.data), {
    headers: {
      'Content-Type': row.mimeType,
      // An SVG can hold scripts: never run them.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=31536000, immutable',
    },
  });
});

export const DELETE = authed(async (_req, user, { id }) => {
  const removed = await db().delete(attachments).where(own(id, user.id)).returning({ id: attachments.id });
  if (!removed.length) throw new HttpError(404, 'Image not found');
});
