import type { Invite } from '@helix-study/shared';
import { lt } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { adminOnly } from '../../../../lib/http';
import { hashCode, INVITE_MS, newCode } from '../../../../lib/invites';

/** A new invite code: one account, within the hour. */
export const POST = adminOnly(async (): Promise<Invite> => {
  const { invites } = schema;
  // Old codes are of no use: clear those expired a day ago.
  await db().delete(invites).where(lt(invites.expiresAt, new Date(Date.now() - 864e5)));
  const code = newCode();
  const expiresAt = new Date(Date.now() + INVITE_MS);
  await db().insert(invites).values({ codeHash: hashCode(code), expiresAt });
  return { code, expiresAt: expiresAt.toISOString() };
});
