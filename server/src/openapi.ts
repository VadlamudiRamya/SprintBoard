import { z } from 'zod';
import type { RouteSpec } from './router.ts';

const json = (schema: z.ZodType, io: 'input' | 'output') => {
  const { $schema, ...rest } = z.toJSONSchema(schema, { io, target: 'openapi-3.0', unrepresentable: 'any' }) as any;
  return rest;
};
const DESCRIPTIONS: Record<number, string> = {
  200: 'OK', 201: 'Created', 202: 'Accepted for background processing', 204: 'No content',
  400: 'Validation failed', 401: 'Not signed in', 403: 'Not allowed',
  404: 'Not found (also returned for projects you are not a member of)', 409: 'Conflict', 429: 'Too many requests',
};
const errorSchema = {
  type: 'object',
  properties: { error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} } } },
};

export function buildOpenApi(specs: RouteSpec<any, any>[]) {
  const paths: Record<string, any> = {};
  for (const s of specs) {
    const path = s.path.replace(/:(\w+)/g, '{$1}');
    const parameters: any[] = [...s.path.matchAll(/:(\w+)/g)].map(([, name]) => ({
      name, in: 'path', required: true, schema: { type: 'integer', minimum: 1 },
    }));
    if (s.query) {
      for (const [name, schema] of Object.entries(json(s.query, 'input').properties ?? {})) {
        parameters.push({ name, in: 'query', required: false, schema });
      }
    }
    const success = s.status ?? (s.response ? 200 : 204);
    const errors = new Set([...(s.errors ?? [])]);
    if (s.body || s.query) errors.add(400);
    if (!s.public) errors.add(401);
    if (s.path.includes(':')) errors.add(404);
    const responses: Record<string, any> = {
      [success]: {
        description: DESCRIPTIONS[success],
        ...(s.response && { content: { 'application/json': { schema: json(s.response, 'output') } } }),
      },
    };
    for (const code of errors) {
      responses[code] = { description: DESCRIPTIONS[code], content: { 'application/json': { schema: errorSchema } } };
    }
    (paths[path] ??= {})[s.method] = {
      tags: [s.tag], summary: s.summary, parameters, responses,
      security: s.public ? [] : [{ sessionCookie: [] }],
      ...(s.body && { requestBody: { required: true, content: { 'application/json': { schema: json(s.body, 'input') } } } }),
    };
  }
  return {
    openapi: '3.0.3',
    info: {
      title: 'Agile PM API', version: '1.0.0',
      description: 'Sign in with POST /auth/login; the browser then sends the session cookie automatically.',
    },
    servers: [{ url: '/api' }],
    components: { securitySchemes: { sessionCookie: { type: 'apiKey', in: 'cookie', name: 'sid' } } },
    paths,
  };
}
