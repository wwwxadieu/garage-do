export const VERSION = '1.0.0';

export interface Config {
  port: number;
  host: string;
  databaseUrl: string;
  jwtSecret: string;
  isProduction: boolean;
  catalogFetch: boolean;
  logLevel: string;
}

const DEV_SECRET = 'dev-only-insecure-secret-change-me-0123456789';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const isProduction = env.NODE_ENV === 'production';
  const databaseUrl = env.DATABASE_URL ?? '';
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }
  let jwtSecret = env.JWT_SECRET ?? '';
  const secretProblem = !jwtSecret
    ? 'is missing'
    : jwtSecret.includes('${{')
      ? 'contains an unresolved Railway template "${{"'
      : jwtSecret.length < 32
        ? 'is shorter than 32 characters'
        : null;
  if (secretProblem) {
    if (isProduction) {
      throw new Error(`JWT_SECRET ${secretProblem}; refusing to start in production`);
    }
    // eslint-disable-next-line no-console
    console.warn(`[config] JWT_SECRET ${secretProblem}; using insecure dev fallback`);
    jwtSecret = DEV_SECRET;
  }
  return {
    port: Number(env.PORT ?? 8080),
    host: env.HOST ?? '0.0.0.0',
    databaseUrl,
    jwtSecret,
    isProduction,
    catalogFetch: env.CATALOG_FETCH !== '0',
    logLevel: env.LOG_LEVEL ?? (isProduction ? 'info' : 'debug'),
  };
}

/**
 * Decide the `ssl` option for postgres.js.
 * - Railway private network (*.railway.internal) and localhost: no SSL.
 * - Anything else (e.g. Railway public proxy): ssl 'require'.
 * - PGSSLMODE env or ?sslmode= in the URL override the heuristic.
 */
export function sslFor(databaseUrl: string, env: NodeJS.ProcessEnv = process.env): false | 'require' | undefined {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    return undefined;
  }
  if (url.searchParams.has('sslmode')) return undefined; // driver parses it
  const mode = (env.PGSSLMODE ?? '').toLowerCase();
  if (mode === 'disable') return false;
  if (mode && mode !== 'prefer' && mode !== 'allow') return 'require';
  const host = url.hostname.toLowerCase();
  if (host.endsWith('.railway.internal') || host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') {
    return false;
  }
  return 'require';
}
