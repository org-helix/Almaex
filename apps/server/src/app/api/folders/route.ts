import { folderCreateSchema, type Folder } from '@helix-study/shared';
import { asc, eq } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { authed, body } from '../../../lib/http';
import { ownFolder } from '../../../lib/owner';

const { folders } = schema;
const columns = { id: folders.id, name: folders.name, parentId: folders.parentId };

/** Every folder of the user, to pick where a note goes. */
export const GET = authed(async (_req, user): Promise<Folder[]> =>
  db().select(columns).from(folders).where(eq(folders.userId, user.id)).orderBy(asc(folders.name)),
);

export const POST = authed(async (req, user): Promise<Folder> => {
  const input = await body(req, folderCreateSchema);
  await ownFolder(user.id, input.parentId);
  const [row] = await db()
    .insert(folders)
    .values({ ...input, userId: user.id })
    .returning(columns);
  return row!;
});
