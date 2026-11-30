import type { ReactNode } from "react";
import { lineColor } from "../../../lib/gamification/avatarColor.ts";
import { Blob, Cel } from "./shapes.tsx";

/** Причёски, которые торчат выше головного убора и поэтому заменяются на плоскую чёлку. */
const TALL_STYLES = new Set(["hair-spiky", "hair-curly", "hair-bun"]);

export function effectiveHairStyle(id: string, hatted: boolean): string {
  return hatted && TALL_STYLES.has(id) ? "hair-short" : id;
}

/** Задний слой: то, что находится позади головы и шеи. */
export function HairBack({ id, color, uid, hatted }: { id: string; color: string; uid: string; hatted: boolean }): ReactNode {
  if (hatted && TALL_STYLES.has(id)) return null;
  switch (id) {
    case "hair-long":
      return (
        <Cel
          id={`${uid}-hb`}
          fill={color}
          d="M47 94 C36 44 70 27 100 27 C130 27 164 44 153 94 C158 120 154 146 168 166 C148 174 130 164 126 152 L74 152 C70 164 52 174 32 166 C46 146 42 120 47 94 Z"
        />
      );
    case "hair-bob":
      return (
        <Cel
          id={`${uid}-hb`}
          fill={color}
          d="M45 96 C38 48 68 29 100 29 C132 29 162 48 155 96 C157 114 154 130 152 140 L132 134 L68 134 L48 140 C46 130 43 114 45 96 Z"
        />
      );
    case "hair-curly":
      return (
        <Blob
          id={`${uid}-hb`}
          fill={color}
          circles={[[58, 78, 20], [46, 100, 15], [154, 100, 15], [142, 78, 20], [78, 48, 22], [100, 40, 24], [122, 48, 22], [66, 58, 18], [134, 58, 18]]}
        />
      );
    case "hair-bun":
      return <Blob id={`${uid}-hb`} fill={color} circles={[[100, 26, 17]]} />;
    default:
      return null;
  }
}

/** Передний слой: чёлка и верх. Контуры идут крупными монолитными массами с 2–3 прядями. */
export function HairFront({ id, color, uid }: { id: string; color: string; uid: string }): ReactNode {
  const fid = `${uid}-hf`;
  switch (id) {
    case "hair-long":
      return (
        <Cel
          id={fid}
          fill={color}
          d="M49 90 C44 54 66 35 100 35 C134 35 156 54 151 90 C148 76 138 66 124 63 C116 72 104 71 98 62 C90 70 76 72 70 64 C60 70 53 78 49 90 Z"
        />
      );
    case "hair-bob":
      return (
        <Cel
          id={fid}
          fill={color}
          d="M49 92 C46 56 66 36 100 36 C134 36 154 56 151 92 C150 76 144 66 132 64 L68 64 C56 66 50 76 49 92 Z"
        />
      );
    case "hair-curly":
      return <Blob id={fid} fill={color} circles={[[72, 58, 15], [92, 50, 16], [112, 50, 16], [130, 58, 15], [100, 40, 15], [58, 74, 11], [143, 74, 11]]} />;
    case "hair-bun":
      return (
        <Cel
          id={fid}
          fill={color}
          d="M50 86 C46 54 66 36 100 36 C134 36 154 54 150 86 C142 68 126 60 100 60 C74 60 58 68 50 86 Z"
        />
      );
    case "hair-buzz":
      return (
        <Cel
          id={fid}
          fill={color}
          d="M53 78 C50 52 72 41 100 41 C128 41 150 52 147 78 C140 66 124 58 100 58 C76 58 60 66 53 78 Z"
        />
      );
    case "hair-spiky":
      return (
        <Cel
          id={fid}
          fill={color}
          d="M50 82 C45 68 49 56 56 50 L50 30 L70 42 L76 16 L92 38 L104 10 L116 38 L132 16 L136 42 L152 28 L146 52 C154 60 154 72 150 82 C142 68 126 62 100 62 C74 62 58 68 50 82 Z"
        />
      );
    case "hair-bald":
      return (
        <g>
          <Cel id={`${fid}-l`} fill={color} d="M54 98 C38 96 36 76 46 66 C52 58 62 60 58 72 C64 80 62 92 54 98 Z" />
          <Cel id={`${fid}-r`} fill={color} d="M146 98 C162 96 164 76 154 66 C148 58 138 60 142 72 C136 80 138 92 146 98 Z" />
          <g fill="none" stroke={lineColor(color)} strokeWidth="2.2" strokeLinecap="round">
            <path d="M92 41 Q94 33 91 29" /><path d="M100 40 Q101 31 100 26" /><path d="M108 41 Q107 34 110 29" />
          </g>
        </g>
      );
    case "hair-part":
      return (
        <g>
          <Cel
            id={fid}
            fill={color}
            d="M49 86 C45 54 66 37 100 35 C136 37 155 54 151 86 C148 70 140 59 128 56 C122 62 112 61 106 53 C98 64 78 62 68 68 C58 72 52 78 49 86 Z"
          />
          <path d="M106 53 Q100 44 98 37" fill="none" stroke={lineColor(color)} strokeWidth="2" strokeLinecap="round" />
        </g>
      );
    default:
      return (
        <g>
          <Cel
            id={fid}
            fill={color}
            d="M49 86 C43 54 62 34 100 33 C138 34 157 54 151 86 C147 74 141 66 133 64 C124 68 113 64 107 57 C99 66 84 68 74 62 C66 66 55 72 49 86 Z"
          />
          <Cel id={`${fid}-tuft`} fill={color} d="M92 38 C86 24 102 18 114 27 C106 27 104 33 108 40 Z" />
        </g>
      );
  }
}
