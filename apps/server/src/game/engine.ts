import { TRUTH_LIMIT, type Action, type Choice, type Phase, type RoomSettings, type RoomView, type Turn } from '@truthloop/shared';
import { selectPair, type Stats } from './selection';

export interface Member { userId: string; name: string; color: string; platform: 'mobile' | 'desktop' | 'web'; joinedAt: number; ready: boolean; connected: boolean; disconnectedAt: number | null; sittingOut: boolean; waiting: boolean }
export interface GameState extends RoomSettings {
  id: string; code: string; locked: boolean; hostId: string; version: number; phaseVersion: number;
  phase: Phase; pausedFrom: Phase | null; pauseReason: 'host' | 'players' | null; remainingMs: number | null;
  deadline: number | null; animSeed: number; completedRounds: number;
  members: Member[]; pending: { userId: string; name: string; color: string }[]; banned: string[];
  stats: Record<string, Stats>; lastPair: [string, string] | null;
  turn: Turn | null; lastOutcome: 'completed' | 'cancelled' | null;
}
export interface Timings { select: number; choose: number; roundEnd: number; grace: number; hostGrace: number }
export const DEFAULT_TIMINGS: Timings = { select: 3000, choose: 20000, roundEnd: 4000, grace: 30000, hostGrace: 60000 };
export interface Ctx { now: number; rand: (max: number) => number; uuid: () => string; timings: Timings }
export interface TurnRecord { turn: Turn; outcome: 'completed' | 'cancelled' }
export class GameError extends Error {
  constructor(public code: string, message: string) { super(message); }
}
const fail = (code: string, message: string): never => { throw new GameError(code, message); };

const IN_TURN: Phase[] = ['SELECT_QUESTIONER', 'SELECT_ANSWERER', 'CHOOSING', 'ASKING_LIVE', 'RESPONDING', 'CONFIRMING'];
const BEFORE_ASKED: Phase[] = ['SELECT_QUESTIONER', 'SELECT_ANSWERER', 'CHOOSING', 'ASKING_LIVE'];
const ACTIVE: Phase[] = [...IN_TURN, 'ROUND_END'];

export function newGame(id: string, code: string, settings: RoomSettings, hostId: string): GameState {
  return { ...settings, id, code, hostId, locked: false, version: 1, phaseVersion: 1, phase: 'LOBBY', pausedFrom: null, pauseReason: null, remainingMs: null, deadline: null, animSeed: 0, completedRounds: 0, members: [], pending: [], banned: [], stats: {}, lastPair: null, turn: null, lastOutcome: null };
}

const member = (s: GameState, id: string) => s.members.find((m) => m.userId === id);
const statsOf = (s: GameState, id: string): Stats => (s.stats[id] ??= { turns: 0, asked: 0, answered: 0, truthStreak: 0 });
/** Members who may take part in the game (seat held, not sitting out). */
const seated = (s: GameState) => s.members.filter((m) => !m.sittingOut);
/** Members who can be picked right now. */
const eligible = (s: GameState) => seated(s).filter((m) => m.connected && !m.waiting);

function setPhase(s: GameState, phase: Phase, ctx: Ctx, duration: number | null = null) {
  s.phase = phase;
  s.deadline = duration === null ? null : ctx.now + duration;
  s.phaseVersion = s.version + 1;
  s.animSeed = ctx.rand(2 ** 31);
}

function pause(s: GameState, reason: 'host' | 'players', ctx: Ctx) {
  if (s.phase === 'PAUSED') { if (reason === 'host') s.pauseReason = 'host'; return; }
  s.pausedFrom = s.phase;
  s.remainingMs = s.deadline === null ? null : Math.max(0, s.deadline - ctx.now);
  s.pauseReason = reason;
  setPhase(s, 'PAUSED', ctx);
}

