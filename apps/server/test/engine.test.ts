import { randomInt, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Action } from '@truthloop/shared';
import { act, DEFAULT_TIMINGS, join, newGame, nextWake, restore, setConnected, tick, view, type Ctx, type GameState, type TurnRecord } from '../src/game/engine';
import { selectPair, type Stats } from '../src/game/selection';

const settings = { name: 'Friday', maxPlayers: 10, comfort: 'party' as const, roundLimit: null, privacy: 'code' as const };

function game(n: number) {
  const ctx: Ctx = { now: 1000, rand: (m) => randomInt(m), uuid: randomUUID, timings: DEFAULT_TIMINGS };
  const ids = Array.from({ length: n }, (_, i) => `p${i}`);
  let s = newGame('room', 'ABCDEF', settings, 'p0');
  const records: TurnRecord[] = [];
  const g = {
    ctx, ids, records,
    get s() { return s; },
    set s(v: GameState) { s = v; },
    add(id: string) { ctx.now++; s = join(s, { userId: id, name: id, color: '#fff' }, ctx); s = setConnected(s, id, true, ctx); },
    act(id: string, a: Action) { const r = act(s, id, a, ctx); s = r.state; records.push(...r.records); },
    pass(ms: number) { ctx.now += ms; const r = tick(s, ctx); s = r.state; records.push(...r.records); },
    start() { for (const id of ids) g.act(id, { type: 'ready', ready: true }); g.act('p0', { type: 'start' }); },
    toChoosing() { g.pass(3000); g.pass(3000); expect(s.phase).toBe('CHOOSING'); },
    q: () => s.turn!.questionerId!,
    a: () => s.turn!.answererId!,
    finish(choice: 'truth' | 'dare' = 'dare') {
      g.toChoosing();
      g.act(g.a(), { type: 'choose', choice });
      g.act(g.q(), { type: 'asked' });
      g.act(g.a(), { type: 'done' });
      g.act(g.q(), { type: 'confirm' });
      g.pass(4000);
    },
  };
  ids.forEach(g.add);
  return g;
}

describe('state machine', () => {
  it('walks a full round in order, with timed reveals', () => {
    const g = game(3);
    g.start();
    expect(g.s.phase).toBe('SELECT_QUESTIONER');
    expect(view(g.s, g.ctx.now).turn!.answererId).toBeNull();
    g.pass(3000);
    expect(g.s.phase).toBe('SELECT_ANSWERER');
    expect(view(g.s, g.ctx.now).turn!.answererId).toBe(g.a());
    g.pass(3000);
    g.act(g.a(), { type: 'choose', choice: 'truth' });
    expect(g.s.phase).toBe('ASKING_LIVE');
    g.act(g.q(), { type: 'asked' });
    expect(g.s.phase).toBe('RESPONDING');
    g.act(g.a(), { type: 'done' });
    g.act(g.q(), { type: 'notYet' });
    expect(g.s.phase).toBe('RESPONDING');
    g.act(g.a(), { type: 'done' });
    g.act(g.q(), { type: 'confirm' });
    expect(g.s.phase).toBe('ROUND_END');
    expect(g.s.completedRounds).toBe(1);
    g.pass(4000);
    expect(g.s.phase).toBe('SELECT_QUESTIONER');
  });

  it('rejects actions from the wrong player or phase', () => {
    const g = game(3);
    expect(() => g.act('p1', { type: 'start' })).toThrow(/host/);
    expect(() => g.act('p0', { type: 'start' })).toThrow(/ready/);
    g.start();
    g.toChoosing();
    const other = g.ids.find((i) => i !== g.a())!;
    expect(() => g.act(other, { type: 'choose', choice: 'dare' })).toThrow(/Answerer/);
    expect(() => g.act(g.a(), { type: 'done' })).toThrow();
    expect(() => g.act('stranger', { type: 'pause' })).toThrow(/not in this room/);
  });

  it('finishes at the round limit', () => {
    const g = game(2);
    g.s = { ...g.s, roundLimit: 2 };
    g.start(); g.finish(); g.finish();
    expect(g.s.phase).toBe('FINISHED');
  });
});

