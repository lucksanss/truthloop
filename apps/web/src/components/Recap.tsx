import type { RecapRow } from '@truthloop/shared';

const AWARDS: [string, string, (r: RecapRow) => number][] = [
  ['🎯', 'Most picked', (r) => r.truths + r.dares],
  ['🔥', 'Dare champion', (r) => r.dares],
  ['💬', 'Truth teller', (r) => r.truths],
  ['🎤', 'Top asker', (r) => r.asked],
];

/** A short summary of the game that just ended. Ties share the award. */
export default function Recap({ rows }: { rows: RecapRow[] }) {
  const awards = AWARDS.flatMap(([icon, label, score]) => {
    const best = Math.max(0, ...rows.map(score));
    return best ? [{ icon, label, best, names: rows.filter((r) => score(r) === best).map((r) => r.name).join(', ') }] : [];
  });
  if (!awards.length) return null;
  return (
    <section aria-label="Game recap" className="card flex w-full flex-col gap-3 text-left">
      <h2 className="text-lg">Game recap</h2>
      <ul className="flex flex-col gap-2">
        {awards.map((a) => <li key={a.label} className="flex items-center gap-3"><span aria-hidden className="text-2xl">{a.icon}</span>
          <span className="min-w-0 flex-1"><span className="block text-[13px] text-txt3">{a.label}</span><strong className="block truncate">{a.names}</strong></span><span className="font-display text-xl">{a.best}</span></li>)}
      </ul>
      <table className="w-full text-[14px]">
        <thead><tr className="text-txt3"><th className="text-left font-normal">Player</th><th className="font-normal">Truths</th><th className="font-normal">Dares</th><th className="font-normal">Asked</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.userId}><td className="max-w-28 truncate py-0.5">{r.name}</td><td className="text-center">{r.truths}</td><td className="text-center">{r.dares}</td><td className="text-center">{r.asked}</td></tr>)}</tbody>
      </table>
    </section>
  );
}
