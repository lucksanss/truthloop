import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircleQuestion, Zap } from 'lucide-react';
import type { Action, MemberView, Phase, RoomView } from '@truthloop/shared';
import { Avatar, Logo } from './ui';
import { useTitles } from '../lib/useTitles';

/** Server-clock countdown. */
function useRemaining(deadline: number | null, offset: { current: number }) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const update = () => setLeft(deadline === null ? 0 : Math.max(0, deadline - (Date.now() + offset.current)));
    update();
    const timer = window.setInterval(update, 100);
    return () => clearInterval(timer);
  }, [deadline, offset]);
  return left;
}
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Drains as the phase runs out. The full length is whatever remained when this deadline first appeared. */
function Countdown({ left, deadline, label }: { left: number; deadline: number; label: string }) {
  const full = useRef({ deadline: 0, ms: 1 });
  if (left > 0 && full.current.deadline !== deadline) full.current = { deadline, ms: left };
  const seconds = Math.ceil(left / 1000), urgent = seconds <= 5;
  return (
    <div role="timer" aria-label="Countdown" className="flex items-center gap-3 text-txt2">
      <span className={`relative grid size-16 place-items-center ${urgent ? 'urgent text-pink' : 'text-sun'}`}>
        <svg viewBox="0 0 36 36" aria-hidden className="absolute inset-0 -rotate-90">
          <circle cx="18" cy="18" r="16" fill="none" stroke="var(--color-s3)" strokeWidth="3" />
          <circle className="ring-time" cx="18" cy="18" r="16" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" pathLength={100} strokeDasharray="100" strokeDashoffset={100 - Math.min(1, left / full.current.ms) * 100} />
        </svg>
        <span className="font-display text-2xl font-bold text-txt">{seconds}</span>
      </span>
      {label}
    </div>
  );
}

/** Keyboard shortcut hint, shown only on computers. */
const Key = ({ k }: { k: string }) => <kbd aria-hidden className="key-hint">{k}</kbd>;

const CONFETTI = Array.from({ length: 28 }, (_, i) => {
  const angle = (i / 28) * Math.PI * 2, far = 70 + ((i * 37) % 70);
  return { '--x': `${Math.round(Math.cos(angle) * far)}px`, '--y': `${Math.round(Math.sin(angle) * far)}px`, '--r': `${(i * 97) % 540}deg`, '--c': ['var(--color-accent)', 'var(--gold)', 'var(--color-txt2)'][i % 4] } as React.CSSProperties;
});

/** Where each player is scattered on the stage: a jittered ring, so no two share a direction. Same seed, same layout on every screen. */
function scatter(ids: string[], seed: number) {
  let s = (seed * 2654435761) >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const n = ids.length, turn = rnd() * 360;
  return ids.map((id, i) => {
    const deg = turn + ((i + 0.15 + rnd() * 0.7) / n) * 360, rad = (deg * Math.PI) / 180, k = 0.58 + rnd() * 0.36;
    return { id, x: 50 + Math.cos(rad) * 40 * k, y: 50 + Math.sin(rad) * 38 * k, tilt: (rnd() - 0.5) * 24, delay: rnd() * -4 };
  });
}

