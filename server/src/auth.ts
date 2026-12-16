import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import type { CookieOptions } from 'express';
import { config } from './config.ts';
import { nowIso, stmt, type DB } from './db.ts';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_COOKIE = 'sid';
export const cookieOptions: CookieOptions = {
  httpOnly: true,
  sameSite: 'strict',
  secure: config.cookieSecure,
  path: '/',
};

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':');
  const actual = await scryptAsync(password, Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(actual, Buffer.from(key, 'hex'));
}

/** Only the hash of a session token is stored, so a leaked database cannot be replayed. */
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export interface User { id: number; name: string; email: string }

export function createSession(db: DB, userId: number) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + config.sessionTtlHours * 3_600_000);
  stmt(db, 'DELETE FROM sessions WHERE expires_at < ?').run(nowIso());
  stmt(db, 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)')
    .run(sha256(token), userId, expires.toISOString());
  return { token, expires };
}

export function findSessionUser(db: DB, token: string): User | undefined {
  if (!token) return undefined;
  return stmt(db,
    `SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).get(sha256(token), nowIso()) as User | undefined;
}

export function destroySession(db: DB, token: string) {
  if (!token) return;
  stmt(db, 'DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}
