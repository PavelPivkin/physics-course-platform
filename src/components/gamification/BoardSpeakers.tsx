import { useEffect, useRef, useState } from "react";
import { defaultAvatar } from "../../data/avatarCatalog.ts";
import { createSpeakingDetector } from "../../scripts/physics/speaker-detector.ts";
import { startMicPipeline, type MicPipeline } from "../../scripts/physics/mic-pipeline.ts";
import { loadAudioSettings, saveAudioSettings, type AudioSettings } from "../../scripts/physics/audio-settings.ts";
import MicSettings from "./MicSettings.tsx";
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
  const [group, setGroup] = useState(false);
  const [moderator, setModerator] = useState(false);
  const [listening, setListening] = useState(false);
  const [levels, setLevels] = useState<Record<string, { volume: number; muted: boolean }>>({});
  const levelsRef = useRef(levels);
  const groupAudio = useRef(new Map<number, HTMLAudioElement>());
  const meter = useRef<MicPipeline | null>(null);
  const [settings, setSettings] = useState<AudioSettings>(() => loadAudioSettings());
  const settingsRef = useRef(settings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [talking, setTalking] = useState(false);
  const talkingRef = useRef(false);
  const micLevel = useRef(0);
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
    talkingRef.current = false; setTalking(false); micLevel.current = 0;
    setMicOn(false); emitSpeaking(false);
  };
  const hold = (pressed: boolean) => {
    if (!meter.current || talkingRef.current === pressed) return;
    talkingRef.current = pressed; setTalking(pressed); meter.current.setMuted(!pressed);
  };
  const changeSettings = (next: AudioSettings) => {
    const previous = settingsRef.current;
    settingsRef.current = next; setSettings(next); saveAudioSettings(next);
    const running = meter.current;
    if (!running) return;
    // Режим и устройство требуют новой цепочки; остальное применяется на лету.
    if (next.noiseMode !== previous.noiseMode || next.deviceId !== previous.deviceId) { stopMic(); void toggleMic(); return; }
    if (next.sensitivityDb !== previous.sensitivityDb) running.setSensitivity(next.sensitivityDb);
    if (next.pushToTalk !== previous.pushToTalk) { talkingRef.current = false; setTalking(false); running.setMuted(next.pushToTalk); }
  };
  const play = async () => {
    const elements = [playback.current, ...groupAudio.current.values()].filter((item): item is HTMLAudioElement => Boolean(item?.srcObject));
    if (!elements.length) return;
    let blocked = false;
    await Promise.all(elements.map(async (element) => { try { await element.play(); } catch { blocked = true; } }));
    setPlayBlocked(blocked);
  };
  const applyLevel = (slot: number, element: HTMLAudioElement) => {
    const level = levelsRef.current[`slot-${slot}`];
    element.volume = level ? level.volume : 1; element.muted = Boolean(level?.muted);
  };
  const setLevel = (id: string, patch: Partial<{ volume: number; muted: boolean }>) => {
    const base = levelsRef.current[id] ?? { volume: 1, muted: false };
    const next = { ...levelsRef.current, [id]: { ...base, ...patch } };
    levelsRef.current = next; setLevels(next);
    const slot = Number(id.replace("slot-", "")), element = groupAudio.current.get(slot);
    if (element) applyLevel(slot, element);
  };
  const joinVoice = () => { setListening(true); window.dispatchEvent(new CustomEvent("physics:voice-join")); void play(); };
  const leaveVoice = () => { stopMic(); setListening(false); window.dispatchEvent(new CustomEvent("physics:voice-leave")); };

  useEffect(() => {
    const audio = new Audio(); audio.autoplay = true; playback.current = audio;
    const onParticipants = (event: Event) => {
      const detail = (event as CustomEvent<{ participants?: PresenceParticipant[]; group?: boolean; moderator?: boolean }>).detail;
      const list = detail?.participants;
      active.current = Boolean(list?.length);
      setParticipants(Array.isArray(list) ? list : []);
      setGroup(detail?.group === true); setModerator(detail?.moderator === true);
      if (!active.current) { stopMic(); setListening(false); }
    };
    const onRemote = (event: Event) => {
      const detail = (event as CustomEvent<{ stream: MediaStream | null; slot?: number }>).detail;
      if (typeof detail.slot === "number") {
        // Группа: у каждого участника свой элемент, чтобы громкость и отключение звука были у каждого свои.
        const slot = detail.slot;
        let element = groupAudio.current.get(slot);
        if (!detail.stream) { element?.pause(); if (element) element.srcObject = null; groupAudio.current.delete(slot); return; }
        if (!element) { element = new Audio(); element.autoplay = true; groupAudio.current.set(slot, element); }
        element.srcObject = detail.stream; applyLevel(slot, element); void play();
        return;
      }
      audio.srcObject = detail.stream;
      if (audio.srcObject) void play();
      else { audio.pause(); setPlayBlocked(false); }
    };
    const onMuteRequest = () => { if (meter.current) { stopMic(); setMicError("Преподаватель попросил отключить микрофон. Включите его снова, когда будете отвечать."); } };
    const onError = () => { stopMic(); setMicError("Не удалось передать микрофон. Подключитесь снова."); };
    window.addEventListener("physics:board-participants", onParticipants);
    window.addEventListener("physics:remote-audio", onRemote);
    window.addEventListener("physics:audio-error", onError);
    window.addEventListener("physics:mute-request", onMuteRequest);
    window.addEventListener("pagehide", stopMic);
    const typing = (target: EventTarget | null) => target instanceof HTMLElement && target.matches("input, textarea, select, [contenteditable='true']");
    const onKey = (event: KeyboardEvent) => {
      if (!settingsRef.current.pushToTalk || event.repeat || event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || event.code !== "KeyV") return;
      hold(event.type === "keydown");
    };
    window.addEventListener("keydown", onKey); window.addEventListener("keyup", onKey);
    const onBlur = () => hold(false);
    window.addEventListener("blur", onBlur);
    window.dispatchEvent(new CustomEvent("physics:participants-request"));
    return () => {
      generation.current++; active.current = false;
      meter.current?.stop(); meter.current = null; emitStream(null); emitSpeaking(false);
      audio.pause(); audio.srcObject = null; playback.current = null;
      for (const element of groupAudio.current.values()) { element.pause(); element.srcObject = null; }
      groupAudio.current.clear();
      window.removeEventListener("physics:mute-request", onMuteRequest);
      window.removeEventListener("physics:board-participants", onParticipants);
      window.removeEventListener("physics:remote-audio", onRemote);
      window.removeEventListener("physics:audio-error", onError);
      window.removeEventListener("pagehide", stopMic);
      window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onKey); window.removeEventListener("blur", onBlur);
    };
  }, []);

  const toggleMic = async () => {
    void play();
    if (meter.current) return stopMic();
    if (group) setListening(true);
    if (requesting.current) return;
    requesting.current = true; setPending(true); setMicError("");
    const request = ++generation.current;
    try {
      const detector = createSpeakingDetector(); let last = false;
      // Порог по уровню отсекает тихую речь из соседней комнаты; «говорит» считается уже после него.
      const current = settingsRef.current;
      const gated = current.noiseMode !== "off";
      const next = await startMicPipeline({
        settings: current,
        onLevel: (value, gateOpen) => {
          if (generation.current !== request) return;
          micLevel.current = value;
          const speaking = gated ? gateOpen : detector.update(value, performance.now());
          if (speaking !== last) { last = speaking; emitSpeaking(speaking); }
        },
        onLost: (reason) => { if (generation.current !== request) return; stopMic(); setMicError(`${reason}. Включите микрофон снова.`); },
      });
      if (generation.current !== request || !active.current) { next.stop(); return; }
      meter.current = next;
      if (current.pushToTalk) next.setMuted(true);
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
    <>
    <aside className="board-speakers" aria-label="Участники и голосовая связь">
      <ul>
        {participants.map((person) => (
          <li key={person.id} className={person.speaking ? "is-speaking" : ""} title={person.name}>
            <AvatarRenderer config={{ ...defaultAvatar, ...person.avatar } as AvatarConfig} size={44} shape="circle" label={person.name} />
            <span className="board-speaker-name">{person.id === "local" ? "Вы" : person.name}</span>
          </li>
        ))}
      </ul>
      {group && !listening && !micOn && (
        <button type="button" className="btn btn-sm min-h-11 max-w-full h-auto whitespace-normal pointer-events-auto" onClick={joinVoice} title="Слушать участников без микрофона. Звук идёт напрямую между участниками.">Слушать голос</button>
      )}
      {micOn && settings.pushToTalk && (
        <button type="button" className={`btn btn-sm min-h-11 max-w-full h-auto whitespace-normal pointer-events-auto touch-none select-none ${talking ? "btn-success" : ""}`} aria-pressed={talking}
          onPointerDown={(event) => { event.currentTarget.setPointerCapture?.(event.pointerId); hold(true); }} onPointerUp={() => hold(false)} onPointerCancel={() => hold(false)} onContextMenu={(event) => event.preventDefault()}>
          {talking ? "Говорите…" : "Удерживайте, чтобы говорить (клавиша V)"}
        </button>
      )}
      <button type="button" className={`btn btn-sm min-h-11 max-w-full h-auto whitespace-normal pointer-events-auto ${micOn && !settings.pushToTalk ? "btn-success" : ""}`} aria-pressed={micOn} onClick={toggleMic} disabled={pending} title="Голосовая связь с участником доски. Запись не ведётся.">
        {pending && <span className="loading loading-spinner loading-xs" aria-hidden="true" />}
        {pending ? "Доступ к микрофону…" : micOn ? "Выключить микрофон" : "Включить микрофон"}
      </button>
      <button type="button" className="btn btn-sm btn-ghost min-h-11 max-w-full h-auto whitespace-normal pointer-events-auto" onClick={() => setSettingsOpen(true)}>Настройки микрофона</button>
      {group && (listening || micOn) && <button type="button" className="btn btn-sm btn-ghost min-h-11 max-w-full h-auto whitespace-normal pointer-events-auto" onClick={leaveVoice}>Отключить голос</button>}
      {group && participants.length > 1 && (listening || micOn) && (
        <details className="collapse collapse-arrow bg-base-200 pointer-events-auto max-w-full">
          <summary className="collapse-title min-h-11 text-sm">Громкость участников</summary>
          <ul className="collapse-content grid gap-2">
            {participants.filter((person) => person.id !== "local").map((person) => {
              const level = levels[person.id] ?? { volume: 1, muted: false };
              return (
                <li key={person.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm">{person.name}</span>
                  <input type="range" className="range range-xs w-24" min={0} max={1} step={0.05} value={level.volume} aria-label={`Громкость: ${person.name}`} onChange={(event) => setLevel(person.id, { volume: Number(event.target.value) })} />
                  <button type="button" className={`btn btn-xs ${level.muted ? "btn-warning" : "btn-ghost"}`} aria-pressed={level.muted} onClick={() => setLevel(person.id, { muted: !level.muted })}>{level.muted ? "Включить" : "Заглушить"}</button>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {group && moderator && participants.length > 1 && <button type="button" className="btn btn-sm min-h-11 max-w-full h-auto whitespace-normal pointer-events-auto" onClick={() => window.dispatchEvent(new CustomEvent("physics:mute-all"))}>Попросить выключить микрофоны</button>}
      {playBlocked && <button type="button" className="btn btn-sm min-h-11 max-w-full h-auto whitespace-normal pointer-events-auto" onClick={play}>{group ? "Включить звук участников" : "Включить звук собеседника"}</button>}
      {micError && <p className="board-speaker-error" role="alert">{micError}</p>}
    </aside>
    <MicSettings open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} onChange={changeSettings} pipeline={meter.current} getLevel={() => micLevel.current} />
    </>
  );
}
