import { and, count, eq, gt } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import { db, schema } from '../db';
import { hashToken } from './auth';
import { HttpError } from './http';

// No 0/O, 1/I/L: codes are read aloud and copied by hand.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_MS = 3600_000;
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60_000;

/** A new code like `K7QXM-3RTPW`, as shown; it is stored and checked without its dash. */
export function newCode(): string {
  const chars = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]);
  return `${chars.slice(0, 5).join('')}-${chars.slice(5).join('')}`;
}

export const hashCode = (code: string) => hashToken(code.toUpperCase().replace(/[^A-Z0-9]/g, ''));

// Failed codes share the login_attempts table, keyed by IP: guessing stops after 10 in 15 min.
const key = (ip: string) => `invite:${ip}`;

export async function checkGuesses(ip: string): Promise<void> {
  const { loginAttempts } = schema;
  const [failures] = await db()
    .select({ n: count() })
    .from(loginAttempts)
    .where(and(eq(loginAttempts.email, key(ip)), gt(loginAttempts.at, new Date(Date.now() - WINDOW_MS))));
  if (failures!.n >= MAX_FAILURES) throw new HttpError(429, 'Too many attempts, try again in 15 minutes');
}

export const recordFailure = (ip: string) => db().insert(schema.loginAttempts).values({ email: key(ip) });

export const invalidCode = () => new HttpError(410, 'Invalid or expired invite code');
