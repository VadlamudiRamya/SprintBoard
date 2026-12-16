import cookieParser from 'cookie-parser';
import express, { type ErrorRequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import swaggerUi from 'swagger-ui-express';
import { findSessionUser, SESSION_COOKIE } from './auth.ts';
import { config } from './config.ts';
import { subscribeEvents, type DB } from './db.ts';
import { forbidden, HttpError, notFound, unauthorized } from './errors.ts';
import { buildOpenApi } from './openapi.ts';
import { getProject, isProjectMember } from './repo.ts';
import { createApiRouter } from './router.ts';
import { activityRoutes } from './routes/activity.ts';
import { authRoutes } from './routes/auth.ts';
import { projectRoutes } from './routes/projects.ts';
import { workRoutes } from './routes/work.ts';

export function createApp(db: DB, opts: { authRateLimit?: number } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
  app.use(helmet({
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: config.cookieSecure ? [] : null } },
  }));
  app.use((req, res, next) => {
    const accept = req.headers['accept-encoding'] ?? '';
    if (req.path === '/api/events' || !String(accept).includes('gzip')) return next();
    const origSend = res.send.bind(res);
    res.send = ((body?: any) => {
      if (res.headersSent || res.getHeader('Content-Encoding')) return origSend(body);
      const buf = typeof body === 'string' ? Buffer.from(body) : Buffer.isBuffer(body) ? body : null;
      if (!buf || buf.length < 1024) return origSend(body);
      const type = String(res.getHeader('Content-Type') ?? '');
      if (type && !/(json|text|javascript|xml|svg)/i.test(type)) return origSend(body);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Encoding', 'gzip');
      res.removeHeader('Content-Length');
      return origSend(gzipSync(buf));
    }) as typeof res.send;
    next();
  });
  app.use(express.json({ limit: '50kb' }));
  app.use(cookieParser());

  // CSRF defence in depth (the cookie is also SameSite=Strict).
  app.use('/api', (req, _res, next) => {
    const origin = req.get('origin');
    const originHost = origin ? URL.parse(origin)?.host : undefined;
    const host = req.get('host');
    const allowedDevProxy = !config.isProduction && (originHost === 'localhost:5173' || originHost === '127.0.0.1:5173');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin && originHost !== host && !allowedDevProxy) {
      throw forbidden('Cross-origin request rejected');
    }
    next();
  });

  app.use(['/api/auth/login', '/api/auth/register'], rateLimit({
    windowMs: 15 * 60_000, limit: opts.authRateLimit ?? 30, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: { code: 'rate_limited', message: 'Too many attempts. Try again later.' } },
  }));

  const api = createApiRouter(db);
  authRoutes(api.route);
  projectRoutes(api.route);
  workRoutes(api.route);
  activityRoutes(api.route);

  const openapi = buildOpenApi(api.specs);
  app.get('/api/health', (_req, res) => { db.prepare('SELECT 1').get(); res.json({ status: 'ok' }); });
  app.get('/api/openapi.json', (_req, res) => { res.json(openapi); });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi));

  // Server-Sent Events stream for live updates across tabs & collaborators.
  app.get('/api/events', (req, res) => {
    const user = findSessionUser(db, req.cookies?.[SESSION_COOKIE] ?? '');
    if (!user) throw unauthorized();
    let projectFilter: number | null = null;
    if (req.query.projectId !== undefined) {
      const n = Number(req.query.projectId);
      if (!Number.isSafeInteger(n) || n < 1) throw notFound('Project');
      getProject(db, n, user.id);
      projectFilter = n;
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write('event: connected\ndata: {"ok":true}\n\n');

    const unsubscribe = subscribeEvents(db, (event) => {
      if (event.type === 'notification.created') {
        if (event.userId !== user.id) return;
      } else if (projectFilter !== null && event.projectId !== projectFilter) {
        return;
      } else if (!isProjectMember(db, event.projectId, user.id)) {
        return;
      }
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    });

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 25_000);
    heartbeat.unref();

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  app.use('/api', api.router);
  app.use('/api', () => { throw notFound('Route'); });

  if (existsSync(config.clientDist)) {
    const assetsDir = path.join(config.clientDist, 'assets');
    if (existsSync(assetsDir)) {
      app.use('/assets', express.static(assetsDir, { maxAge: '1y', immutable: true }));
    }
    app.use(express.static(config.clientDist, { maxAge: 0 }));
    app.get('/{*splat}', (_req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    } else if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ error: { code: 'bad_request', message: 'Invalid JSON' } });
    } else if (err?.type === 'entity.too.large') {
      res.status(413).json({ error: { code: 'too_large', message: 'Request body too large' } });
    } else {
      console.error(err);
      res.status(500).json({ error: { code: 'internal', message: 'Something went wrong' } });
    }
  };
  app.use(onError);
  return { app, openapi };
}
