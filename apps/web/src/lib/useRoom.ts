import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Ack, Action, ChatMessage, RoomView } from '@truthloop/shared';
import { api } from './api';
import { isNativeApp } from './native';
import { useAuth } from './auth';

export const SOCKET_URL: string = import.meta.env.VITE_SOCKET_URL || (location.hostname === 'localhost' ? 'http://localhost:3001' : location.origin);
export const rememberRoom = (id: string, code: string) => { try { localStorage.setItem(`tl-room-${id}`, code); } catch { /* storage blocked */ } };
const recall = (id: string) => { try { return localStorage.getItem(`tl-room-${id}`); } catch { return null; } };

/** Only native app shells/PWAs get app labels; ordinary browsers are labelled Web. */
function clientPlatform(): 'mobile' | 'desktop' | 'web' {
  if (!isNativeApp) return 'web';
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'mobile' : 'desktop';
}

export type Link = 'connecting' | 'online' | 'reconnecting' | 'waiting' | 'replaced' | 'removed';
export interface Outgoing extends ChatMessage { status?: 'sending' | 'failed' }

export function useRoom(roomId: string) {
  const { me, lost } = useAuth();
  const socket = useRef<Socket | null>(null);
  const [link, setLink] = useState<Link>('connecting');
  const [room, setRoom] = useState<RoomView | null>(null);
  const [messages, setMessages] = useState<Outgoing[]>([]);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const offset = useRef(0);
  const latest = useRef<RoomView | null>(null);

  const apply = useCallback((next: RoomView) => {
    // Every message is a full snapshot; anything older than what we have is ignored.
    if (latest.current && next.version < latest.current.version) return;
    offset.current = next.serverNow - Date.now();
    latest.current = next;
    setRoom(next);
  }, []);
  const merge = useCallback((incoming: ChatMessage[]) => setMessages((old) => {
    const map = new Map(old.map((m) => [`${m.senderId}:${m.clientId}`, m]));
    for (const m of incoming) map.set(`${m.senderId}:${m.clientId}`, m);
    return [...map.values()].slice(-100);
  }), []);

  useEffect(() => {
    let stopped = false;
    let retry: number | undefined;
    const s = io(SOCKET_URL, {
      // Try a WebSocket first; fall back to polling on networks that block it.
      transports: ['websocket', 'polling'], tryAllTransports: true,
      // A fresh one-time ticket for every (re)connection.
      auth: (cb) => { api<{ ticket: string }>('/socket-ticket', 'POST', {}).then((r) => cb(r), () => cb({})); },
    });
    socket.current = s;

    async function enter(canRejoin = true) {
      const res = await s.timeout(8000).emitWithAck('room:enter', { roomId, platform: clientPlatform() }).catch(() => null) as Ack<{ pending?: boolean; state?: RoomView; messages?: ChatMessage[] }> | null;
      if (stopped) return;
      if (!res) { retry = window.setTimeout(() => void enter(canRejoin), 2000); return; }
      if (res.ok) {
        setError('');
        if (res.pending) return setLink('waiting');
        apply(res.state!); merge(res.messages!); setLink('online');
        return;
      }
      // Our seat timed out while we were away: take it back with the room code.
      const code = recall(roomId);
      if (res.error === 'not_member' && canRejoin && code) {
        try { await api('/rooms/join', 'POST', { code }); return await enter(false); }
        catch (e) { setError((e as Error).message); }
      } else setError(res.message);
      setLink('removed');
    }

    s.on('connect', () => void enter());
    s.on('disconnect', () => { if (!stopped) setLink((l) => (l === 'replaced' || l === 'removed' ? l : 'reconnecting')); });
    s.on('connect_error', () => {
      if (stopped) return;
      setLink('reconnecting');
      // Rejected by the server (not a network fault): check the session, then retry.
      if (!s.active) api('/auth/me').then(() => { retry = window.setTimeout(() => s.connect(), 2000); }, () => { retry = window.setTimeout(() => s.connect(), 4000); });
    });
    s.on('room:state', apply);
    s.on('chat:message', (m: ChatMessage) => merge([m]));
    s.on('room:admitted', () => void enter(false));
    s.on('room:removed', () => { setLink('removed'); setError('You are no longer in this room.'); s.disconnect(); });
    s.on('session:replaced', () => { setLink('replaced'); s.disconnect(); });
    s.on('session:ended', ({ reason }: { reason: string }) => { s.disconnect(); lost(reason); });

    // Coming back from the background or a network change: reconnect or resync.
    const wake = () => {
      if (document.visibilityState !== 'visible') return;
      if (s.connected) s.emit('room:sync', { roomId }, (r: Ack<{ state: RoomView }>) => { if (r.ok) apply(r.state); });
      else if (!s.active) return;
      else { s.disconnect(); s.connect(); }
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      stopped = true;
      clearTimeout(retry);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      s.disconnect();
      latest.current = null;
    };
  }, [roomId, attempt, apply, merge, lost]);

  const act = useCallback(async (action: Action) => {
    const s = socket.current, state = latest.current;
    if (!s?.connected || !state) { setError('Not connected. Try again in a moment.'); return false; }
    const res = await s.timeout(8000).emitWithAck('room:action', { roomId, version: state.version, actionId: crypto.randomUUID(), action }).catch(() => null) as Ack | null;
    if (res?.ok) { setError(''); return true; }
    setError(res?.message ?? 'The server did not answer.');
    if (res?.error === 'stale') s.emit('room:sync', { roomId }, (r: Ack<{ state: RoomView }>) => { if (r.ok) apply(r.state); });
    return false;
  }, [roomId, apply]);

  const send = useCallback(async (text: string, clientId: string = crypto.randomUUID()) => {
    const mine: Outgoing = { id: clientId, clientId, senderId: me!.id, senderName: me!.displayName, color: me!.color, text, createdAt: new Date().toISOString(), status: 'sending' };
    merge([mine]);
    const res = await socket.current?.timeout(5000).emitWithAck('chat:send', { roomId, clientId, text }).catch(() => null) as Ack<{ message: ChatMessage }> | null | undefined;
    merge([res?.ok ? res.message : { ...mine, status: 'failed' } as ChatMessage]);
  }, [me, roomId, merge]);

  const invite = useCallback(async (to: string) => {
    const res = await socket.current?.timeout(8000).emitWithAck('invite:send', { roomId, to }).catch(() => null) as Ack | null | undefined;
    if (!res?.ok) setError(res?.message ?? 'The server did not answer.');
    return !!res?.ok;
  }, [roomId]);

  const leave = useCallback(async () => {
    await act({ type: 'leave' });
    try { localStorage.removeItem(`tl-room-${roomId}`); } catch { /* storage blocked */ }
  }, [act, roomId]);

  return { link, room, messages, error, setError, act, send, invite, leave, offset, reconnect: () => { setLink('connecting'); setAttempt((a) => a + 1); } };
}
