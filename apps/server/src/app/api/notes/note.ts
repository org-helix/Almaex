import type { Note } from '@helix-study/shared';
import { schema } from '../../../db';

const { notes } = schema;

export const noteColumns = {
  id: notes.id,
  title: notes.title,
  folderId: notes.folderId,
  blocks: notes.blocks,
  updatedAt: notes.updatedAt,
};

export const toNote = (row: Omit<Note, 'updatedAt'> & { updatedAt: Date }): Note => ({
  ...row,
  updatedAt: row.updatedAt.toISOString(),
});
