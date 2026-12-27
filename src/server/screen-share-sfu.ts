import { MediaStreamTrack, RTCPeerConnection, useOPUS, useVP8, type PeerConfig, type RTCRtpSender } from "werift";
import type { ScreenSharePeerSignal } from "../shared/screen-share.js";

export interface ScreenGateway {
  signal(id: string, signal: ScreenSharePeerSignal): void;
  remove(id: string): void;
  close(): void;
}

export type ScreenGatewayFactory = (
  owner: string, audio: boolean,
  send: (entryId: string, signal: ScreenSharePeerSignal) => void,
  failed: (entryId: string) => void,
) => ScreenGateway | undefined;

interface Endpoint {
  peer?: RTCPeerConnection;
  senders: Map<string, RTCRtpSender>;
  ice: Extract<ScreenSharePeerSignal, { kind: "iceCandidate" }>[];
  started: boolean;
  candidateCount: number;
  timeout: NodeJS.Timeout;
}

let activeEndpoints = 0;

/** One video and optional audio publication per stream. No decode, mixing or recording. */
export class ScreenShareSfu implements ScreenGateway {
  private readonly endpoints = new Map<string, Endpoint>();
  private closed = false;
  private lastPli = -Infinity;
  private requestFrame?: () => void;

  constructor(
    private readonly owner: string,
    private readonly audio: boolean,
    private readonly config: (id: string) => Promise<Partial<PeerConfig>>,
    private readonly send: (id: string, signal: ScreenSharePeerSignal) => void,
    private readonly failed: (id: string) => void,
  ) {}

  signal(id: string, signal: ScreenSharePeerSignal): void {
    if (this.closed) return;
    if (signal.kind === "close") return this.fail(id);
    if (signal.kind !== "offer" && signal.kind !== "iceCandidate") return;
    let endpoint = this.endpoints.get(id);
    if (!endpoint) {
      if (activeEndpoints >= 24) return this.fail(id);
      endpoint = {
        senders: new Map(), ice: [], started: false, candidateCount: 0,
        timeout: setTimeout(() => this.fail(id), 15_000).unref(),
      };
      activeEndpoints++;
      this.endpoints.set(id, endpoint);
    }
    if (signal.kind === "iceCandidate") {
      if (++endpoint.candidateCount > 64) return;
      if (endpoint.peer?.remoteDescription) void this.addIce(endpoint.peer, signal);
      else endpoint.ice.push(signal);
      return;
    }
    if (endpoint.started) return;
    endpoint.started = true;
    void this.answer(id, endpoint, signal.sdp).catch(() => {
      if (this.endpoints.get(id) === endpoint) this.fail(id);
    });
  }

  private async addIce(peer: RTCPeerConnection, signal: Extract<ScreenSharePeerSignal, { kind: "iceCandidate" }>) {
    try {
      await peer.addIceCandidate({ candidate: signal.candidate, sdpMid: signal.sdpMid ?? undefined,
        sdpMLineIndex: signal.sdpMLineIndex ?? undefined });
    } catch { /* One obsolete candidate should not discard the entire session. */ }
  }

  private async answer(id: string, endpoint: Endpoint, sdp: string) {
    const publishing = id === this.owner;
    const kinds = this.audio ? ["video", "audio"] as const : ["video"] as const;
    const media = sdp.split(/^m=/m).slice(1);
    if (media.length !== kinds.length || media.some((m, i) =>
      !m.startsWith(kinds[i] + " ") || !(publishing ? /^a=sendonly\s*$/m : /^a=recvonly\s*$/m).test(m)
      || !(i === 0 ? /^a=rtpmap:\d+ VP8\/90000\s*$/im : /^a=rtpmap:\d+ opus\/48000\/2\s*$/im).test(m))) {
      throw new Error("Invalid screen media");
    }
    const current = () => this.endpoints.get(id) === endpoint;
    const options = await this.config(id);
    if (!current()) return;
    const peer = endpoint.peer = new RTCPeerConnection({
      ...options, codecs: { video: [useVP8()], audio: [useOPUS()] }, bundlePolicy: "max-bundle",
    });
    peer.connectionStateChange.subscribe(state => {
      if (!current()) return;
      if (state === "failed" || state === "closed") return this.fail(id);
      if (state === "disconnected") {
        clearTimeout(endpoint.timeout);
        endpoint.timeout = setTimeout(() => { if (current()) this.fail(id); }, 15_000).unref();
      }
      if (state === "connected") {
        clearTimeout(endpoint.timeout);
        this.requestFrame?.();
      }
    });
    for (const kind of kinds) {
      if (publishing) {
        const receiver = peer.addTransceiver(kind, { direction: "recvonly" });
        receiver.onTrack.subscribe(track => {
          track.onReceiveRtp.subscribe(packet => {
            if (!current()) return;
            if (kind === "video" && !this.requestFrame) {
              const ssrc = packet.header.ssrc;
              this.requestFrame = () => {
                const now = performance.now();
                if (now - this.lastPli < 400 || !current()) return;
                this.lastPli = now;
                void receiver.receiver.sendRtcpPLI(ssrc).catch(() => undefined);
              };
            }
            for (const [viewer, output] of this.endpoints) {
              if (viewer === this.owner || output.peer?.connectionState !== "connected") continue;
              const sender = output.senders.get(kind);
              if (!sender) continue;
              // werift rewrites SSRC, payload type and sequence state per subscriber.
              void sender.sendRtp(packet.clone()).catch(() => {
                if (this.endpoints.get(viewer) === output) this.fail(viewer);
              });
            }
          });
        });
      } else {
        const { sender } = peer.addTransceiver(new MediaStreamTrack({ kind }), { direction: "sendonly" });
        endpoint.senders.set(kind, sender);
        if (kind === "video") sender.onPictureLossIndication.subscribe(() => this.requestFrame?.());
      }
    }
    await peer.setRemoteDescription({ type: "offer", sdp });
    if (!current()) return;
    // mDNS lookups may stall independently. Never hold the answer behind a candidate.
    for (const candidate of endpoint.ice.splice(0)) void this.addIce(peer, candidate);
    const answer = await peer.createAnswer();
    if (!current()) return;
    await peer.setLocalDescription(answer);
    if (current() && peer.localDescription) this.send(id, { kind: "answer", sdp: peer.localDescription.sdp });
  }

  private fail(id: string) {
    this.remove(id);
    this.failed(id);
  }

  remove(id: string): void {
    const endpoint = this.endpoints.get(id);
    if (!endpoint) return;
    this.endpoints.delete(id);
    activeEndpoints--;
    clearTimeout(endpoint.timeout);
    void endpoint.peer?.close().catch(() => undefined);
  }

  close(): void {
    this.closed = true;
    this.requestFrame = undefined;
    for (const id of this.endpoints.keys()) this.remove(id);
  }
}
