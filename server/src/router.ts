/** A thin wrapper over Express: each route is declared once, then validated and documented from that. */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { findSessionUser, SESSION_COOKIE, type User } from './auth.ts';
import type { DB } from './db.ts';
import { badRequest, notFound, unauthorized } from './errors.ts';

type Method = 'get' | 'post' | 'patch' | 'delete';
export interface RouteSpec<B, Q> {
  method: Method;
  path: string; // Express style, e.g. /projects/:projectId
  tag: string;
  summary: string;
  public?: boolean;
  status?: number;
  body?: z.ZodType<B>;
  query?: z.ZodType<Q>;
  response?: z.ZodType;
  errors?: number[];
}
export interface Ctx<B, Q> {
  db: DB; user: User; body: B; query: Q;
  params: Record<string, number>; req: Request; res: Response;
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw badRequest('Validation failed', result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  }
  return result.data;
}

export function createApiRouter(db: DB) {
  const router = Router();
  const specs: RouteSpec<any, any>[] = [];

  function route<B = undefined, Q = undefined>(spec: RouteSpec<B, Q>, handler: (ctx: Ctx<B, Q>) => unknown) {
    specs.push(spec);
    router[spec.method](spec.path, async (req, res) => {
      let user: User | undefined;
      if (!spec.public) {
        user = findSessionUser(db, req.cookies?.[SESSION_COOKIE] ?? '');
        if (!user) throw unauthorized();
      }
      const params: Record<string, number> = {};
      for (const [key, raw] of Object.entries(req.params)) {
        const n = Number(raw);
        if (!Number.isSafeInteger(n) || n < 1) throw notFound();
        params[key] = n;
      }
      const result = await handler({
        db, user: user!, params, req, res,
        body: (spec.body ? parse(spec.body, req.body ?? {}) : undefined) as B,
        query: (spec.query ? parse(spec.query, req.query) : undefined) as Q,
      });
      if (result === undefined) res.status(204).end();
      else res.status(spec.status ?? 200).json(result);
    });
  }
  return { router, route, specs };
}
export type Route = ReturnType<typeof createApiRouter>['route'];
