import { WebSocket } from "ws";
import { performance } from "node:perf_hooks";
import type { Logger as LoggerType } from "../logger.js";
import type { ServerMessage } from "../shared/server-messages.js";
import type { AudioFlowStats } from "./audio-stats.js";
import type { TSClient, TSVoiceData } from "./ts-client.js";
import type { WebRtcAudioSession } from "./webrtc-audio.js";
import { AudioPacer, type AudioPacerStats } from "./audio-pacer.js";
import { DownlinkBatcher } from "./downlink-batcher.js";
import { COMPAT_DOWNLINK_MAX_BUFFERED_BYTES, encodeCompatDownlinkPacket } from "./compat-downlink.js";
import {
  encodeVoiceV5Frame,
  VOICE_MAX_OPUS_FRAME_BYTES,
  VOICE_OPUS_TAG,
  VOICE_PCM_FRAME_BYTES,
  VOICE_PCM_TAG,
} from "../shared/voice-audio.js";

const AUDIO_FRAME_BYTES = VOICE_PCM_FRAME_BYTES;
const AUDIO_FRAME_BYTES_40 = AUDIO_FRAME_BYTES * 2;
const TAGGED_PCM_FRAME_BYTES = AUDIO_FRAME_BYTES + 1;
const TAGGED_PCM_FRAME_BYTES_40 = AUDIO_FRAME_BYTES_40 + 1;
const PCM_FRAME_TAG = VOICE_PCM_TAG;
const OPUS_FRAME_TAG = VOICE_OPUS_TAG;
const MAX_OPUS_FRAME_BYTES = VOICE_MAX_OPUS_FRAME_BYTES;
// Keep the established byte guard for the per-packet v2 path; a negotiated v3
// batch may hold several speakers' frames and uses the larger limit below.
const MAX_BUFFERED_BYTES = 4_096;
const BATCH_BUFFERED_BYTES = 32 * 1_024;
// A client that keeps sending bad audio must not turn into one JSON error per
// frame: the reply is roughly 100x the offending payload, and the browser only
// ever shows the first one because it writes the same error string.
const AUDIO_ISSUE_REPORT_MS = 5_000;
const PCM_BURST_FRAMES = 50; // One second of buffered 20 ms capture after a stall.
const PCM_FRAMES_PER_MS = 60 / 1_000; // 50 fps capture plus 20% scheduling headroom.

/**
 * RFC 6716 TOC duration in milliseconds for an Opus packet, or null when the
 * payload is too short or malformed to time. Used to decide whether a WebRTC
 * uplink packet fits the pacer's fixed 20 ms cadence.
 */
function opusPacketDurationMs(data: Buffer): number | null {
  if (data.length < 1) return null;
  const toc = data[0]!;
  const config = toc >>> 3;
  const code = toc & 3;
  const frameMs = config < 12 ? [10, 20, 40, 60][config & 3]!
    : config < 16 ? [10, 20][config & 1]!
    : [2.5, 5, 10, 20][config & 3]!;
  let frameCount: number;
  if (code === 0) frameCount = 1;
  else if (code === 1 || code === 2) frameCount = 2;
  else {
    if (data.length < 2) return null;
    const count = data[1]! & 0x3f;
    if (count < 1 || count > 48) return null;
    frameCount = count;
  }
  const durationMs = frameMs * frameCount;
  if (!(durationMs > 0 && durationMs <= 120)) return null;
  return durationMs;
}

export interface VoiceEncoder {
  encode(frame: Buffer): Buffer;
  dispose(): void;
}

export type CompatDownlinkSocket = Pick<WebSocket, "readyState" | "bufferedAmount"> & {
  send(packet: Buffer): void;
  close?(code?: number, reason?: string): void;
};

