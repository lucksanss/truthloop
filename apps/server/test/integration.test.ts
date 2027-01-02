import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Action, RoomView } from '@truthloop/shared';
import { createApp } from '../src/app';
import { loadEnv } from '../src/env';
import { freshDatabase } from './database';
import { startFakeSupabase } from './fake-supabase';

const ORIGIN = 'http://app.test';
let dbUrl: string, base: string, sql: pg.Client;
let supabase: Awaited<ReturnType<typeof startFakeSupabase>>;
let app: Awaited<ReturnType<typeof createApp>>;
const sockets: Socket[] = [];

const env = () => loadEnv({
  NODE_ENV: 'test', DATABASE_URL: dbUrl, SUPABASE_URL: supabase.url, SUPABASE_SERVICE_ROLE_KEY: 'service-test', APP_ORIGINS: ORIGIN,
  LIVEKIT_URL: 'ws://127.0.0.1:7880', LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'secret-secret-secret-secret-secret',
  SELECT_MS: '60', CHOOSE_MS: '600', ROUND_END_MS: '60', GRACE_MS: '700', HOST_GRACE_MS: '1400', LOGIN_RATE_LIMIT: '100', API_RATE_LIMIT: '5000',
});
async function start() {
  app = await createApp(env());
  await new Promise<void>((done) => app.server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
}

/** Tiny browser stand-in: keeps the session cookie and sends an Origin header. */
class Client {
  cookie = '';
  id = '';
  async req(method: string, path: string, body?: unknown, origin: string | null = ORIGIN) {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie: this.cookie, ...(origin ? { origin } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.getSetCookie()[0];
    if (set) this.cookie = set.split(';')[0]!;
    return { status: res.status, headers: res.headers, body: await res.json() as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  async socket(origin = ORIGIN) {
    const { body } = await this.req('POST', '/api/socket-ticket');
    const s = io(base, { auth: { ticket: body.ticket }, extraHeaders: { origin }, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    await new Promise<void>((done, fail) => { s.on('connect', () => done()); s.on('connect_error', fail); });
    return s;
  }
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = (s: Socket, event: string, payload: unknown) => s.timeout(3000).emitWithAck(event, payload) as Promise<any>;
const until = async <T>(fn: () => T | Promise<T>, ms = 5000): Promise<NonNullable<T>> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 15));
  }
};

const admin = new Client();
let adminPassword = 'bootstrap-password-1';

async function makeUser(username: string) {
  const made = await admin.req('POST', '/api/admin/users', { username, displayName: username, role: 'player' });
  expect(made.status).toBe(201);
  const c = new Client();
  await c.req('POST', '/api/auth/login', { username, password: made.body.password });
  const changed = await c.req('POST', '/api/auth/password', { currentPassword: made.body.password, newPassword: `${username}-password-123` });
  if (!changed.body.user) throw new Error(`makeUser ${username}: ${changed.status} ${JSON.stringify(changed.body)}`);
  c.id = changed.body.user.id;
  return c;
}

interface Seat { client: Client; s: Socket; state: RoomView; id: string; act(action: Action, version?: number): ReturnType<typeof call> }

/** A connected player that tracks the latest snapshot it has been sent. */
async function seat(client: Client, roomId: string) {
  const s = await client.socket();
  const p: Seat = { client, s, state: null as unknown as RoomView, id: client.id,
    act: (action, version = p.state.version) => call(s, 'room:action', { roomId, version, actionId: randomUUID(), action }) };
  s.on('room:state', (v: RoomView) => { if (!p.state || v.version >= p.state.version) p.state = v; });
  const res = await call(s, 'room:enter', { roomId });
  expect(res.ok).toBe(true);
  p.state = res.state;
  return p;
}

const settings = { name: 'Test room', maxPlayers: 6, comfort: 'party', roundLimit: null, privacy: 'code' };
async function lobby(players: Client[]) {
  const made = await players[0]!.req('POST', '/api/rooms', settings);
  expect(made.status).toBe(201);
  for (const p of players.slice(1)) expect((await p.req('POST', '/api/rooms/join', { code: made.body.code })).status).toBe(200);
  const seats: Seat[] = [];
  for (const p of players) seats.push(await seat(p, made.body.id));
  return { roomId: made.body.id as string, code: made.body.code as string, seats };
}

let ann: Client, bob: Client, cat: Client, outsider: Client;

beforeAll(async () => {
  dbUrl = await freshDatabase('tl_integration');
  supabase = await startFakeSupabase(dbUrl);
  sql = new pg.Client({ connectionString: dbUrl });
  await sql.connect();
  await start();
  await app.accounts.create({ username: 'boss', displayName: 'Boss', role: 'admin' }, adminPassword);
  const first = await admin.req('POST', '/api/auth/login', { username: 'boss', password: adminPassword });
  admin.id = first.body.user.id;
  await admin.req('POST', '/api/auth/password', { currentPassword: adminPassword, newPassword: 'boss-password-12345' });
  adminPassword = 'boss-password-12345';
  [ann, bob, cat, outsider] = [await makeUser('ann'), await makeUser('bob'), await makeUser('cat'), await makeUser('out')];
});
afterAll(async () => { sockets.forEach((s) => s.close()); await app.close(); await sql.end(); await supabase.close(); });

describe('accounts and authentication', () => {
  it('has no public registration and keeps non-admins out', async () => {
    const nobody = new Client();
    expect((await nobody.req('POST', '/api/auth/register', {})).status).toBe(404);
    expect((await nobody.req('GET', '/api/admin/users')).status).toBe(401);
    expect((await ann.req('GET', '/api/admin/users')).status).toBe(403);
    expect((await ann.req('POST', '/api/admin/users', { username: 'evil', displayName: 'E', role: 'admin' })).status).toBe(403);
    expect((await ann.req('PATCH', `/api/admin/users/${ann.id}`, { role: 'admin' })).status).toBe(403);
    expect((await ann.req('PUT', '/api/profile', { displayName: 'Ann', color: '#7FD1B9', role: 'admin' })).body.user.role).toBe('player');
  });
  it('blocks writes from other origins', async () => {
    expect((await ann.req('POST', '/api/rooms', settings, 'http://evil.test')).status).toBe(403);
    expect((await ann.req('POST', '/api/rooms', settings, null)).status).toBe(403);
  });
  it('sets an httpOnly cookie and never returns internal identifiers', async () => {
    const c = new Client();
    const res = await c.req('POST', '/api/auth/login', { username: 'ann', password: 'ann-password-123' });
    expect(res.headers.getSetCookie()[0]).toMatch(/HttpOnly.*SameSite=Lax|SameSite=Lax.*HttpOnly/i);
    expect(JSON.stringify(res.body)).not.toMatch(/truthloop\.invalid|password_hash|token/);
  });
  it('requires a password change before anything else', async () => {
    const made = await admin.req('POST', '/api/admin/users', { username: 'fresh', displayName: 'Fresh', role: 'player' });
    const c = new Client();
    await c.req('POST', '/api/auth/login', { username: 'fresh', password: made.body.password });
    expect((await c.req('POST', '/api/rooms', settings)).body.error).toBe('password_change_required');
  });
  it('rejects disabled accounts and ends their sessions; reset revokes too', async () => {
    const dan = await makeUser('dan');
    const s = await dan.socket();
    const ended = new Promise((r) => s.once('session:ended', r));
    await admin.req('PATCH', `/api/admin/users/${dan.id}`, { status: 'disabled' });
    await ended;
    expect((await dan.req('GET', '/api/auth/me')).status).toBe(401);
    expect((await dan.req('POST', '/api/auth/login', { username: 'dan', password: 'dan-password-123' })).body.error).toBe('account_disabled');
    expect((await dan.req('POST', '/api/auth/login', { username: 'dan', password: 'wrong' })).body.error).toBe('invalid_credentials');
    await admin.req('PATCH', `/api/admin/users/${dan.id}`, { status: 'active' });
    await dan.req('POST', '/api/auth/login', { username: 'dan', password: 'dan-password-123' });
    await admin.req('POST', `/api/admin/users/${dan.id}/reset-password`);
    expect((await dan.req('GET', '/api/auth/me')).body.error).toBe('session_expired');
  });
  it('protects the last admin, admin grants and deletion', async () => {
    expect((await admin.req('PATCH', `/api/admin/users/${admin.id}`, { role: 'player' })).body.error).toBe('last_admin');
    expect((await admin.req('PATCH', `/api/admin/users/${admin.id}`, { status: 'disabled' })).body.error).toBe('last_admin');
    expect((await admin.req('PATCH', `/api/admin/users/${cat.id}`, { role: 'admin' })).body.error).toBe('wrong_password');
    const eve = await makeUser('eve');
    expect((await admin.req('DELETE', `/api/admin/users/${eve.id}`, { confirmUsername: 'nope' })).status).toBe(400);
    expect((await admin.req('DELETE', `/api/admin/users/${eve.id}`, { confirmUsername: 'eve' })).status).toBe(200);
    expect((await eve.req('GET', '/api/auth/me')).status).toBe(401);
  });
});

describe('rooms, sockets and the game', () => {
  it('rejects bad tickets and origins', async () => {
    const s = io(base, { auth: { ticket: 'nope' }, extraHeaders: { origin: ORIGIN }, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    await new Promise((r) => s.once('connect_error', r));
    await expect(ann.socket('http://evil.test')).rejects.toBeTruthy();
  });

  it('keeps outsiders out and rejects forged, stale and duplicate actions', async () => {
    const { roomId, seats: [a, b, c] } = await lobby([ann, bob, cat]);
    const spy = await outsider.socket();
    expect((await call(spy, 'room:enter', { roomId })).error).toBe('not_member');
    expect((await call(spy, 'room:action', { roomId, version: 1, actionId: randomUUID(), action: { type: 'start' } })).ok).toBe(false);
    expect((await call(spy, 'chat:send', { roomId, clientId: randomUUID(), text: 'hi' })).ok).toBe(false);
    expect((await outsider.req('POST', `/api/rooms/${roomId}/voice-token`)).status).toBe(403);
    expect((await outsider.req('POST', '/api/rooms/join', { code: 'ZZZZZZ' })).body.error).toBe('invalid_code');

    expect((await call(b!.s, 'room:action', { roomId, version: 1, actionId: 'x', action: { type: 'start' } })).error).toBe('invalid_input');
    expect((await call(b!.s, 'room:action', { roomId, version: 1, actionId: randomUUID(), action: { type: 'award', winner: b!.id } })).error).toBe('invalid_input');
    await until(() => a!.state.members.every((m) => m.connected));
    for (const p of [a!, b!, c!]) await p.act({ type: 'ready', ready: true }, p.state.version);
    await until(() => a!.state.members.every((m) => m.ready));
    expect((await b!.act({ type: 'start' })).error).toBe('forbidden');
    expect((await b!.act({ type: 'kick', userId: c!.id, ban: true })).error).toBe('forbidden');
    const lobbyVersion = a!.state.version;
    expect((await a!.act({ type: 'start' })).ok).toBe(true);
    await until(() => a!.state.phase === 'CHOOSING');
    const answerer = [a!, b!, c!].find((p) => p.id === a!.state.turn!.answererId)!;
    expect((await answerer.act({ type: 'choose', choice: 'dare' }, lobbyVersion)).error).toBe('stale');
    expect((await answerer.act({ type: 'choose', choice: 'dare' }, 99999)).error).toBe('stale');
    const actionId = randomUUID();
    await until(() => answerer.state.phase === 'CHOOSING');
    const payload = { roomId, version: answerer.state.version, actionId, action: { type: 'choose', choice: 'dare' } };
    expect((await call(answerer.s, 'room:action', payload)).ok).toBe(true);
    expect((await call(answerer.s, 'room:action', payload)).error).toBe('duplicate');
    sockets.splice(0).forEach((s) => s.close());
  });

  it('plays five synchronized rounds and records them', async () => {
    const { roomId, seats } = await lobby([ann, bob, cat]);
    await until(() => seats[0]!.state.members.every((m) => m.connected));
    for (const p of seats) await p.act({ type: 'ready', ready: true });
    await until(() => seats[0]!.state.members.every((m) => m.ready));
    await seats[0]!.act({ type: 'start' });
    for (let round = 0; round < 5; round++) {
      await until(() => seats.every((p) => p.state.phase === 'CHOOSING' && p.state.completedRounds === round));
      const { turn } = seats[0]!.state;
      expect(new Set(seats.map((p) => JSON.stringify(p.state.turn))).size).toBe(1);
      expect(turn!.answererId).not.toBe(turn!.questionerId);
      const q = seats.find((p) => p.id === turn!.questionerId)!, a = seats.find((p) => p.id === turn!.answererId)!;
      const sync = async (phase: string) => until(() => seats.every((p) => p.state.phase === phase));
      expect((await a.act({ type: 'choose', choice: 'dare' })).ok).toBe(true); await sync('ASKING_LIVE');
      expect((await q.act({ type: 'asked' })).ok).toBe(true); await sync('RESPONDING');
      expect((await a.act({ type: 'done' })).ok).toBe(true); await sync('CONFIRMING');
      expect((await q.act({ type: 'confirm' })).ok).toBe(true);
    }
    await until(() => seats[0]!.state.completedRounds === 5);
    const { rows } = await sql.query(`select count(*)::int as n from game_turns where room_id=$1 and outcome='completed'`, [roomId]);
    expect(rows[0].n).toBe(5);
    sockets.splice(0).forEach((s) => s.close());
  });

  it('dedupes and rate limits chat, and returns history on rejoin', async () => {
    const { roomId, seats: [a, b] } = await lobby([ann, bob]);
    const got: string[] = [];
    b!.s.on('chat:message', (m) => got.push(m.text));
    const clientId = randomUUID();
    await call(a!.s, 'chat:send', { roomId, clientId, text: '<b>plain</b>' });
    await call(a!.s, 'chat:send', { roomId, clientId, text: '<b>plain</b>' });
    for (let i = 0; i < 3; i++) await call(a!.s, 'chat:send', { roomId, clientId: randomUUID(), text: `m${i}` });
    expect((await call(a!.s, 'chat:send', { roomId, clientId: randomUUID(), text: 'flood' })).error).toBe('rate_limited');
    await until(() => got.length === 4);
    expect(got[0]).toBe('<b>plain</b>');
    const again = await bob.socket();
    const replaced = new Promise((r) => b!.s.once('session:replaced', r));
    const res = await call(again, 'room:enter', { roomId });
    await replaced; // newest connection takes control
    expect(res.messages).toHaveLength(4);
    sockets.splice(0).forEach((s) => s.close());
  });

  it('reconnects within the grace period, transfers the host, and recovers after a restart', async () => {
    const { roomId, seats: [a, b, c] } = await lobby([ann, bob, cat]);
    await until(() => a!.state.members.every((m) => m.connected));
    c!.s.close();
    await until(() => a!.state.members.find((m) => m.userId === cat.id)?.connected === false);
    const c2 = await seat(cat, roomId);
    await until(() => a!.state.members.find((m) => m.userId === cat.id)?.connected === true);
    a!.s.close(); // host leaves and does not return
    await until(() => b!.state.hostId !== ann.id, 4000);
    expect([bob.id, cat.id]).toContain(b!.state.hostId);
    const host = b!.state.hostId === bob.id ? b! : c2;
    const other = host === b ? c2 : b!;
    await until(() => b!.state.members.length === 2 && c2.state.members.length === 2);
    await host.act({ type: 'ready', ready: true }); await other.act({ type: 'ready', ready: true });
    await until(() => host.state.members.every((m) => m.ready));
    await host.act({ type: 'start' });
    await until(() => host.state.phase === 'CHOOSING');
    const before = host.state;

    sockets.splice(0).forEach((s) => s.close());
    await app.close();
    await start();
    const r1 = await seat(bob, roomId), r2 = await seat(cat, roomId);
    const after = r1.state;
    expect(after.turn!.id).toBe(before.turn!.id);
    expect(after.version).toBeGreaterThan(before.version);
    expect(['CHOOSING', 'ASKING_LIVE']).toContain(after.phase);
    await until(() => r2.state.phase === 'ASKING_LIVE'); // the choice timer still works
    expect(r2.state.turn!.choice).toBe('dare');
    sockets.splice(0).forEach((s) => s.close());
  });

  it('issues short-lived, room-scoped, audio-only voice tokens', async () => {
    const { roomId } = await lobby([ann, bob]);
    const res = await ann.req('POST', `/api/rooms/${roomId}/voice-token`);
    const claims = JSON.parse(Buffer.from(res.body.token.split('.')[1], 'base64url').toString());
    expect(claims.sub).toBe(ann.id);
    expect(claims.video).toMatchObject({ room: roomId, roomJoin: true, canPublishSources: ['microphone'], canPublishData: false });
    expect(claims.video.roomAdmin).toBeUndefined();
    expect(claims.exp - claims.nbf).toBeLessThanOrEqual(600);
    sockets.splice(0).forEach((s) => s.close());
  });
});

describe('direct messages', () => {
  it('delivers one-to-one, ignores duplicates, tracks unread, typing and seen', async () => {
    const [ann, bob, cat] = [await makeUser('dm_a'), await makeUser('dm_b'), await makeUser('dm_c')];
    const [sa, sb, sc] = [await ann.socket(), await bob.socket(), await cat.socket()];
    const got: Array<{ text: string; from: string }> = [], seen: unknown[] = [], typed: unknown[] = [], leaked: unknown[] = [];
    sb.on('dm:message', (m) => got.push(m)); sa.on('dm:seen', (e) => seen.push(e)); sb.on('dm:typing', (e) => typed.push(e)); sc.on('dm:message', (m) => leaked.push(m));
    const clientId = randomUUID();
    expect((await call(sa, 'dm:send', { to: bob.id, clientId, text: ' hello <b>bob</b> ' })).ok).toBe(true);
    await call(sa, 'dm:send', { to: bob.id, clientId, text: 'hello <b>bob</b>' });
    await until(() => got.length || undefined);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ from: ann.id, text: 'hello <b>bob</b>' });
    expect(leaked).toHaveLength(0);

    const inbox = (await bob.req('GET', '/api/dm')).body;
    expect(inbox.unread).toBe(1);
    expect(inbox.conversations[0]).toMatchObject({ id: ann.id, name: 'dm_a', unread: 1, mine: false, text: 'hello <b>bob</b>' });
    expect((await ann.req('GET', '/api/dm')).body.conversations[0]).toMatchObject({ id: bob.id, unread: 0, mine: true });

    await call(sa, 'dm:typing', { with: bob.id });
    await until(() => typed.length || undefined);
    expect(typed[0]).toMatchObject({ from: ann.id });

    expect((await call(sb, 'dm:read', { with: ann.id })).ok).toBe(true);
    await until(() => seen.length || undefined);
    expect(seen[0]).toMatchObject({ by: bob.id, from: ann.id });
    const thread = (await bob.req('GET', `/api/dm/${ann.id}`)).body;
    expect(thread.person.name).toBe('dm_a');
    expect(thread.messages).toHaveLength(1);
    expect(thread.messages[0].readAt).not.toBeNull();
    expect((await bob.req('GET', '/api/dm')).body.unread).toBe(0);
    // A third person sees nothing of this conversation.
    expect((await cat.req('GET', `/api/dm/${ann.id}`)).body.messages).toHaveLength(0);
    sockets.splice(0).forEach((x) => x.close());
  });

  it('lists who is active now and tells others when they leave', async () => {
    const [ann, bob] = [await makeUser('dm_h'), await makeUser('dm_i')];
    const sa = await ann.socket();
    const events: Array<{ id: string; online: boolean }> = [];
    sa.on('presence', (e) => events.push(e));
    expect((await bob.req('GET', '/api/active')).body.active).not.toContain(bob.id);
    const sb = await bob.socket();
    await until(() => events.find((e) => e.id === bob.id && e.online));
    expect((await ann.req('GET', '/api/active')).body.active).toContain(bob.id);
    sb.close();
    await until(() => events.find((e) => e.id === bob.id && !e.online));
    expect((await ann.req('GET', '/api/active')).body.active).not.toContain(bob.id);
    expect((await new Client().req('GET', '/api/active')).status).toBe(401);
    sockets.splice(0).forEach((x) => x.close());
  });

  it('refuses yourself, blocked senders, empty text and anonymous callers', async () => {
    const [ann, bob] = [await makeUser('dm_d'), await makeUser('dm_e')];
    const sa = await ann.socket();
    const send = (to: string, text = 'hi') => call(sa, 'dm:send', { to, clientId: randomUUID(), text });
    expect((await send(ann.id)).ok).toBe(false);
    expect((await send(bob.id, '   ')).ok).toBe(false);
    expect((await send(bob.id)).ok).toBe(true);
    await bob.req('PUT', `/api/blocks/${ann.id}`);
    const refused = await send(bob.id);
    expect(refused.ok).toBe(false);
    expect(refused.message).toBe('That person is not available.');
    expect((await new Client().req('GET', '/api/dm')).status).toBe(401);
    expect((await new Client().req('GET', '/api/people')).status).toBe(401);
    expect((await ann.req('GET', '/api/people')).body.people.some((p: { id: string }) => p.id === ann.id)).toBe(false);
    sockets.splice(0).forEach((x) => x.close());
  });

  it('rate limits floods', async () => {
    const [ann, bob] = [await makeUser('dm_f'), await makeUser('dm_g')];
    const sa = await ann.socket();
    const results = [];
    for (let i = 0; i < 8; i++) results.push((await call(sa, 'dm:send', { to: bob.id, clientId: randomUUID(), text: `m${i}` })).ok);
    expect(results.filter((ok) => !ok).length).toBeGreaterThan(0);
    sockets.splice(0).forEach((x) => x.close());
  });
});

describe('invites, recap and stats', () => {
  it('delivers an invite only to an active person outside the room', async () => {
    const host = await makeUser('inviter'), guest = await makeUser('invitee');
    const room = (await host.req('POST', '/api/rooms', { name: 'Invite me', maxPlayers: 4, comfort: 'chill', roundLimit: 5, privacy: 'code' })).body;
    const s = await host.socket();
    await call(s, 'room:enter', { roomId: room.id });
    expect((await call(s, 'invite:send', { roomId: room.id, to: guest.id })).error).toBe('offline');
    const g = await guest.socket();
    const got: unknown[] = [];
    g.on('invite', (i) => got.push(i));
    expect((await call(g, 'invite:send', { roomId: room.id, to: host.id })).error).toBe('not_member');
    expect((await call(s, 'invite:send', { roomId: room.id, to: guest.id })).ok).toBe(true);
    await until(() => got.length);
    expect(got[0]).toMatchObject({ roomId: room.id, code: room.code, roomName: 'Invite me', fromName: 'inviter' });
    expect((await call(s, 'invite:send', { roomId: room.id, to: guest.id })).error).toBe('rate_limited');
    expect((await guest.req('GET', '/api/stats')).body.stats).toEqual({ rooms: 0, truths: 0, dares: 0, asked: 0 });
    s.close(); g.close();
  });
});

describe('funny titles', () => {
  it('lets players set and clear only their own title, and rejects markup', async () => {
    const [ann, bob] = [await makeUser('ttl_a'), await makeUser('ttl_b')];
    expect((await ann.req('PUT', '/api/profile/title', { title: '  Banana Boss ' })).status).toBe(200);
    expect((await bob.req('GET', '/api/titles')).body.titles[ann.id]).toBe('Banana Boss');
    expect((await bob.req('PUT', '/api/profile/title', { title: '<img src=x>' })).status).toBe(400);
    expect((await bob.req('PUT', '/api/profile/title', { title: 'x'.repeat(25) })).status).toBe(400);
    expect((await new Client().req('GET', '/api/titles')).status).toBe(401);
    await ann.req('PUT', '/api/profile/title', { title: '' });
    expect((await bob.req('GET', '/api/titles')).body.titles[ann.id]).toBeUndefined();
  });
});

describe('profile pictures', () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]);
  const put = (c: Client, body: Buffer, type = 'image/jpeg') => fetch(`${base}/api/profile/photo`, { method: 'PUT', headers: { 'content-type': type, cookie: c.cookie, origin: ORIGIN }, body: new Uint8Array(body) });
  const get = (c: Client, id: string, etag?: string) => fetch(`${base}/api/avatar/${id}`, { headers: { cookie: c.cookie, ...(etag ? { 'if-none-match': etag } : {}) } });

  it('stores a small JPEG, shows it to other players and lets the owner remove it', async () => {
    const [ann, bob] = [await makeUser('pic_a'), await makeUser('pic_b')];
    expect((await get(bob, ann.id)).status).toBe(404);
    expect((await put(ann, jpeg)).status).toBe(200);
    const seen = await get(bob, ann.id);
    expect(seen.status).toBe(200);
    expect(seen.headers.get('content-type')).toBe('image/jpeg');
    expect(Buffer.from(await seen.arrayBuffer()).equals(jpeg)).toBe(true);
    expect((await get(bob, ann.id, seen.headers.get('etag')!)).status).toBe(304);
    expect((await get(new Client(), ann.id)).status).toBe(401);
    expect((await ann.req('DELETE', '/api/profile/photo')).status).toBe(200);
    expect((await get(bob, ann.id)).status).toBe(404);
  });

  it('refuses things that are not small JPEGs, and writes from other origins', async () => {
    const ann = await makeUser('pic_c');
    expect((await put(ann, Buffer.from('<script>alert(1)</script>'.repeat(10)))).status).toBe(400);
    expect((await put(ann, jpeg, 'text/html')).status).toBe(400);
    expect((await put(ann, Buffer.concat([jpeg, Buffer.alloc(250_000)]))).status).toBe(413);
    const evil = await fetch(`${base}/api/profile/photo`, { method: 'PUT', headers: { 'content-type': 'image/jpeg', cookie: ann.cookie, origin: 'https://evil.test' }, body: new Uint8Array(jpeg) });
    expect(evil.status).toBe(403);
    expect((await get(ann, ann.id)).status).toBe(404);
  });
});

