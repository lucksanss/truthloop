import { randomInt, randomUUID } from 'node:crypto';
import { ROOM_CODE_ALPHABET, type Action, type ChatMessage, type RoomSettings, type RoomView } from '@truthloop/shared';
import { tx, type Db } from '../db';
import { act, GameError, join, newGame, nextWake, restore, setConnected, tick, view, type Ctx, type GameState, type Timings, type TurnRecord } from '../game/engine';

interface Runtime { state: GameState; timer?: NodeJS.Timeout; expiry?: NodeJS.Timeout; queue: Promise<unknown>; seen: Set<string> }
export interface Listener {
  state(roomId: string, view: RoomView): void;
  /** A user lost access to a room (left, kicked, banned, timed out). */
  removed(roomId: string, userId: string): void;
  expired(roomId: string): void;
}
type User = { id: string; displayName: string; color: string };

/**
 * Owns every live room. All changes to one room run through its queue, are saved to
 * Postgres first and only then broadcast, so clients never see state that could be lost.
 */
export function createRooms(db: Db, timings: Timings, emptyTtl: number) {
  const rooms = new Map<string, Runtime>();
  let listener: Listener = { state() {}, removed() {}, expired() {} };
  let closed = false;
  const ctx = (): Ctx => ({ now: Date.now(), rand: (n) => randomInt(n), uuid: randomUUID, timings });

  function runtime(state: GameState): Runtime {
    const r: Runtime = { state, queue: Promise.resolve(), seen: new Set() };
    rooms.set(state.id, r);
    return r;
  }
  const get = (id: string) => rooms.get(id) ?? (() => { throw new GameError('unavailable', 'That room is no longer available.'); })();

  function serial<T>(r: Runtime, fn: () => Promise<T>): Promise<T> {
    const result = r.queue.then(fn);
    r.queue = result.catch(() => {});
    return result;
  }

  async function persist(prev: GameState | null, s: GameState, records: TurnRecord[]) {
    await tx(db, async (c) => {
      await c.query(
        `update rooms set name=$2, host_id=(select id from profiles where id=$3), max_players=$4, comfort=$5, round_limit=$6, privacy=$7, locked=$8, updated_at=now() where id=$1`,
        [s.id, s.name, s.hostId, s.maxPlayers, s.comfort, s.roundLimit, s.privacy, s.locked]);
      const before = new Set(prev?.members.map((m) => m.userId));
      const after = new Set(s.members.map((m) => m.userId));
      for (const id of after) if (!before.has(id)) await c.query(
        `insert into room_members (room_id, user_id) select $1, id from profiles where id = $2 on conflict (room_id, user_id) do update set left_at = null`, [s.id, id]);
      for (const id of before) if (!after.has(id)) await c.query('update room_members set left_at = now() where room_id=$1 and user_id=$2', [s.id, id]);
      for (const id of s.banned) if (!prev?.banned.includes(id)) await c.query('update room_members set banned = true where room_id=$1 and user_id=$2', [s.id, id]);
      for (const { turn, outcome } of records) await c.query(
        `insert into game_turns (id, room_id, questioner_id, answerer_id, choice, auto_dare, outcome)
         values ($1,$2,(select id from profiles where id=$3),(select id from profiles where id=$4),$5,$6,$7) on conflict (id) do nothing`,
        [turn.id, s.id, turn.questionerId, turn.answererId, turn.choice, turn.autoDare, outcome]);
      await c.query(
        `insert into game_sessions (room_id, version, phase, state) values ($1,$2,$3,$4)
         on conflict (room_id) do update set version=$2, phase=$3, state=$4, updated_at=now()`,
        [s.id, s.version, s.phase, JSON.stringify(s)]);
    });
  }

  function broadcast(r: Runtime) { listener.state(r.state.id, view(r.state, Date.now())); }

  async function commit(r: Runtime, next: GameState, records: TurnRecord[] = []) {
    const prev = r.state;
    if (next === prev) return;
    await persist(prev, next, records);
    r.state = next;
    broadcast(r);
    for (const m of prev.members) if (!next.members.some((x) => x.userId === m.userId)) listener.removed(next.id, m.userId);
    for (const p of prev.pending) if (!next.pending.some((x) => x.userId === p.userId) && !next.members.some((x) => x.userId === p.userId)) listener.removed(next.id, p.userId);
    schedule(r);
  }

  function schedule(r: Runtime) {
    clearTimeout(r.timer);
    if (closed || !rooms.has(r.state.id)) return;
    const at = nextWake(r.state, timings);
    if (at !== null) r.timer = setTimeout(() => {
      void serial(r, async () => { const { state, records } = tick(r.state, ctx()); await commit(r, state, records); schedule(r); })
        .catch(() => { console.error('room timer failed'); r.timer = setTimeout(() => schedule(r), 1000); });
    }, Math.max(0, at - Date.now()) + 5);

    const anyone = r.state.members.some((m) => m.connected);
    if (anyone) { clearTimeout(r.expiry); r.expiry = undefined; }
    else r.expiry ??= setTimeout(() => void expire(r).catch(() => console.error('room expiry failed')), emptyTtl);
  }

  function expire(r: Runtime) {
    return serial(r, async () => {
      if (r.state.members.some((m) => m.connected)) return;
      await tx(db, async (c) => {
        await c.query(`update rooms set status='expired', expired_at=now() where id=$1`, [r.state.id]);
        await c.query('delete from messages where room_id=$1', [r.state.id]);
        await c.query('delete from game_sessions where room_id=$1', [r.state.id]);
      });
      clearTimeout(r.timer);
      rooms.delete(r.state.id);
      listener.expired(r.state.id);
    });
  }

  return {
    listen(l: Listener) { listener = l; },

    /** Load saved rooms after a restart. */
    async recover() {
      const { rows } = await db.query<{ state: GameState; updated_at: Date }>(
        `select s.state, s.updated_at from game_sessions s join rooms r on r.id = s.room_id where r.status = 'open'`);
      for (const row of rows) {
        const state = restore(row.state, row.updated_at.getTime(), ctx());
        await persist(row.state, state, []);
        schedule(runtime(state));
      }
    },

    async create(user: User, settings: RoomSettings) {
      for (let attempt = 0; attempt < 10; attempt++) {
        const code = Array.from({ length: 6 }, () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]).join('');
        const id = randomUUID();
        try {
          await db.query(`insert into rooms (id, code, name, host_id, max_players, comfort, round_limit, privacy) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [id, code, settings.name, user.id, settings.maxPlayers, settings.comfort, settings.roundLimit, settings.privacy]);
        } catch (error) {
          if ((error as { code?: string }).code === '23505') continue;
          throw error;
        }
        const state = join(newGame(id, code, settings, user.id), { userId: user.id, name: user.displayName, color: user.color }, ctx(), true);
        await persist(null, state, []);
        schedule(runtime(state));
        return { id, code };
      }
      throw new Error('could not allocate a room code');
    },

    async joinByCode(user: User, code: string) {
      const r = [...rooms.values()].find((x) => x.state.code === code);
      if (!r) {
        const { rows } = await db.query('select 1 from rooms where code=$1', [code]);
        throw rows.length ? new GameError('unavailable', 'That room has ended or closed.') : new GameError('invalid_code', 'No room with that code.');
      }
      await serial(r, () => commit(r, join(r.state, { userId: user.id, name: user.displayName, color: user.color }, ctx())));
      return { id: r.state.id, pending: !r.state.members.some((m) => m.userId === user.id) };
    },

    isMember: (roomId: string, userId: string) => !!rooms.get(roomId)?.state.members.some((m) => m.userId === userId),
    isPending: (roomId: string, userId: string) => !!rooms.get(roomId)?.state.pending.some((m) => m.userId === userId),
    snapshot(roomId: string, userId: string): RoomView {
      const r = get(roomId);
      if (!this.isMember(roomId, userId)) throw new GameError('not_member', 'You are not in this room.');
      return view(r.state, Date.now());
    },

    /** Checks that `from` may invite `to`, and returns what the invitation needs. */
    inviteTo(roomId: string, from: string, to: string) {
      const s = get(roomId).state;
      if (!s.members.some((x) => x.userId === from)) throw new GameError('not_member', 'You are not in this room.');
      if (s.members.some((x) => x.userId === to)) throw new GameError('already_here', 'They are already in the room.');
      if (s.locked) throw new GameError('locked', 'Unlock the room to invite people.');
      if (s.members.length >= s.maxPlayers) throw new GameError('full', 'That room is full.');
      if (s.banned.includes(to)) throw new GameError('unavailable', 'You can’t invite that person.');
      return { roomId: s.id, code: s.code, roomName: s.name };
    },

    /** Rooms this user still belongs to, for the home screen. */
    mine: (userId: string) => [...rooms.values()].filter((r) => r.state.members.some((m) => m.userId === userId))
      .map((r) => ({ id: r.state.id, name: r.state.name, code: r.state.code, players: r.state.members.length })),

    connect(roomId: string, userId: string, connected: boolean, platform?: 'mobile' | 'desktop' | 'web') {
      const r = rooms.get(roomId);
      if (!r) return Promise.resolve();
      return serial(r, async () => { await commit(r, setConnected(r.state, userId, connected, ctx(), platform)); schedule(r); });
    },

    action(roomId: string, userId: string, version: number, actionId: string, action: Action) {
      const r = get(roomId);
      return serial(r, async () => {
        const key = `${userId}:${actionId}`;
        if (r.seen.has(key)) throw new GameError('duplicate', 'Already done.');
        // Reject actions decided against an earlier phase (or a version that never existed).
        if (version < r.state.phaseVersion || version > r.state.version) throw new GameError('stale', 'The game moved on. Try again.');
        const { state, records } = act(r.state, userId, action, ctx());
        await commit(r, state, records);
        r.seen.add(key);
        if (r.seen.size > 500) r.seen.delete(r.seen.values().next().value!);
      });
    },

    /** Remove a user everywhere (account disabled or deleted). */
    async evict(userId: string) {
      for (const r of rooms.values()) {
        await serial(r, async () => {
          if (r.state.pending.some((p) => p.userId === userId)) await commit(r, { ...r.state, pending: r.state.pending.filter((p) => p.userId !== userId), version: r.state.version + 1 });
          if (!r.state.members.some((m) => m.userId === userId)) return;
          const { state, records } = act(r.state, userId, { type: 'leave' }, ctx());
          await commit(r, state, records);
        });
      }
    },

    async chat(roomId: string, user: User, clientId: string, text: string): Promise<{ message: ChatMessage; fresh: boolean }> {
      if (!this.isMember(roomId, user.id)) throw new GameError('not_member', 'You are not in this room.');
      const inserted = await db.query(`insert into messages (room_id, sender_id, client_id, body) values ($1,$2,$3,$4) on conflict (room_id, sender_id, client_id) do nothing returning id`, [roomId, user.id, clientId, text]);
      const { rows } = await db.query<ChatMessage>(`${MESSAGE_SELECT} where m.room_id=$1 and m.sender_id=$2 and m.client_id=$3`, [roomId, user.id, clientId]);
      return { message: rows[0]!, fresh: !!inserted.rowCount };
    },
    async history(roomId: string): Promise<ChatMessage[]> {
      const { rows } = await db.query<ChatMessage>(`${MESSAGE_SELECT} where m.room_id=$1 order by m.created_at desc limit 100`, [roomId]);
      return rows.reverse();
    },

    async close() {
      closed = true;
      for (const r of rooms.values()) { clearTimeout(r.timer); clearTimeout(r.expiry); }
      await Promise.all([...rooms.values()].map((r) => r.queue));
      rooms.clear();
    },
  };
}
export type Rooms = ReturnType<typeof createRooms>;
const MESSAGE_SELECT = `select m.id, m.client_id as "clientId", m.sender_id as "senderId", p.display_name as "senderName", p.color, m.body as text, m.created_at as "createdAt" from messages m join profiles p on p.id = m.sender_id`;
