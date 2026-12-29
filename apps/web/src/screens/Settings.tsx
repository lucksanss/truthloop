import { useState, type FormEvent } from 'react';
import { AVATAR_COLORS, type Me } from '@truthloop/shared';
import { Alert, Avatar, Back } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { prefs, savePrefs } from '../lib/useVoice';

const NAMES = ['Amber', 'Mint', 'Sky', 'Rose', 'Lime', 'Stone'];
export default function Settings() {
  const { me, setMe, logout } = useAuth();
  const [name, setName] = useState(me!.displayName);
  const [color, setColor] = useState(me!.color);
  const [audio, setAudio] = useState(prefs);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const change = (patch: Partial<typeof audio>) => { const next = { ...audio, ...patch }; setAudio(next); savePrefs(next); };
  async function save(e: FormEvent) {
    e.preventDefault();
    try { setMe((await api<{ user: Me }>('/profile', 'PUT', { displayName: name, color })).user); setStatus({ ok: true, text: 'Saved' }); }
    catch (err) { setStatus({ ok: false, text: (err as Error).message }); }
  }
  const check = 'flex min-h-11 items-center gap-3';
  return (
    <main className="page lg:grid lg:max-w-4xl lg:grid-cols-2 lg:items-start">
      <div className="flex flex-col gap-2 lg:col-span-2"><Back /><h1 className="text-3xl lg:text-4xl">Settings</h1></div>
      <form onSubmit={save} className="card flex flex-col gap-4 lg:row-span-3">
        <h2 className="text-lg">Profile</h2>
        <div className="flex items-center gap-4"><Avatar name={name} color={color} size={64} />
          <label className="min-w-0 flex-1 font-semibold">Display name<input className="field mt-1.5 font-normal" value={name} onChange={(e) => setName(e.target.value)} required maxLength={20} /></label>
        </div>
        <div role="group" aria-label="Avatar color" className="flex flex-wrap gap-2">
          {AVATAR_COLORS.map((c, i) => (
            <button type="button" key={c} aria-label={NAMES[i]} aria-pressed={c === color} onClick={() => setColor(c)} className={`size-12 rounded-full border-[3px] font-bold text-bg ${c === color ? 'border-txt' : 'border-ink'}`} style={{ background: c }}>{c === color ? '✓' : ''}</button>
          ))}
        </div>
        {status && <Alert tone={status.ok ? 'ok' : 'danger'}>{status.text}</Alert>}
        <button className="btn-primary">Save changes</button>
      </form>
      <section className="card flex flex-col gap-1">
        <h2 className="mb-2 text-lg">Audio</h2>
        <label className={check}><input type="checkbox" className="size-5 accent-accent" checked={audio.startMuted} onChange={(e) => change({ startMuted: e.target.checked })} />Join voice muted</label>
        <label className={check}><input type="checkbox" className="size-5 accent-accent" checked={audio.noiseSuppression} onChange={(e) => change({ noiseSuppression: e.target.checked })} />Noise suppression</label>
        <p className="text-[13px] text-txt3">Microphone, speaker and volume are chosen in the room after joining voice.</p>
      </section>
      <section className="card">
        <h2 className="mb-3 text-lg">Account</h2>
        <dl className="grid grid-cols-2 gap-2"><dt className="text-txt3">Username</dt><dd>{me!.username}</dd><dt className="text-txt3">Role</dt><dd className="capitalize">{me!.role}</dd><dt className="text-txt3">Created</dt><dd>{new Date(me!.createdAt).toLocaleDateString()}</dd></dl>
        <p className="mt-3 text-[13px] text-txt3">Password marandhuttingala? Host-kitta reset kelunga.</p>
      </section>
      <button className="btn-secondary min-h-12" onClick={() => void logout()}>Logout</button>
    </main>
  );
}
