import { isTeachingRole } from "../account/roles.ts";
import type { UserProfile } from "../../types/gamification.ts";

/**
 * Режим открытого тестирования. Пока `true`, все функции подписки доступны всем.
 * Перед запуском продаж переключить в `false` — бесплатными останутся стартовая ветка карты
 * и «Пятиминутка дня».
 */
export const INTENSIVE_OPEN_BETA = true;

export type Feature =
  | "intensive_full_graph"
  | "unlimited_mistake_drill"
  | "full_parent_analytics"
  | "custom_quiz_rooms";

export interface EntitlementConfig {
  intensiveOpenBeta: boolean;
}

export const DEFAULT_ENTITLEMENT_CONFIG: EntitlementConfig = { intensiveOpenBeta: INTENSIVE_OPEN_BETA };

/**
 * Конфигурация доступа для страницы. Параметр `?paywall=1` в адресе включает предпросмотр боевого режима
 * (как будет выглядеть сайт без открытого тестирования) и нужен только для проверки.
 */
export function resolveEntitlementConfig(search = typeof window === "undefined" ? "" : window.location.search): EntitlementConfig {
  if (new URLSearchParams(search).get("paywall") === "1") return { intensiveOpenBeta: false };
  return DEFAULT_ENTITLEMENT_CONFIG;
}

export const FEATURE_LABELS: Record<Feature, { title: string; text: string }> = {
  intensive_full_graph: {
    title: "Полная карта подготовки",
    text: "Все ветки карты, контрольные узлы и итоговый пробник.",
  },
  unlimited_mistake_drill: {
    title: "Безлимитная работа над ошибками",
    text: "Повторение всех слабых навыков без ограничений.",
  },
  full_parent_analytics: {
    title: "Расширенный отчёт для родителей",
    text: "Готовность по модулям и рекомендации, что повторить дальше.",
  },
  custom_quiz_rooms: {
    title: "Закрытые комнаты и турниры",
    text: "Свои соревнования по любым темам для класса или группы.",
  },
};

/** Платная подписка действует, если оформлена и не истекла. */
export function hasPaidSubscription(user: UserProfile, now: Date = new Date()): boolean {
  if (user.subscriptionTier !== "intensive_paid") return false;
  if (!user.subscriptionValidUntil) return true;
  return new Date(user.subscriptionValidUntil).getTime() >= now.getTime();
}

export function hasFeatureAccess(
  user: UserProfile,
  feature: Feature,
  config: EntitlementConfig = DEFAULT_ENTITLEMENT_CONFIG,
  now: Date = new Date(),
): boolean {
  if (config.intensiveOpenBeta) return true;
  if (isTeachingRole(user.role)) return true;
  void feature;
  return hasPaidSubscription(user, now);
}

/** Бесплатный узел открыт всем; остальные требуют доступа к полной карте. */
export function canOpenNode(
  user: UserProfile,
  node: { freeTier: boolean },
  config: EntitlementConfig = DEFAULT_ENTITLEMENT_CONFIG,
  now: Date = new Date(),
): boolean {
  if (node.freeTier) return true;
  return hasFeatureAccess(user, "intensive_full_graph", config, now);
}
