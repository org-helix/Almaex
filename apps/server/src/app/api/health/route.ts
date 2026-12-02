import type { Health } from '@helix-study/shared';
import { db, schema } from '../../../db';
import { route } from '../../../lib/http';
import pkg from '../../../../package.json';

/** The app calls this to check an address is a helix-study server, and whether it is set up. */
export const GET = route(async (): Promise<Health> => {
  const done = await db().select().from(schema.instance).limit(1);
  return { app: 'helix-study', version: pkg.version, needsSetup: done.length === 0 };
});
