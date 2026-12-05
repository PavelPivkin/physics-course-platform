import { useEffect, useState, type ReactNode } from "react";
import type { MicroTip } from "../../data/microTips.ts";
import { chooseTip, markTipShown } from "../../lib/tips/store.ts";
import { OrbitLoader } from "./OrbitLoader.tsx";

interface Props {
  /** Что происходит: «Подготовка раунда». */
  label: string;
  /** Уточнение под заголовком: тема раунда, имя соперника. */
  detail?: string;
  /** Узел карты для подбора карточки по теме сессии. */
  nodeId?: string;
  /** Для вошедшего игрока история карточек хранится по `userId`. */
  userId?: string | null;
  /** Дополнительный блок над карточкой (например, аватары соперников). */
  children?: ReactNode;
}

/**
 * Учебная пауза: орбитальный индикатор и одно законченное утверждение. Вопроса, ввода и поэтапного
 * раскрытия нет: текст виден сразу. Показ записывается для интервального повторения и не считается попыткой.
 */
export function LoadingScreen({ label, detail, nodeId, userId, children }: Props) {
  const [tip] = useState<MicroTip | null>(() => chooseTip(userId, nodeId));
  useEffect(() => {
    if (tip) markTipShown(tip.tipId, userId);
  }, [tip, userId]);

  return (
    <section className="loading-screen" role="status" aria-live="polite" aria-busy="true" aria-label={label}>
      <div className="loading-head">
        <p className="eyebrow">{label}</p>
        {detail && <h1>{detail}</h1>}
      </div>
      {children}
      <div className="loading-orbit">
        <OrbitLoader size="lg" />
      </div>
      {tip && (
        <figure className="loading-tip">
          <figcaption className="eyebrow">Полезно помнить</figcaption>
          <blockquote>{tip.text}</blockquote>
        </figure>
      )}
    </section>
  );
}
