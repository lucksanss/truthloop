import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Me } from '@truthloop/shared';
import { api, setSessionLost } from './api';

interface Auth { me: Me | null | undefined; notice: string; setMe(me: Me | null): void; lost(code: string): void; logout(): Promise<void> }
const Context = createContext<Auth>(null!);
export const useAuth = () => useContext(Context);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMeState] = useState<Me | null | undefined>(undefined);
  const [notice, setNotice] = useState('');
  const setMe = useCallback((next: Me | null) => { setMeState(next); if (next) setNotice(''); }, []);
  const lost = useCallback((code: string) => { setNotice(code); setMeState(null); }, []);
  useEffect(() => {
    api<{ user: Me }>('/auth/me').then((r) => setMe(r.user), (e) => {
      if (e.code === 'session_expired' || e.code === 'account_disabled') setNotice(e.code);
      setMeState(null);
    });
    setSessionLost(lost);
  }, [setMe, lost]);
  const logout = async () => { await api('/auth/logout', 'POST', {}).catch(() => {}); setNotice(''); setMeState(null); };
  return <Context.Provider value={{ me, notice, setMe, lost, logout }}>{children}</Context.Provider>;
}
