import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../../../db';
import { authed, HttpError, uuidParam } from '../../../../lib/http';

const { calendars } = schema;

export const DELETE = authed(async (_req, user, { id }) => {
  const deleted = await db()
    .delete(calendars)
    .where(and(eq(calendars.id, uuidParam(id)), eq(calendars.userId, user.id)))
    .returning({ id: calendars.id });
  if (!deleted.length) throw new HttpError(404, 'Calendar not found');
});
