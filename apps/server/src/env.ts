import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3001),
  DATABASE_URL: z.string().min(1),
  /** PEM of the database CA (Supabase: Database settings, SSL certificate). Enables verified TLS. */
  DATABASE_CA_CERT: z.string().optional(),
  SUPABASE_URL: z.url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  /** Comma separated list of web origins allowed to call the API and open sockets. */
  APP_ORIGINS: z.string().optional(),
  /** Set by Render; used as the allowed origin when APP_ORIGINS is not set. */
  RENDER_EXTERNAL_URL: z.string().optional(),
  /** Folder of the built web app. Set it to serve the app and the API from this one server. */
  WEB_DIST: z.string().optional(),
  /** Creates the first administrator on startup, only while no administrator exists. */
  FIRST_ADMIN_USERNAME: z.string().optional(),
  FIRST_ADMIN_PASSWORD: z.string().min(12).optional(),
  LIVEKIT_URL: z.string().optional(),
  LIVEKIT_API_KEY: z.string().optional(),
  LIVEKIT_API_SECRET: z.string().optional(),
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  TRUST_PROXY: z.coerce.number().int().default(1),
  ROOM_EMPTY_TTL_MS: z.coerce.number().int().default(600_000),
  // Game timings; override only for tests.
  SELECT_MS: z.coerce.number().int().default(3000),
  CHOOSE_MS: z.coerce.number().int().default(20_000),
  ROUND_END_MS: z.coerce.number().int().default(4000),
  GRACE_MS: z.coerce.number().int().default(30_000),
  HOST_GRACE_MS: z.coerce.number().int().default(60_000),
  LOGIN_RATE_LIMIT: z.coerce.number().int().default(10),
  API_RATE_LIMIT: z.coerce.number().int().default(300),
});

export function loadEnv(source: Record<string, string | undefined> = process.env) {
  const parsed = schema.safeParse(Object.fromEntries(Object.entries(source).filter(([, v]) => v !== '')));
  if (!parsed.success) {
    // Names only: never print values.
    throw new Error('Invalid environment variables: ' + parsed.error.issues.map((i) => i.path.join('.')).join(', '));
  }
  const e = parsed.data;
  return {
    ...e,
    origins: (e.APP_ORIGINS ?? e.RENDER_EXTERNAL_URL ?? 'http://localhost:5173').split(',').map((o) => o.trim().replace(/\/$/, '')),
    cookieSecure: e.COOKIE_SECURE ? e.COOKIE_SECURE === 'true' : e.NODE_ENV === 'production',
    timings: { select: e.SELECT_MS, choose: e.CHOOSE_MS, roundEnd: e.ROUND_END_MS, grace: e.GRACE_MS, hostGrace: e.HOST_GRACE_MS },
    voice: e.LIVEKIT_URL && e.LIVEKIT_API_KEY && e.LIVEKIT_API_SECRET ? { url: e.LIVEKIT_URL, key: e.LIVEKIT_API_KEY, secret: e.LIVEKIT_API_SECRET } : null,
  };
}
export type Env = ReturnType<typeof loadEnv>;
