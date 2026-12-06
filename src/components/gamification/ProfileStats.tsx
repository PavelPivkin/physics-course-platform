import { useEffect, useRef, useState, type ReactNode } from "react";
import { STREAK_FREEZE_MAX } from "../../data/avatarCatalog.ts";
import { pluralRu } from "../../lib/gamification/currency.ts";
import { streakStartedOn, type StreakStatus } from "../../lib/gamification/economy.ts";
import type { ProgressState } from "../../types/gamification.ts";
import { FlameIcon, ImpulseIcon, LumenIcon } from "./PlayerHud.tsx";

const number = new Intl.NumberFormat("ru-RU");

function canHoverFine(): boolean {
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

function days(count: number): string {
  return `${number.format(count)} ${pluralRu(count, "день", "дня", "дней")}`;
}

function formatDayMonth(key: string): string {
  const [, month, day] = key.split("-");
  return `${day}.${month}`;
}

type TipRow = { label: string; text: string };

function StatTip({
  id,
  open,
  onToggle,
  icon,
  title,
  value,
  desc,
  tone,
  rows,
}: {
  id: string;
  open: boolean;
  onToggle: () => void;
  icon: ReactNode;
  title: string;
  value: string;
  desc?: string;
  tone?: string;
  rows: TipRow[];
}) {
  const align = id === "streak" ? "tooltip-start" : id === "lumens" ? "tooltip-end" : "";
  const spoken = [desc, ...rows.map((row) => `${row.label}: ${row.text}`)].filter(Boolean).join(". ");

  return (
    <button
      type="button"
      className={`stat tooltip tooltip-bottom is-${id} ${align} ${open ? "tooltip-open" : ""} ${tone ?? ""}`.trim()}
      aria-expanded={open}
      aria-label={`${title}: ${value}. ${spoken}`}
      onClick={() => {
        if (!canHoverFine()) onToggle();
      }}
    >
      <span className="tooltip-content" aria-hidden="true">
        <span className="profile-stat-tip">
          {rows.map((row) => (
            <span key={row.label} className="profile-stat-tip-row">
              <span className="profile-stat-tip-label">{row.label}</span>
              <span className="profile-stat-tip-text">{row.text}</span>
            </span>
          ))}
        </span>
      </span>
      <span className="stat-figure" aria-hidden="true">{icon}</span>
      <span className="stat-title">{title}</span>
      <span className="stat-value">{value}</span>
      {desc ? <span className="stat-desc">{desc}</span> : null}
    </button>
  );
}

/** Три показателя профиля: серия, Импульс, Люмены. Подсказка — по наведению или нажатию. */
export default function ProfileStats({ progress, streak, now }: { progress: ProgressState; streak: StreakStatus; now?: Date }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      setOpen(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = (id: string) => setOpen((current) => (current === id ? null : id));
  const started = streakStartedOn(progress, now);
  const streakDesc = started ? `с ${formatDayMonth(started)}` : undefined;

  return (
    <div ref={rootRef} className="stats profile-stats" aria-label="Показатели">
      <StatTip
        id="streak"
        open={open === "streak"}
        onToggle={() => toggle("streak")}
        icon={<FlameIcon />}
        title="Серия"
        value={`${number.format(streak.current)} дн.`}
        desc={streakDesc}
        tone={streak.state !== "none" ? `is-${streak.state}` : undefined}
        rows={[
          { label: "Рекорд", text: days(progress.longestStreak) },
          { label: "Как оформить серию", text: "Решайте 5 тестов или «Пятиминутку» за день" },
          { label: "Награда", text: "Люмены и предметы" },
        ]}
      />
      <StatTip
        id="impulse"
        open={open === "impulse"}
        onToggle={() => toggle("impulse")}
        icon={<ImpulseIcon />}
        title="Импульс"
        value={number.format(progress.totalImpulse)}
        rows={[
          { label: "За неделю", text: number.format(progress.weeklyImpulse) },
          { label: "Зачем", text: "Импульс за неделю — это место в лиге" },
          { label: "Как копить", text: "Проходите тесты, решайте задачи на сайте и в интесиве" },
        ]}
      />
      <StatTip
        id="lumens"
        open={open === "lumens"}
        onToggle={() => toggle("lumens")}
        icon={<LumenIcon />}
        title="Люмены"
        value={number.format(progress.lumens)}
        rows={[
          { label: "Люмены", text: "- ваша валюта на предметы и заморозки серии" },
          { label: "Как получить", text: "Решайте физику САМИ на ежедневно платформе " },
          { label: "Заморозки", text: `${progress.streakFreezes} из ${STREAK_FREEZE_MAX}` },
        ]}
      />
    </div>
  );
}
