import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, CodeXml, LogOut, Shield, Sun, Users } from 'lucide-react';
import { CardArt } from '../components/Art';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { RoomSettings } from '@truthloop/shared';
import { Alert, Avatar, Back, Logo } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { rememberRoom } from '../lib/useRoom';

export function Home() {
  const { me, logout } = useAuth();
  const denied = (useLocation().state as { denied?: boolean } | null)?.denied;
  const [rooms, setRooms] = useState<{ id: string; name: string; code: string; players: number }[]>([]);
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const load = () => api<{ unread: number }>('/dm').then((r) => setUnread(r.unread), () => {});
    void load(); const t = window.setInterval(load, 8000); return () => window.clearInterval(t);
  }, []);
  useEffect(() => { api<{ rooms: typeof rooms }>('/rooms').then((r) => setRooms(r.rooms), () => {}); }, []);
  return (
    <>
      <header className="bar safe-t flex min-h-16 items-center gap-1.5 border-b px-3">
        <Logo className="h-6 w-9 shrink-0" />
        <span className="font-display min-w-0 flex-1 truncate text-base max-[359px]:invisible">TRUTHLOOP</span>
        <Link to="/settings" className="btn-ghost w-10 !px-0" aria-label="Themes"><Sun size={20} /></Link>
        {me!.role === 'admin' && <Link to="/admin" className="btn-ghost w-10 !px-0" aria-label="Admin"><Shield size={20} /></Link>}
        <Link to="/settings" aria-label="Profile and settings" className="rounded-full"><Avatar id={me!.id} name={me!.displayName} color={me!.color} size={40} /></Link>
        <button className="btn-secondary w-11 !px-0" aria-label="Logout" onClick={() => void logout()}><LogOut size={20} /></button>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8 lg:grid lg:max-w-6xl lg:grid-cols-2 lg:content-center lg:items-center lg:gap-x-14 lg:px-8 lg:min-h-[calc(100dvh-4rem)]">
        {denied && <div className="lg:col-span-2"><Alert tone="warn">That page is for admins.</Alert></div>}
        <div>
          <h1 className="headline text-4xl leading-tight sm:text-5xl lg:text-6xl">Game-ku ready ah, <span className="hl block text-[1.2em]">{me!.displayName}?</span></h1>
          <p className="mt-2 text-txt2">New room create pannalama? Illa room code enter panni join pannunga.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 lg:gap-6">
          <section className="hero-card seat-in card relative flex flex-col gap-4">
            <CardArt />
            <div className="flex gap-4"><span className="icon-round"><Users size={24} aria-hidden /></span>
              <div className="min-w-0 flex-1"><h2 className="text-xl">New room create pannalama?</h2><p className="mt-1 text-[14px] text-txt2">Choose the size, comfort level and length. You’ll be the host.</p></div></div>
            <Link to="/game/create" className="btn-primary !text-base">Create Room<ArrowRight size={18} aria-hidden /></Link>
          </section>
          <section className="seat-in card flex flex-col gap-4 [animation-delay:90ms]">
            <div className="flex gap-4"><span className="icon-round"><CodeXml size={24} aria-hidden /></span>
              <div className="min-w-0 flex-1"><h2 className="text-lg">Room code enter panni join pannunga.</h2><p className="mt-1 text-[14px] text-txt3">Room code six characters irukkanum.</p></div></div>
            <Link to="/join" className="code-pill"><span>Enter code</span><i aria-hidden><ArrowRight size={18} /></i></Link>
          </section>
        </div>
        <section className="card flex flex-wrap items-center gap-3 lg:col-span-2">
          <div className="min-w-0 flex-1"><h2 className="text-xl">Messages</h2><p className="text-txt2">Friends-kitta thaniya chat pannunga.</p></div>
          <Link to="/messages" className="btn-secondary">Open{unread > 0 && <span aria-label={`${unread} unread`} className="ml-2 grid min-w-6 place-items-center rounded-full bg-accent px-1.5 text-[13px] font-bold text-ink">{unread}</span>}</Link>
        </section>
        {rooms.length > 0 && (
          <section className="lg:col-span-2">
            <h2 className="mb-2 text-base text-txt3">Unga open rooms</h2>
            {rooms.map((r) => (
              <div key={r.id} className="card mb-3 flex items-center gap-3 !p-3">
                <div className="min-w-0 flex-1"><div className="truncate font-semibold">{r.name}</div><div className="text-[13px] text-txt3">{r.code} · {r.players} players</div></div>
                <Link to={`/room/${r.id}`} onClick={() => rememberRoom(r.id, r.code)} className="btn-secondary">Rejoin</Link>
              </div>
            ))}
          </section>
        )}
      </main>
    </>
  );
}

