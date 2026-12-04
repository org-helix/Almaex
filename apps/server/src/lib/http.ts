import { z } from 'zod';
import { currentUser, type UserRow } from './auth';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Params = Promise<Record<string, string>>;

async function respond(run: () => Promise<unknown>): Promise<Response> {
  try {
    const result = await run();
    return result instanceof Response ? result : Response.json(result ?? { ok: true });
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
    console.error(error);
    return Response.json({ error: 'Server error' }, { status: 500 });
  }
}

/** A route anyone can call. */
export const route =
  (handler: (req: Request) => Promise<unknown>) =>
  (req: Request): Promise<Response> =>
    respond(() => handler(req));

/** A route for a signed-in user; `params` are the dynamic segments of its path. */
export const authed =
  (handler: (req: Request, user: UserRow, params: Record<string, string>) => Promise<unknown>) =>
  (req: Request, ctx?: { params: Params }): Promise<Response> =>
    respond(async () => {
      const user = await currentUser(req);
      if (!user) throw new HttpError(401, 'Not signed in');
      return handler(req, user, (await ctx?.params) ?? {});
    });

/** The JSON body, validated: 400 with the first problem otherwise. */
export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const json = await req.json().catch(() => {
    throw new HttpError(400, 'Invalid JSON');
  });
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw new HttpError(400, `${issue.path.join('.') || 'body'}: ${issue.message}`);
  }
  return parsed.data;
}

/** The query string, validated like a body. */
export function query<T extends z.ZodType>(req: Request, schema: T): z.infer<T> {
  const parsed = schema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw new HttpError(400, `${issue.path.join('.') || 'query'}: ${issue.message}`);
  }
  return parsed.data;
}

/** A uuid from the path; anything else cannot exist, so it is a 404. */
export function uuidParam(value: string | undefined): string {
  if (!z.uuid().safeParse(value).success) throw new HttpError(404, 'Not found');
  return value!;
}

/** A route for the server's owner only. */
export const adminOnly =
  (handler: (req: Request, user: UserRow, params: Record<string, string>) => Promise<unknown>) =>
  authed((req, user, params) => {
    if (!user.isAdmin) throw new HttpError(403, 'Admin only');
    return handler(req, user, params);
  });

/** The caller's IP as Vercel gives it (the first of x-forwarded-for). */
export const clientIp = (req: Request): string =>
  req.headers.get('x-forwarded-for')?.split(',')[0]!.trim() || 'unknown';
