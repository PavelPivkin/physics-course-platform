export const CATALOG_ITEM_PARAM = "item";

export function catalogItemIdFromSearch(search: string): string {
  const value = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search).get(CATALOG_ITEM_PARAM);
  return value?.trim() ?? "";
}

export function catalogItemHref(id: string, href: string): string {
  const url = new URL(href);
  url.searchParams.set(CATALOG_ITEM_PARAM, id);
  return url.toString();
}

export function catalogListHref(href: string): string {
  const url = new URL(href);
  url.searchParams.delete(CATALOG_ITEM_PARAM);
  return url.toString();
}

export function isUnmodifiedLeftClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}
