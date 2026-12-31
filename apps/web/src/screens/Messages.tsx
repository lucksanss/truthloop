import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ChevronLeft, Send, SquarePen } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { Person } from '@truthloop/shared';
import { Avatar } from '../components/ui';
const Dot = () => <span aria-hidden className="absolute bottom-0 right-0 size-3.5 rounded-full border-2 border-bg bg-accent" />;
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useMessages, type Bubble, type Convo } from '../lib/useMessages';

const ago = (iso: string) => {
  const d = new Date(iso), s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const stamp = (iso: string) => {
  const d = new Date(iso), today = new Date();
  return `${d.toDateString() === today.toDateString() ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, ${clock(iso)}`;
};

function ActiveNow({ people }: { people: Person[] }) {
  if (people.length === 0) return <p className="px-4 py-3 text-[14px] text-txt3">Ippo yaarum active illa.</p>;
  return (
    <section aria-label="Active now" className="border-b-[3px] border-ink py-3">
      <h2 className="px-4 pb-2 text-[14px] text-txt3">Active now</h2>
      <ul className="flex gap-4 overflow-x-auto px-4">
        {people.map((p) => (
          <li key={p.id}><Link to={`/messages/${p.id}`} className="flex w-16 flex-col items-center gap-1">
            <span className="relative"><Avatar id={p.id} name={p.name} color={p.color} size={52} /><Dot /></span>
            <span className="w-full truncate text-center text-[13px]">{p.name}</span></Link></li>
        ))}
      </ul>
    </section>
  );
}

function Inbox({ convos, active, onNew, online, now }: { convos: Convo[]; active?: string; onNew(): void; online: Set<string>; now: Person[] }) {
  return (
    <nav aria-label="Conversations" className="flex min-h-0 flex-1 flex-col">
      <ActiveNow people={now} />
      {convos.length === 0 && <p className="p-6 text-center text-txt2">Innum message illa. Pencil button-a thatti yaarukkavathu anuppunga.</p>}
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {convos.map((c) => (
          <li key={c.id}>
            <Link to={`/messages/${c.id}`} aria-current={c.id === active ? 'page' : undefined}
              className={`flex min-h-[72px] items-center gap-3 px-4 py-2 transition-colors hover:bg-s2 ${c.id === active ? 'bg-s2' : ''}`}>
              <span className="relative"><Avatar id={c.id} name={c.name} color={c.color} size={52} />{online.has(c.id) && <Dot />}</span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate ${c.unread ? 'font-bold' : 'font-semibold'}`}>{c.name}</span>
                <span className={`block truncate text-[14px] ${c.unread ? 'font-semibold text-txt' : 'text-txt2'}`}>{c.mine ? 'You: ' : ''}{c.text} · {ago(c.createdAt)}</span>
              </span>
              {c.unread > 0 && <span aria-label={`${c.unread} unread`} className="grid min-w-6 place-items-center rounded-full bg-accent px-1.5 text-[13px] font-bold text-ink">{c.unread}</span>}
            </Link>
          </li>
        ))}
      </ul>
      <button className="btn-primary m-4 lg:hidden" onClick={onNew}>New message</button>
    </nav>
  );
}

function Picker({ onClose }: { onClose(): void }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [q, setQ] = useState('');
  const go = useNavigate();
  useEffect(() => { api<{ people: Person[] }>('/people').then((r) => setPeople(r.people), () => setPeople([])); }, []);
  const shown = (people ?? []).filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="absolute inset-0 z-10 flex flex-col bg-bg">
      <header className="flex min-h-16 items-center gap-2 border-b-[3px] border-ink px-3">
        <button className="btn-ghost w-11 px-0" aria-label="Close" onClick={onClose}><ChevronLeft /></button>
        <h2 className="flex-1 text-xl">New message</h2>
      </header>
      <div className="p-3"><input className="field" placeholder="Search" aria-label="Search people" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {people === null && <li className="p-6 text-center text-txt2">Loading…</li>}
        {people && shown.length === 0 && <li className="p-6 text-center text-txt2">Yaarum kidaikkala.</li>}
        {shown.map((p) => (
          <li key={p.id}><button className="flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left hover:bg-s2" onClick={() => { onClose(); go(`/messages/${p.id}`); }}>
            <Avatar id={p.id} name={p.name} color={p.color} size={44} /><span className="font-semibold">{p.name}</span></button></li>
        ))}
      </ul>
    </div>
  );
}

function Thread({ id }: { id: string }) {
  const { me } = useAuth();
  const { person, thread, typing, error, send, retry, ping, activeNow } = useMessages(id);
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [thread.length, typing]);
  const lastSeen = useMemo(() => [...thread].reverse().find((m) => m.from === me!.id && m.readAt)?.id, [thread, me]);
  const lastMine = useMemo(() => [...thread].reverse().find((m) => m.from === me!.id)?.id, [thread, me]);
  function submit(e: FormEvent) { e.preventDefault(); if (!text.trim()) return; send(text); setText(''); }
  const row = (m: Bubble, i: number) => {
    const mine = m.from === me!.id, prev = thread[i - 1];
    const gap = !prev || new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() > 30 * 60000;
    return (
      <div key={m.clientId}>
        {gap && <p className="my-3 text-center text-[13px] text-txt3">{stamp(m.createdAt)}</p>}
        <div className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
          <p className={`max-w-[78%] whitespace-pre-wrap break-words rounded-3xl px-4 py-2 ${mine ? 'bg-accent text-ink' : 'bg-s2 text-txt'} ${m.status === 'sending' ? 'opacity-60' : ''}`}>{m.text}</p>
          {m.status === 'failed' && <button className="text-[13px] text-danger underline" onClick={() => retry(m)}>Anuppa mudiyala. Tap panni retry.</button>}
          {mine && !m.status && m.id === (lastSeen ?? lastMine) && <span className="mt-0.5 px-2 text-[12px] text-txt3">{m.id === lastSeen ? 'Seen' : 'Sent'}</span>}
        </div>
      </div>
    );
  };
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={person ? `Chat with ${person.name}` : 'Chat'}>
      <header className="flex min-h-16 items-center gap-3 border-b-[3px] border-ink px-3">
        <Link to="/messages" className="btn-ghost w-11 px-0 lg:hidden" aria-label="Back to messages"><ChevronLeft /></Link>
        {person && <><span className="relative"><Avatar id={person.id} name={person.name} color={person.color} size={40} />{activeNow.has(id) && <Dot />}</span><span className="min-w-0"><h2 className="truncate text-lg leading-tight">{person.name}</h2>{activeNow.has(id) && <span className="text-[13px] text-txt2">Active now</span>}</span></>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3" role="log" aria-live="polite">
        {thread.length === 0 && !error && person && <p className="mt-10 text-center text-txt2">{person.name}-kitta “Hi” sollunga.</p>}
        {thread.map(row)}
        {typing && <p className="mt-2 text-[14px] text-txt2" role="status">{person?.name} type pannraanga…</p>}
        <div ref={end} />
      </div>
      {error && <p role="alert" className="px-4 pb-1 text-[14px] text-danger">{error}</p>}
      <form onSubmit={submit} className="safe-b flex items-center gap-2 border-t-[3px] border-ink p-3">
        <input className="field !rounded-full" aria-label="Message" placeholder="Message type pannunga" maxLength={500} value={text} autoComplete="off"
          onChange={(e) => { setText(e.target.value); if (e.target.value) ping(); }} />
        <button className="btn-primary w-12 shrink-0 px-0" aria-label="Send" disabled={!text.trim()}><Send size={20} /></button>
      </form>
    </section>
  );
}

export default function Messages() {
  const { userId } = useParams();
  const { me } = useAuth();
  const { convos, activeNow } = useMessages(undefined);
  const [directory, setDirectory] = useState<Person[]>([]);
  useEffect(() => { api<{ people: Person[] }>('/people').then((r) => setDirectory(r.people), () => {}); }, []);
  const now = directory.filter((p) => activeNow.has(p.id));
  const [picking, setPicking] = useState(false);
  return (
    <main className="relative mx-auto flex h-dvh w-full max-w-6xl lg:h-[calc(100dvh-2rem)] lg:my-4 lg:overflow-hidden lg:rounded-[28px] lg:border-[3px] lg:border-ink">
      <aside className={`${userId ? 'hidden lg:flex' : 'flex'} min-h-0 w-full flex-col lg:w-96 lg:shrink-0 lg:border-r-[3px] lg:border-ink`}>
        <header className="bar safe-t flex min-h-16 items-center gap-2 border-b-[3px] px-3">
          <Link to="/game" className="btn-ghost w-11 px-0" aria-label="Back"><ChevronLeft /></Link>
          <h1 className="flex-1 text-xl">{me!.displayName}</h1>
          <button className="btn-ghost w-11 px-0" aria-label="New message" onClick={() => setPicking(true)}><SquarePen size={22} /></button>
        </header>
        <Inbox convos={convos} active={userId} onNew={() => setPicking(true)} online={activeNow} now={now} />
      </aside>
      <div className={`${userId ? 'flex' : 'hidden lg:flex'} min-h-0 min-w-0 flex-1 flex-col`}>
        {userId ? <Thread key={userId} id={userId} /> : <p className="m-auto p-6 text-center text-txt2">Oru chat select pannunga illa pudhu message anuppunga.</p>}
      </div>
      {picking && <Picker onClose={() => setPicking(false)} />}
    </main>
  );
}
