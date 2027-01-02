export interface Stats { turns: number; asked: number; answered: number; truthStreak: number; truths?: number; dares?: number }

/**
 * Picks [questioner, answerer]. Order of preference:
 * 1. never the same person; 2. not the previous pair (3+ players);
 * 3. fewest spotlight turns; 4. whoever has had that role least; 5. secure random.
 */
export function selectPair(pool: string[], stats: Record<string, Stats>, last: [string, string] | null, rand: (max: number) => number): [string, string] {
  if (pool.length < 2) throw new Error('Two players are required');
  const get = (id: string) => stats[id] ?? { turns: 0, asked: 0, answered: 0, truthStreak: 0 };
  if (pool.length === 2) {
    const [x, y] = pool as [string, string];
    if (last && pool.includes(last[0]) && pool.includes(last[1])) return [last[1], last[0]];
    return rand(2) === 0 ? [x, y] : [y, x];
  }
  let pairs: [string, string][] = [];
  for (const q of pool) for (const a of pool) if (q !== a) pairs.push([q, a]);
  if (last) pairs = pairs.filter(([q, a]) => !(last.includes(q) && last.includes(a)));
  const keepLowest = (score: (p: [string, string]) => number) => {
    const min = Math.min(...pairs.map(score));
    pairs = pairs.filter((p) => score(p) === min);
  };
  // Squares spread turns evenly instead of just balancing the pair total.
  keepLowest(([q, a]) => get(q).turns ** 2 + get(a).turns ** 2);
  keepLowest(([q, a]) => get(q).asked + get(a).answered);
  return pairs[rand(pairs.length)]!;
}
