/** Helpers for the API tests: a fresh in-memory Postgres, and route handlers called as Next.js would. */
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createDb, schema, type Db } from '../db';
import { createSession, hashPassword } from '../lib/auth';

type Handler = (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;

export async function call<T = unknown>(
  handler: Handler,
  {
    token,
    body,
    params = {},
    query,
  }: { token?: string; body?: unknown; params?: Record<string, string>; query?: Record<string, string> } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const url = new URL('http://test/');
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
  const req = new Request(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await handler(req, { params: Promise.resolve(params) });
  const text = await res.text();
  return { status: res.status, data: (res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as T };
}

/** Points the app at a new, migrated, in-memory database. */
export async function freshDb(): Promise<Db> {
  const db = createDb('pglite:memory://');
  // shortcut: createDb hides the PGlite type; the migrator only needs Drizzle's dialect.
  await migrate(db as never, { migrationsFolder: `${import.meta.dirname}/../../drizzle` });
  (globalThis as { helixDb?: unknown }).helixDb = db;
  return db;
}

/** A user straight in the database, and a token for them. */
export async function newUser(db: Db, name: string): Promise<string> {
  const [user] = await db
    .insert(schema.users)
    .values({ name, email: `${name.toLowerCase()}@example.com`, passwordHash: await hashPassword('password') })
    .returning();
  return createSession(user!.id);
}
