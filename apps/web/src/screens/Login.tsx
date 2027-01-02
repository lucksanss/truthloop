import { useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { isNativeApp } from '../lib/native';
import { Link, Navigate, useLocation } from 'react-router-dom';
import type { Me } from '@truthloop/shared';
import { Alert, Logo } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

export function PasswordField({ label, value, onChange, autoComplete, invalid }: { label: string; value: string; onChange(v: string): void; autoComplete: string; invalid?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="flex flex-col gap-1.5 font-semibold">
      <label htmlFor={label}>{label}</label>
      <div className="relative">
        <input id={label} className="field pr-12 font-normal" type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} aria-invalid={invalid} required maxLength={72} />
        <button type="button" className="absolute inset-y-0 right-0 grid w-12 place-items-center text-ink" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}>
          {show ? <EyeOff size={20} /> : <Eye size={20} />}
        </button>
      </div>
    </div>
  );
}

const NOTICES: Record<string, [string, 'warn' | 'info']> = {
  session_expired: ['Session expire aayiduchu. Marubadiyum login pannunga.', 'info'],
  account_disabled: ['Ungal account ippo disabled-la irukku. Admin-ah contact pannunga.', 'warn'],
};

export default function Login() {
  const { me, notice, setMe } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/game';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  if (me) return <Navigate to={from} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try { setMe((await api<{ user: Me }>('/auth/login', 'POST', { username, password })).user); }
    catch (err) { setError(err as ApiError); setBusy(false); }
  }
  return (
    <main className="ribbons mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-4 py-6 lg:grid lg:max-w-5xl lg:grid-cols-[1.2fr_1fr] lg:content-center lg:items-center lg:gap-x-16 lg:gap-y-3">
      <div className="flex flex-col items-center gap-2 text-center lg:row-span-2">
        <Logo className="pop h-24 w-40 lg:h-40 lg:w-64" />
        <h1 className="wordmark mt-2 text-[length:min(11vw,3.25rem)] lg:text-7xl">TRUTHLOOP</h1>
        <p className="mt-3 text-lg text-txt2 lg:mt-6 lg:text-2xl">Vanakkam! TRUTHLOOP-ku welcome.</p>
      </div>
      <form onSubmit={submit} className="card flex flex-col gap-4">
        {error ? <Alert tone={error.code === 'account_disabled' ? 'warn' : 'danger'}>{error.message}</Alert>
          : NOTICES[notice] && <Alert tone={NOTICES[notice][1]}>{NOTICES[notice][0]}</Alert>}
        <label className="flex flex-col gap-1.5 font-semibold">Username
          <input className="field font-normal" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required maxLength={20} aria-invalid={error?.code === 'invalid_credentials'} />
        </label>
        <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="current-password" invalid={error?.code === 'invalid_credentials'} />
        <button className="btn-primary" disabled={busy}>{busy ? 'Login aagudhu...' : 'Login'}</button>
      </form>
      <p className="text-center text-[13px] text-txt3">Sign-up illa. Unga host account create pannuvaaru.</p>
      {!isNativeApp && <Link to="/download" className="btn-secondary mx-auto">Get the app (Windows, Android, iPhone)</Link>}
    </main>
  );
}

export function ChangePassword() {
  const { setMe, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    try { setMe((await api<{ user: Me }>('/auth/password', 'POST', { currentPassword: current, newPassword: next })).user); }
    catch (err) { setError((err as Error).message); }
  }
  return (
    <main className="page">
      <h1 className="text-3xl">First login! Unga password-ah change pannunga.</h1>
      <p className="text-txt2">Game-ku munnaadi temporary password-ah maathunga.</p>
      <form onSubmit={submit} className="card flex flex-col gap-4">
        {error && <Alert>{error}</Alert>}
        <PasswordField label="Temporary password" value={current} onChange={setCurrent} autoComplete="current-password" />
        <PasswordField label="New password" value={next} onChange={setNext} autoComplete="new-password" />
        <p className="text-[13px] text-txt3">At least 10 characters.</p>
        <button className="btn-primary">Save password</button>
        <button type="button" className="btn-ghost" onClick={() => void logout()}>Logout</button>
      </form>
    </main>
  );
}