describe('single-service hosting', () => {
  it('creates a first admin only while none exists', async () => {
    expect(await app.accounts.ensureFirstAdmin('second_admin', 'another-password-123')).toBe(false);
    expect((await sql.query("select 1 from profiles where username = 'second_admin'")).rowCount).toBe(0);
  });

  it('serves the web app without swallowing API or asset errors', async () => {
    const dist = mkdtempSync(join(tmpdir(), 'tl-web-'));
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>TRUTHLOOP</title>');
    const web = await createApp(loadEnv({ DATABASE_URL: dbUrl, SUPABASE_URL: supabase.url, SUPABASE_SERVICE_ROLE_KEY: 'service-test', WEB_DIST: dist, RENDER_EXTERNAL_URL: ORIGIN }));
    await new Promise<void>((done) => web.server.listen(0, '127.0.0.1', done));
    const url = `http://127.0.0.1:${(web.server.address() as { port: number }).port}`;
    const get = (path: string) => fetch(url + path, { headers: { accept: 'text/html,*/*' } });
    const page = await get('/join/ABC234');
    expect(await page.text()).toContain('TRUTHLOOP');
    expect(page.headers.get('content-security-policy')).toContain("connect-src 'self' https: wss:");
    expect((await get('/api/nope')).status).toBe(404);
    expect((await get('/assets/nope.js')).status).toBe(404);
    // Long polling from the same origin sends no Origin header; other sites are still refused.
    const poll = (headers: Record<string, string>) => fetch(url + '/socket.io/?EIO=4&transport=polling', { headers }).then((r) => r.status);
    expect(await poll({ 'sec-fetch-site': 'same-origin' })).toBe(200);
    expect(await poll({ 'sec-fetch-site': 'cross-site' })).toBe(403);
    expect(await poll({ origin: 'https://evil.test', 'sec-fetch-site': 'same-origin' })).toBe(403);
    await web.close();
    rmSync(dist, { recursive: true });
  });
});

