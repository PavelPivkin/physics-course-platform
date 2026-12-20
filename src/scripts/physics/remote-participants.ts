import type { Ephemeral, GroupMember, GroupRole } from "../../lib/boards/group-protocol.ts";
import type { FieldPreview } from "./board-preview.ts";

type Point = { x: number; y: number };

/** Цвета чужих курсоров из палитры STYLE_GUIDE: преподаватель всегда оранжевый, остальные — по слоту (слот у всех участников один). */
export const TEACHER_COLOR = "#ff401c";
export const PARTICIPANT_COLORS = ["#ffffff", "#ff8a6b", "#c9dcfb", "#9eb0c4", "#8fbbf8", "#ffd1c4", "#4a7fd4"] as const;
export const colorForSlot = (slot: number, role: GroupRole = "student") => role === "teacher" ? TEACHER_COLOR : PARTICIPANT_COLORS[Math.abs(slot) % PARTICIPANT_COLORS.length];

const TRAIL_MS = 1200;
const TRAIL_MAX = 140;
const CURSOR_FADE_MS = 10_000;
const INK_TTL_MS = 4000;
const FIELD_TTL_MS = 5000;
const MAX_INK_NUMBERS = 2400 * 3;
/** На экране одновременно не больше трёх чужих «подсказок» за краем и трёх пузырей ввода: больше человек не прочитает. */
export const MAX_EDGE_MARKERS = 3;
export const MAX_FIELD_BUBBLES = 3;

export interface RemoteView {
  slot: number;
  label: string;
  color: string;
  cursor: Point | null;
  trail: Array<Point & { opacity: number; breakBefore: boolean }>;
  speaking: boolean;
  lastAt: number;
}
export interface RemoteInkView { slot: number; points: number[]; color: string }
export interface RemoteFieldView { slot: number; label: string; color: string; field: FieldPreview }

interface Entry {
  slot: number; userId: string; name: string; role: GroupRole; color: string; speaking: boolean;
  target: Point | null; shown: Point | null; drawing: boolean; stroke: number; lastAt: number;
  trail: Array<Point & { createdAt: number; strokeId: number }>;
  ink: { pts: number[]; color?: string; expires: number; broken: boolean } | null;
  field: { value: FieldPreview; expires: number } | null;
}

const fresh = (slot: number): Entry => ({
  slot, userId: "", name: "Участник", role: "participant", color: colorForSlot(slot), speaking: false,
  target: null, shown: null, drawing: false, stroke: 0, lastAt: 0, trail: [], ink: null, field: null,
});

/** Подпись у курсора: учитель и ученик — по роли, остальные — по имени. */
export function remoteLabel(entry: Pick<Entry, "name" | "role">, ambiguous = false) {
  const base = entry.role === "teacher" ? "Учитель" : entry.name || "Участник";
  return ambiguous && entry.role === "teacher" ? `${base} ${entry.name}`.trim() : base;
}

/**
 * Реестр удалённых участников доски: курсоры, следы указки, предпросмотр штрихов и полей ввода.
 * Один и тот же для парного режима (один собеседник, слот 0) и для группы (до 7 чужих слотов).
 * Не знает ни про сеть, ни про Konva: получает данные и по запросу отдаёт то, что нужно нарисовать.
 */
export class RemoteParticipants {
  private entries = new Map<number, Entry>();
  private lastFrame = 0;
  private readonly now: () => number;

  constructor(now: () => number = () => performance.now()) { this.now = now; }

  get size() { return this.entries.size; }
  slots() { return [...this.entries.keys()]; }
  identity(slot: number) { const entry = this.entries.get(slot); return entry ? { slot, userId: entry.userId, name: entry.name, role: entry.role, color: entry.color } : null; }

  /** Состав комнаты от сервера: имя, роль и цвет берутся оттуда, а не из сообщений участников. */
  setRoster(members: readonly Pick<GroupMember, "slot" | "userId" | "name" | "role" | "online">[], selfSlot: number) {
    const present = new Set<number>();
    for (const member of members) {
      if (member.slot === selfSlot) continue;
      present.add(member.slot);
      const entry = this.entries.get(member.slot) ?? fresh(member.slot);
      if (entry.userId && entry.userId !== member.userId) Object.assign(entry, fresh(member.slot));
      entry.userId = member.userId; entry.name = member.name; entry.role = member.role; entry.color = colorForSlot(member.slot, member.role);
      if (!member.online) this.dropTransient(entry);
      this.entries.set(member.slot, entry);
    }
    for (const slot of [...this.entries.keys()]) if (!present.has(slot)) this.entries.delete(slot);
  }

