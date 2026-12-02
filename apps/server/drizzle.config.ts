import { defineConfig } from 'drizzle-kit';

// Migrations run before every build and dev start. The unpooled URL avoids the pooler.
const url =
  process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
if (!url && process.env.VERCEL) {
  throw new Error('No database: add Postgres (Neon) to this Vercel project, then redeploy.');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  ...(url ? { dbCredentials: { url } } : { driver: 'pglite', dbCredentials: { url: './.pglite' } }),
});