describe('row level security', () => {
  const as = async (role: string, sub: string, query: string) => {
    await sql.query('begin');
    try {
      await sql.query(`set local role ${role}`);
      await sql.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub]);
      return (await sql.query(query)).rows;
    } finally { await sql.query('rollback'); }
  };
  it('lets a signed-in client read only its own profile', async () => {
    expect(await as('authenticated', ann.id, 'select id from profiles')).toEqual([{ id: ann.id }]);
  });
  it('denies writes and every private table', async () => {
    await expect(as('authenticated', ann.id, `update profiles set role='admin'`)).rejects.toThrow(/permission denied/);
    for (const t of ['auth_identities', 'app_sessions', 'rooms', 'room_members', 'messages', 'game_sessions', 'game_turns', 'reports']) {
      await expect(as('authenticated', ann.id, `select * from ${t}`)).rejects.toThrow(/permission denied/);
      await expect(as('anon', '', `select * from ${t}`)).rejects.toThrow(/permission denied/);
    }
  });
  it('has RLS enabled on every public table', async () => {
    const { rows } = await sql.query(`select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity`);
    expect(rows).toEqual([]);
  });
});

// Runs last: it deliberately exhausts the login limit.
describe('login limits and logout', () => {
  it('limits password guessing per account and keeps other devices signed in on logout', async () => {
    const phone = new Client(), laptop = new Client();
    for (const c of [phone, laptop]) await c.req('POST', '/api/auth/login', { username: 'ann', password: 'ann-password-123' });
    const kept = await laptop.socket();
    await phone.req('POST', '/api/auth/logout', {});
    expect((await phone.req('GET', '/api/auth/me')).status).toBe(401);
    expect(kept.connected).toBe(true);
    kept.close();

    // A different forwarded IP each time, so only the per-account limit can stop this.
    let status = 0;
    for (let i = 0; i < 300 && status !== 429; i++) status = (await fetch(base + '/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': `10.0.${i >> 8}.${i % 256}` },
      body: JSON.stringify({ username: 'ghost', password: 'nope' }),
    })).status;
    expect(status).toBe(429);
  });
});
