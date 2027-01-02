import { useEffect, useState } from 'react';
import type { ProfileStats } from '@truthloop/shared';
import { api } from '../lib/api';

export default function MyStats() {
  const [stats, setStats] = useState<ProfileStats | null>(null);
  useEffect(() => { api<{ stats: ProfileStats }>('/stats').then((r) => setStats(r.stats), () => {}); }, []);
  return (
    <section className="card flex flex-col gap-3" aria-label="Your stats">
      <h2 className="text-lg">Your stats</h2>
      {!stats ? <p className="text-txt3">Loading…</p> : (
        <dl className="grid grid-cols-2 gap-3">
          {([['Games played', stats.rooms], ['Truths', stats.truths], ['Dares', stats.dares], ['Questions asked', stats.asked]] as const).map(([label, n]) => (
            <div key={label} className="flex flex-col-reverse rounded-2xl border border-line bg-s2 px-3 py-2"><dt className="text-[13px] text-txt3">{label}</dt><dd className="font-display text-3xl">{n}</dd></div>
          ))}
        </dl>
      )}
    </section>
  );
}
