import { profileSchema, type User } from '@helix-study/shared';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../../db';
import { toUser } from '../../../lib/auth';
import { authed, body } from '../../../lib/http';

export const GET = authed(async (_req, user): Promise<User> => toUser(user));

const patchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  profile: profileSchema.optional(),
});

export const PATCH = authed(async (req, user): Promise<User> => {
  const changes = await body(req, patchSchema);
  const [row] = await db().update(schema.users).set(changes).where(eq(schema.users.id, user.id)).returning();
  return toUser(row!);
});
