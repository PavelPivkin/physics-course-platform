import { useId } from "react";
import { avatarItemById, defaultAvatar } from "../../data/avatarCatalog.ts";
import { AVATAR_VIEW, CARD_RADIUS, CIRCLE_RADIUS } from "../../lib/gamification/avatarGeometry.ts";
import { lineColor, shadeColor } from "../../lib/gamification/avatarColor.ts";
import type { AvatarConfig } from "../../types/gamification.ts";
import { Brows, Ears, Eyes, FaceDetail, HeadShape, Mouth, Nose } from "./avatar/face.tsx";
import { effectiveHairStyle, HairBack, HairFront } from "./avatar/hair.tsx";
import { Background, Companion, Frame } from "./avatar/scenery.tsx";
import { Cel } from "./avatar/shapes.tsx";
import { usePrefersReducedMotion } from "./OrbitLoader.tsx";
import { Eyewear, Headwear, Outfit } from "./avatar/wear.tsx";

interface AvatarRendererProps {
  config: AvatarConfig;
  /** Размер в пикселях или любое CSS-значение (`100%`). */
  size?: number | string;
  /** `circle` — компактный кружок для шапки и доски, `card` — карточка профиля. */
  shape?: "circle" | "card";
  className?: string;
  label?: string;
  /** Оживить фон, рамку, спутника и головной убор (для крупных видов; в мелких аватарах выключено). */
  animated?: boolean;
}

function colorOf(id: string, fallbackId: string): string {
  return avatarItemById.get(id)?.color ?? avatarItemById.get(fallbackId)?.color ?? "#cccccc";
}

/**
 * Персонаж в стиле тёплой американской 2D-мультипликации: крупная голова, цветной контур
 * (тёмный оттенок заливки), один жёсткий уровень тени, плотно посаженные глаза, отдельный нос.
 * Все слои — идентификаторы из `avatarCatalog.ts`; правила стиля описаны в `docs/AVATAR_STYLE.md`.
 */
export function AvatarRenderer({ config, size = 96, shape = "card", className, label, animated = false }: AvatarRendererProps) {
  const reduced = usePrefersReducedMotion();
  const live = animated && !reduced;
  const rawId = useId();
  const uid = `av${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;
  const merged = { ...defaultAvatar, ...config };
  const skin = colorOf(merged.skinTone, defaultAvatar.skinTone);
  const hair = colorOf(merged.hairColor, defaultAvatar.hairColor);
  const hatted = merged.headwear !== "hat-none" && merged.headwear !== "hat-headband" && merged.headwear !== "hat-halo";
  const hairStyle = effectiveHairStyle(merged.hairStyle, hatted);
  const neckColor = shadeColor(skin).shade;
  const browColor = lineColor(hair);

  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 200 200"
      role="img"
      aria-label={label ?? "Аватар"}
      style={{ display: "block", flexShrink: 0 }}
    >
      <defs>
        <clipPath id={`${uid}-clip`}>
          {shape === "circle" ? <circle cx={AVATAR_VIEW / 2} cy={AVATAR_VIEW / 2} r={CIRCLE_RADIUS} /> : <rect width={AVATAR_VIEW} height={AVATAR_VIEW} rx={CARD_RADIUS} />}
        </clipPath>
      </defs>
      <g clipPath={`url(#${uid}-clip)`}>
        <Background id={merged.background} uid={uid} animated={live} />
        <HairBack id={hairStyle} color={hair} uid={uid} hatted={hatted} />
        <Cel id={`${uid}-neck`} d="M84 116 H116 V160 Q100 170 84 160 Z" fill={neckColor} shadow={false} />
        <Outfit id={merged.outfit} skin={skin} uid={uid} />
        <Ears head={merged.headShape} skin={skin} uid={uid} />
        <HeadShape head={merged.headShape} skin={skin} uid={uid} />
        <FaceDetail id={merged.face} skin={skin} />
        <Nose id={merged.nose} skin={skin} uid={uid} />
        <Mouth id={merged.mouth} skin={skin} braces={merged.face === "face-braces"} uid={uid} />
        <Eyes id={merged.eyes} skin={skin} uid={uid} />
        <HairFront id={hairStyle} color={hair} uid={uid} />
        <Brows id={merged.eyes} color={browColor} />
        <Eyewear id={merged.eyewear} />
        <Headwear id={merged.headwear} uid={uid} animated={live} />
        <Companion id={merged.companion} animated={live} />
      </g>
      <Frame id={merged.frame} uid={uid} shape={shape} animated={live} />
    </svg>
  );
}

export default AvatarRenderer;
