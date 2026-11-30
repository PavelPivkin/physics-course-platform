import { streakStatus } from "../../lib/gamification/economy.ts";
import { getStore } from "../../lib/gamification/client.ts";
import { AvatarRenderer } from "./AvatarRenderer.tsx";
import { usePlayer } from "./usePlayer.ts";

const number = new Intl.NumberFormat("ru-RU");

export function FlameIcon() {
  return (
    <svg className="hud-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.2 2-4.2.2 1.4.8 2.2 1.6 2.6C10.2 7.6 10.6 4.6 12 2Z" />
    </svg>
  );
}

export function LumenIcon() {
  return (
    <svg className="hud-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" />
    </svg>
  );
}

export function ImpulseIcon() {
  return (
    <svg className="hud-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />
    </svg>
  );
}

/** Компактная панель игрока в шапке: серия, Импульс, Люмены и мини-аватар со ссылкой на профиль. */
export default function PlayerHud({ base }: { base: string }) {
  const player = usePlayer();
  const { progress } = player;
  const streak = streakStatus(progress, getStore().now());
  const href = `${base}profile/`;

  return (
    <a
      className="player-hud"
      href={href}
      aria-label={`Профиль: серия ${streak.current} дн., ${progress.lumens} люменов, ${progress.totalImpulse} импульса`}
    >
      <span className={`hud-stat hud-streak is-${streak.state}`} title="Серия дней">
        <FlameIcon />
        <b>{streak.current}</b>
      </span>
      <span className="hud-stat hud-impulse" title="Импульс">
        <ImpulseIcon />
        <b>{number.format(progress.totalImpulse)}</b>
      </span>
      <span className="hud-stat hud-lumens" title="Люмены">
        <LumenIcon />
        <b>{number.format(progress.lumens)}</b>
      </span>
      <AvatarRenderer config={player.avatar} size={36} shape="circle" label={`Аватар: ${player.profile.displayName}`} />
    </a>
  );
}
