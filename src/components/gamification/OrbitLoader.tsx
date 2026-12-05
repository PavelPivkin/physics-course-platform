import { useEffect, useState } from "react";

/**
 * Индикатор загрузки на основе логотипа: три орбиты и электроны, которые разгоняются и замедляются
 * по ходу орбиты (как у классического circular loader), причём у орбит разные периоды.
 * SMIL `animateMotion` с `calcMode="spline"` стабильно работает в Safari; при
 * `prefers-reduced-motion` электроны просто стоят на орбитах.
 */

const ORBIT = "M39 21 A18 7.5 0 1 1 3 21 A18 7.5 0 1 1 39 21";
const ORBITS = [
  { rotate: 0, dur: 2.4, delay: 0 },
  { rotate: 60, dur: 3.1, delay: -1.1 },
  { rotate: 120, dur: 3.9, delay: -2.3 },
] as const;
const STATIC_POINTS = [
  { x: 39, y: 21 },
  { x: 12, y: 28 },
  { x: 30, y: 28.5 },
] as const;

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)").matches : false));
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

export function OrbitLoader({ size = "lg", label }: { size?: "sm" | "lg"; label?: string }) {
  const reduced = usePrefersReducedMotion();
  return (
    <svg className={`orbit-loader is-${size}`} viewBox="0 0 42 42" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <circle className="orbit-nucleus" cx="21" cy="21" r="3.5" />
      {ORBITS.map((orbit, index) => (
        <g key={orbit.rotate} transform={`rotate(${orbit.rotate} 21 21)`}>
          <ellipse className="orbit-path" cx="21" cy="21" rx="18" ry="7.5" />
          {reduced ? (
            <circle className="orbit-electron" cx={STATIC_POINTS[index].x} cy={STATIC_POINTS[index].y} r="2" />
          ) : (
            <circle className="orbit-electron" r="2">
              <animateMotion
                path={ORBIT}
                dur={`${orbit.dur}s`}
                begin={`${orbit.delay}s`}
                repeatCount="indefinite"
                calcMode="spline"
                keyPoints="0;1"
                keyTimes="0;1"
                keySplines=".4 .2 .6 .8"
              />
            </circle>
          )}
        </g>
      ))}
    </svg>
  );
}

/** Малый индикатор в углу экрана: для фоновых действий (проверка ответа, повторная отправка). */
export function CornerLoader({ label = "Загрузка" }: { label?: string }) {
  return (
    <span className="corner-loader" role="status" aria-live="polite">
      <OrbitLoader size="sm" />
      <span className="visually-hidden">{label}</span>
    </span>
  );
}
