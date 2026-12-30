import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Ack, ChatMessage } from '@truthloop/shared';
import { api } from './api';
import { useAuth } from './auth';
import { SOCKET_URL, type Outgoing } from './useRoom';

/** The shared group chat. Not tied to any game room. */
export function useLounge() {
  const { me } = useAuth();
  const socket = useRef<Socket | null>(null);
  const [messages, setMessages] = useState<Outgoing[]>([]);
  const [online, setOnline] = useState(false);
  const merge = useCallback((incoming: ChatMessage[]) => setMessages((old) => {
    const map = new Map(old.map((m) => [`${m.senderId}:${m.clientId}`, m]));
    for (const m of incoming) map.set(`${m.senderId}:${m.clientId}`, m);
    return [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-100);
  }), []);

  useEffect(() => {
    const s = io(SOCKET_URL, {
      transports: ['websocket', 'polling'], tryAllTransports: true,
      auth: (cb) => { api<{ ticket: string }>('/socket-ticket', 'POST', {}).then((r) => cb(r), () => cb({})); },
    });
    socket.current = s;
    s.on('connect', async () => {
      const res = await s.timeout(8000).emitWithAck('lounge:enter', {}).catch(() => null) as Ack<{ messages: ChatMessage[] }> | null;
      if (res?.ok) { merge(res.messages); setOnline(true); }
    });
    s.on('disconnect', () => setOnline(false));
    s.on('lounge:message', (m: ChatMessage) => merge([m]));
    return () => { s.emit('lounge:exit', {}, () => undefined); s.disconnect(); socket.current = null; };
  }, [merge]);

  const send = useCallback(async (text: string, clientId: string = crypto.randomUUID()) => {
    const mine: Outgoing = { id: clientId, clientId, senderId: me!.id, senderName: me!.displayName, color: me!.color, text, createdAt: new Date().toISOString(), status: 'sending' };
    merge([mine]);
    const res = await socket.current?.timeout(5000).emitWithAck('lounge:send', { clientId, text }).catch(() => null) as Ack<{ message: ChatMessage }> | null | undefined;
    merge([res?.ok ? res.message : { ...mine, status: 'failed' } as ChatMessage]);
  }, [me, merge]);

  return { messages, send, online };
}
