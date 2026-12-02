import { PGlite } from '@electric-sql/pglite';
import { drizzle as pglite } from 'drizzle-orm/pglite';
import { drizzle as postgresJs } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type Db = ReturnType<typeof postgresJs<typeof schema>>;

/**
 * The Postgres to use: the one Vercel's Neon integration (or any host) puts in the
 * environment, else an embedded PGlite in `.pglite/` so `npm run dev` needs no setup.
 */
export function databaseUrl(): string {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (url) return url;
  if (process.env.VERCEL) throw new Error('No database: add Postgres (Neon) to this Vercel project.');
  return 'pglite:./.pglite';
}

export function createDb(url: string): Db {
  if (url.startsWith('pglite:')) {
    // shortcut: PGlite and postgres-js share Drizzle's query API, only their types differ.
    return pglite(new PGlite(url.slice('pglite:'.length)), { schema }) as unknown as Db;
  }
  // prepare: false keeps it working behind poolers (Neon, Supabase, PgBouncer).
  return postgresJs(postgres(url, { prepare: false, max: 1 }), { schema });
}

const cache = globalThis as { helixDb?: Db };
export const db = () => (cache.helixDb ??= createDb(databaseUrl()));
export { schema };
