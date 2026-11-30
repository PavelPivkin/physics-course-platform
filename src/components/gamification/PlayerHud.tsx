import { streakStatus } from "../../lib/gamification/economy.ts";
import { getStore } from "../../lib/gamification/client.ts";
import { AvatarRenderer } from "./AvatarRenderer.tsx";
import { CurrencyIcon } from "./Currency.tsx";
import { usePlayer } from "./usePlayer.ts";

const number = new Intl.NumberFormat("ru-RU");

export const FlameIcon = () => <CurrencyIcon kind="streak" className="hud-icon" />;
export const LumenIcon = () => <CurrencyIcon kind="lumens" className="hud-icon" />;
export const ImpulseIcon = () => <CurrencyIcon kind="impulse" className="hud-icon" />;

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
