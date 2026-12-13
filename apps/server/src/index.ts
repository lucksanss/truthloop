import { createApp } from './app';
import { loadEnv } from './env';

const env = loadEnv();
const app = await createApp(env);
app.server.listen(env.PORT, () => console.log(`truthloop server on :${env.PORT}${env.voice ? '' : ' (voice not configured)'}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void app.close().then(() => process.exit(0)));
