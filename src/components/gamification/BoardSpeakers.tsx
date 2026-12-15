import { useEffect, useRef, useState } from "react";
import { defaultAvatar } from "../../data/avatarCatalog.ts";
import { createSpeakingDetector, startMicMeter, type MicMeter } from "../../scripts/physics/speaker-detector.ts";
import type { PresenceParticipant } from "../../scripts/physics/board-presence.ts";
import type { AvatarConfig } from "../../types/gamification.ts";
import { AvatarRenderer } from "./AvatarRenderer.tsx";

/** Голосовая связь и присутствие. Микрофон включается только явным нажатием. */
export default function BoardSpeakers() {
  const [participants, setParticipants] = useState<PresenceParticipant[]>([]);
  const [micOn, setMicOn] = useState(false);
  const [pending, setPending] = useState(false);
  const [micError, setMicError] = useState("");
  const [playBlocked, setPlayBlocked] = useState(false);
  const meter = useRef<MicMeter | null>(null);
  const playback = useRef<HTMLAudioElement | null>(null);
  const generation = useRef(0);
  const requesting = useRef(false);
  const active = useRef(false);

  const emitSpeaking = (speaking: boolean) => window.dispatchEvent(new CustomEvent("physics:local-speaking", { detail: { speaking } }));
  const emitStream = (stream: MediaStream | null) => window.dispatchEvent(new CustomEvent("physics:local-audio", { detail: { stream } }));
  const stopMic = () => {
    generation.current++;
    requesting.current = false; setPending(false);
    emitStream(null);
    meter.current?.stop(); meter.current = null;
    setMicOn(false); emitSpeaking(false);
  };
  const play = async () => {
    const element = playback.current, stream = element?.srcObject;
    if (!element || !stream) return;
    try { await element.play(); if (playback.current === element && element.srcObject === stream) setPlayBlocked(false); }
    catch { if (playback.current === element && element.srcObject === stream) setPlayBlocked(true); }
  };

  useEffect(() => {
    const audio = new Audio(); audio.autoplay = true; playback.current = audio;
    const onParticipants = (event: Event) => {
      const list = (event as CustomEvent<{ participants?: PresenceParticipant[] }>).detail?.participants;
      active.current = Boolean(list?.length);
      setParticipants(Array.isArray(list) ? list : []);
      if (!active.current) stopMic();
    };
    const onRemote = (event: Event) => {
      audio.srcObject = (event as CustomEvent<{ stream: MediaStream | null }>).detail.stream;
      if (audio.srcObject) void play();
      else { audio.pause(); setPlayBlocked(false); }
    };
    const onError = () => { stopMic(); setMicError("Не удалось передать микрофон. Подключитесь снова."); };
    window.addEventListener("physics:board-participants", onParticipants);
    window.addEventListener("physics:remote-audio", onRemote);
    window.addEventListener("physics:audio-error", onError);
    window.addEventListener("pagehide", stopMic);
    window.dispatchEvent(new CustomEvent("physics:participants-request"));
    return () => {
      generation.current++; active.current = false;
      meter.current?.stop(); meter.current = null; emitStream(null); emitSpeaking(false);
      audio.pause(); audio.srcObject = null; playback.current = null;
      window.removeEventListener("physics:board-participants", onParticipants);
      window.removeEventListener("physics:remote-audio", onRemote);
      window.removeEventListener("physics:audio-error", onError);
      window.removeEventListener("pagehide", stopMic);
    };
  }, []);

  const toggleMic = async () => {
    void play();
    if (meter.current) return stopMic();
    if (requesting.current) return;
    requesting.current = true; setPending(true); setMicError("");
    const request = ++generation.current;
    try {
      const detector = createSpeakingDetector(); let last = false;
      const next = await startMicMeter((level) => {
        if (generation.current !== request) return;
        const speaking = detector.update(level, performance.now());
        if (speaking !== last) { last = speaking; emitSpeaking(speaking); }
      });
      if (generation.current !== request || !active.current) { next.stop(); return; }
      meter.current = next;
      next.stream.getAudioTracks().forEach((track) => track.addEventListener("ended", () => {
        if (meter.current !== next) return;
        stopMic(); setMicError("Микрофон отключён. Включите его снова.");
      }));
      emitStream(next.stream); setMicOn(true);
    } catch (error) {
      if (generation.current !== request) return;
      setMicError(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Разрешите доступ к микрофону в настройках браузера."
        : "Микрофон недоступен. Проверьте устройство и разрешения браузера.");
    } finally {
      if (generation.current === request) { requesting.current = false; setPending(false); }
    }
  };

  if (!participants.length) return null;
  return (
    <aside className="board-speakers" aria-label="Участники и голосовая связь">
      <ul>
        {participants.map((person) => (
          <li key={person.id} className={person.speaking ? "is-speaking" : ""} title={person.name}>
            <AvatarRenderer config={{ ...defaultAvatar, ...person.avatar } as AvatarConfig} size={44} shape="circle" label={person.name} />
            <span className="board-speaker-name">{person.id === "local" ? "Вы" : person.name}</span>
          </li>
        ))}
      </ul>
      <button type="button" className={`btn btn-sm min-h-11 max-w-full h-auto whitespace-normal pointer-events-auto ${micOn ? "btn-success" : ""}`} aria-pressed={micOn} onClick={toggleMic} disabled={pending} title="Голосовая связь с участником доски. Запись не ведётся.">
        {pending && <span className="loading loading-spinner loading-xs" aria-hidden="true" />}
        {pending ? "Доступ к микрофону…" : micOn ? "Выключить микрофон" : "Включить микрофон"}
      </button>
      {playBlocked && <button type="button" className="btn btn-sm min-h-11 max-w-full h-auto whitespace-normal pointer-events-auto" onClick={play}>Включить звук собеседника</button>}
      {micError && <p className="board-speaker-error" role="alert">{micError}</p>}
    </aside>
  );
}
