import { Backdrop } from './components/Art';
import { InviteToast } from './components/Invites';
import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useAuth } from './lib/auth';
import Admin from './screens/Admin';
import { CreateRoom, Home, JoinRoom } from './screens/Home';
import Login, { ChangePassword } from './screens/Login';
import RoomScreen from './screens/Room';
import Download from './screens/Download';
import Messages from './screens/Messages';
import Settings from './screens/Settings';

function Guard({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { me } = useAuth();
  const { pathname } = useLocation();
  if (me === undefined) return <p role="status" className="p-8 text-center text-txt2">Loading…</p>;
  // Remember where they were going, so invite links survive signing in.
  if (!me) return <Navigate to="/login" replace state={{ from: pathname }} />;
  if (me.mustChangePassword) return <ChangePassword />;
  if (admin && me.role !== 'admin') return <Navigate to="/game" replace state={{ denied: true }} />;
  return children;
}

function Banners() {
  const { pathname } = useLocation();
  const [online, setOnline] = useState(navigator.onLine);
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    // Look for a new version every few minutes and whenever the app comes back to the front.
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      const check = () => { if (navigator.onLine) void registration.update().catch(() => {}); };
      window.setInterval(check, 5 * 60_000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    },
  });
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  return (
    <>
      {!online && <p role="status" className="safe-t bg-warn px-4 py-2 text-center font-semibold text-bg">You’re offline. The game needs internet.</p>}
      {needRefresh && !pathname.startsWith('/room/') && (
        <div className="flex items-center justify-center gap-3 bg-s2 px-4 py-2">An update is ready.<button className="btn-secondary" onClick={() => void updateServiceWorker(true)}>Update</button></div>
      )}
    </>
  );
}

/** Panels, seats and cards lean towards the finger or pointer, so the screen feels like it has depth. */
function useTilt3d() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let current: HTMLElement | null = null;
    const clear = () => { if (current) { current.style.setProperty('--rx', '0deg'); current.style.setProperty('--ry', '0deg'); current.classList.remove('tilting'); current = null; } };
    const move = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('.card, .seat, .pick-card, .tl-action-card, .tl-utility-row, .tl-room-item, .tl-brand-mark');
      if (el !== current) clear();
      if (!el || el.matches(':disabled')) return;
      current = el; el.classList.add('tilt3d', 'tilting');
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      el.style.setProperty('--ry', `${(x * 9).toFixed(1)}deg`); el.style.setProperty('--rx', `${(-y * 9).toFixed(1)}deg`); el.style.setProperty('--mx', `${(x * 100 + 50).toFixed(1)}%`); el.style.setProperty('--my', `${(y * 100 + 50).toFixed(1)}%`);
    };
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', move, { passive: true });
    window.addEventListener('pointerup', clear); window.addEventListener('pointercancel', clear); document.addEventListener('pointerleave', clear);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerdown', move); window.removeEventListener('pointerup', clear); window.removeEventListener('pointercancel', clear); document.removeEventListener('pointerleave', clear); };
  }, []);
}

export default function App() {
  useTilt3d();
  return (
    <>
      <Banners />
      <Backdrop />
      <InviteToast />
      <p className="credits" aria-label="Credits">Made by Lucksan · Co-authored by Claude · Planned by ChatGPT · Designed by Vaish__</p>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/download" element={<Download />} />
        <Route path="/game" element={<Guard><Home /></Guard>} />
        <Route path="/game/create" element={<Guard><CreateRoom /></Guard>} />
        <Route path="/join/:code?" element={<Guard><JoinRoom /></Guard>} />
        <Route path="/room/:id" element={<Guard><RoomScreen /></Guard>} />
        <Route path="/messages/:userId?" element={<Guard><Messages /></Guard>} />
        <Route path="/settings" element={<Guard><Settings /></Guard>} />
        <Route path="/admin" element={<Guard admin><Admin /></Guard>} />
        <Route path="*" element={<Navigate to="/game" replace />} />
      </Routes>
    </>
  );
}
