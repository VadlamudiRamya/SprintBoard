import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;
const isProduction = env.NODE_ENV === 'production';

export const config = {
  isProduction,
  port: Number(env.PORT ?? 4000),
  databasePath: env.DATABASE_PATH ?? path.join(here, '../data/app.db'),
  clientDist: path.join(here, '../../client/dist'),
  /** When set, new accounts must supply this code. Required in production. */
  registrationCode: env.REGISTRATION_CODE ?? '',
  maxUsers: Number(env.MAX_USERS ?? 10),
  sessionTtlHours: Number(env.SESSION_TTL_HOURS ?? 24 * 7),
  /** Secure cookies need HTTPS. On by default in production. */
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : isProduction,
  /** Set to "false" when running `npm run worker` as a separate process. */
  runWorkerInProcess: env.RUN_WORKER !== 'false',
  workerPollMs: Number(env.WORKER_POLL_MS ?? 1000),
};

export function assertSafeConfig() {
  if (config.isProduction && !config.registrationCode) {
    throw new Error('REGISTRATION_CODE must be set in production');
  }
}
