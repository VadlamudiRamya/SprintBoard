import { timingSafeEqual, createHash } from 'node:crypto';
import { z } from 'zod';
import {
  cookieOptions, createSession, destroySession, hashPassword, SESSION_COOKIE, verifyPassword,
} from '../auth.ts';
import { config } from '../config.ts';
import { conflict, forbidden, unauthorized } from '../errors.ts';
import type { Route } from '../router.ts';
import * as S from '../schemas.ts';

const digest = (v: string) => createHash('sha256').update(v).digest();
// Verified against when the email is unknown, so response time does not reveal which emails exist.
const dummyHash = hashPassword('not-a-real-password');

export function authRoutes(route: Route) {
  route({ method: 'post', path: '/auth/register', tag: 'Auth', summary: 'Create an account and sign in', public: true,
    status: 201, body: S.registerBody, response: S.User, errors: [403, 409, 429] },
  async ({ db, body, res }) => {
    if (config.registrationCode && !timingSafeEqual(digest(body.registrationCode ?? ''), digest(config.registrationCode))) {
      throw forbidden('Invalid registration code');
    }
    const passwordHash = await hashPassword(body.password);
    const id = db.transaction(() => {
      const { n } = db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number };
      if (n >= config.maxUsers) throw forbidden(`This workspace is limited to ${config.maxUsers} users`);
      if (db.prepare('SELECT 1 FROM users WHERE email=?').get(body.email)) throw conflict('Email is already registered');
      return Number(db.prepare('INSERT INTO users (name,email,password_hash) VALUES (?,?,?)')
        .run(body.name, body.email, passwordHash).lastInsertRowid);
    }).immediate();
    const session = createSession(db, id);
    res.cookie(SESSION_COOKIE, session.token, { ...cookieOptions, expires: session.expires });
    return { id, name: body.name, email: body.email };
  });

  route({ method: 'post', path: '/auth/login', tag: 'Auth', summary: 'Sign in', public: true,
    body: S.loginBody, response: S.User, errors: [401, 429] },
  async ({ db, body, res }) => {
    const user = db.prepare('SELECT id,name,email,password_hash FROM users WHERE email=?').get(body.email) as any;
    const ok = await verifyPassword(body.password, user?.password_hash ?? (await dummyHash));
    if (!user || !ok) throw unauthorized('Wrong email or password');
    const session = createSession(db, user.id);
    res.cookie(SESSION_COOKIE, session.token, { ...cookieOptions, expires: session.expires });
    return { id: user.id, name: user.name, email: user.email };
  });

  route({ method: 'post', path: '/auth/logout', tag: 'Auth', summary: 'Sign out and revoke the session', public: true },
  ({ db, req, res }) => {
    destroySession(db, req.cookies?.[SESSION_COOKIE] ?? '');
    res.clearCookie(SESSION_COOKIE, cookieOptions);
  });

  route({ method: 'get', path: '/auth/me', tag: 'Auth', summary: 'Current user', response: S.User }, ({ user }) => user);
}