function Options<T>({ label, value, onChange, options }: { label: string; value: T; onChange(v: T): void; options: [NoInfer<T>, string, string?][] }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, name, note]) => (
          <button type="button" key={name} aria-pressed={v === value} onClick={() => onChange(v)}
            className={`btn min-w-0 flex-1 basis-24 flex-col gap-0 py-2 ${v === value ? 'border-accent bg-accent-soft' : 'border-line bg-s1'}`}>
            <span>{name}</span>{note && <span className="text-[13px] font-normal text-txt2">{note}</span>}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function RoomForm({ initial, submitLabel, onSubmit }: { initial: RoomSettings; submitLabel: string; onSubmit(s: RoomSettings): Promise<void> }) {
  const [s, set] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const patch = (p: Partial<RoomSettings>) => set({ ...s, ...p });
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try { await onSubmit(s); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }
  return (
    <div className="@container"><form onSubmit={submit} className="flex flex-col gap-5 @2xl:grid @2xl:grid-cols-2 @2xl:gap-x-10">
      <label className="flex flex-col gap-2 font-semibold">Room name<input className="field font-normal" value={s.name} onChange={(e) => patch({ name: e.target.value })} required maxLength={32} /></label>
      <div role="group" aria-label="Maximum players" className="flex items-center gap-3">
        <span className="flex-1 font-semibold">Maximum players<br /><span className="text-[13px] font-normal text-txt3">2 to 10</span></span>
        <button type="button" className="btn-secondary w-12 text-xl" aria-label="Fewer players" onClick={() => patch({ maxPlayers: Math.max(2, s.maxPlayers - 1) })}>−</button>
        <output className="font-display w-10 text-center text-3xl font-bold">{s.maxPlayers}</output>
        <button type="button" className="btn-secondary w-12 text-xl" aria-label="More players" onClick={() => patch({ maxPlayers: Math.min(10, s.maxPlayers + 1) })}>+</button>
      </div>
      <Options label="Comfort level" value={s.comfort} onChange={(comfort) => patch({ comfort })} options={[['chill', 'Chill', 'Light and easy'], ['party', 'Party', 'Loud and playful'], ['deep', 'Deep', 'Honest, slower']]} />
      <Options label="Length" value={s.roundLimit} onChange={(roundLimit) => patch({ roundLimit })} options={[[5, '5 rounds'], [10, '10 rounds'], [20, '20 rounds'], [null, 'Endless']]} />
      <Options label="Privacy" value={s.privacy} onChange={(privacy) => patch({ privacy })} options={[['code', 'Invite code', 'Code, link or QR'], ['approval', 'Host approval', 'You let each person in']]} />
      {error && <div className="@2xl:col-span-2"><Alert>{error}</Alert></div>}
      <button className="btn-primary @2xl:col-span-2" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
    </form></div>
  );
}

export function CreateRoom() {
  const go = useNavigate();
  return (
    <main className="page lg:min-h-dvh lg:max-w-4xl lg:justify-center">
      <Back /><h1 className="text-3xl lg:text-4xl">Create Room</h1>
      <RoomForm initial={{ name: 'Friday Circle', maxPlayers: 8, comfort: 'party', roundLimit: 10, privacy: 'code' }} submitLabel="Create Room"
        onSubmit={async (s) => { const r = await api<{ id: string; code: string }>('/rooms', 'POST', s); rememberRoom(r.id, r.code); go(`/room/${r.id}`); }} />
    </main>
  );
}

const JOIN_TITLES: Record<string, string> = { invalid_code: 'Room code invalid. Check pannitu try pannunga.', full: 'Indha room full aayiduchu.', unavailable: 'Room available illa.', locked: 'Host room-ah lock pannitaar.', banned: 'You can’t join this room' };

export function JoinRoom() {
  const go = useNavigate();
  const [code, setCode] = useState((useParams().code ?? '').toUpperCase().slice(0, 6));
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try { const r = await api<{ id: string }>('/rooms/join', 'POST', { code }); rememberRoom(r.id, code); go(`/room/${r.id}`); }
    catch (err) { setError(err as ApiError); setBusy(false); }
  }
  return (
    <main className="page max-w-md lg:min-h-dvh lg:justify-center">
      <Back /><h1 className="text-3xl">Join Room</h1>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-2 font-semibold">Room code
          <input className="field h-[72px] text-center font-mono !text-3xl font-bold tracking-[0.3em]" value={code} maxLength={6} autoComplete="off" autoCapitalize="characters" aria-invalid={!!error}
            onChange={(e) => { setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')); setError(null); }} />
        </label>
        {error && <Alert tone={error.code === 'full' ? 'warn' : 'danger'}><strong>{JOIN_TITLES[error.code] ?? 'Could not join'}</strong><div className="text-txt2">{error.message}</div></Alert>}
        <button className="btn-primary" disabled={code.length !== 6 || busy}>{busy ? 'Join aagudhu...' : 'Join Room'}</button>
      </form>
    </main>
  );
}
