import { Headphones, MessageSquare, Mic, MicOff, Settings2 } from 'lucide-react';
import { useState } from 'react';
import type { Voice } from '../lib/useVoice';
import { Dialog } from './ui';

const LABEL = { off: 'Voice-la illa', connecting: 'Voice connect aagudhu...', connected: 'Voice connected.', reconnecting: 'Voice reconnect aagudhu...', lost: 'Voice connection lost' };

export default function VoiceBar({ voice, unread, onChat }: { voice: Voice; unread: number; onChat(): void }) {
  const [devices, setDevices] = useState(false);
  const on = voice.state === 'connected' || voice.state === 'reconnecting';
  return (
    <footer aria-label="Voice controls" className="bar safe-b shrink-0 border-t-[3px] px-3 pt-2.5 lg:flex lg:items-center lg:justify-center lg:gap-6">
      <p role="status" className={`mb-1.5 text-center text-[13px] lg:mb-0 ${voice.error || voice.micBlocked || voice.state === 'lost' ? 'text-warn' : 'text-txt3'}`}>
        {voice.error || (voice.micBlocked ? 'Microphone blocked. Allow it in your browser settings; you can still listen.' : LABEL[voice.state])}
        {voice.needsTap && <button className="btn-secondary ml-2" onClick={voice.unlock}>Sound on pannunga</button>}
      </p>
      <div className="flex items-center justify-center gap-2">
        <button className={`btn h-12 ${on && voice.muted ? 'bg-danger text-ink' : 'bg-cream text-ink'}`} disabled={!on} aria-pressed={on && voice.muted} onClick={voice.toggleMute}>
          {voice.muted ? <MicOff size={20} /> : <Mic size={20} />}<span className="max-[359px]:sr-only">{voice.muted ? 'Unmute' : 'Mute'}</span>
        </button>
        <button className="btn-secondary h-12" disabled={voice.state === 'connecting'} onClick={() => (on ? voice.leave() : void voice.join())}>
          <Headphones size={20} />{on ? 'Leave Voice' : voice.state === 'lost' ? 'Rejoin Voice' : 'Join Voice'}
        </button>
        {on && <button className="btn-secondary h-12 w-12 px-0" aria-label="Audio devices" onClick={() => setDevices(true)}><Settings2 size={20} /></button>}
        <button className="btn-secondary relative h-12 min-w-12" aria-label={`Chat${unread ? `, ${unread} unread` : ''}`} onClick={onChat}>
          <MessageSquare size={20} />{unread > 0 && <span className="text-[13px] font-bold text-pink">{unread}</span>}
        </button>
      </div>
      {devices && (
        <Dialog title="Audio devices" onClose={() => setDevices(false)}>
          <label className="font-semibold">Microphone<select className="field font-normal" onChange={(e) => voice.selectDevice('audioinput', e.target.value)}>{voice.mics.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}</select></label>
          {voice.outputs.length > 0 ? <label className="font-semibold">Speaker<select className="field font-normal" onChange={(e) => voice.selectDevice('audiooutput', e.target.value)}>{voice.outputs.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Speaker ${i + 1}`}</option>)}</select></label>
            : <p className="text-txt3">This browser uses the system speaker.</p>}
          <p className="text-[13px] text-txt3">Tap a player to change their volume or mute them for yourself.</p>
          <button className="btn-primary" onClick={() => setDevices(false)}>Done</button>
        </Dialog>
      )}
    </footer>
  );
}
