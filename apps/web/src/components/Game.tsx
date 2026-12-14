import { useEffect, useRef, useState } from 'react';
import { MessageCircleQuestion, Zap } from 'lucide-react';
import type { Action, MemberView, Phase, RoomView } from '@truthloop/shared';
import { Avatar, Logo } from './ui';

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
      <span className={`relative grid size-16 place-items-center ${urgent ? 'urgent text-danger' : 'text-accent'}`}>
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

const CONFETTI = Array.from({ length: 28 }, (_, i) => {
  const angle = (i / 28) * Math.PI * 2, far = 70 + ((i * 37) % 70);
  return { '--x': `${Math.round(Math.cos(angle) * far)}px`, '--y': `${Math.round(Math.sin(angle) * far)}px`, '--r': `${(i * 97) % 540}deg`, '--c': ['#34c98a', '#e8b36b', '#8fb8ff', '#f2f5f4'][i % 4] } as React.CSSProperties;
});

function Seat({ role, person, spinning, speaking, active, picking }: { role: 'Questioner' | 'Answerer'; person: MemberView | undefined; spinning: boolean; speaking: boolean; active: boolean; picking: boolean }) {
  const asker = role === 'Questioner';
  const color = asker ? 'text-accent-text' : 'text-amber';
  return (
    <section aria-label={role} data-active={active} className={`seat flex min-w-0 flex-1 flex-col items-center gap-2.5 rounded-3xl border-2 px-1.5 py-4 sm:p-6 ${asker ? 'text-accent bg-accent/10' : 'text-amber bg-amber/10'} ${active ? (asker ? 'border-accent' : 'border-amber') : 'border-white/8'}`}>
      <span className={`text-[13px] font-bold ${color}`}>{role}</span>
      <span className="relative grid size-20 place-items-center min-[380px]:size-28 sm:size-36">
        {/* Round solid ring for the asker, soft square dashed ring for the answerer. */}
        <span aria-hidden className={`absolute inset-0 border-[3px] ${asker ? 'rounded-full border-accent' : 'rounded-[32%] border-dashed border-amber'} ${spinning ? 'ring-spin' : ''}`} />
        {/* A new key per face restarts the animation: whirling while picking, a thump when it stops. */}
        <Avatar key={`${person?.userId}-${spinning}`} name={person?.name ?? '?'} color={person?.color ?? '#66726D'} square={!asker} size={56} className={`!size-[80%] !text-3xl sm:!text-5xl ${spinning ? 'reel' : picking && person ? 'landed' : person ? 'pop' : ''}`} />
        {picking && !spinning && person && <span aria-hidden className="shock" />}
      </span>
      <span className="w-full truncate text-center text-lg font-bold text-txt" data-testid={role.toLowerCase()}>{person?.name ?? '…'}</span>
      <span className={`flex min-h-5 items-center gap-1.5 text-[13px] ${color}`}>
        {speaking ? <><span aria-hidden className="bars flex h-4 items-center gap-0.5"><span /><span /><span /></span>Speaking</> : person && !person.connected ? <span className="text-warn">Reconnecting…</span> : null}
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

  const find = (id: string | null | undefined) => room.members.find((m) => m.userId === id);
  const q = find(room.turn?.questionerId), a = find(room.turn?.answererId);
  const isQ = !!q && q.userId === meId, isA = !!a && a.userId === meId;
  const host = room.hostId === meId;
  const me = find(meId);

  // Spotlight reel: derived from the server's seed and clock, so every screen matches.
  const picking = !paused && (phase === 'SELECT_QUESTIONER' || phase === 'SELECT_ANSWERER');
  const reel = room.members.filter((m) => m.connected && !m.sittingOut && !m.waiting);
  const rolling = picking && left > 700 && reel.length > 1 && !reducedMotion();
  const face = rolling ? reel[(room.animSeed + Math.floor(left / 140)) % reel.length] : undefined;
  const shownQ = phase === 'SELECT_QUESTIONER' && rolling ? face : q;
  const shownA = phase === 'SELECT_QUESTIONER' ? undefined : phase === 'SELECT_ANSWERER' && rolling ? face : a;

  const qn = q?.name ?? 'The Questioner', an = a?.name ?? 'The Answerer', choice = room.turn?.choice ?? '';
  const titles: Partial<Record<Phase, [string, string]>> = {
    SELECT_QUESTIONER: ['Choosing who asks', 'The spotlight is moving.'],
    SELECT_ANSWERER: ['Choosing who answers', `${qn} asks. Now someone else.`],
    CHOOSING: isA ? [`${an}, truth or dare?`, `Your pick. ${qn} asks once you choose.`] : [`${an} is choosing`, 'Truth or Dare is their call.'],
    ASKING_LIVE: isQ ? [`${qn}, ask it out loud`, `Say your ${choice} in voice chat. Nothing is written for you.`] : [`${qn} is asking`, `Listen in. ${isA ? 'You answer' : `${an} answers`} next.`],
    RESPONDING: isA ? ['Your turn to answer', 'Answer out loud, then mark your turn done.'] : [`${an} is answering`, 'Listening live.'],
    CONFIRMING: isQ ? [`Did ${an} finish?`, 'Only you, the Questioner, can confirm.'] : ['Marked done', `Waiting for ${qn} to confirm.`],
    ROUND_END: room.lastOutcome === 'cancelled' ? ['Round skipped', 'It doesn’t count. Next one shortly.'] : ['Round complete', 'Next round starts shortly.'],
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
    <div data-testid="game" data-phase={room.phase} data-round={room.completedRounds} className="flex flex-1 flex-col gap-4">
      <ol aria-label="Turn progress" className="flex gap-1">
        {Array.from({ length: 8 }, (_, i) => <li key={i} aria-label={`Step ${i + 1}${i === step ? ' (current)' : ''}`} className={`h-1.5 flex-1 rounded transition-colors duration-500 ${i < step ? 'bg-[#2a7b59]' : i === step ? 'bg-accent step-now' : 'bg-s3'}`} />)}
      </ol>
      <div className="stage flex flex-1 flex-col items-center justify-center gap-4 sm:gap-7" data-focus={paused ? 'none' : ['SELECT_QUESTIONER', 'ASKING_LIVE', 'CONFIRMING'].includes(phase) ? 'q' : phase === 'ROUND_END' ? 'both' : 'a'}>
        <div aria-live="assertive" className="max-w-xl text-center">
          <h1 key={`${phase}-${paused}`} className="headline text-3xl leading-tight sm:text-5xl">{paused ? 'Game paused' : title}</h1>
          <p className="mt-2 text-txt2">{paused ? (room.pauseReason === 'players' ? 'Waiting for at least two players.' : 'The host paused. The turn resumes where it stopped.') : sub}</p>
        </div>
        <div className="relative flex w-full max-w-2xl items-stretch gap-2 sm:gap-8">
          <span aria-hidden className="absolute top-1/2 left-1/2 z-10 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-line bg-bg"><Logo className="h-5 w-7" /></span>
          <Seat role="Questioner" picking={phase === 'SELECT_QUESTIONER'} person={shownQ} spinning={rolling && phase === 'SELECT_QUESTIONER'} active={phase === 'SELECT_QUESTIONER' || phase === 'ASKING_LIVE' || phase === 'CONFIRMING'} speaking={!!q && speaking.includes(q.userId)} />
          <Seat role="Answerer" picking={phase === 'SELECT_ANSWERER'} person={shownA} spinning={rolling && phase === 'SELECT_ANSWERER'} active={phase === 'SELECT_ANSWERER' || phase === 'CHOOSING' || phase === 'RESPONDING'} speaking={!!a && speaking.includes(a.userId)} />
        </div>
        <div className="flex min-h-28 w-full max-w-xl flex-col items-center justify-center gap-2">
          {!paused && phase === 'ROUND_END' && room.lastOutcome !== 'cancelled' && <div aria-hidden className="burst">{CONFETTI.map((style, i) => <i key={i} style={style} />)}</div>}
          {!paused && room.deadline !== null && !picking && phase !== 'ROUND_END' && <Countdown left={left} deadline={room.deadline} label={phase === 'CHOOSING' ? 'seconds to choose' : 'seconds'} />}
          {choice && ['ASKING_LIVE', 'RESPONDING', 'CONFIRMING'].includes(phase) && <span key={choice} className={`flip rounded-2xl border-2 bg-s2 px-6 py-2 text-xl font-bold ${choice === 'truth' ? 'border-accent' : 'border-amber'}`}>{choice === 'truth' ? 'Truth' : 'Dare'}{room.turn?.autoDare ? ' · time ran out' : ' chosen'}</span>}
          {!paused && <div className="flex w-full flex-wrap justify-center gap-3">
            {phase === 'CHOOSING' && isA && <>
              <button className="pick btn min-h-24 flex-1 flex-col border-2 border-accent bg-accent-soft text-2xl text-accent-text" disabled={busy || room.truthBlocked} onClick={() => void run({ type: 'choose', choice: 'truth' })}><MessageCircleQuestion size={34} />Truth</button>
              <button className="pick btn min-h-24 flex-1 flex-col border-2 border-amber bg-[#3a2a12] text-2xl text-amber" disabled={busy} onClick={() => void run({ type: 'choose', choice: 'dare' })}><Zap size={34} />Dare</button>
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
            {paused ? <button className="btn-primary" onClick={() => void run({ type: 'resume' })}>Resume game</button> : <button className="btn-ghost" onClick={() => void run({ type: 'pause' })}>Pause</button>}
            {!paused && phase !== 'ROUND_END' && <button className="btn-ghost" onClick={() => void run({ type: 'skip' })}>Skip turn</button>}
          </div>}
        </div>
      </div>
    </div>
  );
}