function startTurn(s: GameState, ctx: Ctx) {
  for (const m of s.members) m.waiting = false;
  s.turn = null;
  const pool = eligible(s).map((m) => m.userId);
  if (pool.length < 2) {
    s.pausedFrom = 'ROUND_END'; s.remainingMs = 0; s.pauseReason = 'players';
    setPhase(s, 'PAUSED', ctx);
    return;
  }
  const [q, a] = selectPair(pool, s.stats, s.lastPair, ctx.rand);
  s.lastPair = [q, a];
  s.turn = { id: ctx.uuid(), questionerId: q, answererId: a, choice: null, autoDare: false };
  s.lastOutcome = null;
  setPhase(s, 'SELECT_QUESTIONER', ctx, ctx.timings.select);
}

function endTurn(s: GameState, outcome: 'completed' | 'cancelled', ctx: Ctx, records: TurnRecord[]) {
  const t = s.turn;
  if (!t) return;
  if (outcome === 'completed' && t.questionerId && t.answererId) {
    const q = statsOf(s, t.questionerId), a = statsOf(s, t.answererId);
    q.turns++; q.asked++; a.turns++; a.answered++;
    a.truthStreak = t.choice === 'truth' ? a.truthStreak + 1 : 0;
    if (t.choice === 'truth') a.truths = (a.truths ?? 0) + 1;
    else if (t.choice === 'dare') a.dares = (a.dares ?? 0) + 1;
    s.completedRounds++;
  }
  records.push({ turn: { ...t }, outcome });
  s.lastOutcome = outcome;
  const wasPaused = s.phase === 'PAUSED';
  if (wasPaused) { s.pausedFrom = 'ROUND_END'; s.remainingMs = ctx.timings.roundEnd; }
  else setPhase(s, 'ROUND_END', ctx, ctx.timings.roundEnd);
}

const turnActive = (s: GameState) => IN_TURN.includes(s.phase === 'PAUSED' ? s.pausedFrom! : s.phase);

/** A spotlight player is gone for good (left, sat out, removed or timed out). */
function dropFromTurn(s: GameState, userId: string, ctx: Ctx, records: TurnRecord[]) {
  const t = s.turn;
  if (!t || !turnActive(s) || (t.questionerId !== userId && t.answererId !== userId)) return;
  const phase = s.phase === 'PAUSED' ? s.pausedFrom! : s.phase;
  if (t.questionerId === userId && BEFORE_ASKED.includes(phase)) {
    const pool = eligible(s).filter((m) => m.userId !== userId && m.userId !== t.answererId).map((m) => m.userId);
    if (pool.length) {
      const fewest = Math.min(...pool.map((id) => statsOf(s, id).turns));
      const best = pool.filter((id) => statsOf(s, id).turns === fewest);
      t.questionerId = best[ctx.rand(best.length)]!;
      s.lastPair = [t.questionerId, t.answererId!];
      if (s.phase === 'PAUSED') { s.pausedFrom = 'SELECT_QUESTIONER'; s.remainingMs = ctx.timings.select; }
      else setPhase(s, 'SELECT_QUESTIONER', ctx, ctx.timings.select);
      return;
    }
  }
  endTurn(s, 'cancelled', ctx, records);
}

function removeMember(s: GameState, userId: string, ctx: Ctx, records: TurnRecord[]) {
  s.pending = s.pending.filter((p) => p.userId !== userId);
  if (!member(s, userId)) return;
  s.members = s.members.filter((m) => m.userId !== userId);
  if (s.hostId === userId) transferHost(s);
  dropFromTurn(s, userId, ctx, records);
}

function transferHost(s: GameState) {
  const others = s.members.filter((m) => m.userId !== s.hostId).sort((a, b) => a.joinedAt - b.joinedAt);
  const next = others.find((m) => m.connected) ?? others[0];
  if (next) s.hostId = next.userId;
}

function checkPlayers(s: GameState, ctx: Ctx) {
  if (ACTIVE.includes(s.phase) && seated(s).length < 2) pause(s, 'players', ctx);
}

