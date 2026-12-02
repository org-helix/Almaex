import type { Folder, FolderContent, Note, NoteSummary, TrashedNote } from '@helix-study/shared';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import * as folder from './app/api/folders/[id]/route';
import * as folders from './app/api/folders/route';
import * as note from './app/api/notes/[id]/route';
import * as restore from './app/api/notes/[id]/restore/route';
import * as recent from './app/api/notes/recent/route';
import * as notes from './app/api/notes/route';
import * as trashItem from './app/api/trash/[id]/route';
import * as trash from './app/api/trash/route';
import { schema, type Db } from './db';
import { call, freshDb, newUser } from './test/api';

let db: Db;
let token = '';
let eve = '';

beforeAll(async () => {
  db = await freshDb();
  token = await newUser(db, 'Ada');
  eve = await newUser(db, 'Eve');
});

const make = async (title: string, folderId: string | null = null, text = '') =>
  (
    await call<Note>(notes.POST, {
      token,
      body: { title, folderId, blocks: text ? [{ id: 'a', type: 'paragraph', text }] : [] },
    })
  ).data;

describe('previews and pins', () => {
  it('keeps a plain-text preview of each note', async () => {
    const n = await make('Cours', null, 'Le **cœur** a quatre cavités.');
    expect(n.preview).toBe('Le cœur a quatre cavités.');
    const patched = await call<Note>(note.PATCH, {
      token,
      params: { id: n.id },
      body: { blocks: [{ id: 'b', type: 'h1', text: 'Anatomie' }, { id: 'c', type: 'drawing', text: '{"aspect":1,"strokes":[]}' }] },
    });
    expect(patched.data.preview).toBe('Anatomie');
  });

  it('lists pinned notes first, and pinning is not an edit', async () => {
    const old = await make('Ancienne');
    await make('Nouvelle');
    const before = (await call<Note>(note.GET, { token, params: { id: old.id } })).data.updatedAt;
    const pinned = await call<Note>(note.PATCH, { token, params: { id: old.id }, body: { pinned: true } });
    expect(pinned.data.updatedAt).toBe(before);
    const root = await call<FolderContent>(folder.GET, { token, params: { id: 'root' } });
    expect(root.data.notes[0]).toMatchObject({ title: 'Ancienne', pinned: true });
  });
});

describe('recent notes', () => {
  it('come from every folder, with the folder name', async () => {
    const maths = (await call<Folder>(folders.POST, { token, body: { name: 'Maths' } })).data;
    await make('Intégrales', maths.id);
    const list = await call<NoteSummary[]>(recent.GET, { token });
    expect(list.data.find((n) => n.title === 'Intégrales')).toMatchObject({ folderName: 'Maths' });
    expect((await call<NoteSummary[]>(recent.GET, { token: eve })).data).toEqual([]);
  });

  it('can move a note to a folder, not to someone else’s', async () => {
    const n = await make('À ranger');
    const mine = (await call<Folder[]>(folders.GET, { token })).data.find((f) => f.name === 'Maths')!;
    expect((await call<Note>(note.PATCH, { token, params: { id: n.id }, body: { folderId: mine.id } })).data.folderId).toBe(mine.id);
    const evesFolder = (await call<Folder>(folders.POST, { token: eve, body: { name: 'Eve' } })).data;
    expect((await call(note.PATCH, { token, params: { id: n.id }, body: { folderId: evesFolder.id } })).status).toBe(404);
  });
});

describe('trash', () => {
  it('keeps deleted notes until restored or emptied', async () => {
    const n = await make('Brouillon', null, 'texte');
    expect((await call(note.DELETE, { token, params: { id: n.id } })).status).toBe(200);
    expect((await call(note.GET, { token, params: { id: n.id } })).status).toBe(404);
    const root = await call<FolderContent>(folder.GET, { token, params: { id: 'root' } });
    expect(root.data.notes.some((x) => x.id === n.id)).toBe(false);

    const bin = await call<TrashedNote[]>(trash.GET, { token });
    expect(bin.data.map((x) => x.title)).toContain('Brouillon');
    expect((await call<TrashedNote[]>(trash.GET, { token: eve })).data).toEqual([]);

    expect((await call<Note>(restore.POST, { token, params: { id: n.id }, body: {} })).data.title).toBe('Brouillon');
    expect((await call(note.GET, { token, params: { id: n.id } })).status).toBe(200);
    // Only notes in the trash can be deleted for good.
    expect((await call(trashItem.DELETE, { token, params: { id: n.id } })).status).toBe(404);

    await call(note.DELETE, { token, params: { id: n.id } });
    expect((await call(trashItem.DELETE, { token: eve, params: { id: n.id } })).status).toBe(404);
    expect((await call(trashItem.DELETE, { token, params: { id: n.id } })).status).toBe(200);
  });

  it('sends the notes of a deleted folder, subfolders included, to the trash', async () => {
    const course = (await call<Folder>(folders.POST, { token, body: { name: 'Bio' } })).data;
    const sub = (await call<Folder>(folders.POST, { token, body: { name: 'TD', parentId: course.id } })).data;
    const a = await make('Cellule', course.id);
    const b = await make('TD 1', sub.id);
    const deleted = await call<{ trashed: number }>(folder.DELETE, { token, params: { id: course.id } });
    expect(deleted.data.trashed).toBe(2);
    const bin = (await call<TrashedNote[]>(trash.GET, { token })).data.map((x) => x.id);
    expect(bin).toEqual(expect.arrayContaining([a.id, b.id]));
    // Restored at the top level, since their folder is gone.
    expect((await call<Note>(restore.POST, { token, params: { id: b.id }, body: {} })).data.folderId).toBeNull();
  });

  it('forgets notes after 30 days, and empties on demand', async () => {
    const old = await make('Vieille');
    await call(note.DELETE, { token, params: { id: old.id } });
    await db.update(schema.notes).set({ deletedAt: new Date(Date.now() - 31 * 864e5) }).where(eq(schema.notes.id, old.id));
    expect((await call<TrashedNote[]>(trash.GET, { token })).data.some((x) => x.id === old.id)).toBe(false);

    const emptied = await call<{ deleted: number }>(trash.DELETE, { token });
    expect(emptied.data.deleted).toBeGreaterThan(0);
    expect((await call<TrashedNote[]>(trash.GET, { token })).data).toEqual([]);
  });
});
