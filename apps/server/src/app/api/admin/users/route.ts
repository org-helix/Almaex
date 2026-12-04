import type { AdminUsers } from '@helix-study/shared';
import { asc, eq, sql } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { adminOnly } from '../../../../lib/http';
import { imageQuotaBytes, maxUsers } from '../../../../lib/limits';

/** Every account, with the room its images take. */
export const GET = adminOnly(async (): Promise<AdminUsers> => {
  const { users, attachments } = schema;
  const rows = await db()
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      isAdmin: users.isAdmin,
      createdAt: users.createdAt,
      imageBytes: sql<number>`coalesce(sum(${attachments.sizeBytes}), 0)::int`,
    })
    .from(users)
    .leftJoin(attachments, eq(attachments.userId, users.id))
    .groupBy(users.id)
    .orderBy(asc(users.createdAt));
  return {
    users: rows.map((r) => ({ ...r, imageBytes: Number(r.imageBytes), createdAt: r.createdAt.toISOString() })),
    maxUsers: maxUsers(),
    imageQuotaBytes: imageQuotaBytes(),
  };
});
