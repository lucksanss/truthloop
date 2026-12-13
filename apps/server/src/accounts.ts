import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { AVATAR_COLORS, createUserSchema, type AdminUser, type Me, type Role } from '@truthloop/shared';
import { tx, type Db } from './db';
import type { Identity } from './identity';

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

const COLUMNS = `id, username, display_name as "displayName", color, role, status, must_change_password as "mustChangePassword", created_at as "createdAt"`;
const SESSION_DAYS = 7;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const WORDS = 'amber river lamp moss kite cedar comet pearl maple harbor ember willow falcon meadow copper lotus'.split(' ');
export const tempPassword = () => `${WORDS[randomInt(16)]}-${WORDS[randomInt(16)]}-${randomInt(1000, 9999)}-${randomBytes(3).toString('hex')}`;

export function createAccounts(db: Db, identity: Identity) {
  const one = async (where: string, value: string): Promise<AdminUser | null> =>
    (await db.query<AdminUser>(`select ${COLUMNS} from profiles where ${where} = $1`, [value])).rows[0] ?? null;
  const emailOf = async (userId: string) =>
    (await db.query<{ email: string }>('select email from auth_identities where user_id = $1', [userId])).rows[0]?.email;
  const revoke = (userId: string) => db.query('delete from app_sessions where user_id = $1', [userId]);

  async function checkPassword(userId: string, password: string) {
    const email = await emailOf(userId);
    return !!email && identity.verify(email, password);
  }

  async function create(input: { username: string; displayName: string; role: Role }, password = tempPassword()) {
    if (await one('username', input.username)) throw new HttpError(409, 'username_taken', 'That username is taken.');
    const email = `u-${randomUUID()}@users.truthloop.invalid`;
    const id = await identity.create(email, password);
    try {
      await tx(db, async (c) => {
        const { rows } = await c.query<{ n: number }>('select count(*)::int as n from profiles');
        await c.query('insert into profiles (id, username, display_name, role, color) values ($1,$2,$3,$4,$5)', [id, input.username, input.displayName, input.role, AVATAR_COLORS[rows[0]!.n % AVATAR_COLORS.length]]);
        await c.query('insert into auth_identities (user_id, email) values ($1,$2)', [id, email]);
      });
    } catch (error) {
      await identity.remove(id);
      if ((error as { code?: string }).code === '23505') throw new HttpError(409, 'username_taken', 'That username is taken.');
      throw error;
    }
    return { user: (await one('id', id))!, password };
  }

  async function newSession(userId: string) {
    const token = randomBytes(32).toString('base64url');
    await db.query(`insert into app_sessions (token_hash, user_id, expires_at) values ($1,$2, now() + interval '${SESSION_DAYS} days')`, [hash(token), userId]);
    return { token, maxAgeMs: SESSION_DAYS * 86_400_000 };
  }

  /** Lets a host without a terminal create the first admin. Does nothing once any admin exists. */
  async function ensureFirstAdmin(username: string, password: string) {
    const { rowCount } = await db.query("select 1 from profiles where role = 'admin' limit 1");
    if (rowCount) return false;
    const input = createUserSchema.parse({ username, displayName: username, role: 'admin' });
    await create(input, password);
    return true;
  }

  return {
    create,
    ensureFirstAdmin,
    get: (id: string) => one('id', id),
    newSession,
    async login(username: string, password: string) {
      const user = await one('username', username);
      const ok = user ? await checkPassword(user.id, password) : false;
      if (!user || !ok) throw new HttpError(401, 'invalid_credentials', 'Check your username and password.');
      // Only reveal "disabled" to someone who knows the password.
      if (user.status !== 'active') throw new HttpError(403, 'account_disabled', 'This account is disabled. Ask your host.');
      await db.query('delete from app_sessions where expires_at < now()');
      return { user, ...(await newSession(user.id)) };
    },
    async fromSession(token: string | undefined): Promise<Me> {
      if (!token) throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
      const { rows } = await db.query<AdminUser>(
        `select ${COLUMNS} from profiles where id = (select user_id from app_sessions where token_hash = $1 and expires_at > now())`, [hash(token)]);
      const user = rows[0];
      if (!user) throw new HttpError(401, 'session_expired', 'Your session expired. Sign in again.');
      if (user.status !== 'active') throw new HttpError(403, 'account_disabled', 'This account is disabled. Ask your host.');
      return user;
    },
    logout: (token: string | undefined) => token ? db.query('delete from app_sessions where token_hash = $1', [hash(token)]) : null,
    async changePassword(userId: string, current: string, next: string) {
      if (!(await checkPassword(userId, current))) throw new HttpError(403, 'wrong_password', 'Your current password is wrong.');
      if (current === next) throw new HttpError(400, 'same_password', 'Choose a different password.');
      await identity.setPassword(userId, next);
      await db.query('update profiles set must_change_password = false, updated_at = now() where id = $1', [userId]);
      await revoke(userId);
      return newSession(userId);
    },
    async updateProfile(userId: string, displayName: string, color: string) {
      await db.query('update profiles set display_name = $2, color = $3, updated_at = now() where id = $1', [userId, displayName, color]);
      return (await one('id', userId))!;
    },
    async list(): Promise<AdminUser[]> {
      return (await db.query<AdminUser>(`select ${COLUMNS} from profiles order by created_at`)).rows;
    },
    async resetPassword(userId: string) {
      if (!(await one('id', userId))) throw new HttpError(404, 'not_found', 'No such account.');
      const password = tempPassword();
      await identity.setPassword(userId, password);
      await db.query('update profiles set must_change_password = true, updated_at = now() where id = $1', [userId]);
      await revoke(userId);
      return password;
    },
    /** Edit, role change and enable/disable, with last-admin protection inside one locked transaction. */
    async adminUpdate(actorId: string, userId: string, patch: { username?: string; displayName?: string; role?: Role; status?: 'active' | 'disabled'; adminPassword?: string }) {
      if (patch.role === 'admin') {
        const target = await one('id', userId);
        if (target?.role !== 'admin' && !(await checkPassword(actorId, patch.adminPassword ?? '')))
          throw new HttpError(403, 'wrong_password', 'Enter your own password to grant admin.');
      }
      try {
        await tx(db, async (c) => {
          const admins = (await c.query<{ id: string }>(`select id from profiles where role = 'admin' and status = 'active' for update`)).rows;
          const losing = (patch.role && patch.role !== 'admin') || patch.status === 'disabled';
          if (losing && admins.length === 1 && admins[0]!.id === userId) throw new HttpError(409, 'last_admin', 'This is the only active admin.');
          const r = await c.query(
            `update profiles set username = coalesce($2, username), display_name = coalesce($3, display_name), role = coalesce($4, role), status = coalesce($5, status), updated_at = now() where id = $1`,
            [userId, patch.username ?? null, patch.displayName ?? null, patch.role ?? null, patch.status ?? null]);
          if (!r.rowCount) throw new HttpError(404, 'not_found', 'No such account.');
        });
      } catch (error) {
        if ((error as { code?: string }).code === '23505') throw new HttpError(409, 'username_taken', 'That username is taken.');
        throw error;
      }
      if (patch.status === 'disabled') await revoke(userId);
      return (await one('id', userId))!;
    },
    async remove(userId: string, confirmUsername: string) {
      await tx(db, async (c) => {
        const admins = (await c.query<{ id: string }>(`select id from profiles where role = 'admin' and status = 'active' for update`)).rows;
        const target = (await c.query<{ username: string }>('select username from profiles where id = $1 for update', [userId])).rows[0];
        if (!target) throw new HttpError(404, 'not_found', 'No such account.');
        if (target.username !== confirmUsername) throw new HttpError(400, 'confirm_mismatch', 'The username does not match.');
        if (admins.length === 1 && admins[0]!.id === userId) throw new HttpError(409, 'last_admin', 'This is the only active admin.');
        await c.query('delete from profiles where id = $1', [userId]);
      });
      await identity.remove(userId);
    },
  };
}
export type Accounts = ReturnType<typeof createAccounts>;
