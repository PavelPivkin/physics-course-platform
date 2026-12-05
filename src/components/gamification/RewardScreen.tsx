import { useEffect, useState, type ReactNode } from "react";
import { AchievementIcon } from "./AchievementIcon.tsx";
import { Currency } from "./Currency.tsx";
import { usePrefersReducedMotion } from "./OrbitLoader.tsx";

export interface RewardAchievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  items: Array<{ id: string; name: string; slot: string }>;
}

export type RewardTone = "win" | "draw" | "loss";

interface Props {
  tone: RewardTone;
  eyebrow: string;
  headline: string;
  subline?: string;
  lumens: number;
  impulse: number;
  achievements: RewardAchievement[];
  /** Куда ведёт «Надеть сейчас» у достижения с предметами. */
  equipHref?: string;
  /** Блок на первом экране: счёт, раунды. */
  children?: ReactNode;
  /** Кнопки последнего шага. */
  actions: ReactNode;
}

const SLOT_LABEL: Record<string, string> = {
  background: "Фон",
  frame: "Рамка",
  companion: "Спутник",
  outfit: "Одежда",
  headwear: "Головной убор",
  titleId: "Надпись",
};

/** Плавный набор числа; при `prefers-reduced-motion` число показывается сразу. */
export function useCountUp(target: number, ms = 900): number {
  const reduced = usePrefersReducedMotion();
  const [value, setValue] = useState(reduced ? target : 0);
  useEffect(() => {
    if (reduced || target <= 0) {
      setValue(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / ms);
      setValue(Math.round(target * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, ms, reduced]);
  return value;
}

function Money({ lumens, impulse }: { lumens: number; impulse: number }) {
  const shownLumens = useCountUp(lumens);
  const shownImpulse = useCountUp(impulse);
  if (!lumens && !impulse) return <p className="reward-none">Награды за этот матч нет: счёт засчитан без игры.</p>;
  return (
    <ul className="reward-money" aria-label="Награда за матч">
      {impulse > 0 && (
        <li>
          <Currency kind="impulse" amount={shownImpulse} sign />
          <span>Импульс</span>
        </li>
      )}
      {lumens > 0 && (
        <li>
          <Currency kind="lumens" amount={shownLumens} sign />
          <span>Люмены</span>
        </li>
      )}
    </ul>
  );
}

/**
 * Экран награды занимает всю высоту окна и листается шагами: итог с монетами, затем по одной
 * карточке достижения. Кнопки действий появляются на последнем шаге.
 */
export function RewardScreen({ tone, eyebrow, headline, subline, lumens, impulse, achievements, equipHref, children, actions }: Props) {
  const [step, setStep] = useState(0);
  const total = 1 + achievements.length;
  const last = step === total - 1;
  const achievement = step > 0 ? achievements[step - 1] : null;

  return (
    <section className={`reward-screen is-${tone}`} aria-label={eyebrow} aria-live="polite">
      {tone === "win" && (
        <div className="reward-sparks" aria-hidden="true">
          {Array.from({ length: 10 }, (_, index) => <i key={index} className="reward-spark" style={{ "--i": index } as React.CSSProperties} />)}
        </div>
      )}
      <div className="reward-body" key={step}>
        {!achievement ? (
          <>
            <p className="eyebrow">{eyebrow}</p>
            <h1 className="reward-headline">{headline}</h1>
            {subline && <p className="reward-subline">{subline}</p>}
            <Money lumens={lumens} impulse={impulse} />
            {children}
          </>
        ) : (
          <div className="achievement-card">
            <p className="eyebrow">Новое достижение</p>
            <div className="achievement-medal"><AchievementIcon icon={achievement.icon} size="100%" /></div>
            <h2>{achievement.title}</h2>
            <p className="reward-subline">{achievement.description}</p>
            {achievement.items.length > 0 && (
              <ul className="achievement-items" aria-label="Открыто в образе">
                {achievement.items.map((item) => (
                  <li key={item.id}>
                    <span>{SLOT_LABEL[item.slot] ?? item.slot}</span>
                    <b>{item.name}</b>
                  </li>
                ))}
              </ul>
            )}
            {equipHref && achievement.items.length > 0 && <a className="secondary-button" href={equipHref}>Надеть сейчас</a>}
          </div>
        )}
      </div>
      <div className="reward-foot">
        {total > 1 && (
          <p className="reward-dots" aria-hidden="true">
            {Array.from({ length: total }, (_, index) => <i key={index} className={index === step ? "is-on" : ""} />)}
          </p>
        )}
        {last ? (
          <div className="reward-actions">{actions}</div>
        ) : (
          <div className="reward-actions">
            <button className="primary-button" type="button" onClick={() => setStep(step + 1)}>Дальше</button>
            <button className="secondary-button" type="button" onClick={() => setStep(total - 1)}>Пропустить</button>
          </div>
        )}
      </div>
    </section>
  );
}
