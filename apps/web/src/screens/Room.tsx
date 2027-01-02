import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { useNavigate, useParams } from 'react-router-dom';
import type { MemberView, RoomView } from '@truthloop/shared';
import Chat from '../components/Chat';
import Game from '../components/Game';
import { Alert, Avatar, Dialog, Logo } from '../components/ui';
import VoiceBar from '../components/VoiceBar';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useRoom } from '../lib/useRoom';
import { useVoice, type Voice } from '../lib/useVoice';
import { Globe2, Monitor, Smartphone } from 'lucide-react';
import { RoomForm } from './Home';
import { InviteFriends } from '../components/Invites';
import Recap from '../components/Recap';

export default function RoomScreen() {
  const { id } = useParams();
  return <RoomInner key={id} roomId={id!} />;
}

function RoomInner({ roomId }: { roomId: string }) {
  const { me } = useAuth();
  const go = useNavigate();
  const { link, room, messages: all, error, setError, act, send, invite, leave, offset, reconnect } = useRoom(roomId);
  const voice = useVoice(roomId);
  const [chat, setChat] = useState(() => window.innerWidth >= 1280);
  const [selected, setSelected] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [blocked, setBlocked] = useState<string[]>([]);
  const seen = useRef(0);
  const messages = all.filter((m) => !blocked.includes(m.senderId));
  if (chat) seen.current = messages.length;
  const { setVolume, leave: leaveVoice, inVoice } = voice;

  useEffect(() => { api<{ blocked: string[] }>('/blocks').then((r) => setBlocked(r.blocked), () => {}); }, []);
  useEffect(() => { for (const u of blocked) setVolume(u, 0); }, [blocked, setVolume, inVoice]);
  useEffect(() => { if (link === 'removed' || link === 'replaced') leaveVoice(); }, [link, leaveVoice]);
  const toggle = useRef(voice.toggleMute);
  toggle.current = voice.toggleMute;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select,dialog') || e.ctrlKey || e.metaKey) return;
      if (e.key === 'm') toggle.current();
      if (e.key === 'Escape') setChat(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const blocker = link === 'removed' ? ['Not in this room', error, 'Back home'] : link === 'replaced' ? ['Open somewhere else', 'This room is now active in another tab or device.', 'Use it here'] : link === 'waiting' ? ['Host-ku wait pannunga', 'Host ungala ulla anuppanum.', 'Cancel'] : null;
  if (blocker) return (
    <main className="page items-center pt-20 text-center"><h1 className="text-3xl">{blocker[0]}</h1><p role="status" className="text-txt2">{blocker[1]}</p>
      <button className="btn-primary" onClick={() => (link === 'replaced' ? reconnect() : go('/game'))}>{blocker[2]}</button></main>
  );
  if (!room) return <main className="page pt-20 text-center"><p role="status" className="text-txt2">{link === 'reconnecting' ? 'Reconnect aagudhu...' : 'Room-ku join aagudhu...'}</p></main>;

  const host = room.hostId === me!.id;
  const mine = room.members.find((m) => m.userId === me!.id);
  const inLobby = room.phase === 'LOBBY', finished = room.phase === 'FINISHED';

  return (
    <div className="safe-t flex h-dvh flex-col overflow-hidden">
      <header className="bar flex min-h-16 shrink-0 items-center gap-2 border-b-[3px] px-3 sm:px-6">
        <div className="min-w-0 flex-1">
          <div className="font-display truncate text-lg text-sun">{room.name}</div>
          <div className="truncate text-[13px] text-txt3">{inLobby ? 'Lobby' : finished ? 'Finished' : `Round ${room.completedRounds + 1}${room.roundLimit ? ` of ${room.roundLimit}` : ''}`} · {room.code} · <span className="capitalize">{room.comfort}</span></div>
        </div>
        <span role="status" className={`flex items-center gap-1.5 text-[13px] ${link === 'online' ? 'text-txt2' : 'text-warn'}`}><span className={`size-2 rounded-full ${link === 'online' ? 'bg-accent' : 'bg-warn'}`} /><span className="max-[479px]:sr-only">{link === 'online' ? 'Connected' : 'Reconnect aagudhu...'}</span></span>
        {!inLobby && <button className="btn-ghost px-2 text-[13px]" aria-pressed={mine?.sittingOut} onClick={() => void act({ type: 'sitOut', sittingOut: !mine?.sittingOut })}>{mine?.sittingOut ? 'Play again' : 'Sit out'}</button>}
        <button className="btn-secondary px-3 text-[13px]" onClick={() => setLeaving(true)}>Leave</button>
      </header>

      {error && <div className="px-3 pt-2"><Alert tone="warn"><button className="w-full text-left" onClick={() => setError('')}>{error} <span className="text-txt3">(dismiss)</span></button></Alert></div>}
      {host && room.pending.map((p) => (
        <div key={p.userId} role="status" className="flex items-center gap-2 bg-s2 px-4 py-2"><span className="flex-1">{p.name} wants to join</span>
          <button className="btn-ghost" onClick={() => void act({ type: 'admit', userId: p.userId, allow: false })}>Decline</button>
          <button className="btn-primary" onClick={() => void act({ type: 'admit', userId: p.userId, allow: true })}>Let in</button></div>
      ))}

      {/* Phone and tablet: compact player strip. Desktop: sidebar. */}
      {!inLobby && <ul aria-label="Players" className="flex shrink-0 gap-2 overflow-x-auto px-3 py-2 lg:hidden">
        {room.members.map((m) => <li key={m.userId}><PlayerButton m={m} room={room} voice={voice} compact onClick={() => setSelected(m.userId)} /></li>)}
      </ul>}

      <div className="relative flex min-h-0 flex-1">
        {!inLobby && <aside aria-label="Players" className="hidden w-56 shrink-0 flex-col gap-1.5 overflow-y-auto border-r border-s3 p-3 lg:flex">
          <h2 className="px-1 text-[13px] text-txt3">Players · {room.members.length} of {room.maxPlayers}</h2>
          {room.members.map((m) => <PlayerButton key={m.userId} m={m} room={room} voice={voice} onClick={() => setSelected(m.userId)} />)}
          {host && !finished && <button className="btn-ghost mt-auto" onClick={() => void act({ type: 'end' })}>End Game</button>}
        </aside>}

        <main className="flex min-w-0 flex-1 flex-col overflow-y-auto p-3 sm:p-6">
          {inLobby ? <Lobby room={room} meId={me!.id} voice={voice} act={act} select={setSelected} invite={invite} />
            : finished ? (
              <div data-testid="finished" className="m-auto flex max-w-md flex-col items-center gap-4 text-center"><Logo className="pop h-20 w-32" /><h1 className="headline text-4xl">Game mudinjiduchu. Thanks for playing!</h1><p className="text-txt2">{room.completedRounds} rounds completed.</p>
                {room.recap && <Recap rows={room.recap} />}
                {host ? <button className="btn-primary" onClick={() => void act({ type: 'backToLobby' })}>Back to lobby</button> : <p className="text-txt3">Host-ku wait pannunga.</p>}</div>
            ) : <Game room={room} meId={me!.id} offset={offset} speaking={voice.speaking} act={act} />}
          {host && !inLobby && !finished && <button className="btn-ghost mx-auto lg:hidden" onClick={() => void act({ type: 'end' })}>End Game</button>}
        </main>
        {chat && <Chat messages={messages} send={(t, c) => void send(t, c)} onClose={() => setChat(false)} />}
      </div>

      <VoiceBar voice={voice} unread={chat ? 0 : Math.max(0, messages.length - seen.current)} onChat={() => setChat(!chat)} />

      {selected && <PlayerDialog room={room} userId={selected} meId={me!.id} voice={voice} act={act} blocked={blocked} setBlocked={setBlocked} close={() => setSelected(null)} />}
      {leaving && <Dialog title="Leave this room?" onClose={() => setLeaving(false)}><p className="text-txt2">You can leave at any time. There’s no penalty.</p>
        <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={() => setLeaving(false)}>Stay</button><button className="btn-primary" onClick={() => void leave().then(() => go('/game'))}>Leave room</button></div></Dialog>}
    </div>
  );
}

function PlatformTag({ platform, compact = false }: { platform: MemberView['platform']; compact?: boolean }) {
  const Icon = platform === 'mobile' ? Smartphone : platform === 'desktop' ? Monitor : Globe2;
  const label = platform === 'mobile' ? 'Mobile app' : platform === 'desktop' ? 'Desktop app' : 'Web';
  return <span title={label} aria-label={label} className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-line2 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-txt3 ${compact ? 'mt-0.5' : 'ml-1.5 align-middle'}`}><Icon size={11} aria-hidden />{compact ? (platform === 'mobile' ? 'APP' : platform === 'desktop' ? 'PC' : 'WEB') : label}</span>;
}

function PlayerButton({ m, room, voice, compact, onClick }: { m: MemberView; room: RoomView; voice: Voice; compact?: boolean; onClick(): void }) {
  const role = room.turn && room.phase !== 'SELECT_QUESTIONER' ? (room.turn.questionerId === m.userId ? 'Questioner' : room.turn.answererId === m.userId ? 'Answerer' : '') : '';
  const tag = !m.connected ? 'Reconnect aagudhu...' : m.sittingOut ? 'Sitting out' : m.waiting ? 'Joins next round' : role || (voice.inVoice.includes(m.userId) ? 'In voice' : 'Connected');
  const ring = role === 'Questioner' ? 'ring-2 ring-accent' : role === 'Answerer' ? 'ring-2 ring-amber' : voice.speaking.includes(m.userId) ? 'ring-2 ring-txt' : '';
  return (
    <button onClick={onClick} aria-label={`${m.name}, ${tag}`} className={`flex rounded-xl ${compact ? 'min-w-11 flex-col items-center gap-0.5' : 'w-full items-center gap-2.5 p-2 text-left hover:bg-s2'} ${m.connected ? '' : 'opacity-60'}`}>
      <Avatar id={m.userId} name={m.name} color={m.color} size={36} className={`ring-offset-2 ring-offset-bg ${ring}`} />
      {compact ? <span className="flex max-w-20 flex-col items-center"><span className="max-w-full truncate text-xs text-txt2">{m.name}</span><PlatformTag platform={m.platform} compact /></span>
        : <span className="min-w-0"><span className="block truncate font-semibold">{m.name}<PlatformTag platform={m.platform} />{m.isHost && <span className="ml-1 text-xs text-warn">Host</span>}</span><span className="block text-[13px] text-txt3">{tag}</span></span>}
    </button>
  );
}

function PlayerDialog({ room, userId, meId, voice, act, blocked, setBlocked, close }: { room: RoomView; userId: string; meId: string; voice: Voice; act: ReturnType<typeof useRoom>['act']; blocked: string[]; setBlocked(b: string[]): void; close(): void }) {
  const m = room.members.find((x) => x.userId === userId);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  if (!m) return null;
  const self = userId === meId, isBlocked = blocked.includes(userId), volume = voice.levels[userId] ?? 1;
  async function toggleBlock() {
    await api(`/blocks/${userId}`, isBlocked ? 'DELETE' : 'PUT', {});
    setBlocked(isBlocked ? blocked.filter((b) => b !== userId) : [...blocked, userId]);
    if (isBlocked) voice.setVolume(userId, 1);
  }
  return (
    <Dialog title={self ? `${m.name} (you)` : m.name} onClose={close}>
      {!self && <>
        <label className="font-semibold">Volume on this device<input type="range" min="0" max="1" step="0.05" value={volume} onChange={(e) => voice.setVolume(userId, Number(e.target.value))} className="h-11 w-full accent-accent" /></label>
        <button className="btn-secondary" aria-pressed={volume === 0} onClick={() => voice.setVolume(userId, volume === 0 ? 1 : 0)}>{volume === 0 ? 'Unmute for me' : 'Mute for me'}</button>
        <button className="btn-secondary" onClick={() => void toggleBlock()}>{isBlocked ? 'Unblock' : 'Block (hides chat and audio)'}</button>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); api('/reports', 'POST', { reportedId: userId, roomId: room.id, reason }).then(() => { setReason(''); setNote('Report sent to the admin.'); }, (err) => setNote(err.message)); }}>
          <input className="field h-11 flex-1" aria-label="Reason for report" placeholder="Reason for report" value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={300} required /><button className="btn-secondary">Report</button>
        </form>
        {note && <p role="status" className="text-txt2">{note}</p>}
        {room.hostId === meId && <div className="flex gap-2">
          <button className="btn-secondary flex-1" onClick={() => void act({ type: 'kick', userId, ban: false }).then(close)}>Remove</button>
          <button className="btn-danger flex-1" onClick={() => void act({ type: 'kick', userId, ban: true }).then(close)}>Ban from room</button></div>}
      </>}
      <button className="btn-primary" onClick={close}>Close</button>
    </Dialog>
  );
}

function Lobby({ room, meId, voice, act, select, invite: sendInvite }: { room: RoomView; meId: string; voice: Voice; act: ReturnType<typeof useRoom>['act']; select(id: string): void; invite(to: string): Promise<boolean> }) {
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState('');
  const [settings, setSettings] = useState(false);
  const invite = `${location.origin}/join/${room.code}`;
  useEffect(() => { void QRCode.toDataURL(invite, { margin: 2, width: 296 }).then(setQr); }, [invite]);
  const host = room.hostId === meId;
  const mine = room.members.find((m) => m.userId === meId);
  const connected = room.members.filter((m) => m.connected && !m.sittingOut);
  const allReady = connected.length >= 2 && connected.every((m) => m.ready);
  const copy = (what: string, text: string) => void navigator.clipboard.writeText(text).then(() => setCopied(what), () => setCopied(''));
  return (
    <div data-testid="lobby" className="mx-auto flex w-full max-w-5xl flex-col gap-4 lg:my-auto">
      <div className="flex flex-col gap-4 md:flex-row md:items-start lg:gap-6">
        <section aria-label="Invite" className="card flex flex-col items-center gap-3 md:w-72 lg:!p-4">
          <span className="text-[13px] text-txt3">Room code</span>
          <strong data-testid="code" className="font-display whitespace-nowrap text-3xl">{[...room.code].map((c, i) => <span key={i} className={`tile mx-[3px] w-10 rounded-xl border-[3px] border-ink py-1 text-center shadow-[0_4px_0_var(--color-ink)] ${['bg-sun', 'bg-accent', 'bg-cream'][i % 3]}`} style={{ animationDelay: `${i * 70}ms` }}>{c}</span>)}</strong>
          {qr && <img src={qr} alt="QR code for the invite link" width={148} height={148} className="rounded-xl lg:size-[clamp(6rem,17vh,12rem)]" />}
          <div className="flex w-full gap-2"><button className="btn-secondary flex-1" onClick={() => copy('code', room.code)}>{copied === 'code' ? '✓ Copied' : 'Copy code'}</button><button className="btn-secondary flex-1" onClick={() => copy('link', invite)}>{copied === 'link' ? '✓ Copied' : 'Copy link'}</button></div>
          <span className="w-full text-center font-mono text-[13px] break-all text-txt3">{invite}</span>
        </section>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
        <ul aria-label="Players" className="flex flex-col gap-2 xl:grid xl:grid-cols-2 xl:gap-3">
          {room.members.map((m) => (
            <li key={m.userId} className="seat-in"><button onClick={() => select(m.userId)} className="flex w-full items-center gap-3 rounded-2xl border-[3px] border-ink bg-s2 px-3 py-2.5 text-left shadow-[0_5px_0_var(--color-ink)]">
              <span className={m.ready ? 'bob' : ''}><Avatar id={m.userId} name={m.name} color={m.color} /></span>
              <span className="min-w-0 flex-1"><strong className="block truncate">{m.name}{m.userId === meId ? ' (you)' : ''}<PlatformTag platform={m.platform} />{m.isHost && <span className="ml-2 rounded-full border border-warn px-2 text-xs text-warn">Host</span>}</strong>
                <span className="text-[13px] text-txt3">{!m.connected ? 'Reconnect aagudhu...' : voice.inVoice.includes(m.userId) ? (voice.speaking.includes(m.userId) ? 'Speaking' : 'In voice') : 'Connected'}</span></span>
              <span key={String(m.ready)} className={`text-[13px] font-bold ${m.ready ? 'stamp text-accent-text' : 'text-warn'}`}>{m.ready ? '✓ Ready' : 'Not Ready'}</span>
            </button></li>
          ))}
          {room.members.length < room.maxPlayers && <li className="rounded-2xl border-[3px] border-dashed border-line2 p-3 text-center text-txt3">{room.maxPlayers - room.members.length} open seats</li>}
        </ul>
      <InviteFriends here={room.members.map((m) => m.userId)} invite={sendInvite} />
      {host && <section aria-label="Host controls" className="card flex flex-wrap items-center gap-2 !p-4">
        <span className="basis-full text-txt2 sm:basis-0 sm:grow">Host controls · {room.roundLimit ? `${room.roundLimit} rounds` : 'Endless'}</span>
        <button className="btn-secondary" onClick={() => setSettings(true)}>Room settings</button>
        <button className="btn-secondary" aria-pressed={room.locked} onClick={() => void act({ type: 'lock', locked: !room.locked })}>{room.locked ? 'Unlock Room' : 'Lock Room'}</button>
      </section>}
      <p className="text-center text-[13px] text-txt3">Keep it kind. Anyone can sit out or leave at any time, with no penalty.</p>
      <div className="sticky -bottom-3 z-10 -mx-1 flex flex-wrap gap-2 bg-bg/90 px-1 py-2 sm:-bottom-6">
        <button className="btn-secondary min-h-13 flex-1" aria-pressed={mine?.ready} onClick={() => void act({ type: 'ready', ready: !mine?.ready })}>{mine?.ready ? '✓ You’re ready' : 'I’m ready'}</button>
        {host ? <button className="glint btn-primary min-h-13 flex-1" disabled={!allReady} onClick={() => void act({ type: 'start' })}>{allReady ? 'Start Game' : 'Ellarum ready aagura varai wait pannunga'}</button>
          : <p className="flex min-h-13 flex-1 items-center justify-center text-txt3">Host game start panna wait pannunga.</p>}
      </div>
        </div>
      </div>
      {settings && <Dialog title="Room settings" onClose={() => setSettings(false)}>
        <RoomForm initial={{ name: room.name, maxPlayers: room.maxPlayers, comfort: room.comfort, roundLimit: room.roundLimit, privacy: room.privacy }} submitLabel="Save settings" onSubmit={async (s) => { if (await act({ type: 'settings', settings: s })) setSettings(false); }} />
        <button className="btn-ghost" onClick={() => setSettings(false)}>Cancel</button>
      </Dialog>}
    </div>
  );
}
