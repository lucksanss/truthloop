import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { AdminUser, Role } from '@truthloop/shared';
import { Alert, Dialog } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { PasswordField } from './Login';

type Modal = { type: 'create' } | { type: 'edit' | 'reset' | 'disable' | 'delete'; user: AdminUser } | { type: 'password'; password: string; username: string };
interface Report { id: string; reporter: string; reported: string; reason: string; createdAt: string }

export default function Admin() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [modal, setModal] = useState<Modal | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const load = useCallback(async () => {
    try {
      setUsers((await api<{ users: AdminUser[] }>('/admin/users')).users);
      setReports((await api<{ reports: Report[] }>('/admin/reports')).reports);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const shown = users.filter((u) => `${u.displayName} ${u.username}`.toLowerCase().includes(query.toLowerCase()) && (!role || u.role === role) && (!status || u.status === status));
  const done = async (message: string) => { setModal(null); setToast(message); await load(); };

  const actions = (u: AdminUser) => (
    <div className="flex flex-wrap gap-1">
      {(['edit', 'reset', 'disable', 'delete'] as const).map((type) => (
        <button key={type} className="btn-secondary px-3 text-[13px]" aria-label={`${type} ${u.username}`} onClick={() => setModal({ type, user: u })}>
          {type === 'disable' && u.status === 'disabled' ? 'Enable' : type === 'reset' ? 'Reset password' : type[0]!.toUpperCase() + type.slice(1)}
        </button>
      ))}
    </div>
  );
  const badge = (u: AdminUser) => <span className={u.status === 'active' ? 'text-accent-text' : 'text-warn'}>{u.status === 'active' ? '● Active' : '○ Disabled'}</span>;

  return (
    <>
      <header className="bar safe-t flex min-h-16 items-center gap-3 border-b-[3px] px-4">
        <span className="font-display text-lg font-bold">TRUTHLOOP</span><span className="rounded-full border border-warn px-2.5 text-xs font-bold text-warn">Admin</span>
        <Link to="/game" className="btn-ghost ml-auto">Back to game</Link>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6">
        <div className="flex flex-wrap items-center gap-3"><h1 className="flex-1 text-3xl">Accounts</h1><button className="btn-primary" onClick={() => setModal({ type: 'create' })}>+ Create user</button></div>
        {toast && <Alert tone="ok">{toast}</Alert>}{error && <Alert>{error}</Alert>}
        <section aria-label="Overview" className="grid grid-cols-3 gap-2 sm:gap-4">
          {[['Total users', users.length], ['Active', users.filter((u) => u.status === 'active').length], ['Disabled', users.filter((u) => u.status === 'disabled').length]].map(([l, n]) => (
            <div key={l} className="rounded-2xl bg-s1 p-4"><div className="text-[13px] text-txt3">{l}</div><div className="font-display text-3xl font-bold">{n}</div></div>
          ))}
        </section>
        <div role="search" className="flex flex-wrap gap-2">
          <input type="search" className="field min-w-0 flex-1 basis-56" aria-label="Search by name or username" placeholder="Search name or username" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select className="field !w-auto" aria-label="Filter by role" value={role} onChange={(e) => setRole(e.target.value)}><option value="">All roles</option><option value="admin">Admin</option><option value="player">Player</option></select>
          <select className="field !w-auto" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="disabled">Disabled</option></select>
        </div>
        {shown.length === 0 && <p className="rounded-2xl border border-dashed border-line2 p-6 text-center text-txt2">No users match.</p>}
        <table className="hidden w-full overflow-clip rounded-2xl bg-s1 text-left lg:table">
          <thead className="text-[13px] text-txt3"><tr>{['User', 'Role', 'Status', 'Created', 'Actions'].map((h) => <th key={h} scope="col" className="p-3">{h}</th>)}</tr></thead>
          <tbody>{shown.map((u) => (
            <tr key={u.id} className="border-t border-s3"><th scope="row" className="p-3">{u.displayName}<div className="text-[13px] font-normal text-txt3">{u.username}</div></th>
              <td className="p-3 capitalize">{u.role}</td><td className="p-3">{badge(u)}</td><td className="p-3">{new Date(u.createdAt).toLocaleDateString()}</td><td className="p-3">{actions(u)}</td></tr>
          ))}</tbody>
        </table>
        <ul className="flex flex-col gap-2 lg:hidden">{shown.map((u) => (
          <li key={u.id} className="flex flex-col gap-2 rounded-2xl bg-s1 p-3"><div><strong>{u.displayName}</strong> <span className="text-[13px] text-txt3">{u.username} · {u.role}</span><div className="text-[13px]">{badge(u)}</div></div>{actions(u)}</li>
        ))}</ul>
        {reports.length > 0 && <section><h2 className="mb-2 text-lg">Reports</h2>{reports.map((r) => <p key={r.id} className="border-t border-s3 py-2 break-words"><strong>{r.reporter}</strong> reported <strong>{r.reported}</strong>: {r.reason}</p>)}</section>}
      </main>
      {modal && <AdminDialog modal={modal} onClose={() => setModal(null)} onDone={done} show={setModal} reload={load} />}
    </>
  );
}

function AdminDialog({ modal, onClose, onDone, show, reload }: { modal: Modal; onClose(): void; onDone(m: string): void; show(m: Modal): void; reload(): Promise<void> }) {
  const { me } = useAuth();
  const target = 'user' in modal ? modal.user : null;
  const [form, setForm] = useState({ username: target?.username ?? '', displayName: target?.displayName ?? '', role: (target?.role ?? 'player') as Role, adminPassword: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const granting = form.role === 'admin' && target?.role !== 'admin';
  const run = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const body = { username: form.username, displayName: form.displayName, role: form.role, ...(granting ? { adminPassword: form.adminPassword } : {}) };
      if (modal.type === 'create') {
        const r = await api<{ password: string; user: AdminUser }>('/admin/users', 'POST', body);
        await reload(); show({ type: 'password', password: r.password, username: r.user.username });
      } else if (modal.type === 'edit') { await api(`/admin/users/${target!.id}`, 'PATCH', body); onDone('User details update aayiduchu.'); }
      else if (modal.type === 'reset') { const r = await api<{ password: string }>(`/admin/users/${target!.id}/reset-password`, 'POST', {}); show({ type: 'password', password: r.password, username: target!.username }); }
      else if (modal.type === 'disable') { await api(`/admin/users/${target!.id}`, 'PATCH', { status: target!.status === 'active' ? 'disabled' : 'active' }); onDone('Status updated'); }
      else if (modal.type === 'delete') { await api(`/admin/users/${target!.id}`, 'DELETE', { confirmUsername: form.confirm }); onDone('Account deleted'); }
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  if (modal.type === 'password') return (
    <Dialog title="Temporary password" onClose={onClose}>
      <p className="text-txt2">Shown once. Send it to <strong>{modal.username}</strong> privately. They must change it at first login.</p>
      <output data-testid="temp-password" className="rounded-xl bg-bg p-3 font-mono break-all select-all">{modal.password}</output>
      <button className="btn-secondary" onClick={() => void navigator.clipboard?.writeText(modal.password)}>Copy password</button>
      <button className="btn-primary" onClick={onClose}>Done</button>
    </Dialog>
  );
  const enabling = modal.type === 'disable' && target!.status === 'disabled';
  const title = { create: 'Create User', edit: `Edit ${target?.username}`, reset: 'Reset password?', disable: enabling ? 'Enable account?' : 'Disable account?', delete: 'Delete account?' }[modal.type];
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={run} className="flex flex-col gap-3">
        {(modal.type === 'create' || modal.type === 'edit') && <>
          <label className="font-semibold">Display name<input className="field font-normal" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} required maxLength={20} /></label>
          <label className="font-semibold">Username<input className="field font-normal" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required pattern="[a-z0-9_]{3,20}" title="3–20 lowercase letters, numbers or _" /></label>
          <label className="font-semibold">Role<select className="field font-normal" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}><option value="player">Player</option><option value="admin">Admin</option></select></label>
          {granting && <><p className="text-warn">Admins can create, disable and delete accounts.</p><PasswordField label="Your password" value={form.adminPassword} onChange={(adminPassword) => setForm({ ...form, adminPassword })} autoComplete="current-password" /></>}
        </>}
        {modal.type === 'reset' && <p className="text-txt2">{target!.username} is signed out everywhere and gets a new temporary password.</p>}
        {modal.type === 'disable' && <p className="text-txt2">{enabling ? 'They will be able to sign in again.' : 'They are signed out and removed from any room.'}</p>}
        {modal.type === 'delete' && <><p className="text-txt2">This permanently removes the account.</p><label className="font-semibold">Type {target!.username} to confirm<input className="field font-normal" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} autoCapitalize="none" /></label></>}
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose} autoFocus={modal.type === 'delete'}>Cancel</button>
          <button className={modal.type === 'delete' ? 'btn-danger' : 'btn-primary'} disabled={busy || (modal.type === 'delete' && (form.confirm !== target!.username || target!.id === me!.id))}>
            {{ create: 'Create account', edit: 'Save changes', reset: 'Generate password', disable: enabling ? 'Enable account' : 'Disable account', delete: 'Delete account' }[modal.type]}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
