import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpRight, LogOut, MessageCircle, Shield, Users } from 'lucide-react';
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
    <div className="tl-home-page">
      <header className="tl-topbar safe-t">
        <div className="tl-topbar-inner">
          <Link to="/game" className="tl-brand" aria-label="TRUTHLOOP home">
            <span className="tl-brand-mark"><Logo className="h-7 w-10" /></span>
            <span>TRUTHLOOP</span>
          </Link>
          <nav className="tl-topbar-actions" aria-label="Account">
            {me!.role === 'admin' && <Link to="/admin" className="tl-icon-button" aria-label="Admin"><Shield size={19} /></Link>}
            <Link to="/settings" aria-label="Profile and settings" className="tl-user-link">
              <Avatar id={me!.id} name={me!.displayName} color={me!.color} size={38} />
              <span>{me!.displayName}</span>
            </Link>
            <button className="tl-icon-button" aria-label="Logout" onClick={() => void logout()}><LogOut size={19} /></button>
          </nav>
        </div>
      </header>

      <main className="tl-home-shell">
        {denied && <div className="tl-denied"><Alert tone="warn">That page is for admins.</Alert></div>}
        <section className="tl-home-hero" aria-labelledby="home-title">
          <div className="tl-home-copy">
            <div className="tl-eyebrow"><span className="tl-eyebrow-line" /> YOUR PEOPLE. YOUR MOMENT.</div>
            <Logo className="tl-home-logo" />
            <h1 id="home-title" className="tl-home-title">Game-ku ready ah,<span>{me!.displayName}?</span></h1>
            <p className="tl-home-description">Konjam sirippu. Konjam honesty. Neraya memories.</p>
            <div className="tl-home-meta"><span className="tl-live-dot" /> PRIVATE ROOMS <span className="tl-meta-divider">/</span> GOOD COMPANY</div>
          </div>

          <div className="tl-action-stack">
            <section className="tl-action-card tl-action-card-create">
              <div className="tl-card-topline"><span>01 / HOST A ROOM</span><span className="tl-card-icon"><Users size={18} /></span></div>
              <div className="tl-action-content">
                <h2>Bring everyone<br />into one room.</h2>
                <p>Set the vibe, invite your people, and let the night unfold.</p>
              </div>
              <Link to="/game/create" className="tl-action-link tl-action-link-primary">Create a room <ArrowUpRight size={18} /></Link>
            </section>

            <section className="tl-action-card tl-action-card-join">
              <div className="tl-card-topline"><span>02 / JOIN YOUR PEOPLE</span><span className="tl-card-icon"><ArrowUpRight size={18} /></span></div>
              <div className="tl-action-content">
                <h2>Got a room code?</h2>
                <p>Six little characters. One shared experience.</p>
              </div>
              <Link to="/join" className="tl-action-link tl-action-link-secondary">Enter room code <ArrowUpRight size={18} /></Link>
            </section>
          </div>
        </section>

        <section className="tl-utility-row" aria-label="Messages">
          <div className="tl-utility-icon"><MessageCircle size={21} /></div>
          <div className="tl-utility-copy"><h2>Keep the conversation going.</h2><p>Catch up privately with your friends.</p></div>
          {unread > 0 && <span className="tl-unread">{unread} new</span>}
          <Link to="/messages" className="tl-utility-link">Messages <ArrowUpRight size={17} /></Link>
        </section>

        {rooms.length > 0 && (
          <section className="tl-open-rooms">
            <div className="tl-section-heading"><div><span className="tl-eyebrow">PICK UP WHERE YOU LEFT OFF</span><h2>Your open rooms</h2></div><span className="tl-room-count">{rooms.length} ACTIVE</span></div>
            <div className="tl-room-list">
              {rooms.map((r) => (
                <div key={r.id} className="tl-room-item">
                  <div className="tl-room-symbol"><Users size={18} /></div>
                  <div className="tl-room-info"><strong className="truncate">{r.name}</strong><span>{r.code} <i /> {r.players} players</span></div>
                  <Link to={`/room/${r.id}`} onClick={() => rememberRoom(r.id, r.code)} className="tl-room-rejoin">Rejoin <ArrowUpRight size={16} /></Link>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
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
      <Options label="Comfort level" value={s.comfort} onChange={(comfort) => patch({ comfort })} options={ [['chill', 'Chill', 'Light and easy'], ['party', 'Party', 'Loud and playful'], ['deep', 'Deep', 'Honest, slower']] } />
      <Options label="Length" value={s.roundLimit} onChange={(roundLimit) => patch({ roundLimit })} options={ [[5, '5 rounds'], [10, '10 rounds'], [20, '20 rounds'], [null, 'Endless']] } />
      <Options label="Privacy" value={s.privacy} onChange={(privacy) => patch({ privacy })} options={ [['code', 'Invite code', 'Code, link or QR'], ['approval', 'Host approval', 'You let each person in']] } />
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
