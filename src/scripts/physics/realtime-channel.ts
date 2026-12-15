/** Отдельный небольшой канал: курсоры и предпросмотры не ждут передачи большой сцены. */
export class RealtimeChannel {
  private channel: RTCDataChannel | null = null;
  private readonly receive: (message: Record<string, unknown>) => void;
  constructor(receive: (message: Record<string, unknown>) => void) { this.receive = receive; }
  attach(channel: RTCDataChannel) {
    this.close(); this.channel = channel;
    channel.onmessage = (event) => {
      if (this.channel !== channel || typeof event.data !== "string" || event.data.length > 60000) return;
      try {
        const value = JSON.parse(event.data);
        if (value && typeof value === "object" && !Array.isArray(value)) this.receive(value);
      } catch { /* Повреждённый предпросмотр не меняет документ. */ }
    };
  }
  send(message: Record<string, unknown>) {
    const channel = this.channel;
    if (channel?.readyState !== "open" || channel.bufferedAmount > 64000) return false;
    const raw = JSON.stringify(message);
    if (new TextEncoder().encode(raw).length > 16000) return false;
    try { channel.send(raw); return true; } catch { return false; }
  }
  close() { const channel = this.channel; this.channel = null; channel?.close(); }
}
