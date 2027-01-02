import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { useNavigate } from 'react-router-dom';
import type { Invite, Person } from '@truthloop/shared';
import { Avatar } from './ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { rememberRoom, SOCKET_URL } from '../lib/useRoom';

/** Listens everywhere in the app for invitations, and shows a one-tap Join. */
export function InviteToast() {
  const { me } = useAuth();
  const go = useNavigate();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [error, setError] = useState('');
  const signedIn = me && !me.mustChangePassword ? me.id : null;
  useEffect(() => {
    if (!signedIn) return;
    const s = io(SOCKET_URL, {
      transports: ['websocket', 'polling'], tryAllTransports: true,
      auth: (cb) => { api<{ ticket: string }>('/socket-ticket', 'POST', {}).then((r) => cb(r), () => cb({})); },
    });
    s.on('invite', (i: Invite) => { setInvite(i); setError(''); });
    return () => { s.disconnect(); setInvite(null); };
  }, [signedIn]);
  useEffect(() => {
    if (!invite) return;
    const t = window.setTimeout(() => setInvite(null), 30_000);
    return () => window.clearTimeout(t);
  }, [invite]);
  if (!invite) return null;
  async function join(i: Invite) {
    try {
      const r = await api<{ id: string }>('/rooms/join', 'POST', { code: i.code });
      rememberRoom(r.id, i.code); setInvite(null); go(`/room/${r.id}`);
    } catch (e) { setError((e as Error).message); }
  }
  return (
    <div role="alert" aria-label="Invitation" className="card safe-t fixed inset-x-3 top-3 z-50 mx-auto flex max-w-md flex-col gap-3 !bg-s2">
      <p><strong>{invite.fromName}</strong> invited you to <strong>{invite.roomName}</strong></p>
      {error && <p className="text-danger">{error}</p>}
      <div className="flex gap-2">
        <button className="btn-secondary flex-1" onClick={() => setInvite(null)}>Not now</button>
        <button className="btn-primary flex-1" onClick={() => void join(invite)}>Join</button>
      </div>
    </div>
  );
}

/** Lobby list of people who are in the app right now and not yet in this room. */
export function InviteFriends({ here, invite }: { here: string[]; invite(to: string): Promise<boolean> }) {
  const [people, setPeople] = useState<Person[]>([]);
  const [sent, setSent] = useState<string[]>([]);
  useEffect(() => {
    const load = () => void Promise.all([api<{ people: Person[] }>('/people'), api<{ active: string[] }>('/active')])
      .then(([p, a]) => setPeople(p.people.filter((x) => a.active.includes(x.id))), () => {});
    load(); const t = window.setInterval(load, 8000); return () => window.clearInterval(t);
  }, []);
  const shown = people.filter((p) => !here.includes(p.id));
  async function tap(id: string) {
    if (!(await invite(id))) return;
    setSent((s) => [...s, id]);
    window.setTimeout(() => setSent((s) => s.filter((x) => x !== id)), 10_000);
  }
  return (
    <section aria-label="Invite friends" className="card flex flex-col gap-3 !p-4">
      <h2 className="text-lg">Invite friends</h2>
      {shown.length === 0 && <p className="text-[14px] text-txt3">Ippo yaarum active illa. Code illa link share pannunga.</p>}
      <ul aria-label="Active friends" className="flex flex-col gap-2">
        {shown.map((p) => (
          <li key={p.id} className="flex items-center gap-3">
            <Avatar id={p.id} name={p.name} color={p.color} size={40} />
            <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
            <button className="btn-secondary" aria-label={`Invite ${p.name}`} disabled={sent.includes(p.id)} onClick={() => void tap(p.id)}>{sent.includes(p.id) ? 'Sent ✓' : 'Invite'}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