describe('selection', () => {
  it('always picks two different players, never repeats a pair, and stays even', () => {
    const pool = ['a', 'b', 'c', 'd', 'e'];
    const stats: Record<string, Stats> = Object.fromEntries(pool.map((p) => [p, { turns: 0, asked: 0, answered: 0, truthStreak: 0 }]));
    let last: [string, string] | null = null;
    for (let i = 0; i < 500; i++) {
      const [q, a] = selectPair(pool, stats, last, (n) => randomInt(n));
      expect(q).not.toBe(a);
      if (last) expect([q, a].sort()).not.toEqual([...last].sort());
      stats[q]!.turns++; stats[q]!.asked++; stats[a]!.turns++; stats[a]!.answered++;
      const turns = pool.map((p) => stats[p]!.turns);
      expect(Math.max(...turns) - Math.min(...turns)).toBeLessThanOrEqual(2);
      last = [q, a];
    }
  });
  it('alternates roles with two players', () => {
    const [q, a] = selectPair(['a', 'b'], {}, null, () => 0);
    expect(selectPair(['a', 'b'], {}, [q, a], () => 0)).toEqual([a, q]);
  });
});

describe('truth streak and timeouts', () => {
  it('blocks a third consecutive truth and dare resets it', () => {
    const g = game(2);
    g.start();
    const truths: Record<string, number> = { p0: 0, p1: 0 };
    while (truths.p0! < 2 || truths.p1! < 2) {
      g.toChoosing(); const a = g.a(); const choice = truths[a]! < 2 ? "truth" : "dare";
      g.act(a, { type: "choose", choice }); g.act(g.q(), { type: "asked" }); g.act(a, { type: "done" }); g.act(g.q(), { type: "confirm" }); g.pass(4000);
      truths[a] = choice === "truth" ? truths[a]! + 1 : 0;
    }
    g.toChoosing();
    const a = g.a();
    expect(view(g.s, g.ctx.now).truthBlocked).toBe(true);
    expect(() => g.act(a, { type: 'choose', choice: 'truth' })).toThrow(/dare/);
    g.act(a, { type: 'choose', choice: 'dare' });
    g.act(g.q(), { type: 'asked' }); g.act(a, { type: 'done' }); g.act(g.q(), { type: 'confirm' });
    expect(g.s.stats[a]!.truthStreak).toBe(0);
  });
  it('does not count cancelled rounds toward streak or total', () => {
    const g = game(2);
    g.start(); g.toChoosing();
    const a = g.a();
    g.act(a, { type: 'choose', choice: 'truth' });
    g.act('p0', { type: 'skip' });
    expect(g.records.at(-1)!.outcome).toBe('cancelled');
    expect(g.s.completedRounds).toBe(0);
    expect(g.s.stats[a]!.truthStreak).toBe(0);
  });
  it('selects dare when the choice times out', () => {
    const g = game(2);
    g.start(); g.toChoosing();
    g.pass(19999); expect(g.s.phase).toBe('CHOOSING');
    g.pass(1);
    expect(g.s.turn).toMatchObject({ choice: 'dare', autoDare: true });
  });
  it('keeps the streak when a player leaves and rejoins', () => {
    const g = game(3);
    g.s.stats.p1!.truthStreak = 2;
    g.act('p1', { type: 'leave' });
    g.add('p1');
    expect(g.s.stats.p1!.truthStreak).toBe(2);
  });
});

