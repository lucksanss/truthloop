import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import cors from 'cors';
import { parseCookie, stringifySetCookie } from 'cookie';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import {
  actionEnvelope, changePasswordSchema, chatSchema, createUserSchema, deleteUserSchema, enterSchema, joinSchema, loginSchema, dmSendSchema, dmWithSchema, titleSchema, inviteSchema,
  profileSchema, reportSchema, roomSettingsSchema, updateUserSchema, type Ack, type Me,
} from '@truthloop/shared';
import { createAccounts, HttpError } from './accounts';
import { createDb } from './db';
import type { Env } from './env';
import { GameError } from './game/engine';
import { createIdentity } from './identity';
import { createDm, DmError } from './dm';
import { createTitles } from './titles';
import { createPhotos, looksLikeJpeg, MAX_PHOTO } from './photos';
import { createRooms } from './rooms/manager';

const COOKIE = 'tl_session';
const uuid = z.uuid();
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { user?: Me; token?: string } }
}

export async function createApp(env: Env) {
  const db = createDb(env.DATABASE_URL, env.DATABASE_CA_CERT);
  const accounts = createAccounts(db, createIdentity(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY));
  const dm = await createDm(db);
  const photos = await createPhotos(db);
  const titles = await createTitles(db);
  const rooms = createRooms(db, env.timings, env.ROOM_EMPTY_TTL_MS);
  const roomService = env.voice ? new RoomServiceClient(env.voice.url.replace(/^ws/, 'http'), env.voice.key, env.voice.secret) : null;
  const dropVoice = (roomId: string, userId: string) => void roomService?.removeParticipant(roomId, userId).catch(() => {});

  const app = express();
  const server = createServer(app);
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(helmet({
    // The web app may be served from here, and voice connects to LiveKit over https and wss.
    contentSecurityPolicy: { directives: { connectSrc: ["'self'", 'https:', 'wss:'], upgradeInsecureRequests: env.cookieSecure ? [] : null } },
  }));
  app.use(cors({ origin: env.origins, credentials: true }));
  app.use(express.json({ limit: '8kb' }));
  app.use('/api/profile/photo', express.raw({ type: 'image/jpeg', limit: MAX_PHOTO }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Browsers always send Origin on cross-site writes; requiring a known one blocks CSRF.
    if (req.method !== 'GET' && req.method !== 'HEAD' && !env.origins.includes(req.get('origin') ?? ''))
      return next(new HttpError(403, 'bad_origin', 'Request blocked.'));
    req.token = parseCookie(req.headers.cookie ?? '')[COOKIE];
    next();
  });
  const limit = (max: number, windowMs = 60_000) => rateLimit({
    windowMs, limit: max, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { error: 'rate_limited', message: 'Too many attempts. Wait a minute.' },
  });
  app.use('/api', limit(env.API_RATE_LIMIT));

  const setCookie = (res: Response, value: string, maxAgeMs: number) => res.append('Set-Cookie', stringifySetCookie({
    name: COOKIE, value, httpOnly: true, secure: env.cookieSecure, sameSite: 'lax', path: '/', maxAge: Math.floor(maxAgeMs / 1000),
  }));
  const auth = async (req: Request, _res: Response, next: NextFunction) => { req.user = await accounts.fromSession(req.token); next(); };
  const ready = (req: Request, _res: Response, next: NextFunction) =>
    next(req.user!.mustChangePassword ? new HttpError(403, 'password_change_required', 'Change your temporary password first.') : undefined);
  const admin = (req: Request, _res: Response, next: NextFunction) =>
    next(req.user!.role === 'admin' ? undefined : new HttpError(403, 'forbidden', 'Not allowed.'));
  const player = [auth, ready];
  const adminOnly = [auth, ready, admin];
  const id = (req: Request) => uuid.parse(req.params.id);

  app.get('/health', (_req, res) => { res.json({ ok: true }); });

  // Second limit per account, so rotating or spoofing IPs does not allow unlimited guesses.
  const perAccount = rateLimit({
    windowMs: 15 * 60_000, limit: env.LOGIN_RATE_LIMIT * 2, skipSuccessfulRequests: true, legacyHeaders: false, standardHeaders: false,
    keyGenerator: (req) => `user:${String((req.body as { username?: unknown } | undefined)?.username ?? '').trim().toLowerCase().slice(0, 20)}`,
    message: { error: 'rate_limited', message: 'Too many attempts. Wait a few minutes.' },
  });
  app.post('/api/auth/login', limit(env.LOGIN_RATE_LIMIT), perAccount, async (req, res) => {
    const { username, password } = loginSchema.parse(req.body);
    const { user, token, maxAgeMs } = await accounts.login(username, password);
    await accounts.logout(req.token);
    setCookie(res, token, maxAgeMs);
    res.json({ user });
  });
  app.post('/api/auth/logout', async (req, res) => {
    // Only this device's sockets; the same player may be signed in elsewhere.
    for (const s of io.sockets.sockets.values()) if (req.token && s.data.token === req.token) { s.emit('session:ended', { reason: 'signed_out' }); s.disconnect(true); }
    await accounts.logout(req.token);
    setCookie(res, '', 0);
    res.json({ ok: true });
  });
  app.get('/api/auth/me', auth, (req, res) => { res.json({ user: req.user }); });
  app.post('/api/auth/password', limit(Math.max(10, env.LOGIN_RATE_LIMIT)), auth, async (req, res) => {
    const body = changePasswordSchema.parse(req.body);
    const { token, maxAgeMs } = await accounts.changePassword(req.user!.id, body.currentPassword, body.newPassword);
    setCookie(res, token, maxAgeMs);
    res.json({ user: await accounts.get(req.user!.id) });
  });
  app.put('/api/profile', player, async (req: Request, res: Response) => {
    const body = profileSchema.parse(req.body);
    res.json({ user: await accounts.updateProfile(req.user!.id, body.displayName, body.color) });
  });

  // Funny titles that players choose for themselves.
  app.get('/api/titles', player, async (_req: Request, res: Response) => { res.json({ titles: await titles.all() }); });
  app.put('/api/profile/title', player, async (req: Request, res: Response) => {
    await titles.set(req.user!.id, titleSchema.parse(req.body).title);
    res.json({ ok: true });
  });
  // A player's own history, counted from the turns the server recorded.
  app.get('/api/stats', player, async (req: Request, res: Response) => {
    const { rows } = await db.query(`select
      count(distinct room_id)::int as rooms,
      count(*) filter (where answerer_id = $1 and choice = 'truth')::int as truths,
      count(*) filter (where answerer_id = $1 and choice = 'dare')::int as dares,
      count(*) filter (where questioner_id = $1)::int as asked
      from game_turns where outcome = 'completed' and (answerer_id = $1 or questioner_id = $1)`, [req.user!.id]);
    res.json({ stats: rows[0] });
  });
  // Profile picture: a small JPEG the browser has already cropped and shrunk.
  app.put('/api/profile/photo', player, async (req: Request, res: Response) => {
    if (!looksLikeJpeg(req.body)) throw new HttpError(400, 'bad_photo', 'Send a JPEG picture under 200 KB.');
    await photos.set(req.user!.id, req.body);
    res.json({ ok: true });
  });
  app.delete('/api/profile/photo', player, async (req: Request, res: Response) => { await photos.remove(req.user!.id); res.json({ ok: true }); });
  app.get('/api/avatar/:id', player, async (req: Request, res: Response) => {
    const found = await photos.get(id(req));
    if (!found) throw new HttpError(404, 'no_photo', 'No picture.');
    const etag = `"${found.at}"`;
    res.set({ 'Cache-Control': 'private, no-cache', ETag: etag, 'Content-Type': 'image/jpeg', 'Content-Disposition': 'inline' });
    if (req.get('if-none-match') === etag) return void res.status(304).end();
    res.send(found.data);
  });

  // One-time ticket so the socket can live on a different domain without third-party cookies.
  const tickets = new Map<string, { token: string; expires: number }>();
  app.post('/api/socket-ticket', player, (req: Request, res: Response) => {
    for (const [k, v] of tickets) if (v.expires < Date.now()) tickets.delete(k);
    const ticket = randomBytes(24).toString('base64url');
    tickets.set(ticket, { token: req.token!, expires: Date.now() + 30_000 });
    res.json({ ticket });
  });

  app.get('/api/admin/users', adminOnly, async (_req: Request, res: Response) => { res.json({ users: await accounts.list() }); });
  app.post('/api/admin/users', adminOnly, async (req: Request, res: Response) => {
    const body = createUserSchema.parse(req.body);
    if (body.role === 'admin') {
      // Re-check the acting admin's password before granting admin to a new account.
      await accounts.login(req.user!.username, body.adminPassword ?? '').then((r) => accounts.logout(r.token))
        .catch(() => { throw new HttpError(403, 'wrong_password', 'Enter your own password to grant admin.'); });
    }
    res.status(201).json(await accounts.create(body));
  });
  app.patch('/api/admin/users/:id', adminOnly, async (req: Request, res: Response) => {
    const target = id(req);
    const user = await accounts.adminUpdate(req.user!.id, target, updateUserSchema.parse(req.body));
    if (user.status === 'disabled') { dropSockets(user.id, 'account_disabled'); await rooms.evict(user.id); }
    res.json({ user });
  });
  app.post('/api/admin/users/:id/reset-password', adminOnly, async (req: Request, res: Response) => {
    const target = id(req);
    const password = await accounts.resetPassword(target);
    dropSockets(target, 'session_expired');
    res.json({ password });
  });
  app.delete('/api/admin/users/:id', adminOnly, async (req: Request, res: Response) => {
    const target = id(req);
    const { confirmUsername } = deleteUserSchema.parse(req.body);
    if (target === req.user!.id) throw new HttpError(409, 'self_delete', 'You cannot delete your own account.');
    // Validate before doing anything destructive.
    if ((await accounts.get(target))?.username !== confirmUsername) throw new HttpError(400, 'confirm_mismatch', 'The username does not match.');
    await rooms.evict(target);
    dropSockets(target, 'session_expired');
    await accounts.remove(target, confirmUsername);
    res.json({ ok: true });
  });
  app.get('/api/admin/reports', adminOnly, async (_req: Request, res: Response) => {
    const { rows } = await db.query(`select r.id, a.username as reporter, b.username as reported, r.reason, r.created_at as "createdAt"
      from reports r join profiles a on a.id=r.reporter_id join profiles b on b.id=r.reported_id order by r.created_at desc limit 100`);
    res.json({ reports: rows });
  });

  app.get('/api/rooms', player, (req: Request, res: Response) => { res.json({ rooms: rooms.mine(req.user!.id) }); });
  app.post('/api/rooms', limit(10), player, async (req: Request, res: Response) => {
    res.status(201).json(await rooms.create(req.user!, roomSettingsSchema.parse(req.body)));
  });
  // Low limit: stops people guessing room codes.
  app.post('/api/rooms/join', limit(20), player, async (req: Request, res: Response) => {
    res.json(await rooms.joinByCode(req.user!, joinSchema.parse(req.body).code));
  });
  app.post('/api/rooms/:id/voice-token', limit(30), player, async (req: Request, res: Response) => {
    const roomId = id(req);
    if (!rooms.isMember(roomId, req.user!.id)) throw new HttpError(403, 'not_member', 'You are not in this room.');
    if (!env.voice) throw new HttpError(503, 'voice_unavailable', 'Voice is not set up on this server.');
    const token = new AccessToken(env.voice.key, env.voice.secret, { identity: req.user!.id, name: req.user!.displayName, ttl: '10m' });
    token.addGrant({ roomJoin: true, room: roomId, canPublish: true, canSubscribe: true, canPublishData: false, canPublishSources: [TrackSource.MICROPHONE] });
    res.json({ url: env.voice.url, token: await token.toJwt() });
  });

  // Direct messages. Real-time delivery goes over the socket; these serve the lists and history.
  // Who has a live connection right now (a person may have several devices).
  const online = new Map<string, number>();
  app.get('/api/active', player, (req: Request, res: Response) => { res.json({ active: [...online.keys()].filter((i) => i !== req.user!.id) }); });
  app.get('/api/people', player, async (req: Request, res: Response) => { res.json({ people: await dm.people(req.user!.id) }); });
  app.get('/api/dm', player, async (req: Request, res: Response) => { res.json({ conversations: await dm.inbox(req.user!.id), unread: await dm.unreadTotal(req.user!.id) }); });
  app.get('/api/dm/:id', player, async (req: Request, res: Response) => {
    const other = await dm.person(id(req));
    if (!other) throw new HttpError(404, 'unavailable', 'That person is not available.');
    res.json({ person: other, messages: await dm.thread(req.user!.id, other.id) });
  });

  app.get('/api/blocks', player, async (req: Request, res: Response) => {
    const { rows } = await db.query<{ blocked_id: string }>('select blocked_id from blocks where blocker_id=$1', [req.user!.id]);
    res.json({ blocked: rows.map((r) => r.blocked_id) });
  });
  app.put('/api/blocks/:id', player, async (req: Request, res: Response) => {
    const target = id(req);
    if (target === req.user!.id) throw new HttpError(400, 'self', 'You cannot block yourself.');
    await db.query('insert into blocks (blocker_id, blocked_id) select $1, id from profiles where id=$2 on conflict do nothing', [req.user!.id, target]);
    res.json({ ok: true });
  });
  app.delete('/api/blocks/:id', player, async (req: Request, res: Response) => {
    await db.query('delete from blocks where blocker_id=$1 and blocked_id=$2', [req.user!.id, id(req)]);
    res.json({ ok: true });
  });
  app.post('/api/reports', limit(10), player, async (req: Request, res: Response) => {
    const body = reportSchema.parse(req.body);
    if (body.reportedId === req.user!.id) throw new HttpError(400, 'self', 'You cannot report yourself.');
    await db.query(`insert into reports (reporter_id, reported_id, room_id, reason)
      select $1, p.id, (select id from rooms where id=$3), $4 from profiles p where p.id=$2`, [req.user!.id, body.reportedId, body.roomId, body.reason]);
    res.status(201).json({ ok: true });
  });

  if (env.WEB_DIST) {
    const dist = resolve(env.WEB_DIST);
    app.use(express.static(dist, { setHeaders: (res, file) => { if (file.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache'); } }));
    // Page addresses such as /join/ABC234 load the app; API and missing asset requests still 404.
    app.use((req, res, next) => {
      if (req.method !== 'GET' || /^\/(api|assets|socket\.io)(\/|$)/.test(req.path) || !req.accepts('html')) return next();
      res.sendFile(resolve(dist, 'index.html'));
    });
  }

  app.use((_req, res) => { res.status(404).json({ error: 'not_found', message: 'Not found.' }); });
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const { status, code, message } = describe(error);
    res.status(status).json({ error: code, message });
  });

  // ---------------- Socket.IO ----------------
  const io = new Server(server, {
    cors: { origin: env.origins, credentials: true },
    maxHttpBufferSize: 8 * 1024,
    // Browsers omit Origin on same-origin GETs (long polling) but still mark them; pages cannot forge that header.
    allowRequest: (req, done) => done(null, req.headers.origin ? env.origins.includes(req.headers.origin) : req.headers['sec-fetch-site'] === 'same-origin'),
  });
  const channel = (roomId: string) => `room:${roomId}`;
  const waiting = (roomId: string) => `wait:${roomId}`;

  function dropSockets(userId: string, reason = 'signed_out') {
    for (const s of io.sockets.sockets.values()) if (s.data.user?.id === userId) { s.emit('session:ended', { reason }); s.disconnect(true); }
  }
  const socketsOf = (userId: string) => [...io.sockets.sockets.values()].filter((s) => s.data.user?.id === userId);

  rooms.listen({
    state(roomId, state) {
      for (const p of state.members) for (const s of socketsOf(p.userId)) if (s.data.waitingFor === roomId) {
        s.data.waitingFor = undefined; void s.leave(waiting(roomId)); s.emit('room:admitted', { roomId });
      }
      io.to(channel(roomId)).emit('room:state', state);
    },
    removed(roomId, userId) {
      for (const s of socketsOf(userId)) if (s.data.roomId === roomId || s.data.waitingFor === roomId) {
        s.emit('room:removed', { roomId });
        void s.leave(channel(roomId)); void s.leave(waiting(roomId));
        s.data.roomId = s.data.waitingFor = undefined;
      }
      dropVoice(roomId, userId);
    },
    expired(roomId) { io.to(channel(roomId)).to(waiting(roomId)).emit('room:removed', { roomId }); },
  });

  io.use((socket, next) => {
    const ticket = String(socket.handshake.auth?.ticket ?? '');
    const found = tickets.get(ticket);
    tickets.delete(ticket);
    if (!found || found.expires < Date.now()) return next(new Error('unauthenticated'));
    accounts.fromSession(found.token).then((user) => {
      if (user.mustChangePassword) return next(new Error('password_change_required'));
      socket.data.user = user;
      socket.data.token = found.token;
      next();
    }, () => next(new Error('unauthenticated')));
  });

  const invited = new Map<string, number>();
  io.on('connection', (socket: Socket) => {
    let budget = 30, stamp = Date.now();
    const chatTimes: number[] = [];

    function on<T>(event: string, schema: z.ZodType<T>, handler: (input: T, user: Me) => Promise<object | void>) {
      socket.on(event, async (payload: unknown, ack?: (a: Ack) => void) => {
        if (typeof ack !== 'function') return;
        try {
          // Token bucket per connection.
          const now = Date.now();
          budget = Math.min(30, budget + ((now - stamp) / 1000) * 10); stamp = now;
          if (budget < 1) throw new GameError('rate_limited', 'Slow down a little.');
          budget--;
          const user = await accounts.fromSession(socket.data.token).catch((e) => { socket.emit('session:ended', { reason: (e as HttpError).code }); socket.disconnect(true); throw e; });
          ack({ ok: true, ...(await handler(schema.parse(payload), user)) });
        } catch (error) {
          const { code, message } = describe(error);
          ack({ ok: false, error: code, message });
        }
      });
    }

    async function leaveChannel() {
      const roomId = socket.data.roomId as string | undefined;
      socket.data.roomId = undefined;
      if (!roomId) return;
      await socket.leave(channel(roomId));
      const me = socket.data.user.id as string;
      if (!socketsOf(me).some((s) => s !== socket && s.data.roomId === roomId)) await rooms.connect(roomId, me, false);
    }

    on('room:enter', enterSchema, async ({ roomId, platform }, user) => {
      if (rooms.isPending(roomId, user.id)) {
        socket.data.waitingFor = roomId;
        await socket.join(waiting(roomId));
        return { pending: true };
      }
      rooms.snapshot(roomId, user.id); // membership check
      // Newest connection wins.
      for (const other of socketsOf(user.id)) if (other !== socket && other.data.roomId === roomId) {
        other.data.roomId = undefined;
        void other.leave(channel(roomId));
        other.emit('session:replaced', {});
      }
      if (socket.data.roomId && socket.data.roomId !== roomId) await leaveChannel();
      socket.data.roomId = roomId;
      await socket.join(channel(roomId));
      await rooms.connect(roomId, user.id, true, platform);
      return { state: rooms.snapshot(roomId, user.id), messages: await rooms.history(roomId) };
    });
    on('room:sync', enterSchema, async ({ roomId }, user) => ({ state: rooms.snapshot(roomId, user.id) }));
    on('room:action', actionEnvelope, async ({ roomId, version, actionId, action }, user) => {
      if (socket.data.roomId !== roomId) throw new GameError('not_member', 'Rejoin the room first.');
      await rooms.action(roomId, user.id, version, actionId, action);
    });
    on('chat:send', chatSchema, async ({ roomId, clientId, text }, user) => {
      if (socket.data.roomId !== roomId) throw new GameError('not_member', 'Rejoin the room first.');
      const now = Date.now();
      while (chatTimes[0] !== undefined && chatTimes[0] < now - 5000) chatTimes.shift();
      if (chatTimes.length >= 5) throw new GameError('rate_limited', 'You are sending messages too fast.');
      chatTimes.push(now);
      const { message, fresh } = await rooms.chat(roomId, user, clientId, text);
      if (fresh) io.to(channel(roomId)).emit('chat:message', message);
      return { message };
    });
    // Every connection of a person joins their own channel, so a message reaches all of their devices.
    const myId = (socket.data.user as Me).id;
    void socket.join(`user:${myId}`);
    online.set(myId, (online.get(myId) ?? 0) + 1);
    if (online.get(myId) === 1) io.emit('presence', { id: myId, online: true });
    socket.on('disconnect', () => {
      const n = (online.get(myId) ?? 1) - 1;
      if (n > 0) { online.set(myId, n); return; }
      online.delete(myId); io.emit('presence', { id: myId, online: false });
    });
    on('dm:send', dmSendSchema, async ({ to, clientId, text }, user) => {
      const now = Date.now();
      while (chatTimes[0] !== undefined && chatTimes[0] < now - 5000) chatTimes.shift();
      if (chatTimes.length >= 5) throw new GameError('rate_limited', 'You are sending messages too fast.');
      chatTimes.push(now);
      const { message, fresh } = await dm.send(user, to, clientId, text).catch((e) => { if (e instanceof DmError) throw new GameError(e.code, e.message); throw e; });
      if (fresh) io.to(`user:${to}`).to(`user:${user.id}`).emit('dm:message', message);
      return { message };
    });
    on('dm:read', dmWithSchema, async ({ with: other }, user) => {
      const at = await dm.read(user.id, other);
      if (at) io.to(`user:${other}`).to(`user:${user.id}`).emit('dm:seen', { by: user.id, from: other, at });
    });
    on('dm:typing', dmWithSchema, async ({ with: other }, user) => { io.to(`user:${other}`).emit('dm:typing', { from: user.id }); });
    on('invite:send', inviteSchema, async ({ roomId, to }, user) => {
      if (socket.data.roomId !== roomId) throw new GameError('not_member', 'Rejoin the room first.');
      const invite = rooms.inviteTo(roomId, user.id, to);
      if (!online.has(to)) throw new GameError('offline', 'They are not active right now.');
      const key = `${user.id}:${to}`, now = Date.now();
      if (now - (invited.get(key) ?? 0) < 10_000) throw new GameError('rate_limited', 'Already invited. Wait a few seconds.');
      invited.set(key, now);
      // A blocked sender gets the same answer, but nothing is delivered.
      const { rowCount } = await db.query('select 1 from blocks where blocker_id=$1 and blocked_id=$2', [to, user.id]);
      if (!rowCount) io.to(`user:${to}`).emit('invite', { ...invite, fromName: user.displayName });
    });
    on('room:exit', z.object({}), async () => { await leaveChannel(); });
    socket.on('disconnect', () => { void leaveChannel().catch(() => console.error('disconnect handling failed')); });
  });

  await rooms.recover();

  return {
    server, db, accounts, rooms,
    async close() {
      await rooms.close();
      await new Promise<void>((done) => { void io.close(() => done()); });
      await db.end();
    },
  };
}

function describe(error: unknown): { status: number; code: string; message: string } {
  if (error instanceof HttpError) return { status: error.status, code: error.code, message: error.message };
  if (error instanceof GameError) return { status: error.code === 'invalid_code' || error.code === 'unavailable' ? 404 : error.code === 'full' ? 409 : 403, code: error.code, message: error.message };
  if (error instanceof z.ZodError) return { status: 400, code: 'invalid_input', message: error.issues[0]?.message ?? 'Invalid input.' };
  const status = (error as { status?: number }).status;
  if (status && status < 500) return { status, code: 'bad_request', message: 'Bad request.' };
  // Log the error type only: messages may contain user content or tokens.
  console.error('request failed:', (error as Error)?.name, (error as { code?: string })?.code ?? '');
  return { status: 500, code: 'server_error', message: 'Something went wrong. Try again.' };
}
