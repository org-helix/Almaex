import type { NoteLink } from '@helix-study/shared';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db, schema } from '../../../../db';
import { authed } from '../../../../lib/http';

const { notes, noteLinks } = schema;

export interface NoteGraph {
  notes: { id: string; title: string }[];
  links: NoteLink[];
}

/** Every note outside the trash and the [[links]] between them (titles match without case). */
export const GET = authed(async (_req, user): Promise<NoteGraph> => {
  const target = alias(notes, 'target');
  const [nodes, links] = await Promise.all([
    db()
      .select({ id: notes.id, title: notes.title })
      .from(notes)
      .where(and(eq(notes.userId, user.id), isNull(notes.deletedAt))),
    db()
      .selectDistinct({ sourceId: noteLinks.sourceId, targetId: target.id })
      .from(noteLinks)
      .innerJoin(notes, eq(notes.id, noteLinks.sourceId))
      .innerJoin(target, and(eq(target.userId, user.id), eq(sql`lower(${target.title})`, noteLinks.title)))
      .where(
        and(eq(noteLinks.userId, user.id), isNull(notes.deletedAt), isNull(target.deletedAt), ne(target.id, notes.id)),
      ),
  ]);
  return { notes: nodes, links };
});
