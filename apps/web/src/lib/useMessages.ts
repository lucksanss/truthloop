import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Ack, DmMessage, Person } from '@truthloop/shared';
import { api } from './api';
import { useAuth } from './auth';
import { SOCKET_URL } from './useRoom';

export interface Convo extends Person { text: string; createdAt: string; mine: boolean; unread: number }
export interface Bubble extends DmMessage { status?: 'sending' | 'failed' }

/** Direct messages: inbox, the open thread, typing and "Seen". `active` is the person whose thread is open. */
export function useMessages(active: string | undefined) {
  const { me } = useAuth();
  const socket = useRef<Socket | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const [convos, setConvos] = useState<Convo[]>([]);
  const [unread, setUnread] = useState(0);
  const [person, setPerson] = useState<Person | null>(null);
  const [thread, setThread] = useState<Bubble[]>([]);
  const [typing, setTyping] = useState(false);
  const [active_, setActiveNow] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const typingTimer = useRef<number | undefined>(undefined);
  const lastPing = useRef(0);

  const loadInbox = useCallback(async () => {
    try { const r = await api<{ conversations: Convo[]; unread: number }>('/dm'); setConvos(r.conversations); setUnread(r.unread); } catch { /* shown by the thread, if any */ }
  }, []);
  const markRead = useCallback(() => {
    const id = activeRef.current;
    if (id && document.visibilityState === 'visible') void socket.current?.timeout(5000).emitWithAck('dm:read', { with: id }).then(() => loadInbox(), () => {});
  }, [loadInbox]);
  const loadThread = useCallback(async () => {
    const id = activeRef.current;
    if (!id) return;
    try {
      const r = await api<{ person: Person; messages: DmMessage[] }>(`/dm/${id}`);
      if (activeRef.current !== id) return;
      setPerson(r.person); setError('');
      // Keep messages still being sent; the server's copy replaces everything else.
      setThread((old) => [...r.messages, ...old.filter((m) => m.status && !r.messages.some((x) => x.clientId === m.clientId))]);
      markRead();
    } catch (e) { setError((e as Error).message); }
  }, [markRead]);

  useEffect(() => {
    const s = io(SOCKET_URL, {
      transports: ['websocket', 'polling'], tryAllTransports: true,
      auth: (cb) => { api<{ ticket: string }>('/socket-ticket', 'POST', {}).then((r) => cb(r), () => cb({})); },
    });
    socket.current = s;
    s.on('connect', () => { void loadInbox(); void loadThread(); api<{ active: string[] }>('/active').then((r) => setActiveNow(new Set(r.active)), () => {}); });
    s.on('presence', (e: { id: string; online: boolean }) => setActiveNow((old) => { const n = new Set(old); if (e.online) n.add(e.id); else n.delete(e.id); return n; }));
    s.on('dm:message', (m: DmMessage) => {
      const other = m.from === me!.id ? m.to : m.from;
      if (other === activeRef.current) {
        setThread((old) => [...old.filter((x) => x.clientId !== m.clientId), m]);
        if (m.from !== me!.id) markRead();
      }
      void loadInbox();
    });
    s.on('dm:seen', (e: { by: string; from: string; at: string }) => {
      if (e.from === me!.id) setThread((old) => old.map((m) => (m.from === me!.id && m.to === e.by && !m.readAt ? { ...m, readAt: e.at } : m)));
      void loadInbox();
    });
    s.on('dm:typing', (e: { from: string }) => {
      if (e.from !== activeRef.current) return;
      setTyping(true); window.clearTimeout(typingTimer.current);
      typingTimer.current = window.setTimeout(() => setTyping(false), 3000);
    });
    const poll = window.setInterval(() => void loadInbox(), 20000);
    const visible = () => { if (document.visibilityState === 'visible') { void loadInbox(); markRead(); } };
    document.addEventListener('visibilitychange', visible);
    return () => { window.clearInterval(poll); window.clearTimeout(typingTimer.current); document.removeEventListener('visibilitychange', visible); s.disconnect(); };
  }, [me, loadInbox, loadThread, markRead]);

  useEffect(() => { setThread([]); setPerson(null); setTyping(false); setError(''); void loadThread(); }, [active, loadThread]);

  const deliver = useCallback(async (to: string, clientId: string, text: string) => {
    const res = await socket.current?.timeout(8000).emitWithAck('dm:send', { to, clientId, text }).catch(() => null) as Ack<{ message: DmMessage }> | null | undefined;
    if (res && res.ok) setThread((old) => old.map((m) => (m.clientId === clientId ? res.message : m)));
    else {
      setThread((old) => old.map((m) => (m.clientId === clientId ? { ...m, status: 'failed' } : m)));
      setError(res && !res.ok ? res.message : 'Message anuppa mudiyala. Retry pannunga.');
    }
  }, []);
  const send = useCallback((text: string) => {
    const to = activeRef.current;
    if (!to || !text.trim()) return;
    const clientId = crypto.randomUUID();
    setError('');
    setThread((old) => [...old, { id: `tmp-${clientId}`, clientId, from: me!.id, to, text: text.trim(), createdAt: new Date().toISOString(), readAt: null, status: 'sending' }]);
    void deliver(to, clientId, text.trim());
  }, [me, deliver]);
  const retry = useCallback((m: Bubble) => { setError(''); setThread((old) => old.map((x) => (x.clientId === m.clientId ? { ...x, status: 'sending' } : x))); void deliver(m.to, m.clientId, m.text); }, [deliver]);
  const ping = useCallback(() => {
    const id = activeRef.current;
    if (!id || Date.now() - lastPing.current < 2000) return;
    lastPing.current = Date.now();
    void socket.current?.timeout(3000).emitWithAck('dm:typing', { with: id }).catch(() => {});
  }, []);

  return { activeNow: active_, convos, unread, person, thread, typing, error, send, retry, ping, refresh: loadInbox };
}
