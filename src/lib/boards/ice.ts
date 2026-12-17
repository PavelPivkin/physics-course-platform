/** Запасной список, если API недоступен: только STUN, TURN-ретранслятора нет. */
export const FALLBACK_ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];

function validServer(value: unknown): value is RTCIceServer {
  if (!value || typeof value !== "object") return false;
  const { urls, username, credential } = value as Record<string, unknown>;
  const list = Array.isArray(urls) ? urls : [urls];
  if (!list.length || !list.every((item) => typeof item === "string" && /^(stuns?|turns?):/i.test(item))) return false;
  const relay = list.some((item) => /^turns?:/i.test(String(item)));
  return !relay || (typeof username === "string" && typeof credential === "string");
}

/** ICE-серверы для временных комнат без входа. Любая ошибка даёт запасной список, а не срыв подключения. */
export async function fetchIceServers(base: string | null, fetchImpl: typeof fetch = fetch, timeoutMs = 4000): Promise<RTCIceServer[]> {
  if (!base) return FALLBACK_ICE_SERVERS;
  try {
    const response = await fetchImpl(`${base.replace(/\/$/, "")}/api/rtc/ice`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return FALLBACK_ICE_SERVERS;
    const payload = (await response.json()) as { iceServers?: unknown };
    const servers = Array.isArray(payload.iceServers) ? payload.iceServers.filter(validServer) : [];
    return servers.length ? servers : FALLBACK_ICE_SERVERS;
  } catch {
    return FALLBACK_ICE_SERVERS;
  }
}

export function hasRelayServer(servers: RTCIceServer[]) {
  return servers.some((server) => (Array.isArray(server.urls) ? server.urls : [server.urls]).some((url) => /^turns?:/i.test(String(url))));
}
