/** Аудио идёт по RTP/Opus: jitter buffer, concealment и congestion control реализует WebRTC. */
export class BoardAudio {
  private peer: RTCPeerConnection | null = null;
  private stream: MediaStream | null = null;
  private revision = 0;
  private queue = Promise.resolve();
  private readonly remote: (stream: MediaStream | null) => void;
  private readonly error: () => void;
  constructor(remote: (stream: MediaStream | null) => void, error: () => void) { this.remote = remote; this.error = error; }

  attach(peer: RTCPeerConnection, offerer: boolean) {
    this.detach();
    this.peer = peer;
    peer.addEventListener("track", (event) => {
      if (this.peer !== peer || event.track.kind !== "audio") return;
      this.remote(event.streams[0] ?? new MediaStream([event.track]));
    });
    // Резервируем звук до offer: включение микрофона не требует повторных переговоров.
    if (offerer) {
      const transceiver = peer.addTransceiver("audio", { direction: "sendrecv" });
      const codecs = RTCRtpSender.getCapabilities?.("audio")?.codecs;
      if (codecs && transceiver.setCodecPreferences) {
        transceiver.setCodecPreferences([...codecs].sort((a, b) => Number(b.mimeType.toLowerCase() === "audio/opus") - Number(a.mimeType.toLowerCase() === "audio/opus")));
      }
      void this.sync();
    }
  }

  /** У отвечающего transceiver появляется после setRemoteDescription(offer). */
  sync() {
    const peer = this.peer, revision = this.revision;
    this.queue = this.queue.then(async () => {
      if (!peer || this.peer !== peer || revision !== this.revision) return;
      const transceiver = peer.getTransceivers().find((item) => item.receiver.track.kind === "audio");
      if (!transceiver) return;
      transceiver.direction = "sendrecv";
      await transceiver.sender.replaceTrack(this.stream?.getAudioTracks()[0] ?? null);
    }).catch(() => { if (this.peer === peer) this.error(); });
    return this.queue;
  }

  setStream(stream: MediaStream | null) { this.stream = stream; return this.sync(); }
  detach() { this.revision++; this.peer = null; this.remote(null); }
}