  /** Парный режим: единственный собеседник занимает слот 0. */
  setPeer(profile: { name: string; role?: GroupRole; color?: string } | null) {
    if (!profile) { this.entries.delete(0); return; }
    const entry = this.entries.get(0) ?? fresh(0);
    entry.name = profile.name; entry.role = profile.role ?? "participant"; entry.color = profile.color ?? colorForSlot(0, entry.role);
    this.entries.set(0, entry);
  }

  private dropTransient(entry: Entry) { entry.target = entry.shown = null; entry.drawing = false; entry.trail = []; entry.ink = null; entry.field = null; entry.speaking = false; }

  remove(slot: number) { this.entries.delete(slot); }
  /** Сессия закончилась: список участников сохраняется только в сервере, здесь остаётся пусто. */
  clear() { this.entries.clear(); }

  /** Эфемерное сообщение участника (данные уже очищены сервером, но границы проверяем ещё раз). */
  apply(slot: number, message: Ephemeral, at = this.now()) {
    const entry = this.entries.get(slot) ?? this.createPlaceholder(slot);
    switch (message.k) {
      case "cur": return this.moveCursor(entry, { x: message.x, y: message.y }, message.d === 1, message.s === 1, at);
      case "ink": return this.applyInk(entry, message.pts, message.from, message.color, at);
      case "field": entry.field = message.field ? { value: message.field as unknown as FieldPreview, expires: at + FIELD_TTL_MS } : null; entry.lastAt = at; return;
      case "pres": entry.speaking = message.speaking; return;
    }
  }