export interface SessionAudioOptions {
  audio: AudioFlowStats;
  socket: Pick<WebSocket, "readyState" | "bufferedAmount"> & { send(packet: Buffer): void };
  client: Pick<TSClient, "sendVoice" | "sendWhisper">;
  /** Optional: audio faults are also surfaced here so operators can see them. */
  logger?: LoggerType;
  isCurrent(): boolean;
  isReady(): boolean;
  selfId(): number;
  peer(): Pick<WebRtcAudioSession, "pushTeamSpeakVoice" | "isConnected"> | null;
  whisperTargets(): readonly number[] | null;
  sendJson(message: ServerMessage): void;
  /** Tests that assert synchronous SDK calls can opt out; production keeps pacing. */
  pacing?: boolean;
  /**
   * Negotiated compatibility downlink protocol version (`attachCompatDownlink`).
   * Read on every frame so the bridge's renegotiation (v4 -> v5, v5 -> v3, ...)
   * takes effect without a second copy of the version on the transport.
   */
  compatProtocolVersion?: () => 2 | 3 | 4 | 5;
}

/** A session owns one encoder and one active audio route in each direction. */
export class SessionAudioTransport {
  private encoder: VoiceEncoder | null;
  private closed = false;
  /** Last report time per audio fault code; see `shouldReportAudioIssue`. */
  private readonly reportedAt = new Map<string, number>();
  private readonly logger: LoggerType | null;
  private readonly pacer: AudioPacer | null;
  private readonly webRtcPacer: AudioPacer | null;
  /** Latest stats snapshot from each uplink pacer; flow counters aggregate both. */
  private wsQueueStats: AudioPacerStats | null = null;
  private rtcQueueStats: AudioPacerStats | null = null;
  private readonly compatAudioAnchorMs: number;
  private readonly compatSeqByClient = new Map<number, number>();
  private readonly compatAudioMsByClient = new Map<number, number>();
  private downlinkBatcher: DownlinkBatcher | null = null;
  private compatSocket: CompatDownlinkSocket | null = null;
  private downlinkBufferedBytes = MAX_BUFFERED_BYTES;
  private downlinkRejectedFrames = 0;
  private downlinkBatchDroppedFrames = 0;
  private pcmTokens = PCM_BURST_FRAMES;
  private pcmRefilledAt: number | null = null;

  constructor(private readonly options: SessionAudioOptions, encoder: VoiceEncoder, private readonly clock: () => number = Date.now,
    private readonly rateClock: () => number = performance.now.bind(performance)) {
    this.encoder = encoder;
    this.logger = options.logger ?? null;
    this.compatAudioAnchorMs = this.rateClock();
    this.pacer = options.pacing === false ? null : new AudioPacer(
      (data, codec) => {
        if (!this.mediaPeer()) this.sendVoice(data, codec);
      },
      {
        now: this.rateClock,
        // VOX opens with a synchronous pre-roll burst (~13 frames) before
        // settling into a 20 ms cadence. Six slots dropped most of it; 26
        // frames (520 ms) absorbs normal and large bursts while staying a
        // bounded per-connection queue.
        maxFrames: 26,
        onStats: stats => {
          this.wsQueueStats = stats;
          this.writeUplinkQueueStats();
        },
      },
    );
    // WebRTC ingress needs its own pacer: the WebSocket pacer above is muted
    // while a media peer is connected, and receiveWebRtc only runs while that
    // peer is the active audio route.
    this.webRtcPacer = options.pacing === false ? null : new AudioPacer(
      (data, codec) => {
        // Symmetric route guard: a frame queued while WebRTC was active must
        // not reach TeamSpeak once stopWebRtc has cleared the media peer.
        if (!this.isCurrent() || !this.options.isReady() || !this.mediaPeer()) return;
        this.sendVoice(data, codec);
      },
      {
        now: this.rateClock,
        frameMs: 20,
        maxFrames: 6,
        maxLagMs: 40,
        onStats: stats => {
          this.rtcQueueStats = stats;
          this.writeUplinkQueueStats();
        },
      },
    );
  }

  private isCurrent(): boolean {
    return !this.closed && this.options.isCurrent() && this.options.socket.readyState === WebSocket.OPEN;
  }

  private mediaPeer() {
    const peer = this.options.peer();
    return peer?.isConnected ? peer : null;
  }

