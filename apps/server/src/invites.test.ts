import type { AdminUsers, Invite, Session } from '@helix-study/shared';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import * as adminPassword from './app/api/admin/users/[id]/password/route';
import * as adminUser from './app/api/admin/users/[id]/route';
import * as adminUsers from './app/api/admin/users/route';
import * as invites from './app/api/admin/invites/route';
import * as attachments from './app/api/attachments/route';
import * as login from './app/api/auth/login/route';
import * as register from './app/api/auth/register/route';
import * as check from './app/api/invites/check/route';
import * as me from './app/api/me/route';
import * as myPassword from './app/api/me/password/route';
import * as setup from './app/api/setup/route';
import { schema, type Db } from './db';
import { hashCode } from './lib/invites';
import { call, freshDb } from './test/api';

let db: Db;
let admin = '';
const student = (n: number, code: string) => ({ code, name: `S${n}`, email: `s${n}@example.com`, password: 'password1' });
const newInvite = async () => (await call<Invite>(invites.POST, { token: admin, body: {} })).data.code;

beforeAll(async () => {
  db = await freshDb();
  const res = await call<Session>(setup.POST, { body: { name: 'Admin', email: 'admin@example.com', password: 'password1' } });
  expect(res.data.user.isAdmin).toBe(true);
  admin = res.data.token;
});

describe('invites', () => {
  it('lets one person in, once, within the hour', async () => {
    const code = await newInvite();
    expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    // Typed in lowercase without the dash, it still works.
    const typed = code.toLowerCase().replace('-', ' ');
    expect((await call(check.POST, { body: { code: typed } })).status).toBe(200);
    const res = await call<Session>(register.POST, { body: student(1, typed) });
    expect(res.status).toBe(200);
    expect(res.data.user).toMatchObject({ name: 'S1', isAdmin: false });
    expect((await call(me.GET, { token: res.data.token })).status).toBe(200);

    expect((await call(check.POST, { body: { code } })).status).toBe(410);
    expect((await call(register.POST, { body: student(2, code) })).status).toBe(410);
  });

  it('refuses expired and made-up codes', async () => {
    await db.insert(schema.invites).values({ codeHash: hashCode('OLDOL-DOLDO'), expiresAt: new Date(Date.now() - 1000) });
    expect((await call(register.POST, { body: student(3, 'OLDOL-DOLDO') })).status).toBe(410);
    expect((await call(register.POST, { body: student(3, 'NOPEN-OPENO') })).status).toBe(410);
  });

  it('keeps the code when the email is taken', async () => {
    const code = await newInvite();
    const taken = await call(register.POST, { body: { ...student(4, code), email: 's1@example.com' } });
    expect(taken.status).toBe(422);
    expect((await call(register.POST, { body: student(4, code) })).status).toBe(200);
  });

  it('closes when the server is full', async () => {
    process.env.MAX_USERS = '4'; // admin, s1, s4: one place left
    try {
      expect((await call(register.POST, { body: student(5, await newInvite()) })).status).toBe(200);
      const code = await newInvite();
      expect((await call(register.POST, { body: student(6, code) })).status).toBe(503);
      delete process.env.MAX_USERS;
      expect((await call(register.POST, { body: student(6, code) })).status).toBe(200);
    } finally {
      delete process.env.MAX_USERS;
    }
  });

  it('is for the admin only', async () => {
    const s = await call<Session>(login.POST, { body: { email: 's1@example.com', password: 'password1' } });
    expect((await call(invites.POST, { token: s.data.token, body: {} })).status).toBe(403);
    expect((await call(adminUsers.GET, { token: s.data.token })).status).toBe(403);
    expect((await call(invites.POST, { body: {} })).status).toBe(401);
  });
});

describe('accounts', () => {
  const idOf = async (email: string) =>
    (await db.select().from(schema.users).where(eq(schema.users.email, email)))[0]!.id;

  it('lists accounts and their room', async () => {
    const { data } = await call<AdminUsers>(adminUsers.GET, { token: admin });
    expect(data.users.map((u) => u.email)[0]).toBe('admin@example.com');
    expect(data.users.every((u) => u.imageBytes === 0)).toBe(true);
    expect(data.maxUsers).toBe(100);
  });

  it('gives a temporary password and signs the student out', async () => {
    const before = await call<Session>(login.POST, { body: { email: 's4@example.com', password: 'password1' } });
    const res = await call<{ password: string }>(adminPassword.POST, {
      token: admin,
      params: { id: await idOf('s4@example.com') },
      body: {},
    });
    expect(res.status).toBe(200);
    expect((await call(me.GET, { token: before.data.token })).status).toBe(401);
    const after = await call<Session>(login.POST, { body: { email: 's4@example.com', password: res.data.password } });
    expect(after.status).toBe(200);
  });

  it('lets a student change their password', async () => {
    const a = await call<Session>(login.POST, { body: { email: 's5@example.com', password: 'password1' } });
    const b = await call<Session>(login.POST, { body: { email: 's5@example.com', password: 'password1' } });
    const wrong = await call(myPassword.POST, { token: a.data.token, body: { current: 'nope', next: 'password2' } });
    expect(wrong.status).toBe(403);
    const ok = await call(myPassword.POST, { token: a.data.token, body: { current: 'password1', next: 'password2' } });
    expect(ok.status).toBe(200);
    expect((await call(me.GET, { token: a.data.token })).status).toBe(200);
    expect((await call(me.GET, { token: b.data.token })).status).toBe(401);
  });

  it('deletes an account with its data, never the admin', async () => {
    const id = await idOf('s6@example.com');
    expect((await call(adminUser.DELETE, { token: admin, params: { id } })).status).toBe(200);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, id))).toEqual([]);
    expect((await call(adminUser.DELETE, { token: admin, params: { id: await idOf('admin@example.com') } })).status).toBe(404);
  });
});

describe('image quota', () => {
  const upload = (token: string, size: number) =>
    attachments.POST(
      new Request('http://test/', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'image/png' },
        body: new Uint8Array(size),
      }),
    );

  it('stops at the quota', async () => {
    process.env.IMAGE_QUOTA_MB = '1';
    try {
      const s = await call<Session>(login.POST, { body: { email: 's1@example.com', password: 'password1' } });
      expect((await upload(s.data.token, 700_000)).status).toBe(200);
      expect((await upload(s.data.token, 700_000)).status).toBe(507);
      expect((await upload(s.data.token, 300_000)).status).toBe(200);
    } finally {
      delete process.env.IMAGE_QUOTA_MB;
    }
  });
});

describe('guessing codes', () => {
  it('slows down after 10 wrong codes', async () => {
    await db.delete(schema.loginAttempts); // the tests above failed a few on purpose
    for (let i = 0; i < 10; i++) expect((await call(check.POST, { body: { code: `WRONG${i}` } })).status).toBe(410);
    expect((await call(check.POST, { body: { code: await newInvite() } })).status).toBe(429);
  });
});