/** Everyone is scattered in the dark. A torch spins faster and faster to slower, and stops on the person the server chose. */
function ScatterStage({ crowd, chosen, deadline, offset, seed }: { crowd: MemberView[]; chosen: string | undefined; deadline: number; offset: { current: number }; seed: number }) {
  const box = useRef<HTMLDivElement>(null), beam = useRef<HTMLDivElement>(null), dots = useRef(new Map<string, HTMLElement>());
  const spots = crowd.map((m) => m.userId).join(',') + seed;
  const layout = useMemo(() => scatter(crowd.map((m) => m.userId), seed), [spots]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = box.current, ray = beam.current;
    if (!el || !ray) return;
    const r = el.getBoundingClientRect();
    const angle = new Map(layout.map((p) => [p.id, (Math.atan2((p.y / 100) * r.height - r.height / 2, (p.x / 100) * r.width - r.width / 2) * 180) / Math.PI]));
    const target = angle.get(chosen ?? '') ?? 0;
    const start = Date.now() + offset.current, total = Math.max(600, deadline - 700 - start), spins = Math.max(2, Math.round(total / 700));
    let raf = 0;
    const tick = () => {
      const p = Math.min(1, Math.max(0, (Date.now() + offset.current - start) / total));
      const a = target + (1 - (1 - Math.pow(1 - p, 4))) * spins * 360;
      ray.style.transform = `rotate(${a}deg)`;
      for (const [id, deg] of angle) dots.current.get(id)?.toggleAttribute('data-lit', Math.abs((((a - deg) % 360) + 540) % 360 - 180) < 13);
      if (p < 1) raf = requestAnimationFrame(tick); else dots.current.get(chosen ?? '')?.setAttribute('data-lit', '');
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [layout, chosen, deadline, offset]);
  return (
    <div ref={box} aria-hidden className="scatter">
      <div ref={beam} className="scatter-beam" />
      <span className="scatter-torch" />
      {layout.map((p, i) => {
        const m = crowd[i]!;
        return (
          <span key={p.id} ref={(e) => { if (e) dots.current.set(p.id, e); else dots.current.delete(p.id); }} className="scatter-face"
            style={{ left: `${p.x}%`, top: `${p.y}%`, '--tilt': `${p.tilt}deg`, animationDelay: `${p.delay}s` } as React.CSSProperties}>
            <Avatar id={m.userId} name={m.name} color={m.color} size={54} />
            <span className="scatter-name">{m.name}</span>
          </span>
        );
      })}
    </div>
  );
}

const PARTY = ['var(--gold)', 'var(--color-accent)', 'var(--color-txt2)'];
function Confetti() {
  return (
    <span aria-hidden className="confetti">
      {Array.from({ length: 22 }, (_, i) => <i key={i} style={{ '--a': `${(i / 22) * 360 + (i % 3) * 9}deg`, '--d': `${70 + (i % 5) * 22}px`, '--s': `${(i % 2 ? 1 : -1) * (180 + i * 20)}deg`, '--c': PARTY[i % PARTY.length], animationDelay: `${(i % 4) * 30}ms` } as React.CSSProperties} />)}
    </span>
  );
}

function Seat({ role, person, spinning, speaking, active, picking, title }: { title?: string; role: 'Questioner' | 'Answerer'; person: MemberView | undefined; spinning: boolean; speaking: boolean; active: boolean; picking: boolean }) {
  const asker = role === 'Questioner';
  return (
    <section aria-label={role} data-active={active} className={`seat flex min-w-0 flex-1 flex-col items-center gap-2.5 slab rounded-[28px] border-[3px] border-ink px-1.5 py-4 sm:p-6 ${asker ? 'bg-accent' : 'bg-amber'}`}>
      <span className="font-display text-lg">{role}</span>
      <span className="seat-face relative grid size-20 place-items-center min-[380px]:size-28 sm:size-36">
        {/* Round solid ring for the asker, soft square dashed ring for the answerer. */}
        <span aria-hidden className={`absolute inset-0 border-[3px] ${asker ? 'rounded-full border-ink' : 'rounded-[32%] border-dashed border-ink'} ${spinning ? 'ring-spin' : ''}`} />
        {/* A new key per face restarts the animation: whirling while picking, a thump when it stops. */}
        <Avatar id={person?.userId} key={`${person?.userId}-${spinning}`} name={person?.name ?? '?'} color={person?.color ?? '#66726D'} square={!asker} size={56} className={`!size-[80%] !text-3xl sm:!text-5xl ${picking && person ? 'landed-2' : person ? 'pop' : ''}`} />
        {picking && !spinning && person && <><span aria-hidden className="shock" /><span aria-hidden className="shock shock-2" /><Confetti /></>}
      </span>
      <span className="w-full truncate text-center text-lg font-bold text-txt" data-testid={role.toLowerCase()}>{person?.name ?? '…'}</span>
      {title && !spinning && <span className="title-tag max-w-full truncate rounded-full bg-black/25 px-3 py-0.5 text-[13px] font-semibold">“{title}”</span>}
      <span className="flex min-h-5 items-center gap-1.5 text-[13px] font-semibold">
        {speaking ? <><span aria-hidden className="bars flex h-4 items-center gap-0.5"><span /><span /><span /></span>Speaking</> : person && !person.connected ? <span>Reconnect aagudhu...</span> : null}
      </span>
    </section>
  );
}

const STEP: Partial<Record<Phase, number>> = { SELECT_QUESTIONER: 0, SELECT_ANSWERER: 1, CHOOSING: 2, ASKING_LIVE: 3, RESPONDING: 4, CONFIRMING: 6, ROUND_END: 7 };

export default function Game({ room, meId, offset, speaking, act }: { room: RoomView; meId: string; offset: { current: number }; speaking: string[]; act(a: Action): Promise<boolean> }) {
  const paused = room.phase === 'PAUSED';
  const phase = (paused ? room.pausedFrom : room.phase)!;
  const left = useRemaining(paused ? null : room.deadline, offset);
  const [busy, setBusy] = useState(false);
  const run = async (a: Action) => { setBusy(true); await act(a); setBusy(false); };

  const nick = useTitles(room.phase);
  const find = (id: string | null | undefined) => room.members.find((m) => m.userId === id);
  const q = find(room.turn?.questionerId), a = find(room.turn?.answererId);
  const isQ = !!q && q.userId === meId, isA = !!a && a.userId === meId;
  const host = room.hostId === meId;
  const me = find(meId);

  // Spotlight reel: derived from the server's seed and clock, so every screen matches.
  const picking = !paused && (phase === 'SELECT_QUESTIONER' || phase === 'SELECT_ANSWERER');
  const reel = room.members.filter((m) => m.connected && !m.sittingOut && !m.waiting);
  const rolling = picking && left > 700 && reel.length > 1 && !reducedMotion();
  const shownQ = q, shownA = phase === 'SELECT_QUESTIONER' ? undefined : a;

  const qn = q?.name ?? 'The Questioner', an = a?.name ?? 'The Answerer', choice = room.turn?.choice ?? '';
  const titles: Partial<Record<Phase, [string, string]>> = {
    SELECT_QUESTIONER: ['First Questioner select aaguraar...', 'Spotlight suthikittu irukku...'],
    SELECT_ANSWERER: ['Next Answerer select aaguraar...', `${qn} asks. Now someone else.`],
    CHOOSING: isA ? [`${an}, truth or dare?`, `Your pick. ${qn} asks once you choose.`] : [`${an} is choosing`, 'Truth ah Dare ah? Avanga choice.'],
    ASKING_LIVE: isQ ? [`${qn}, ask it out loud`, `Say your ${choice} in voice chat. Nothing is written for you.`] : [`${qn} is asking`, `Listen in. ${isA ? 'You answer' : `${an} answers`} next.`],
    RESPONDING: isA ? ['Un turn vandhuduchu!', 'Answer complete pannitu Done press pannunga.'] : [`${an} is answering`, 'Listening live.'],
    CONFIRMING: isQ ? [`Did ${an} finish?`, 'Questioner, completion confirm pannunga.'] : ['Marked done', `Waiting for ${qn} to confirm.`],
    ROUND_END: room.lastOutcome === 'cancelled' ? ['Round skipped', 'It doesn’t count. Next one shortly.'] : ['Round complete!', 'Next round start aagudhu...'],
  };
  const [title, sub] = titles[phase] ?? ['', ''];
  const step = phase === 'CONFIRMING' && isA ? 5 : STEP[phase] ?? 0;

  const keys = useRef({ isA, phase, paused, blocked: room.truthBlocked, run });
  keys.current = { isA, phase, paused, blocked: room.truthBlocked, run };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current;
      if ((e.target as HTMLElement).closest('input,textarea,select,dialog') || !k.isA || k.paused || k.phase !== 'CHOOSING' || e.ctrlKey || e.metaKey) return;
      if (e.key === 't' && !k.blocked) void k.run({ type: 'choose', choice: 'truth' });
      if (e.key === 'd') void k.run({ type: 'choose', choice: 'dare' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const primary = 'glint btn-primary min-h-13 min-w-48 flex-1 max-w-80';
  return (
    <div data-testid="game" data-fit data-phase={room.phase} data-round={room.completedRounds} className="flex shrink-0 grow flex-col gap-4">
      <ol aria-label="Turn progress" className="flex gap-1">
        {Array.from({ length: 8 }, (_, i) => <li key={i} aria-label={`Step ${i + 1}${i === step ? ' (current)' : ''}`} className={`h-2.5 flex-1 rounded-full border-2 border-ink transition-colors duration-500 ${i < step ? 'bg-pink' : i === step ? 'bg-sun step-now' : 'bg-s3'}`} />)}
      </ol>
      <div className="stage flex grow flex-col items-center justify-center gap-3 sm:gap-7" data-focus={paused ? 'none' : ['SELECT_QUESTIONER', 'ASKING_LIVE', 'CONFIRMING'].includes(phase) ? 'q' : phase === 'ROUND_END' ? 'both' : 'a'}>
        <div aria-live="assertive" className="max-w-xl text-center">
          <h1 key={`${phase}-${paused}`} className="headline text-3xl leading-tight sm:text-6xl">{paused ? 'Game paused' : title}</h1>
          <p className="mt-2 text-txt2">{paused ? (room.pauseReason === 'players' ? 'Waiting for at least two players.' : 'Game paused. Host resume panna wait pannunga.') : sub}</p>
        </div>
        {rolling && room.deadline !== null && <ScatterStage crowd={reel} chosen={phase === 'SELECT_QUESTIONER' ? q?.userId : a?.userId} deadline={room.deadline} offset={offset} seed={room.animSeed + (phase === 'SELECT_ANSWERER' ? 7 : 0)} />}
        <div className={`relative flex w-full max-w-2xl items-stretch gap-2 sm:gap-8 ${rolling ? 'hidden' : ''}`}>
          <span aria-hidden className="absolute top-1/2 left-1/2 z-10 grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-[3px] border-ink bg-bg"><Logo className="h-5 w-7" /></span>
          <Seat role="Questioner" picking={phase === 'SELECT_QUESTIONER'} title={shownQ ? nick[shownQ.userId] : undefined} person={shownQ} spinning={false} active={phase === 'SELECT_QUESTIONER' || phase === 'ASKING_LIVE' || phase === 'CONFIRMING'} speaking={!!q && speaking.includes(q.userId)} />
          <Seat role="Answerer" picking={phase === 'SELECT_ANSWERER'} title={shownA ? nick[shownA.userId] : undefined} person={shownA} spinning={false} active={phase === 'SELECT_ANSWERER' || phase === 'CHOOSING' || phase === 'RESPONDING'} speaking={!!a && speaking.includes(a.userId)} />
        </div>
        <div className="flex min-h-28 w-full max-w-xl flex-col items-center justify-center gap-2">
          {!paused && phase === 'ROUND_END' && room.lastOutcome !== 'cancelled' && <div aria-hidden className="burst">{CONFETTI.map((style, i) => <i key={i} style={style} />)}</div>}
          {!paused && room.deadline !== null && !picking && phase !== 'ROUND_END' && <Countdown left={left} deadline={room.deadline} label={phase === 'CHOOSING' ? 'seconds to choose' : 'seconds'} />}
          {choice && ['ASKING_LIVE', 'RESPONDING', 'CONFIRMING'].includes(phase) && <span key={choice} className={`flip font-display rounded-full border-[3px] border-ink px-6 py-1.5 text-2xl text-ink shadow-[0_5px_0_var(--color-ink)] ${choice === 'truth' ? 'bg-accent' : 'bg-pink'}`}>{choice === 'truth' ? 'Truth' : 'Dare'}{room.turn?.autoDare ? ' · time ran out' : ' chosen'}</span>}
          {!paused && <div className="flex w-full flex-wrap justify-center gap-3">
            {phase === 'CHOOSING' && isA && <>
              <button className="pick pick-card btn font-display min-h-24 flex-1 flex-col !rounded-[28px] bg-accent text-3xl text-ink" disabled={busy || room.truthBlocked} onClick={() => void run({ type: 'choose', choice: 'truth' })}><MessageCircleQuestion size={34} />Truth<Key k="T" /></button>
              <button className="pick pick-card btn font-display min-h-24 flex-1 flex-col !rounded-[28px] bg-pink text-3xl text-ink" disabled={busy} onClick={() => void run({ type: 'choose', choice: 'dare' })}><Zap size={34} />Dare<Key k="D" /></button>
              {room.truthBlocked && <p className="w-full text-center text-[13px] text-warn">Two truths in a row. This one is a dare.</p>}
            </>}
            {phase === 'ASKING_LIVE' && isQ && <button className={primary} disabled={busy} onClick={() => void run({ type: 'asked' })}>I have asked it</button>}
            {phase === 'RESPONDING' && isA && <button className={primary} disabled={busy} onClick={() => void run({ type: 'done' })}>Done</button>}
            {phase === 'CONFIRMING' && isQ && <>
              <button className="btn-secondary min-h-13" disabled={busy} onClick={() => void run({ type: 'notYet' })}>Not yet</button>
              <button className={primary} disabled={busy} onClick={() => void run({ type: 'confirm' })}>Confirm complete</button>
            </>}
          </div>}
          {me?.waiting && <p className="text-txt3">You’ll join from the next round.</p>}
          {host && <div className="flex flex-wrap justify-center gap-2">
            {paused ? <button className="btn-primary" onClick={() => void run({ type: 'resume' })}>Resume</button> : <button className="btn-ghost" onClick={() => void run({ type: 'pause' })}>Pause</button>}
            {!paused && phase !== 'ROUND_END' && <button className="btn-ghost" onClick={() => void run({ type: 'skip' })}>Skip turn</button>}
          </div>}
        </div>
      </div>
    </div>
  );
}