  /**
   * Both uplink pacers share one set of flow counters, so every callback
   * publishes a combined snapshot: current frames sum the real backlog on
   * both routes, and the dropped/late counters sum so switching route can
   * never pull a monotonic counter back towards zero.
   */
  private writeUplinkQueueStats(): void {
    const ws = this.wsQueueStats;
    const rtc = this.rtcQueueStats;
    const audio = this.options.audio;
    audio.uplinkQueueCurrentFrames = (ws?.currentFrames ?? 0) + (rtc?.currentFrames ?? 0);
    audio.uplinkQueuePeakFrames = Math.max(audio.uplinkQueuePeakFrames, ws?.peakFrames ?? 0, rtc?.peakFrames ?? 0);
    audio.uplinkQueueDroppedFrames = (ws?.droppedFrames ?? 0) + (rtc?.droppedFrames ?? 0);
    audio.uplinkPacerLateTicks = (ws?.lateTicks ?? 0) + (rtc?.lateTicks ?? 0);
  }

  /**
   * Drop queued WebRTC uplink frames when the media peer is torn down
   * (stopWebRtc). The route guard alone only stops them from being sent;
   * clearing the queue keeps stale frames from lingering across the switch
   * back to the WebSocket uplink.
   */
  resetWebRtcUplink(): void {
    this.webRtcPacer?.clear();
  }

  /**
   * Switch the compatibility downlink to one binary message per audio tick.
   * Only called after a client has negotiated frame version 3, so a v2 client
   * keeps the byte-for-byte per-packet path.
   */
  setDownlinkBatch(frameMs: 20 | 40): void {
    if (this.closed) return;
    this.closeCompatDownlink(4003, "Downlink version changed");
    this.downlinkBufferedBytes = BATCH_BUFFERED_BYTES;
    if (this.downlinkBatcher) {
      this.downlinkBatcher.setFrameMs(frameMs);
      return;
    }
    this.downlinkBatcher = new DownlinkBatcher({
      frameMs,
      now: () => this.rateClock(),
      send: (packet, entries) => {
        // Enqueue and flush happen on different turns. Recheck the active
        // route and backpressure so queued WS audio cannot outlive a switch.
        const bufferedBytes = this.options.socket.bufferedAmount;
        this.options.audio.egressPeakBufferedBytes = Math.max(this.options.audio.egressPeakBufferedBytes, bufferedBytes);
        if (!this.isCurrent() || !this.options.isReady() || this.mediaPeer() || this.compatSocket
          || bufferedBytes > this.downlinkBufferedBytes) return false;
        try {
          this.options.socket.send(Buffer.from(packet));
          const stats = this.options.audio;
          stats.egressFrames += entries;
          const sentAt = this.clock();
          if (stats.egressSentLastAt !== null) stats.egressSentMaxGapMs = Math.max(stats.egressSentMaxGapMs, sentAt - stats.egressSentLastAt);
          stats.egressSentFirstAt ??= sentAt;
          stats.egressSentLastAt = sentAt;
        } catch {
          return false;
        }
      },
      onStats: stats => {
        const audio = this.options.audio;
        audio.downlinkBatchMessages = stats.messages;
        audio.downlinkBatchEntries = stats.entries;
        audio.downlinkBatchMaxEntries = Math.max(audio.downlinkBatchMaxEntries, stats.maxEntries);
        audio.egressDroppedFrames += stats.droppedFrames - this.downlinkBatchDroppedFrames;
        this.downlinkBatchDroppedFrames = stats.droppedFrames;
        audio.downlinkBatchDroppedFrames = this.downlinkRejectedFrames + stats.droppedFrames;
        audio.downlinkBatchPeakQueueMs = Math.max(audio.downlinkBatchPeakQueueMs, stats.peakQueuedMs);
        audio.downlinkBatchLateTicks = Math.max(audio.downlinkBatchLateTicks, stats.lateTicks);
      },
    });
  }

  /**
   * Stop the v3 batch path without closing the compat socket. A client that
   * jumps straight from v3 to v4/v5 must stop the batch timer at once, or
   * frames enqueued for the next tick would still flush as 0xF3 batches.
   */
  stopDownlinkBatch(): void {
    if (this.closed) return;
    this.downlinkBatcher?.close();
    this.downlinkBatcher = null;
    this.downlinkBufferedBytes = MAX_BUFFERED_BYTES;
  }

