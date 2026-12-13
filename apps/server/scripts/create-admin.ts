// Bootstraps the first administrator. Usage: pnpm create-admin <username> "<display name>"
import { createUserSchema } from '@truthloop/shared';
import { createAccounts } from '../src/accounts';
import { createDb } from '../src/db';
import { loadEnv } from '../src/env';
import { createIdentity } from '../src/identity';

const [username, displayName] = process.argv.slice(2).filter((a) => a !== '--');
const input = createUserSchema.parse({ username, displayName: displayName ?? username, role: 'admin' });
const env = loadEnv();
const db = createDb(env.DATABASE_URL, env.DATABASE_CA_CERT);
const { password } = await createAccounts(db, createIdentity(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)).create(input);
console.log(`Admin "${input.username}" created.\nTemporary password (shown once): ${password}`);
await db.end();
