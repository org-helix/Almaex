import type { FolderContent, Health, Note, Session } from '@helix-study/shared';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import * as folder from './app/api/folders/[id]/route';
import * as folders from './app/api/folders/route';
import * as health from './app/api/health/route';
import * as login from './app/api/auth/login/route';
import * as logout from './app/api/auth/logout/route';
import * as me from './app/api/me/route';
import * as note from './app/api/notes/[id]/route';
import * as notes from './app/api/notes/route';
import * as setup from './app/api/setup/route';

type Handler = (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;

/** Calls a route handler as Next.js would. */
async function call<T = unknown>(
  handler: Handler,
  { token, body, params = {} }: { token?: string; body?: unknown; params?: Record<string, string> } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const req = new Request('http://test/', {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await handler(req, { params: Promise.resolve(params) });
  return { status: res.status, data: (await res.json()) as T };
}

const owner = { name: 'Ada', email: 'Ada@Example.com', password: 'correct horse' };
let token = '';

beforeAll(async () => {
  const db = createDb('pglite:memory://');
  // shortcut: createDb hides the PGlite type; the migrator only needs Drizzle's dialect.
  await migrate(db as never, { migrationsFolder: `${import.meta.dirname}/../drizzle` });
  (globalThis as { helixDb?: unknown }).helixDb = db;
});

describe('setup and accounts', () => {
  it('reports a fresh server', async () => {
    const { data } = await call<Health>(health.GET);
    expect(data).toMatchObject({ app: 'helix-study', needsSetup: true });
  });

  it('creates the owner once', async () => {
    const first = await call<Session>(setup.POST, { body: owner });
    expect(first.status).toBe(200);
    expect(first.data.user).toMatchObject({ name: 'Ada', email: 'ada@example.com', profile: null });
    expect(first.data.user).not.toHaveProperty('passwordHash');
    token = first.data.token;

    const again = await call(setup.POST, { body: { ...owner, email: 'eve@example.com' } });
    expect(again.status).toBe(409);
    expect((await call<Health>(health.GET)).data.needsSetup).toBe(false);
  });

  it('rejects bad input', async () => {
    const { status, data } = await call<{ error: string }>(setup.POST, { body: { ...owner, password: 'short' } });
    expect(status).toBe(400);
    expect(data.error).toMatch(/password/);
  });

  it('signs in, and out', async () => {
    expect((await call(login.POST, { body: { email: owner.email, password: 'wrong' } })).status).toBe(401);
    expect((await call(login.POST, { body: { email: 'nobody@example.com', password: 'x' } })).status).toBe(401);
    const ok = await call<Session>(login.POST, { body: { email: 'ADA@example.com', password: owner.password } });
    expect(ok.status).toBe(200);
    expect((await call(me.GET, { token: ok.data.token })).status).toBe(200);
    await call(logout.POST, { token: ok.data.token, body: {} });
    expect((await call(me.GET, { token: ok.data.token })).status).toBe(401);
    expect((await call(me.GET)).status).toBe(401);
  });

  it('slows down password guessing', async () => {
    const guess = () => call(login.POST, { body: { email: 'target@example.com', password: 'guess' } });
    for (let i = 0; i < 10; i++) expect((await guess()).status).toBe(401);
    expect((await guess()).status).toBe(429);
  });

  it('saves the profile', async () => {
    const profile = { level: 'bachelor', field: 'Biologie', subjects: ['Chimie'], goals: ['revise'] };
    const { data } = await call(me.PATCH, { token, body: { profile } });
    expect(data).toMatchObject({ profile });
    expect((await call(me.PATCH, { token, body: { profile: { level: 'wizard' } } })).status).toBe(400);
  });
});

describe('folders and notes', () => {
  it('creates, lists, edits and deletes', async () => {
    const course = await call<{ id: string }>(folders.POST, { token, body: { name: 'Cours' } });
    const sub = await call<{ id: string }>(folders.POST, { token, body: { name: 'TD', parentId: course.data.id } });
    const created = await call<Note>(notes.POST, { token, body: { folderId: sub.data.id, title: 'TD 1' } });
    expect(created.data.blocks).toEqual([]);

    const root = await call<FolderContent>(folder.GET, { token, params: { id: 'root' } });
    expect(root.data.folders.map((f) => f.name)).toEqual(['Cours']);
    const inSub = await call<FolderContent>(folder.GET, { token, params: { id: sub.data.id } });
    expect(inSub.data.folder?.name).toBe('TD');
    expect(inSub.data.notes.map((n) => n.title)).toEqual(['TD 1']);

    const blocks = [{ id: 'a', type: 'todo', text: 'Exercice 1', checked: true }];
    const id = created.data.id;
    const patched = await call<Note>(note.PATCH, { token, params: { id }, body: { blocks } });
    expect(patched.data.blocks).toEqual(blocks);
    expect((await call<Note>(note.GET, { token, params: { id } })).data.title).toBe('TD 1');

    // Deleting a folder deletes what is inside it.
    expect((await call(folder.DELETE, { token, params: { id: course.data.id } })).status).toBe(200);
    expect((await call(note.GET, { token, params: { id } })).status).toBe(404);
  });

  it('keeps users apart', async () => {
    const mine = await call<{ id: string }>(folders.POST, { token, body: { name: 'Privé' } });
    const db = (globalThis as unknown as { helixDb: import('./db').Db }).helixDb;
    const { hashPassword, createSession } = await import('./lib/auth');
    const { schema } = await import('./db');
    const [eve] = await db
      .insert(schema.users)
      .values({ name: 'Eve', email: 'eve@example.com', passwordHash: await hashPassword('x'.repeat(8)) })
      .returning();
    const eveToken = await createSession(eve!.id);

    expect((await call(folder.GET, { token: eveToken, params: { id: mine.data.id } })).status).toBe(404);
    expect((await call(folder.DELETE, { token: eveToken, params: { id: mine.data.id } })).status).toBe(404);
    // Nor can a note be put in someone else's folder.
    expect((await call(notes.POST, { token: eveToken, body: { folderId: mine.data.id } })).status).toBe(404);
    expect((await call<FolderContent>(folder.GET, { token: eveToken, params: { id: 'root' } })).data.folders).toEqual([]);
  });

  it('answers 404 to ids that are not uuids', async () => {
    expect((await call(note.GET, { token, params: { id: 'nope' } })).status).toBe(404);
  });
});
