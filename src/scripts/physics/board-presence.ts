/**
 * Присутствие участников на доске: имя, аватар и «говорит сейчас».
 * Данные идут по тому же P2P-каналу, что и сцена; сервер их не видит.
 */

export interface PresenceProfile {
  role?: "teacher" | "student" | "participant";
  name: string;
  avatar: Record<string, string>;
}

export interface PresenceParticipant extends PresenceProfile {
  /** `local`, `remote` в паре; в группе `slot-N` у остальных. */
  id: string;
  speaking: boolean;
}

export interface BoardPresenceOptions {
  /** Отправить сообщение собеседнику; false, если канал закрыт. */
  send: (message: Record<string, unknown>) => boolean;
  /** Сообщить интерфейсу актуальный список участников. */
  emit: (participants: PresenceParticipant[]) => void;
  profile: () => PresenceProfile;
}

const AVATAR_KEYS = ["headShape", "skinTone", "hairStyle", "hairColor", "eyes", "nose", "mouth", "face", "eyewear", "headwear", "outfit", "background", "frame", "companion", "titleId"];

/** Чужие данные нельзя доверять: оставляем только известные поля с короткими строками. */
export function sanitizePresenceAvatar(raw: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return result;
  for (const key of AVATAR_KEYS) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === "string" && /^[a-z0-9_-]{1,24}$/i.test(value)) result[key] = value;
  }
  return result;
}

export function sanitizePresenceName(raw: unknown): string {
  const clean = String(raw ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
  return clean || "Участник";
}

export class BoardPresence {
  private readonly options: BoardPresenceOptions;
  private sessionActive = false;
  private localSpeaking = false;
  private remote: PresenceParticipant | null = null;

  constructor(options: BoardPresenceOptions) {
    this.options = options;
  }

  /** Сессия началась (ждём собеседника или он подключён) или закончилась. */
  setSessionActive(active: boolean) {
    if (this.sessionActive === active) return;
    this.sessionActive = active;
    if (!active) this.remote = null;
    this.publish();
  }

  /** Канал данных открылся: представляемся собеседнику. */
  channelOpened() {
    this.sessionActive = true;
    this.sendPresence();
    this.publish();
  }

  peerLeft() {
    this.remote = null;
    this.publish();
  }

  setLocalSpeaking(speaking: boolean) {
    if (this.localSpeaking === speaking) return;
    this.localSpeaking = speaking;
    this.sendPresence();
    this.publish();
  }

  /** Возвращает true, если сообщение — `presence` и обработано. */
  handleMessage(message: Record<string, unknown>): boolean {
    if (message.type !== "presence") return false;
    this.remote = {
      id: "remote",
      role: message.role === "teacher" || message.role === "student" ? message.role : "participant",
      name: sanitizePresenceName(message.name),
      avatar: sanitizePresenceAvatar(message.avatar),
      speaking: message.speaking === true,
    };
    // Собеседник представился первым — отвечаем тем же, чтобы он увидел нас.
    if (message.hello === true) this.sendPresence();
    this.publish();
    return true;
  }

  participants(): PresenceParticipant[] {
    if (!this.sessionActive) return [];
    const profile = this.options.profile();
    const local: PresenceParticipant = { id: "local", role: profile.role, name: profile.name, avatar: profile.avatar, speaking: this.localSpeaking };
    return this.remote ? [local, this.remote] : [local];
  }

  private sendPresence() {
    const profile = this.options.profile();
    this.options.send({ type: "presence", hello: this.remote === null, role: profile.role, name: profile.name, avatar: profile.avatar, speaking: this.localSpeaking });
  }

  private publish() {
    this.options.emit(this.participants());
  }
}

export function participantLabel(profile?: PresenceProfile) {
  return profile?.role === "teacher" ? "Учитель" : profile?.role === "student" ? "Ученик" : profile?.name || "Участник";
}
