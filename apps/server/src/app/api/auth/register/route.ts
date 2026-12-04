import { registerSchema, type Session } from '@helix-study/shared';
import { and, count, eq, gt, isNull } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { createSession, hashPassword, toUser } from '../../../../lib/auth';
import { body, clientIp, HttpError, route } from '../../../../lib/http';
import { checkGuesses, hashCode, invalidCode, recordFailure } from '../../../../lib/invites';
import { maxUsers } from '../../../../lib/limits';

/**
 * Creates an account with an invite code. All in one transaction, serialised on the
 * `instance` row: a taken email or a full server leaves the code usable.
 */
export const POST = route(async (req): Promise<Session> => {
  const ip = clientIp(req);
  await checkGuesses(ip);
  const input = await body(req, registerSchema);
  const passwordHash = await hashPassword(input.password);
  const { instance, invites, users } = schema;
  let user;
  try {
    user = await db().transaction(async (tx) => {
      const [set] = await tx.select().from(instance).for('update');
      if (!set) throw invalidCode();
      const used = await tx
        .update(invites)
        .set({ usedAt: new Date() })
        .where(and(eq(invites.codeHash, hashCode(input.code)), isNull(invites.usedAt), gt(invites.expiresAt, new Date())))
        .returning({ codeHash: invites.codeHash });
      if (!used.length) throw invalidCode();
      const [accounts] = await tx.select({ n: count() }).from(users);
      if (accounts!.n >= maxUsers()) throw new HttpError(503, 'This server is full');
      const [taken] = await tx.select({ id: users.id }).from(users).where(eq(users.email, input.email)).limit(1);
      if (taken) throw new HttpError(422, 'This email already has an account');
      const [row] = await tx.insert(users).values({ name: input.name, email: input.email, passwordHash }).returning();
      return row!;
    });
  } catch (error) {
    if (error instanceof HttpError && error.status === 410) await recordFailure(ip);
    throw error;
  }
  return { token: await createSession(user.id), user: toUser(user) };
});
