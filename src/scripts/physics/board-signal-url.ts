export type BoardSignalUrlOptions = {
  configured?: string;
  pageSignal?: string | null;
  hostname: string;
};

function validSignalUrl(value: string) {
  return /^wss?:\/\//i.test(value);
}

function trimmed(value: string | null | undefined) {
  return value?.trim() || "";
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0"]);

/** Адрес signaling: старая ссылка, затем сборка, затем локальный сервер. */
export function resolveBoardSignalUrl({ configured, pageSignal, hostname }: BoardSignalUrlOptions) {
  const fromLink = trimmed(pageSignal);
  if (validSignalUrl(fromLink)) return fromLink;
  const fromBuild = trimmed(configured);
  if (validSignalUrl(fromBuild)) return fromBuild;
  if (LOCAL_HOSTS.has(hostname)) return `ws://${hostname}:8787`;
  return "";
}

/** Ссылка временной комнаты: только `room`, без адреса сервера. */
export function buildLiveRoomUrl(pageHref: string, room: string) {
  const url = new URL(pageHref);
  url.search = "";
  url.hash = "";
  url.searchParams.set("room", room);
  return url.toString();
}
