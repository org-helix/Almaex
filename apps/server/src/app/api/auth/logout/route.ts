import { deleteSession } from '../../../../lib/auth';
import { route } from '../../../../lib/http';

export const POST = route(async (req) => {
  await deleteSession(req);
});
