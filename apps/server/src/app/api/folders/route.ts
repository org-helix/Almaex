import { folderCreateSchema, type Folder } from '@helix-study/shared';
import { db, schema } from '../../../db';
import { authed, body } from '../../../lib/http';
import { ownFolder } from '../../../lib/owner';

export const POST = authed(async (req, user): Promise<Folder> => {
  const input = await body(req, folderCreateSchema);
  await ownFolder(user.id, input.parentId);
  const { folders } = schema;
  const [row] = await db()
    .insert(folders)
    .values({ ...input, userId: user.id })
    .returning({ id: folders.id, name: folders.name, parentId: folders.parentId });
  return row!;
});