export function join(state: GameState, user: { userId: string; name: string; color: string }, ctx: Ctx, admitted = false): GameState {
  const s = structuredClone(state);
  if (s.banned.includes(user.userId)) fail('banned', 'The host removed you from this room.');
  if (member(s, user.userId)) return state;
  if (s.locked && !admitted) fail('locked', 'The host has locked this room.');
  if (s.members.length >= s.maxPlayers) fail('full', 'That room is full.');
  const orphaned = !s.members.some((m) => m.userId === s.hostId);
  if (s.privacy === 'approval' && !admitted && !orphaned && user.userId !== s.hostId) {
    if (s.pending.some((p) => p.userId === user.userId)) return state;
    if (s.pending.length >= 20) fail('full', 'Too many people are waiting.');
    s.pending.push(user);
  } else {
    s.pending = s.pending.filter((p) => p.userId !== user.userId);
    s.members.push({ ...user, platform: 'web', joinedAt: ctx.now, ready: false, connected: false, disconnectedAt: ctx.now, sittingOut: false, waiting: s.phase !== 'LOBBY' });
    statsOf(s, user.userId);
    if (orphaned) s.hostId = user.userId;
  }
  s.version++;
  return s;
}

export function setConnected(state: GameState, userId: string, connected: boolean, ctx: Ctx, platform?: 'mobile' | 'desktop' | 'web'): GameState {
  const s = structuredClone(state);
  const m = member(s, userId);
  if (!m) return state;
  const platformChanged = !!platform && m.platform !== platform;
  if (m.connected === connected && !platformChanged) return state;
  if (platform) m.platform = platform;
  m.connected = connected;
  m.disconnectedAt = connected ? null : ctx.now;
  if (connected) {
    const t = s.turn;
    const spotlight = t && (t.questionerId === userId || t.answererId === userId);
    // A returning spotlight player always gets a fair amount of time.
    if (spotlight && s.deadline !== null) s.deadline = Math.max(s.deadline, ctx.now + Math.min(10000, ctx.timings.choose));
  }
  s.version++;
  return s;
}