  /** Парный режим: курсор приходит отдельным сообщением. */
  moveCursor(entryOrSlot: Entry | number, point: Point, drawing: boolean, strokeStart: boolean, at = this.now()) {
    const entry = typeof entryOrSlot === "number" ? (this.entries.get(entryOrSlot) ?? this.createPlaceholder(entryOrSlot)) : entryOrSlot;
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || Math.abs(point.x) > 1e7 || Math.abs(point.y) > 1e7) return;
    entry.target = point; entry.shown ??= { ...point }; entry.lastAt = at;
    if (drawing && (strokeStart || !entry.drawing)) entry.stroke += 1;
    entry.drawing = drawing;
    if (drawing) {
      const last = entry.trail.at(-1);
      if (!last || Math.hypot(point.x - last.x, point.y - last.y) >= 2) {
        entry.trail.push({ ...point, createdAt: at, strokeId: entry.stroke });
        if (entry.trail.length > TRAIL_MAX) entry.trail.splice(0, entry.trail.length - TRAIL_MAX);
      }
    }
  }
  hideCursor(slot: number) { const entry = this.entries.get(slot); if (entry) { entry.target = entry.shown = null; entry.drawing = false; entry.trail = []; } }

  /** Дельты штриха: `from` — смещение первого числа в полном списке; пропуск кадра обрывает предпросмотр до конца штриха. */
  private applyInk(entry: Entry, points: number[] | null, from: number, color: string | undefined, at: number) {
    entry.lastAt = at;
    if (points === null) { entry.ink = null; return; }
    if (from === 0 || !entry.ink) {
      if (from !== 0) return; // потеряно начало
      entry.ink = { pts: points.slice(0, MAX_INK_NUMBERS), color, expires: at + INK_TTL_MS, broken: false };
      return;
    }
    if (entry.ink.broken || from !== entry.ink.pts.length) { entry.ink.broken = true; return; }
    if (entry.ink.pts.length + points.length > MAX_INK_NUMBERS) return;
    for (const value of points) entry.ink.pts.push(value);
    entry.ink.expires = at + INK_TTL_MS;
    if (color) entry.ink.color = color;
  }
  /** Парный режим: полный (прореженный) список точек каждый раз. */
  setInkFull(slot: number, points: number[] | null, color?: string, at = this.now()) {
    const entry = this.entries.get(slot) ?? this.createPlaceholder(slot);
    entry.ink = points ? { pts: points, color, expires: at + INK_TTL_MS, broken: false } : null;
  }
  setField(slot: number, field: FieldPreview | null, at = this.now()) {
    const entry = this.entries.get(slot) ?? this.createPlaceholder(slot);
    entry.field = field ? { value: field, expires: at + FIELD_TTL_MS } : null;
  }
  setSpeaking(slot: number, speaking: boolean) { const entry = this.entries.get(slot); if (entry) entry.speaking = speaking; }

  private createPlaceholder(slot: number) { const entry = fresh(slot); this.entries.set(slot, entry); return entry; }

  /**
   * Кадр отрисовки: интерполированные курсоры (приходят ~15 раз в секунду, рисуются на 60), следы и подсказки.
   * `isOutside` — вышел ли курсор за экран: таких показываем не больше `MAX_EDGE_MARKERS`, самых свежих.
   */
  frame(options: { isOutside?: (point: Point) => boolean } = {}) {
    const now = this.now();
    const dt = this.lastFrame ? Math.min(100, now - this.lastFrame) : 16;
    this.lastFrame = now;
    const smoothing = 1 - Math.exp(-dt / 55);
    const duplicateNames = new Map<string, number>();
    for (const entry of this.entries.values()) duplicateNames.set(entry.name, (duplicateNames.get(entry.name) ?? 0) + 1);
    let animating = false;
    const views: RemoteView[] = [];
    const inks: RemoteInkView[] = [];
    const fields: RemoteFieldView[] = [];
    for (const entry of this.entries.values()) {
      entry.trail = entry.trail.filter((point) => now - point.createdAt < TRAIL_MS);
      if (entry.ink && now > entry.ink.expires) entry.ink = null;
      if (entry.field && now > entry.field.expires) entry.field = null;
      const label = remoteLabel(entry, (duplicateNames.get(entry.name) ?? 0) > 1);
      const stale = entry.lastAt && now - entry.lastAt > CURSOR_FADE_MS;
      if (entry.target && entry.shown && !stale) {
        const dx = entry.target.x - entry.shown.x, dy = entry.target.y - entry.shown.y;
        if (Math.abs(dx) + Math.abs(dy) > 0.25) { entry.shown = { x: entry.shown.x + dx * smoothing, y: entry.shown.y + dy * smoothing }; animating = true; }
        else entry.shown = { ...entry.target };
      }
      if (entry.trail.length) animating = true;
      const trail = entry.trail.map((point, index, all) => ({
        x: point.x, y: point.y, opacity: Math.max(0, Math.min(1, 1 - (now - point.createdAt) / TRAIL_MS)),
        breakBefore: index === 0 || all[index - 1].strokeId !== point.strokeId,
      }));
      views.push({ slot: entry.slot, label, color: entry.color, cursor: stale ? null : entry.shown ? { ...entry.shown } : null, trail, speaking: entry.speaking, lastAt: entry.lastAt });
      if (entry.ink) inks.push({ slot: entry.slot, points: entry.ink.pts, color: entry.ink.color && /^#[0-9a-f]{6}$/i.test(entry.ink.color) ? entry.ink.color : entry.color });
      if (entry.field) fields.push({ slot: entry.slot, label, color: entry.color, field: entry.field.value });
    }
    const remotes = options.isOutside ? limitOffscreen(views, options.isOutside) : views;
    fields.sort((a, b) => (this.entries.get(b.slot)?.field?.expires ?? 0) - (this.entries.get(a.slot)?.field?.expires ?? 0));
    return { remotes, inks, fields: fields.slice(0, MAX_FIELD_BUBBLES), animating };
  }

  /** Нужен ли ещё кадр (идёт сглаживание или угасает след). */
  get active() { for (const entry of this.entries.values()) if (entry.trail.length || entry.ink || entry.field || (entry.target && entry.shown && Math.abs(entry.target.x - entry.shown.x) + Math.abs(entry.target.y - entry.shown.y) > 0.25)) return true; return false; }
}

/** Оставляет видимые курсоры и не больше `limit` внешних (по свежести): иначе у края экрана собирается куча меток. */
export function limitOffscreen(views: RemoteView[], isOutside: (point: Point) => boolean, limit = MAX_EDGE_MARKERS) {
  const outside = views.filter((view) => view.cursor && isOutside(view.cursor)).sort((a, b) => b.lastAt - a.lastAt);
  const hidden = new Set(outside.slice(limit).map((view) => view.slot));
  return views.map((view) => hidden.has(view.slot) ? { ...view, cursor: null } : view);
}
