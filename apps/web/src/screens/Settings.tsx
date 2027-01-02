import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { isNativeApp } from '../lib/native';
import { AVATAR_COLORS, type Me } from '@truthloop/shared';
import { Alert, Avatar, Back, photoChanged } from '../components/ui';
import Look from '../components/Look';
import MyStats from '../components/MyStats';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { prefs, savePrefs } from '../lib/useVoice';

const NAMES = ['Amber', 'Mint', 'Sky', 'Rose', 'Lime', 'Stone'];
export default function Settings() {
  const { me, setMe, logout } = useAuth();
  const [name, setName] = useState(me!.displayName);
  const [color, setColor] = useState(me!.color);
  const [title, setTitle] = useState('');
  useEffect(() => { api<{ titles: Record<string, string> }>('/titles').then((r) => setTitle(r.titles[me!.id] ?? ''), () => {}); }, [me]);
  const [audio, setAudio] = useState(prefs);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const change = (patch: Partial<typeof audio>) => { const next = { ...audio, ...patch }; setAudio(next); savePrefs(next); };
  async function save(e: FormEvent) {
    e.preventDefault();
    try { await api('/profile/title', 'PUT', { title }); setMe((await api<{ user: Me }>('/profile', 'PUT', { displayName: name, color })).user); setStatus({ ok: true, text: 'Saved' }); }
    catch (err) { setStatus({ ok: false, text: (err as Error).message }); }
  }
  const [pic, setPic] = useState(0);
  const [busy, setBusy] = useState(false);
  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true); setStatus(null);
    try {
      const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Intha picture-a open panna mudiyala. JPG illa PNG try pannunga.'); });
      // Crop to a centred square and shrink, so the upload stays tiny.
      const side = Math.min(bitmap.width, bitmap.height), size = 256;
      const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
      canvas.getContext('2d')!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82));
      if (!blob) throw new Error('Picture-a ready panna mudiyala.');
      const res = await fetch('/api/profile/photo', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'image/jpeg' }, body: blob });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { message?: string }).message ?? 'Upload aagala. Try again.');
      photoChanged(me!.id); setPic((n) => n + 1); setStatus({ ok: true, text: 'Photo save aachu' });
    } catch (err) { setStatus({ ok: false, text: (err as Error).message }); }
    finally { setBusy(false); }
  }
  async function removePhoto() {
    try { await api('/profile/photo', 'DELETE'); photoChanged(me!.id); setPic((n) => n + 1); setStatus({ ok: true, text: 'Photo remove aachu' }); }
    catch (err) { setStatus({ ok: false, text: (err as Error).message }); }
  }
  const check = 'flex min-h-11 items-center gap-3';
  return (
    <main className="page lg:grid lg:max-w-4xl lg:grid-cols-2 lg:items-start">
      <div className="flex flex-col gap-2 lg:col-span-2"><Back /><h1 className="text-3xl lg:text-4xl">Settings</h1></div>
      <form onSubmit={save} className="card flex flex-col gap-4 lg:row-span-3">
        <h2 className="text-lg">Profile</h2>
        <div className="flex items-center gap-4"><Avatar key={pic} id={me!.id} name={name} color={color} size={72} />
          <label className="min-w-0 flex-1 font-semibold">Display name<input className="field mt-1.5 font-normal" value={name} onChange={(e) => setName(e.target.value)} required maxLength={20} /></label>
        </div>
        <label className="font-semibold">Funny title (optional)<input className="field mt-1.5 font-normal" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={24} placeholder="e.g. Banana Boss" /><span className="mt-1 block text-[13px] font-normal text-txt3">Game-la un per pakkathula kaattum. Neenga thaan choose pannanum.</span></label>
        <div className="flex flex-wrap gap-2">
          <label className={`btn-secondary cursor-pointer ${busy ? 'opacity-60' : ''}`}>{busy ? 'Uploading…' : 'Change photo'}<input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} /></label>
          <button type="button" className="btn-ghost" onClick={() => void removePhoto()}>Remove photo</button>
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
      <MyStats />
      <Look />
      {!isNativeApp && <section className="card flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><h2 className="text-xl">Apps</h2><p className="text-txt2">Windows, Android and iPhone downloads.</p></div><Link to="/download" className="btn-secondary">Get the app</Link></section>}
      <section className="card">
        <h2 className="mb-3 text-lg">Account</h2>
        <dl className="grid grid-cols-2 gap-2"><dt className="text-txt3">Username</dt><dd>{me!.username}</dd><dt className="text-txt3">Role</dt><dd className="capitalize">{me!.role}</dd><dt className="text-txt3">Created</dt><dd>{new Date(me!.createdAt).toLocaleDateString()}</dd></dl>
        <p className="mt-3 text-[13px] text-txt3">Password marandhuttingala? Host-kitta reset kelunga.</p>
      </section>
      <button className="btn-secondary min-h-12" onClick={() => void logout()}>Logout</button>
    </main>
  );
}