  /**
   * Attach the dedicated compatibility-mode audio socket. The caller owns the
   * WebSocket lifecycle and ticket validation; this transport only writes raw
   * per-packet frames to it while no WebRTC media peer is active.
   */
  attachCompatDownlink(socket: CompatDownlinkSocket): boolean {
    if (this.closed || this.mediaPeer()) return false;
    if (this.compatSocket && this.compatSocket !== socket) {
      this.closeCompatDownlink(1012, "Compat downlink replaced");
    }
    this.compatSocket = socket;
    return true;
  }

  detachCompatDownlink(socket: CompatDownlinkSocket): void {
    if (this.compatSocket === socket) this.compatSocket = null;
  }

  private closeCompatDownlink(code: number, reason: string): void {
    const socket = this.compatSocket;
    this.compatSocket = null;
    try { socket?.close?.(code, reason); } catch { /* already closed */ }
  }

  private sendCompatDownlink(data: TSVoiceData): void {
    const socket = this.compatSocket;
    const stats = this.options.audio;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      this.compatSocket = null;
      return;
    }
    const bufferedBytes = socket.bufferedAmount;
    stats.egressPeakBufferedBytes = Math.max(stats.egressPeakBufferedBytes, bufferedBytes);
    if (bufferedBytes > COMPAT_DOWNLINK_MAX_BUFFERED_BYTES) {
      stats.egressDroppedFrames++;
      return;
    }
    try {
      const pending = this.buildCompatDownlinkFrame(data);
      socket.send(pending.frame);
      // Commit the sequence number and audio clock only after the write
      // succeeded: a synchronous send failure leaves both untouched, so the
      // next frame keeps the same seq and audioMs never jumps backwards.
      pending.commit();
      stats.egressFrames++;
      const sentAt = this.clock();
      if (stats.egressSentLastAt !== null) stats.egressSentMaxGapMs = Math.max(stats.egressSentMaxGapMs, sentAt - stats.egressSentLastAt);
      stats.egressSentFirstAt ??= sentAt;
      stats.egressSentLastAt = sentAt;
    } catch {
      stats.egressDroppedFrames++;
    }
  }

  /**
   * v4 keeps the raw v2 packet (`[codec][clientId:u16be][payload]`). v5 wraps
   * the same codec byte and payload in a 0xF4 frame with a per-speaker 8-bit
   * sequence (starting at 0, wrapping after 255) and a per-speaker monotonic
   * audio clock (uint32 ms since transport start) that advances at least one
   * 20 ms frame per packet. Frames dropped by the compat socket backpressure
   * guard above, or whose synchronous send threw, never consume a sequence
   * number, so a sequence gap always means a frame was actually written and
   * then lost in transit. Encoding only computes the candidate seq/audioMs; the
   * caller commits them through `commit()` once `socket.send` returned. The
   * per-speaker state lives for the transport's lifetime: it survives a compat
   * socket reconnect (the client never sees seq/audioMs move backwards) and is
   * cleared in close().
   */
  private buildCompatDownlinkFrame(data: TSVoiceData): { frame: Buffer; commit: () => void } {
    if ((this.options.compatProtocolVersion?.() ?? 2) !== 5) {
      return { frame: encodeCompatDownlinkPacket(data.codec, data.clientId, data.data), commit: () => {} };
    }
    // The v2 encoder would emit any codec byte and let the browser drop it;
    // v5 is strict, so refuse it here and count it as a dropped egress frame.
    if (data.codec !== 4 && data.codec !== 5) throw new RangeError("Invalid voice codec");
    const seq = this.compatSeqByClient.get(data.clientId) ?? 0;
    const prevAudioMs = this.compatAudioMsByClient.get(data.clientId);
    const elapsedMs = Math.max(0, Math.round(this.rateClock() - this.compatAudioAnchorMs));
    const audioMs = Math.min(0xffff_ffff, Math.max(elapsedMs, (prevAudioMs ?? -20) + 20));
    const frame = encodeVoiceV5Frame(data.codec, data.clientId, seq, audioMs, data.data);
    return {
      frame,
      commit: () => {
        this.compatSeqByClient.set(data.clientId, (seq + 1) & 0xff);
        this.compatAudioMsByClient.set(data.clientId, audioMs);
      },
    };
  }

  private recordIngress(): void {
    const stats = this.options.audio;
    const now = this.clock();
    if (stats.ingressLastAt !== null) stats.ingressMaxGapMs = Math.max(stats.ingressMaxGapMs, now - stats.ingressLastAt);
    stats.ingressFirstAt ??= now;
    stats.ingressLastAt = now;
    stats.ingressFrames++;
  }

  private sendVoice(data: Buffer, codec: number): void {
    const stats = this.options.audio;
    try {
      const targets = this.options.whisperTargets();
      if (targets?.length) this.options.client.sendWhisper(data, [...targets], codec);
      else this.options.client.sendVoice(data, codec);
      const now = this.clock();
      if (stats.tsSendLastAt !== null) stats.tsSendMaxGapMs = Math.max(stats.tsSendMaxGapMs, now - stats.tsSendLastAt);
      stats.tsSendFirstAt ??= now;
      stats.tsSendLastAt = now;
      stats.tsSendFrames++;
    } catch {
      stats.tsSendErrors++;
    }
  }

  /**
   * Decide whether an audio fault is worth reporting right now. Repeated faults
   * of the same kind collapse into one report per window. Codes are tracked
   * separately so that one fault cannot hide a different one, which a single
   * shared window would do.
   *
   * The browser only renders the first error string of a run, so dropping the
   * repeats costs the user nothing; what it saves is the server-side cost, which
   * is proportional to however fast the client streams bad frames.
   */
  private shouldReportAudioIssue(code: string): boolean {
    const now = this.clock();
    const last = this.reportedAt.get(code);
    if (last !== undefined && now - last < AUDIO_ISSUE_REPORT_MS) return false;
    this.reportedAt.set(code, now);
    return true;
  }

  private reportEncoderFailure(): void {
    if (!this.shouldReportAudioIssue("AUDIO_ENCODER_UNAVAILABLE")) return;
    this.logger?.warn({ code: "AUDIO_ENCODER_UNAVAILABLE" }, "Opus encoder unavailable for the browser uplink");
    try {
      this.options.sendJson({ type: "audioError", code: "AUDIO_ENCODER_UNAVAILABLE", detail: "Opus encoder unavailable" });
    } catch { /* the socket may have closed while reporting the failure */ }
  }

  private reportInvalidFrame(length: number): void {
    if (!this.shouldReportAudioIssue("INVALID_AUDIO_FRAME")) return;
    // Log the faults that the browser is told about: the outbound error is not
    // logged anywhere, so without this an operator has no way to notice a client
    // that keeps sending malformed audio until the session is torn down.
    this.logger?.warn(
      { code: "INVALID_AUDIO_FRAME", frameBytes: length, expectedBytes: `${AUDIO_FRAME_BYTES} or tagged`, droppedFrames: this.options.audio.ingressDroppedFrames },
      "Discarded malformed browser audio frame",
    );
    try {
      this.options.sendJson({ type: "error", error: { code: "INVALID_AUDIO_FRAME", message: "音频帧格式无效", recoverable: false } });
    } catch { /* the socket may have closed while reporting the failure */ }
  }

  receivePcm(frame: Buffer): void {
    if (!this.isCurrent()) return;
    const stats = this.options.audio;
    // Resolve the route before judging the frame. A frame that arrives while the
    // route is down is discarded whatever its size, so calling it malformed would
    // misattribute the drop and raise a spurious client error in the browser.
    // Late TCP frames from before a WebRTC switch must not duplicate RTP audio.
    if (!this.options.isReady() || this.mediaPeer()) { stats.ingressDroppedFrames++; return; }
    const legacyPcm = frame.length === AUDIO_FRAME_BYTES || frame.length === AUDIO_FRAME_BYTES_40 ? frame : null;
    const taggedPcm = (frame.length === TAGGED_PCM_FRAME_BYTES || frame.length === TAGGED_PCM_FRAME_BYTES_40)
      && frame[0] === PCM_FRAME_TAG ? frame.subarray(1) : null;
    const opus = frame.length > 1 && frame.length <= MAX_OPUS_FRAME_BYTES + 1 && frame[0] === OPUS_FRAME_TAG
      ? frame.subarray(1) : null;
    if (!legacyPcm && !taggedPcm && !opus) {
      stats.ingressDroppedFrames++;
      this.reportInvalidFrame(frame.length);
      return;
    }
    // A 40 ms PCM frame carries two 20 ms TeamSpeak frames and therefore costs
    // two tokens; otherwise a client could double its uplink rate by doubling
    // the frame size.
    const pcmFrames = legacyPcm ?? taggedPcm;
    const frameCount = pcmFrames ? (pcmFrames.length === AUDIO_FRAME_BYTES_40 ? 2 : 1) : 1;
    const now = this.rateClock();
    if (this.pcmRefilledAt !== null) {
      this.pcmTokens = Math.min(PCM_BURST_FRAMES, this.pcmTokens + Math.max(0, now - this.pcmRefilledAt) * PCM_FRAMES_PER_MS);
    }
    this.pcmRefilledAt = Math.max(this.pcmRefilledAt ?? now, now);
    if (this.pcmTokens < frameCount) {
      stats.ingressDroppedFrames++;
      if (this.shouldReportAudioIssue("AUDIO_RATE_EXCEEDED")) {
        this.logger?.warn({ code: "AUDIO_RATE_EXCEEDED", droppedFrames: stats.ingressDroppedFrames }, "Discarded browser audio above the real-time budget");
      }
      return;
    }
    this.pcmTokens -= frameCount;
    this.recordIngress();
    if (opus) {
      stats.ingressOpusFrames++;
      // The pacer absorbs Cloudflare's bursty WebSocket delivery. Opus is
      // already encoded, so this costs one buffer copy and no CPU-heavy encode.
      if (this.pacer) this.pacer.push(opus, 4);
      else this.sendVoice(opus, 4);
      return;
    }
    stats.ingressPcmFrames += frameCount;
    const chunks = pcmFrames!.length === AUDIO_FRAME_BYTES_40
      ? [pcmFrames!.subarray(0, AUDIO_FRAME_BYTES), pcmFrames!.subarray(AUDIO_FRAME_BYTES)]
      : [pcmFrames!];
    for (const chunk of chunks) {
      const startedAt = this.clock();
      let encoded: Buffer;
      try {
        if (!this.encoder) throw new Error("Encoder unavailable");
        encoded = this.encoder.encode(chunk);
        stats.tsEncodeMaxMs = Math.max(stats.tsEncodeMaxMs, this.clock() - startedAt);
      } catch {
        stats.tsSendErrors++;
        stats.ingressDroppedFrames++;
        this.reportEncoderFailure();
        return;
      }
      this.pacer?.push(encoded, 4);
      if (!this.pacer) this.sendVoice(encoded, 4);
    }
  }

  receiveWebRtc(data: Buffer, codec: number): void {
    if (!this.isCurrent() || !this.options.isReady()) return;
    if (this.webRtcPacer) {
      if (!data.length || (codec !== 4 && codec !== 5)) {
        this.options.audio.ingressDroppedFrames++;
        return;
      }
      this.recordIngress();
      // Packets shorter than the pacer's 20 ms cadence (10 ms frames, 5 ms /
      // 2.5 ms CELT) arrive faster than one frame per tick, so the bounded
      // pacer queue would only hold the last few and drop the rest. Forward
      // them straight to TeamSpeak with the pacer callback's route guard.
      const durationMs = opusPacketDurationMs(data);
      if (durationMs !== null && durationMs < 20) {
        if (!this.isCurrent() || !this.options.isReady() || !this.mediaPeer()) return;
        this.sendVoice(data, codec);
        return;
      }
      // RTP arrives in bursts (retransmissions, jitter); the dedicated pacer
      // smooths it to the 20 ms TeamSpeak cadence. It must stay separate from
      // `this.pacer`, whose callback is muted while a media peer is connected.
      this.webRtcPacer.push(data, codec);
      return;
    }
    // Legacy direct path: identical to the baseline transport, which forwards
    // every WebRTC packet without validating codec or payload length.
    this.recordIngress();
    this.sendVoice(data, codec);
  }

  receiveTeamSpeak(data: TSVoiceData): void {
    if (!this.isCurrent() || !this.options.isReady()) return;
    const stats = this.options.audio;
    const now = this.clock();
    if (stats.tsReceiveLastAt !== null) stats.tsReceiveMaxGapMs = Math.max(stats.tsReceiveMaxGapMs, now - stats.tsReceiveLastAt);
    stats.tsReceiveFirstAt ??= now;
    stats.tsReceiveLastAt = now;
    stats.tsReceiveFrames++;
    if (data.clientId === this.options.selfId()) return;
    if (!Number.isInteger(data.clientId) || data.clientId < 1 || data.clientId > 65_535
      || !Number.isInteger(data.codec) || data.codec < 0 || data.codec > 255 || !Buffer.isBuffer(data.data)) {
      stats.egressDroppedFrames++;
      return;
    }
    if ((data.codec === 4 || data.codec === 5) && (data.data.length < 1 || data.data.length > MAX_OPUS_FRAME_BYTES)) {
      stats.egressDroppedFrames++;
      return;
    }
    if (stats.egressLastAt !== null) stats.egressMaxGapMs = Math.max(stats.egressMaxGapMs, now - stats.egressLastAt);
    stats.egressFirstAt ??= now;
    stats.egressLastAt = now;
    const key = String(data.clientId);
    stats.egressFramesByClient[key] = (stats.egressFramesByClient[key] ?? 0) + 1;
    const peer = this.mediaPeer();
    if (peer) {
      if (this.compatSocket) this.closeCompatDownlink(4009, "WEBRTC_ACTIVE");
      try { peer.pushTeamSpeakVoice(data); stats.egressFrames++; }
      catch { stats.egressDroppedFrames++; }
      return;
    }
    // Compatibility mode with the AudioWorklet player negotiates a dedicated
    // raw socket. One TeamSpeak frame is written immediately as one binary
    // message; no server-side batch timer or pacer sits in the audio path.
    if (this.compatSocket) {
      if (this.compatSocket.readyState === WebSocket.OPEN) {
        this.sendCompatDownlink(data);
        return;
      }
      this.compatSocket = null;
    }
    const bufferedBytes = this.options.socket.bufferedAmount;
    stats.egressPeakBufferedBytes = Math.max(stats.egressPeakBufferedBytes, bufferedBytes);
    if (this.downlinkBatcher) {
      if (bufferedBytes > this.downlinkBufferedBytes) {
        this.downlinkRejectedFrames++;
        stats.downlinkBatchDroppedFrames++;
        stats.egressDroppedFrames++;
        return;
      }
      if (!this.downlinkBatcher.push(data.codec, data.clientId, data.data)) stats.egressDroppedFrames++;
      return;
    }
    if (bufferedBytes > MAX_BUFFERED_BYTES) { stats.egressDroppedFrames++; return; }
    const packet = Buffer.allocUnsafe(3 + data.data.length);
    packet[0] = data.codec;
    packet.writeUInt16BE(data.clientId, 1);
    data.data.copy(packet, 3);
    try {
      this.options.socket.send(packet);
      stats.egressFrames++;
      const sentAt = this.clock();
      if (stats.egressSentLastAt !== null) stats.egressSentMaxGapMs = Math.max(stats.egressSentMaxGapMs, sentAt - stats.egressSentLastAt);
      stats.egressSentFirstAt ??= sentAt;
      stats.egressSentLastAt = sentAt;
    } catch { stats.egressDroppedFrames++; }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.reportedAt.clear();
    this.pacer?.close();
    this.webRtcPacer?.close();
    // Both close() calls emit final stats; write one combined snapshot so the
    // shared counters stay consistent after the transport is gone.
    this.writeUplinkQueueStats();
    this.compatSeqByClient.clear();
    this.compatAudioMsByClient.clear();
    this.downlinkBatcher?.close();
    this.downlinkBatcher = null;
    this.closeCompatDownlink(1001, "session closed");
    const encoder = this.encoder;
    this.encoder = null;
    try { encoder?.dispose(); } catch { /* other session resources must still be released */ }
  }
}