export function act(state: GameState, userId: string, action: Action, ctx: Ctx): { state: GameState; records: TurnRecord[] } {
  const s = structuredClone(state);
  const records: TurnRecord[] = [];
  const me = member(s, userId) ?? fail('not_member', 'You are not in this room.');
  const host = () => { if (s.hostId !== userId) fail('forbidden', 'Only the host can do that.'); };
  const phase = (p: Phase) => { if (s.phase !== p) fail('wrong_phase', 'That is not possible right now.'); };
  const asker = () => { if (s.turn?.questionerId !== userId) fail('forbidden', 'Only the Questioner can do that.'); };
  const answerer = () => { if (s.turn?.answererId !== userId) fail('forbidden', 'Only the Answerer can do that.'); };

  switch (action.type) {
    case 'ready': phase('LOBBY'); me.ready = action.ready; break;
    case 'sitOut':
      me.sittingOut = action.sittingOut;
      if (action.sittingOut) { dropFromTurn(s, userId, ctx, records); checkPlayers(s, ctx); }
      else if (s.phase !== 'LOBBY') me.waiting = true;
      break;
    case 'start': {
      host(); phase('LOBBY');
      const pool = seated(s).filter((m) => m.connected);
      if (pool.length < 2) fail('need_players', 'You need at least two players.');
      if (pool.some((m) => !m.ready)) fail('not_ready', 'Everyone needs to be ready.');
      s.completedRounds = 0; s.lastPair = null;
      for (const id of Object.keys(s.stats)) s.stats[id] = { turns: 0, asked: 0, answered: 0, truthStreak: s.stats[id]!.truthStreak };
      startTurn(s, ctx);
      break;
    }
    case 'choose': {
      phase('CHOOSING'); answerer();
      if (action.choice === 'truth' && statsOf(s, userId).truthStreak >= TRUTH_LIMIT) fail('truth_limit', 'Two truths in a row. This one is a dare.');
      s.turn!.choice = action.choice;
      setPhase(s, 'ASKING_LIVE', ctx);
      break;
    }
    case 'asked': phase('ASKING_LIVE'); asker(); setPhase(s, 'RESPONDING', ctx); break;
    case 'done': phase('RESPONDING'); answerer(); setPhase(s, 'CONFIRMING', ctx); break;
    case 'confirm': phase('CONFIRMING'); asker(); endTurn(s, 'completed', ctx, records); break;
    case 'notYet': phase('CONFIRMING'); asker(); setPhase(s, 'RESPONDING', ctx); break;
    case 'skip':
      host();
      if (!IN_TURN.includes(s.phase)) fail('wrong_phase', 'There is no turn to skip.');
      endTurn(s, 'cancelled', ctx, records);
      break;
    case 'pause':
      host();
      if (!ACTIVE.includes(s.phase)) fail('wrong_phase', 'The game is not running.');
      pause(s, 'host', ctx);
      break;
    case 'resume': {
      host(); phase('PAUSED');
      if (seated(s).filter((m) => m.connected).length < 2) fail('need_players', 'Two connected players are needed to resume.');
      const to = s.pausedFrom!, left = s.remainingMs;
      s.pausedFrom = null; s.pauseReason = null; s.remainingMs = null;
      if (to === 'ROUND_END' && !s.turn) startTurn(s, ctx);
      else setPhase(s, to, ctx, left);
      break;
    }
    case 'end':
      host();
      if (s.phase === 'LOBBY' || s.phase === 'FINISHED') fail('wrong_phase', 'The game is not running.');
      if (turnActive(s)) endTurn(s, 'cancelled', ctx, records);
      s.pausedFrom = null; s.pauseReason = null; s.turn = null;
      setPhase(s, 'FINISHED', ctx);
      break;
    case 'backToLobby':
      host(); phase('FINISHED');
      for (const m of s.members) { m.ready = false; m.waiting = false; m.sittingOut = false; }
      setPhase(s, 'LOBBY', ctx);
      break;
    case 'lock': host(); s.locked = action.locked; break;
    case 'settings':
      host(); phase('LOBBY');
      if (action.settings.maxPlayers < s.members.length) fail('full', 'More players than that are already here.');
      Object.assign(s, action.settings);
      break;
    case 'kick':
      host();
      if (action.userId === userId) fail('forbidden', 'Use Leave instead.');
      if (action.ban) s.banned.push(action.userId);
      removeMember(s, action.userId, ctx, records);
      checkPlayers(s, ctx);
      break;
    case 'admit': {
      host();
      const p = s.pending.find((x) => x.userId === action.userId) ?? fail('not_found', 'They are no longer waiting.');
      s.pending = s.pending.filter((x) => x.userId !== p.userId);
      if (!action.allow) break;
      s.version++;
      return { state: join(s, p, ctx, true), records };
    }
    case 'leave': removeMember(s, userId, ctx, records); checkPlayers(s, ctx); break;
  }
  s.version++;
  return { state: s, records };
}

/** True while a spotlight player is inside the reconnect grace period: phase timers wait for them. */
function holding(s: GameState) {
  const t = s.turn;
  if (!t || !IN_TURN.includes(s.phase)) return false;
  return [t.questionerId, t.answererId].some((id) => id && member(s, id)?.connected === false);
}

/** Next moment at which tick() has work to do. */
export function nextWake(s: GameState, timings: Timings): number | null {
  const times: number[] = [];
  if (s.deadline !== null && !holding(s)) times.push(s.deadline);
  for (const m of s.members) {
    if (m.connected || m.disconnectedAt === null) continue;
    if (m.userId !== s.hostId) times.push(m.disconnectedAt + timings.grace);
    else if (s.members.some((o) => o.connected)) times.push(m.disconnectedAt + timings.hostGrace);
  }
  // An absent host in the spotlight only holds that seat for the normal grace period.
  const host = member(s, s.hostId);
  if (host && !host.connected && host.disconnectedAt !== null && s.turn && turnActive(s) && [s.turn.questionerId, s.turn.answererId].includes(host.userId))
    times.push(host.disconnectedAt + timings.grace);
  return times.length ? Math.min(...times) : null;
}

