import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useAuth } from './lib/auth';
import Admin from './screens/Admin';
import { CreateRoom, Home, JoinRoom } from './screens/Home';
import Login, { ChangePassword } from './screens/Login';
import RoomScreen from './screens/Room';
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

export default function App() {
  return (
    <>
      <Banners />
      <p className="credits" aria-label="Credits">Made by Lucksan · Co-authored by Claude · Planned by ChatGPT · Designed by Vaish__</p>
      <Routes>
        <Route path="/login" element={<Login />} />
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
