import { useState } from 'react';
import Chat from '../components/Chat';
import Movie from '../components/Movie';
import { Back } from '../components/ui';
import { useLounge } from '../lib/useLounge';

export default function Lounge() {
  const { messages, send, online } = useLounge();
  const [tab, setTab] = useState<'chat' | 'movie'>(new URLSearchParams(location.search).get('tab') === 'movie' ? 'movie' : 'chat');
  const tabs = [['chat', 'Group Chat'], ['movie', 'Movie Corner']] as const;
  return (
    <main className="mx-auto flex h-dvh w-full max-w-6xl flex-col gap-3 px-4 py-4">
      <div className="flex items-center gap-3"><Back /><h1 className="flex-1 text-2xl sm:text-3xl">Lounge</h1><span className={`text-[13px] ${online ? 'text-accent-text' : 'text-warn'}`}>{online ? 'Connected' : 'Reconnect aagudhu...'}</span></div>
      <div role="tablist" className="flex gap-2 lg:hidden">
        {tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className="btn-secondary flex-1" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[1fr_340px]">
        <div className={`min-h-0 overflow-y-auto ${tab === 'movie' ? '' : 'hidden lg:block'}`}><Movie /></div>
        <div className={`min-h-0 flex-col ${tab === 'chat' ? 'flex' : 'hidden lg:flex'}`}><Chat inline title="Group chat" hint="First message send pannunga!" messages={messages} send={(t, id) => void send(t, id)} /></div>
      </div>
    </main>
  );
}
