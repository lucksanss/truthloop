import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Send, X } from 'lucide-react';
import type { Outgoing } from '../lib/useRoom';
import { Avatar } from './ui';

export default function Chat({ messages, send, onClose, inline = false, title = 'Room chat', hint = 'First message send pannunga! Game voice-la nadakkum.' }: { messages: Outgoing[]; send(text: string, clientId?: string): void; onClose?(): void; inline?: boolean; title?: string; hint?: string }) {
  const [draft, setDraft] = useState('');
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages.length]);
  const submit = (e: FormEvent) => { e.preventDefault(); if (draft.trim()) { send(draft.trim()); setDraft(''); } };
  return (
    <aside aria-label={title} className={inline ? 'flex min-h-0 w-full flex-1 flex-col rounded-2xl border border-line bg-s1' : 'absolute inset-y-0 right-0 z-10 flex w-full flex-col border-l-[3px] border-ink bg-s1 md:w-80 xl:static xl:w-[300px]'}>
      <div className="flex items-center justify-between border-b border-s3 pl-4"><h2 className="flex min-h-14 items-center text-base">{title}</h2>
        {onClose && <button className="btn-ghost xl:hidden" aria-label="Close chat" onClick={onClose}><X size={20} /></button>}</div>
      <ul role="log" className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
        {messages.length === 0 && <li className="m-auto text-center text-txt3"><strong className="text-txt">Chat empty-ah irukku.</strong><br />{hint}</li>}
        {messages.map((m) => (
          <li key={`${m.senderId}:${m.clientId}`} className="bubble flex gap-2.5">
            <Avatar id={m.senderId} name={m.senderName} color={m.color} size={28} />
            <div className="min-w-0"><span className="font-semibold">{m.senderName}</span> <time className="text-xs text-txt3">{new Date(m.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
              <p className={`break-words whitespace-pre-wrap ${m.status === 'sending' ? 'text-txt3' : 'text-txt2'}`}>{m.text}</p>
              {m.status === 'failed' && <button className="btn-secondary border-danger text-danger" onClick={() => send(m.text, m.clientId)}>Message send aagala. Retry pannunga.</button>}
            </div>
          </li>
        ))}
        <li ref={end} />
      </ul>
      <form onSubmit={submit} className="safe-b flex gap-2 border-t border-s3 p-2.5">
        <input className="field h-11 flex-1" aria-label="Message" placeholder="Message type pannunga" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500} />
        <button className="btn-primary min-h-11 w-11 px-0" aria-label="Send message"><Send size={18} /></button>
      </form>
    </aside>
  );
}
