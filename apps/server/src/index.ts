import { createApp } from './app';
import { loadEnv } from './env';

const env = loadEnv();
const app = await createApp(env);
if (env.FIRST_ADMIN_USERNAME && env.FIRST_ADMIN_PASSWORD) {
  try {
    if (await app.accounts.ensureFirstAdmin(env.FIRST_ADMIN_USERNAME, env.FIRST_ADMIN_PASSWORD)) console.log('first administrator created');
  } catch {
    console.error('could not create the first administrator: check the database setup and the FIRST_ADMIN values');
  }
}
app.server.listen(env.PORT, () => console.log(`truthloop server on :${env.PORT}${env.voice ? '' : ' (voice not configured)'}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void app.close().then(() => process.exit(0)));
