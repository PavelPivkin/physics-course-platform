/**
 * Дуэли спрятаны, пока в окружении сайта не задано `PUBLIC_DUELS=true`.
 * Код страницы, API и база остаются. После смены переменной нужен перезапуск `npm run dev`.
 */
export function duelsEnabled(): boolean {
  const env = (import.meta as ImportMeta & { env?: { PUBLIC_DUELS?: string } }).env;
  return env?.PUBLIC_DUELS === "true";
}
