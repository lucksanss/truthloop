import { useCallback, useEffect, useRef, useState } from 'react';
import type { Room as LiveRoom } from 'livekit-client';
import { api } from './api';

const KEY = 'tl-audio';
export const prefs = (): { startMuted: boolean; noiseSuppression: boolean } => {
  try { return { startMuted: true, noiseSuppression: true, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; }
  catch { return { startMuted: true, noiseSuppression: true }; }
};
export const savePrefs = (p: ReturnType<typeof prefs>) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage blocked */ } };

export type VoiceState = 'off' | 'connecting' | 'connected' | 'reconnecting' | 'lost';

/** LiveKit audio. Nothing connects, and no microphone is requested, until join() is tapped. */
export function useVoice(roomId: string) {
  const live = useRef<LiveRoom | null>(null);
  const volumes = useRef<Record<string, number>>({});
  const generation = useRef(0);
  const [state, setState] = useState<VoiceState>('off');
  const [muted, setMuted] = useState(true);
  const [micBlocked, setMicBlocked] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [error, setError] = useState('');
  const [speaking, setSpeaking] = useState<string[]>([]);
  const [inVoice, setInVoice] = useState<string[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [levels, setLevels] = useState<Record<string, number>>({});

  const leave = useCallback(() => {
    generation.current++;
    const room = live.current;
    live.current = null;
    void room?.disconnect();
    document.querySelectorAll('audio[data-voice]').forEach((a) => a.remove());
    setState('off'); setMuted(true); setMicBlocked(false); setSpeaking([]); setInVoice([]); setNeedsTap(false); setError('');
  }, []);

  const enableMic = useCallback(async (on: boolean) => {
    const room = live.current;
    if (!room) return;
    const { noiseSuppression } = prefs();
    try {
      await room.localParticipant.setMicrophoneEnabled(on, { noiseSuppression, echoCancellation: true, autoGainControl: true });
      setMuted(!on); setMicBlocked(false);
    } catch { setMicBlocked(true); setMuted(true); }
  }, []);

  const join = useCallback(async () => {
    leave();
    const mine = generation.current;
    setState('connecting');
    try {
      const { Room, RoomEvent } = await import('livekit-client');
      const room = new Room({ webAudioMix: true }); // lets per-player volume work on iOS too
      // Called straight from the tap so iOS unlocks audio playback.
      void room.startAudio().catch(() => {});
      const { url, token } = await api<{ url: string; token: string }>(`/rooms/${roomId}/voice-token`, 'POST', {});
      if (mine !== generation.current) return;
      const people = () => setInVoice([room.localParticipant.identity, ...room.remoteParticipants.keys()]);
      room
        .on(RoomEvent.TrackSubscribed, (track, _pub, participant) => {
          if (track.kind !== 'audio') return;
          const el = track.attach();
          el.dataset.voice = participant.identity;
          document.body.appendChild(el);
          participant.setVolume(volumes.current[participant.identity] ?? 1);
        })
        .on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((el) => el.remove()))
        .on(RoomEvent.ParticipantConnected, people)
        .on(RoomEvent.ParticipantDisconnected, people)
        .on(RoomEvent.ActiveSpeakersChanged, (list) => setSpeaking(list.map((p) => p.identity)))
        .on(RoomEvent.AudioPlaybackStatusChanged, () => setNeedsTap(!room.canPlaybackAudio))
        .on(RoomEvent.Reconnecting, () => setState('reconnecting'))
        .on(RoomEvent.Reconnected, () => setState('connected'))
        .on(RoomEvent.Disconnected, () => { if (live.current === room) { setState('lost'); setSpeaking([]); } });
      live.current = room;
      await room.connect(url, token);
      if (mine !== generation.current) return void room.disconnect();
      setState('connected'); people(); setNeedsTap(!room.canPlaybackAudio);
      // Joining muted never opens the microphone; permission is asked at the first unmute.
      // A denied microphone still leaves you listening.
      if (!prefs().startMuted) await enableMic(true);
      setMics(await Room.getLocalDevices('audioinput', false).catch(() => []));
      if ('setSinkId' in HTMLMediaElement.prototype) setOutputs(await Room.getLocalDevices('audiooutput', false).catch(() => []));
    } catch (e) {
      if (mine !== generation.current) return;
      leave();
      setError((e as { code?: string }).code === 'voice_unavailable' ? 'Voice is not set up on this server.' : 'Voice couldn’t connect. Chat and the game still work.');
    }
  }, [roomId, leave, enableMic]);

  useEffect(() => {
    // Audio can be suspended by calls or backgrounding; try to resume it.
    const resume = () => { if (document.visibilityState === 'visible') void live.current?.startAudio().catch(() => setNeedsTap(true)); };
    document.addEventListener('visibilitychange', resume);
    return () => { document.removeEventListener('visibilitychange', resume); leave(); };
  }, [leave]);
  // If the network dropped long enough to lose voice, rejoin once it returns.
  useEffect(() => {
    if (state !== 'lost') return;
    const again = () => void join();
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [state, join]);

  const setVolume = useCallback((userId: string, volume: number) => {
    volumes.current[userId] = volume;
    setLevels({ ...volumes.current });
    live.current?.remoteParticipants.get(userId)?.setVolume(volume);
  }, []);

  return {
    state, muted, micBlocked, needsTap, error, speaking, inVoice, mics, outputs, levels, join, leave, setVolume,
    toggleMute: () => void enableMic(muted),
    unlock: () => void live.current?.startAudio().then(() => setNeedsTap(false)),
    selectDevice: (kind: 'audioinput' | 'audiooutput', id: string) => void live.current?.switchActiveDevice(kind, id),
  };
}
export type Voice = ReturnType<typeof useVoice>;
