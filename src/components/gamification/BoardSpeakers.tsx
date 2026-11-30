import { useEffect, useRef, useState } from "react";
import { defaultAvatar } from "../../data/avatarCatalog.ts";
import { createSpeakingDetector, startMicMeter, type MicMeter } from "../../scripts/physics/speaker-detector.ts";
import type { PresenceParticipant } from "../../scripts/physics/board-presence.ts";
import type { AvatarConfig } from "../../types/gamification.ts";
import { AvatarRenderer } from "./AvatarRenderer.tsx";

/**
 * Круглые аватары участников на физической доске с подсветкой говорящего.
 * Список приходит от доски событием `physics:board-participants`; микрофон нужен только для замера громкости.
 */
export default function BoardSpeakers() {
  const [participants, setParticipants] = useState<PresenceParticipant[]>([]);
  const [micOn, setMicOn] = useState(false);
  const [micError, setMicError] = useState("");
  const meter = useRef<MicMeter | null>(null);

  useEffect(() => {
    const onParticipants = (event: Event) => {
      const list = (event as CustomEvent<{ participants?: PresenceParticipant[] }>).detail?.participants;
      setParticipants(Array.isArray(list) ? list : []);
    };
    window.addEventListener("physics:board-participants", onParticipants);
    return () => window.removeEventListener("physics:board-participants", onParticipants);
  }, []);

  const emitSpeaking = (speaking: boolean) => {
    window.dispatchEvent(new CustomEvent("physics:local-speaking", { detail: { speaking } }));
  };

  const stopMic = () => {
    meter.current?.stop();
    meter.current = null;
    setMicOn(false);
    emitSpeaking(false);
  };

  const toggleMic = async () => {
    if (micOn) return stopMic();
    setMicError("");
    try {
      const detector = createSpeakingDetector();
      let last = false;
      meter.current = await startMicMeter((level) => {
        const speaking = detector.update(level, performance.now());
        if (speaking !== last) {
          last = speaking;
          emitSpeaking(speaking);
        }
      });
      setMicOn(true);
    } catch {
      setMicError("Нет доступа к микрофону");
    }
  };

  // Сессия закончилась — микрофон выключаем сами.
  useEffect(() => {
    if (!participants.length && meter.current) stopMic();
  }, [participants.length]);

  useEffect(() => () => meter.current?.stop(), []);

  if (!participants.length) return null;

  return (
    <aside className="board-speakers" aria-label="Участники урока">
      <ul>
        {participants.map((person) => (
          <li key={person.id} className={person.speaking ? "is-speaking" : ""} title={person.name}>
            <AvatarRenderer config={{ ...defaultAvatar, ...person.avatar } as AvatarConfig} size={44} shape="circle" label={person.name} />
            <span className="board-speaker-name">{person.id === "local" ? "Вы" : person.name}</span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className={`board-speaker-mic${micOn ? " is-on" : ""}`}
        aria-pressed={micOn}
        onClick={toggleMic}
        title="Подсвечивать, когда вы говорите. Звук не записывается и не передаётся — измеряется только громкость."
      >
        {micOn ? "Подсветка вкл" : "Подсветка речи"}
      </button>
      {micError && <p className="board-speaker-error" role="alert">{micError}</p>}
    </aside>
  );
}
