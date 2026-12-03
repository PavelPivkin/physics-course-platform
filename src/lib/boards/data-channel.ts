/** Последовательные сообщения по небольшим кадрам: большие сцены не превышают лимит SCTP. */
export function boardDataChannel(channel: RTCDataChannel, receive: (value: unknown) => void, fail: () => void) {
  let outgoing: string[] = [], incoming: string[] = [], size = 0, queued = 0;
  const limit = 8 * 1024 * 1024;
  const pump = () => {
    try {
      while (outgoing.length && channel.readyState === "open" && channel.bufferedAmount < 128 * 1024) {
        const frame = outgoing.shift()!; queued -= frame.length; channel.send(frame);
      }
    } catch { fail(); }
  };
  channel.bufferedAmountLowThreshold = 64 * 1024;
  channel.onbufferedamountlow = pump;
  channel.addEventListener?.("open", pump);
  channel.onmessage = (event) => {
    try {
      if (typeof event.data !== "string" || event.data.length > 16000) throw new Error();
      const frame = JSON.parse(event.data) as { part: string; end: boolean };
      if (typeof frame.part !== "string" || typeof frame.end !== "boolean") throw new Error();
      size += frame.part.length;
      if (size > limit) throw new Error();
      incoming.push(frame.part);
      if (frame.end) { const value: unknown = JSON.parse(incoming.join("")); incoming = []; size = 0; receive(value); }
    } catch { incoming = []; size = 0; fail(); }
  };
  return (value: unknown) => {
    const raw = JSON.stringify(value);
    if (raw.length > limit || queued + raw.length > limit * 2) { fail(); return; }
    // 2000 UTF-16 символов: даже JSON-escaping и UTF-8 укладываются в 16 KiB.
    for (let i = 0; i < raw.length; i += 2000) {
      const frame = JSON.stringify({ part: raw.slice(i, i + 2000), end: i + 2000 >= raw.length });
      queued += frame.length; outgoing.push(frame);
    }
    pump();
  };
}
