/** Экранирование для legacy Markdown Telegram и Markdown MAX: `_ * \` [` вне ссылки. */
export function escapeMarkdown(value) {
  return String(value ?? "").replace(/[_*`[]/g, "\\$&");
}

/** Именованная ссылка на страницу сайта. Без PUBLIC_SITE_URL остаётся только подпись. */
export function siteLink(config, path, label) {
  const safe = escapeMarkdown(label);
  const base = config?.siteUrl;
  if (!base) return safe;
  const suffix = !path || path === "/" ? "/" : path.startsWith("/") ? path : `/${path}`;
  return `[${safe}](${base}${suffix})`;
}