export function tick(state: GameState, ctx: Ctx): { state: GameState; records: TurnRecord[] } {
  const s = structuredClone(state);
  const records: TurnRecord[] = [];
  let changed = false;
  for (const m of [...s.members]) {
    if (m.connected || m.disconnectedAt === null) continue;
    const away = ctx.now - m.disconnectedAt;
    const isHost = m.userId === s.hostId;
    if (isHost && away >= ctx.timings.hostGrace && s.members.some((o) => o.connected)) transferHost(s);
    else if (isHost || away < ctx.timings.grace) continue;
    removeMember(s, m.userId, ctx, records);
    changed = true;
  }
  // The absent host's spotlight seat is only held for the normal grace period.
  const host = member(s, s.hostId);
  if (host && !host.connected && host.disconnectedAt !== null && ctx.now - host.disconnectedAt >= ctx.timings.grace
    && turnActive(s) && s.turn && (s.turn.questionerId === host.userId || s.turn.answererId === host.userId)) {
    dropFromTurn(s, host.userId, ctx, records);
    changed = true;
  }
  if (changed) checkPlayers(s, ctx);

  if (s.deadline !== null && ctx.now >= s.deadline && !holding(s)) {
    changed = true;
    if (s.phase === 'SELECT_QUESTIONER') setPhase(s, s.turn!.choice ? 'ASKING_LIVE' : 'SELECT_ANSWERER', ctx, s.turn!.choice ? null : ctx.timings.select);
    else if (s.phase === 'SELECT_ANSWERER') setPhase(s, 'CHOOSING', ctx, ctx.timings.choose);
    else if (s.phase === 'CHOOSING') { s.turn!.choice = 'dare' satisfies Choice; s.turn!.autoDare = true; setPhase(s, 'ASKING_LIVE', ctx); }
    else if (s.phase === 'ROUND_END') {
      if (s.roundLimit !== null && s.completedRounds >= s.roundLimit) { s.turn = null; setPhase(s, 'FINISHED', ctx); }
      else startTurn(s, ctx);
    }
  }
  if (!changed) return { state, records };
  s.version++;
  return { state: s, records };
}

/** Restore after a server restart: nobody is connected yet and timers restart from the time left. */
export function restore(saved: GameState, savedAt: number, ctx: Ctx): GameState {
  const s = structuredClone(saved);
  for (const m of s.members) { m.connected = false; m.disconnectedAt = ctx.now; m.platform ??= 'web'; }
  if (s.deadline !== null) {
    const left = Math.max(0, s.deadline - savedAt);
    // Give everyone time to reconnect before any timer can fire.
    s.deadline = ctx.now + Math.max(left, Math.min(10000, ctx.timings.grace));
  }
  s.version++;
  s.phaseVersion = s.version;
  return s;
}

export function view(s: GameState, now: number): RoomView {
  const phase = s.phase === 'PAUSED' ? s.pausedFrom : s.phase;
  const hideAnswerer = phase === 'SELECT_QUESTIONER' && s.turn && !s.turn.choice;
  const a = s.turn?.answererId;
  return {
    id: s.id, code: s.code, name: s.name, maxPlayers: s.maxPlayers, comfort: s.comfort, roundLimit: s.roundLimit, privacy: s.privacy, locked: s.locked, hostId: s.hostId,
    version: s.version, phaseVersion: s.phaseVersion, phase: s.phase, pausedFrom: s.pausedFrom, pauseReason: s.pauseReason,
    deadline: s.deadline, serverNow: now, animSeed: s.animSeed, completedRounds: s.completedRounds,
    members: s.members.map((m) => ({ userId: m.userId, name: m.name, color: m.color, platform: m.platform ?? 'web', ready: m.ready, connected: m.connected, sittingOut: m.sittingOut, waiting: m.waiting, isHost: m.userId === s.hostId })),
    pending: s.pending.map((p) => ({ userId: p.userId, name: p.name })),
    recap: s.phase === 'FINISHED' ? s.members.map((m) => ({ userId: m.userId, name: m.name, truths: s.stats[m.userId]?.truths ?? 0, dares: s.stats[m.userId]?.dares ?? 0, asked: s.stats[m.userId]?.asked ?? 0 })) : undefined,
    turn: s.turn ? { ...s.turn, answererId: hideAnswerer ? null : s.turn.answererId } : null,
    lastOutcome: s.lastOutcome,
    truthBlocked: !!a && !hideAnswerer && (s.stats[a]?.truthStreak ?? 0) >= TRUTH_LIMIT,
  };
}
