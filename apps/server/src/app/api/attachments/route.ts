import { imageTypes, MAX_IMAGE_BYTES, type Attachment } from '@helix-study/shared';
import { z } from 'zod';
import { db, schema } from '../../../db';
import { authed, HttpError, query } from '../../../lib/http';
import { liveNote } from '../notes/note';

const { attachments, notes } = schema;

const params = z.object({
  noteId: z.uuid().optional(),
  filename: z.string().trim().min(1).max(255).default('image'),
});

/** Uploads an image: its bytes are the body, its type the Content-Type. */
export const POST = authed(async (req, user): Promise<Attachment> => {
  const { noteId, filename } = query(req, params);
  const mimeType = req.headers.get('content-type')?.split(';')[0]!.trim() ?? '';
  if (!(imageTypes as readonly string[]).includes(mimeType)) throw new HttpError(415, 'Only PNG, JPEG and SVG images');
  if (Number(req.headers.get('content-length') ?? 0) > MAX_IMAGE_BYTES) throw new HttpError(413, 'Image too large (4 MB at most)');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'Image too large (4 MB at most)');
  if (!bytes.length) throw new HttpError(400, 'Empty image');
  if (noteId) {
    const [note] = await db().select({ id: notes.id }).from(notes).where(liveNote(noteId, user.id)).limit(1);
    if (!note) throw new HttpError(404, 'Note not found');
  }
  const [row] = await db()
    .insert(attachments)
    .values({ userId: user.id, noteId: noteId ?? null, filename, mimeType, sizeBytes: bytes.length, data: Buffer.from(bytes) })
    .returning({
      id: attachments.id,
      noteId: attachments.noteId,
      filename: attachments.filename,
      mimeType: attachments.mimeType,
      sizeBytes: attachments.sizeBytes,
    });
  return row!;
});
