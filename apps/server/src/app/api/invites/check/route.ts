import { inviteCheckSchema } from '@helix-study/shared';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { body, clientIp, route } from '../../../../lib/http';
import { checkGuesses, hashCode, invalidCode, recordFailure } from '../../../../lib/invites';

/** Whether a code can still create an account, before asking for the rest. */
export const POST = route(async (req) => {
  const ip = clientIp(req);
  await checkGuesses(ip);
  const { code } = await body(req, inviteCheckSchema);
  const { invites } = schema;
  const [row] = await db()
    .select({ codeHash: invites.codeHash })
    .from(invites)
    .where(and(eq(invites.codeHash, hashCode(code)), isNull(invites.usedAt), gt(invites.expiresAt, new Date())))
    .limit(1);
  if (!row) {
    await recordFailure(ip);
    throw invalidCode();
  }
});
