import { useCallback, useEffect, useRef, useState } from 'react';
import type { Room as LiveRoom } from 'livekit-client';
import { Maximize, MonitorUp, Play, Square, Volume2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

type Phase = 'off' | 'connecting' | 'on';
interface Status { presenter: { id: string; name: string } | null }
const canShare = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

/** Watch someone's shared screen, or share your own. Nothing connects until a button is tapped. */
export default function Movie() {
  const { me } = useAuth();
  const live = useRef<LiveRoom | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const beat = useRef<number | undefined>(undefined);
  const generation = useRef(0);
  const sharing = useRef(false);
  const [phase, setPhase] = useState<Phase>('off');
  const [presenter, setPresenter] = useState<Status['presenter']>(null);
  const [mine, setMine] = useState(false);
  const [watching, setWatching] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [volume, setVolume] = useState(1);
  const [error, setError] = useState('');

  useEffect(() => {
    let stop = false;
    const poll = () => api<Status>('/movie').then((s) => { if (!stop) setPresenter(s.presenter); }, () => undefined);
    void poll();
    const t = window.setInterval(poll, 8000);
    return () => { stop = true; clearInterval(t); };
  }, []);

  const applyVolume = useCallback((v: number) => document.querySelectorAll<HTMLAudioElement>('audio[data-movie]').forEach((a) => { a.volume = v; }), []);

  const stop = useCallback(() => {
    generation.current++;
    clearInterval(beat.current);
    const room = live.current; live.current = null;
    void room?.disconnect();
    document.querySelectorAll('audio[data-movie]').forEach((a) => a.remove());
    if (video.current) video.current.srcObject = null;
    if (sharing.current) { sharing.current = false; void api('/movie/release', 'POST', {}).catch(() => undefined); }
    setPhase('off'); setMine(false); setWatching(false); setNeedsTap(false);
  }, []);
  useEffect(() => stop, [stop]);

  const join = useCallback(async (present: boolean) => {
    const mineGen = ++generation.current;
    setError(''); setPhase('connecting');
    try {
      const { url, token } = await api<{ url: string; token: string }>('/movie/token', 'POST', { present });
      if (present) sharing.current = true;
      const { Room, RoomEvent, Track } = await import('livekit-client');
      if (mineGen !== generation.current) { if (present) { sharing.current = false; void api('/movie/release', 'POST', {}).catch(() => undefined); } return; }
      const room = new Room({ adaptiveStream: true, dynacast: true });
      live.current = room;
      room.on(RoomEvent.TrackSubscribed, (track, pub) => {
        if (track.kind === Track.Kind.Video && pub.source === Track.Source.ScreenShare && video.current) { track.attach(video.current); setWatching(true); }
        else if (track.kind === Track.Kind.Audio && pub.source === Track.Source.ScreenShareAudio) {
          const el = track.attach() as HTMLAudioElement; el.dataset.movie = ''; el.volume = volume; frame.current?.appendChild(el);
        }
      });
      room.on(RoomEvent.TrackUnsubscribed, (track) => { track.detach().forEach((el) => { if (el !== video.current) el.remove(); }); if (track.kind === Track.Kind.Video) setWatching(false); });
      room.on(RoomEvent.AudioPlaybackStatusChanged, () => setNeedsTap(!room.canPlaybackAudio));
      room.on(RoomEvent.Disconnected, () => { if (live.current === room) stop(); });
      room.on(RoomEvent.LocalTrackUnpublished, (pub) => { if (pub.source === Track.Source.ScreenShare) stop(); }); // the browser's own "Stop sharing" bar
      await Promise.race([
        room.connect(url, token, { maxRetries: 1, websocketTimeout: 8000, peerConnectionTimeout: 10000 }),
        new Promise<never>((_, no) => window.setTimeout(() => no(new Error('Movie corner connect aagala. Marubadi try pannunga.')), 20000)),
      ]);
      if (mineGen !== generation.current) { void room.disconnect(); return; }
      if (present) {
        // The browser now asks which tab or window to share.
        await room.localParticipant.setScreenShareEnabled(true, { audio: true, resolution: { width: 1280, height: 720, frameRate: 30 }, contentHint: 'motion' }, { screenShareEncoding: { maxBitrate: 1_500_000, maxFramerate: 30 } });
        setMine(true);
        beat.current = window.setInterval(() => { api('/movie/heartbeat', 'POST', {}).catch(() => undefined); }, 15000);
      }
      setPhase('on');
    } catch (e) {
      const m = (e as Error).message ?? '';
      { stop(); setError(/permission|denied|notallowed|abort/i.test(m) ? 'Screen share cancel aayiduchu.' : m || 'Movie corner connect aagala. Marubadi try pannunga.'); }
    }
  }, [stop, volume]);

  const fullscreen = () => {
    const el = frame.current as (HTMLDivElement & { webkitRequestFullscreen?: () => void }) | null;
    const v = video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    try { if (el?.requestFullscreen) void el.requestFullscreen(); else v?.webkitEnterFullscreen?.(); } catch { /* not allowed */ }
  };
  const iAmPresenter = presenter?.id === me?.id;

  return (
    <section aria-label="Movie corner" className="flex min-h-0 flex-col gap-3">
      <div ref={frame} className="relative grid aspect-video w-full place-items-center overflow-hidden rounded-2xl border border-line bg-black">
        <video ref={video} autoPlay playsInline muted className={`size-full object-contain ${watching ? '' : 'invisible'}`} />
        {!watching && (
          <p className="absolute inset-x-6 text-center text-txt2">
            {mine ? 'Neenga screen share pannitu irukkeenga. Dhairyama movie play pannunga.'
              : phase === 'on' ? (presenter ? `${presenter.name} screen share start pannuraanga...` : 'Yaarum share pannala. Waiting...')
              : presenter ? `${presenter.name} movie share pannitu irukkaanga.` : 'Innum yaarum screen share pannala.'}
          </p>
        )}
        {needsTap && <button className="btn-primary absolute bottom-3" onClick={() => void live.current?.startAudio()}>Sound on pannunga</button>}
      </div>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {phase === 'off' && <button className="btn-primary" onClick={() => void join(false)}><Play size={18} />Watch</button>}
        {phase === 'connecting' && <button className="btn-secondary" disabled>Connect aagudhu...</button>}
        {phase === 'on' && !mine && <button className="btn-secondary" onClick={stop}>Leave</button>}
        {phase === 'off' && canShare && <button className="btn-secondary" disabled={!!presenter && !iAmPresenter} onClick={() => void join(true)}><MonitorUp size={18} />Share Screen</button>}
        {mine && <button className="btn-danger" onClick={stop}><Square size={16} />Stop Sharing</button>}
        {phase === 'on' && !mine && (
          <>
            <label className="flex items-center gap-2 text-txt2"><Volume2 size={18} aria-hidden /><input aria-label="Movie volume" type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => { const v = Number(e.target.value); setVolume(v); applyVolume(v); }} /></label>
            <button className="btn-secondary" aria-label="Fullscreen" onClick={fullscreen}><Maximize size={18} /></button>
          </>
        )}
      </div>
      {phase === 'off' && !canShare && <p className="text-[13px] text-txt3">Indha device-la screen share panna mudiyaadhu. Laptop-la Chrome use pannunga. Watch pannalaam.</p>}
      {phase === 'off' && canShare && presenter && !iAmPresenter && <p className="text-[13px] text-txt3">Oruthar mattum thaan share panna mudiyum. {presenter.name} mudichadhum neenga share pannalaam.</p>}
    </section>
  );
}