describe('pause, participation and disconnects', () => {
  it('pause restores the remaining time', () => {
    const g = game(2);
    g.start(); g.toChoosing();
    g.ctx.now += 5000;
    g.act('p0', { type: 'pause' });
    expect(nextWake(g.s, DEFAULT_TIMINGS)).toBeNull();
    g.pass(100_000);
    g.act('p0', { type: 'resume' });
    expect(g.s.phase).toBe('CHOOSING');
    expect(g.s.deadline! - g.ctx.now).toBe(15000);
  });
  it('sitting out cancels your turn without penalty and pauses below two players', () => {
    const g = game(2);
    g.start(); g.toChoosing();
    g.act(g.a(), { type: 'sitOut', sittingOut: true });
    expect(g.records.at(-1)!.outcome).toBe('cancelled');
    expect(g.s.phase).toBe('PAUSED');
    expect(g.s.pauseReason).toBe('players');
  });
  it('holds a seat for 30 seconds, then reselects the questioner before asking', () => {
    const g = game(3);
    g.start(); g.toChoosing();
    const q = g.q(), a = g.a();
    g.s = setConnected(g.s, q, false, g.ctx);
    g.pass(25_000);
    expect(g.s.phase).toBe('CHOOSING');
    g.pass(5_000);
    expect(g.s.members.some((m) => m.userId === q)).toBe(q === g.s.hostId); // the host's seat is held longer
    expect(g.s.turn!.questionerId).not.toBe(q);
    expect(g.s.turn!.answererId).toBe(a);
  });
  it('cancels the round when the answerer does not return', () => {
    const g = game(3);
    g.start(); g.toChoosing();
    g.s = setConnected(g.s, g.a(), false, g.ctx);
    g.pass(30_000);
    expect(g.records.at(-1)!.outcome).toBe('cancelled');
    expect(g.s.phase).toBe('ROUND_END');
  });
  it('gives a returning answerer time to choose', () => {
    const g = game(3);
    g.start(); g.toChoosing();
    const a = g.a();
    g.s = setConnected(g.s, a, false, g.ctx);
    g.pass(25_000);
    g.s = setConnected(g.s, a, true, g.ctx);
    expect(g.s.deadline! - g.ctx.now).toBeGreaterThanOrEqual(10_000);
  });
  it('moves host to the longest-present player after 60 seconds', () => {
    const g = game(3);
    g.s = setConnected(g.s, 'p0', false, g.ctx);
    g.pass(59_000); expect(g.s.hostId).toBe('p0');
    g.pass(1_000); expect(g.s.hostId).toBe('p1');
  });
  it('late joiners wait for the next round', () => {
    const g = game(2);
    g.start(); g.add('late');
    expect(g.s.members.find((m) => m.userId === 'late')!.waiting).toBe(true);
    g.finish();
    expect(g.s.members.find((m) => m.userId === 'late')!.waiting).toBe(false);
  });
  it('restores after a restart with fresh deadlines', () => {
    const g = game(2);
    g.start(); g.toChoosing();
    const saved = structuredClone(g.s), savedAt = g.ctx.now + 19_000;
    g.ctx.now += 500_000;
    const r = restore(saved, savedAt, g.ctx);
    expect(r.phase).toBe('CHOOSING');
    expect(r.members.every((m) => !m.connected)).toBe(true);
    expect(r.deadline! - g.ctx.now).toBe(10_000);
  });
});

describe('room access', () => {
  it('enforces capacity, lock, ban and approval', () => {
    const g = game(2);
    g.s = { ...g.s, maxPlayers: 2 };
    expect(() => g.add('x')).toThrow(/full/);
    g.s = { ...g.s, maxPlayers: 5, locked: true };
    expect(() => g.add('x')).toThrow(/locked/);
    g.s = { ...g.s, locked: false };
    g.act('p0', { type: 'kick', userId: 'p1', ban: true });
    expect(() => g.add('p1')).toThrow(/removed/);
    g.s = { ...g.s, privacy: 'approval' };
    g.s = join(g.s, { userId: 'y', name: 'y', color: '#fff' }, g.ctx);
    expect(g.s.pending).toHaveLength(1);
    g.act('p0', { type: 'admit', userId: 'y', allow: true });
    expect(g.s.members.map((m) => m.userId)).toContain('y');
  });
});
