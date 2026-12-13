// TEST ONLY. Fresh database + fake Supabase Auth + the real server, for the browser tests.
import { createApp } from '../apps/server/src/app';
import { loadEnv } from '../apps/server/src/env';
import { freshDatabase } from '../apps/server/test/database';
import { startFakeSupabase } from '../apps/server/test/fake-supabase';

const databaseUrl = await freshDatabase('tl_e2e');
const supabase = await startFakeSupabase(databaseUrl);
const env = loadEnv({
  NODE_ENV: 'test', PORT: '3001', DATABASE_URL: databaseUrl, SUPABASE_URL: supabase.url, SUPABASE_SERVICE_ROLE_KEY: 'service-test',
  APP_ORIGINS: 'http://localhost:4173', LIVEKIT_URL: 'ws://127.0.0.1:1', LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'secret-secret-secret-secret-secret',
  SELECT_MS: '1200', ROUND_END_MS: '1000', GRACE_MS: '15000', LOGIN_RATE_LIMIT: '500',
});
const app = await createApp(env);
await app.accounts.create({ username: 'host', displayName: 'Host', role: 'admin' }, 'e2e-temporary-password');
app.server.listen(env.PORT);
