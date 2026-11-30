import type { ReactNode } from "react";
import { lineColor, shadeColor } from "../../../lib/gamification/avatarColor.ts";

/** Цвет зрачков, ресниц и самых глубоких теней — единственный «почти чёрный» в стиле. */
export const INK = "#2a1d24";
/** Толщина контура в системе координат 200×200: тонкий и равномерный. */
export const LINE_W = 2.4;

interface CelProps {
  /** Уникальный id клип-пути в пределах SVG. */
  id: string;
  d: string;
  fill: string;
  w?: number;
  /** Смещение «освещённой» заливки; открывшийся край получает тень. */
  dx?: number;
  dy?: number;
  shadow?: boolean;
}

/**
 * Фигура с цветным контуром и одним жёстким уровнем тени (цел-шейдинг).
 * Контур рисуется подложкой толщиной 2w, поэтому видна только внешняя половина — линии ровные.
 */
export function Cel({ id, d, fill, w = LINE_W, dx = -5, dy = -4, shadow = true }: CelProps): ReactNode {
  const line = lineColor(fill);
  const { shade } = shadeColor(fill);
  return (
    <g>
      <path d={d} fill={line} stroke={line} strokeWidth={w * 2} strokeLinejoin="round" strokeLinecap="round" />
      <path d={d} fill={shadow ? shade : fill} />
      {shadow && (
        <>
          <clipPath id={id}><path d={d} /></clipPath>
          <g clipPath={`url(#${id})`}><path d={d} fill={fill} transform={`translate(${dx} ${dy})`} /></g>
        </>
      )}
    </g>
  );
}

type Circle = readonly [number, number, number];

/** Облако из кругов: общий контур по силуэту и общая тень (для кудрей, пучка, пушистой копны). */
export function Blob({ id, circles, fill, w = LINE_W, dx = -4, dy = -4 }: { id: string; circles: readonly Circle[]; fill: string; w?: number; dx?: number; dy?: number }): ReactNode {
  const line = lineColor(fill);
  const { shade } = shadeColor(fill);
  const draw = (props: Record<string, string | number>) =>
    circles.map(([cx, cy, r]) => <circle key={`${cx}-${cy}-${r}`} cx={cx} cy={cy} r={r} {...props} />);
  return (
    <g>
      <g fill={line} stroke={line} strokeWidth={w * 2}>{draw({})}</g>
      <g fill={shade}>{draw({})}</g>
      <clipPath id={id}>{draw({})}</clipPath>
      <g clipPath={`url(#${id})`}>
        <g fill={fill} transform={`translate(${dx} ${dy})`}>{draw({})}</g>
      </g>
    </g>
  );
}

/** Контурная линия цвета, производного от заливки (брови, складки, швы). */
export function lineProps(fill: string, width = 2, extra: Record<string, string | number> = {}): Record<string, string | number> {
  return { fill: "none", stroke: lineColor(fill), strokeWidth: width, strokeLinecap: "round", strokeLinejoin: "round", ...extra };
}
