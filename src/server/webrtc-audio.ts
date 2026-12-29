import { randomInt } from "node:crypto";
import {
  MediaStreamTrack,
  RtpHeader,
  RtpPacket,
  RTCPeerConnection,
  useOPUS,
} from "werift";
import type { Logger as LoggerType } from "../logger.js";
import type { TSVoiceData } from "./ts-client.js";
import { WEBRTC_UDP_PORT_RANGE } from "./webrtc-config.js";
import { OpusEncoder } from "./opus-codec.js";
import { IngressRtpSequenceTracker, softLimitSample } from "./mixer-dsp.js";
import type { WebRtcSessionDescription } from "../shared/webrtc.js";
import { addOpusFmtpParameters } from "../shared/opus-sdp.js";
import type { VoiceIceServer, VoiceIceTransportPolicy } from "../shared/voice-ice.js";
import type { VoiceProfile } from "../shared/voice-profile.js";
export type { WebRtcSessionDescription } from "../shared/webrtc.js";

export { DEFAULT_WEBRTC_UDP_PORT_RANGE, WEBRTC_UDP_PORT_RANGE } from "./webrtc-config.js";

const AUDIO_SAMPLE_RATE = 48_000;
const AUDIO_FRAME_SAMPLES = 960;
const AUDIO_CHANNELS = 2;
const AUDIO_FRAME_BYTES = AUDIO_FRAME_SAMPLES * AUDIO_CHANNELS * 2;
const DEFAULT_WEBRTC_OPUS_PAYLOAD_TYPE = 111;
const AUDIO_CLOCK_INTERVAL_MS = 20;
const SPEAKER_ACTIVITY_INTERVAL_MS = 100;
const MAX_MIXER_QUEUE_FRAMES = 6;
const MAX_MIXER_PACER_LAG_MS = AUDIO_CLOCK_INTERVAL_MS * 2;
const MAX_MIXER_FRAME_AGE_MS = 200;
const MAX_MIXER_QUEUE_AFTER_LATE_TICK = 2;
export const ADAPTIVE_STEADY_MAX_FRAMES = 2;
export const PARTIAL_PCM_MAX_GAP_MS = 200;
export const ADAPTIVE_DTX_HOLD_MS = 200;
// The pre-CFT implementation used a 4-frame queue, an 80 ms age bound and one
// retained frame after a late tick. Keep those values for direct deployments.
const LEGACY_MAX_MIXER_QUEUE_FRAMES = 4;
const LEGACY_MAX_MIXER_FRAME_AGE_MS = LEGACY_MAX_MIXER_QUEUE_FRAMES * AUDIO_CLOCK_INTERVAL_MS;
const LEGACY_MAX_MIXER_QUEUE_AFTER_LATE_TICK = 1;
const MIXER_UNDERRUN_WINDOW_MS = 200;
// This threshold is used only for the speaking indicator. It must never decide
// whether a media packet is forwarded or queued: quiet/comfort-noise Opus
// packets are still valid media and dropping them can break decoder continuity.
const SPEAKER_ACTIVITY_RMS = 160;

// WebRTC is served by the WebSpeak process itself. The default range is also
// published by the bundled Docker Compose file; advanced administrators can
// change it in the admin console before enabling WebRTC.
export interface WebRtcAudioOptions {
  enabled: boolean;
  publicHost?: string;
  ipv6Enabled?: boolean;
  stunServer?: string;
  /** Full ICE list, including TURN; takes precedence over `stunServer`. */
  iceServers?: VoiceIceServer[];
  iceTransportPolicy?: VoiceIceTransportPolicy;
  udpPortRange?: [number, number];
}

/** The mixer only encodes; per-speaker decoders are created separately below. */
type MixerEncoder = Pick<OpusEncoder, "encode" | "dispose">;

export interface WebRtcAudioSessionOptions {
  connectionId: string;
  publicAddresses?: string[];
  ipv6Enabled?: boolean;
  stunServer?: string;
  iceServers?: VoiceIceServer[];
  iceTransportPolicy?: VoiceIceTransportPolicy;
  /** `legacy` preserves the direct-deployment mixer; `adaptive` is the CFT path. */
  profile?: VoiceProfile;
  /** Monotonic clock injection point for deterministic mixer tests. */
  now?: () => number;
  publicHost?: string;
  udpPortRange?: [number, number];
  logger: LoggerType;
  /** Mirrors `VoiceBridgeDependencies.createEncoder`; production uses `@discordjs/opus`. */
  createEncoder?: () => MixerEncoder;
  microphoneMuted?: boolean;
  accompanimentActive?: boolean;
  onVoiceFrame: (data: Buffer, codec: 4 | 5) => void;
  onVoiceActivity: (clientIds: number[]) => void;
}

export interface WebRtcAudioStats {
  webrtcIngressRtpFrames: number;
  webrtcIngressRtpFirstAt: number | null;
  webrtcIngressRtpLastAt: number | null;
  webrtcIngressRtpMaxGapMs: number;
  webrtcEgressRtpFrames: number;
  webrtcEgressRtpFirstAt: number | null;
  webrtcEgressRtpLastAt: number | null;
  webrtcEgressRtpMaxGapMs: number;
  webrtcQueuePeakFrames: number;
  webrtcQueueDroppedFrames: number;
  webrtcQueueUnderrunTicks: number;
  webrtcPacerLateTicks: number;
  webrtcQueueCurrentFrames: number;
  webrtcIngressQuietFrames: number;
  webrtcIngressDecodeErrors: number;
  webrtcDownlinkDecodedFrames: number;
  webrtcDownlinkDecodeErrors: number;
  webrtcDownlinkShortFrames: number;
  /** RTP packets suppressed while the adaptive mixer is in silence DTX. */
  dtxSkippedPackets?: number;
  /** Estimated ingress RTP packets lost from sequence gaps. */
  ingressRtpPacketsLost?: number;
  /** Ingress RTP packets that arrived late (small backward sequence jump). */
  ingressRtpOutOfOrder?: number;
  /** Ingress RTP packets repeating the last accepted sequence number. */
  ingressRtpDuplicates?: number;
}

interface PendingAudioFrame {
  pcm: Buffer;
  receivedAt: number;
}

/**
 * One low-latency WebRTC audio session for one browser connection.
 *
 * TeamSpeak provides one Opus payload per speaker. WebRTC has one negotiated
 * audio track in this first transport, so this class mixes one 20 ms frame
 * from each active speaker and packetizes the result as RTP. Each speaker has
 * a very small bounded queue so bursts from the TeamSpeak adapter can be
 * smoothed without turning into an ever-growing playback delay.
 */
export class WebRtcAudioSession {
  readonly peer: RTCPeerConnection;
  private readonly logger: LoggerType;
  private readonly onVoiceFrame: (data: Buffer, codec: 4 | 5) => void;
  private readonly onVoiceActivity: (clientIds: number[]) => void;
  private readonly outgoingTrack: MediaStreamTrack;
  private readonly decoderByClient = new Map<number, OpusEncoder>();
  private readonly decoderCodecByClient = new Map<number, 4 | 5>();
  private readonly partialPcmByClient = new Map<number, Buffer>();
  private readonly pendingFrames = new Map<number, PendingAudioFrame[]>();
  private readonly memberVolumes = new Map<number, number>();
  private readonly activeSpeakerIds = new Set<number>();
  private readonly opusPayloadTypes = new Set<number>();
  private audioTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly activityTimer: ReturnType<typeof setInterval>;
  private encoder: MixerEncoder | null;
  private sequenceNumber = randomInt(0, 65_536);
  private timestamp = randomInt(0, 0x1_0000_0000) >>> 0;
  private readonly ssrc = randomInt(1, 0x1_0000_0000) >>> 0;
  private outgoingPayloadType = DEFAULT_WEBRTC_OPUS_PAYLOAD_TYPE;
  private closed = false;
  private closePromise: Promise<void> | null = null;
  private nextAudioDeadline = 0;
  private lastIngressRtpAt: number | null = null;
  private lastEgressRtpAt: number | null = null;
  private lastAudioRtpAt: number | null = null;
  private lastQueueEnqueuedAt: number | null = null;
  private readonly mixerQueueFrames: number;
  private readonly maxMixerFrameAgeMs: number;
  private readonly mixerQueueAfterLateTick: number;
  private readonly rtpMarkerAlways: boolean;
  private readonly adaptiveMixer: boolean;
  private readonly clock?: () => number;
  private readonly ingressSequenceTracker = new IngressRtpSequenceTracker();
  private readonly lastEnqueueAtMs = new Map<number, number>();
  private lastActiveAtMs = 0;
  private dtxRecoveryMarkerPending = false;
  private microphoneMuted: boolean;
  private accompanimentActive: boolean;
  private readonly stats: WebRtcAudioStats = {
    webrtcIngressRtpFrames: 0,
    webrtcIngressRtpFirstAt: null,
    webrtcIngressRtpLastAt: null,
    webrtcIngressRtpMaxGapMs: 0,
    webrtcEgressRtpFrames: 0,
    webrtcEgressRtpFirstAt: null,
    webrtcEgressRtpLastAt: null,
    webrtcEgressRtpMaxGapMs: 0,
    webrtcQueuePeakFrames: 0,
    webrtcQueueDroppedFrames: 0,
    webrtcQueueUnderrunTicks: 0,
    webrtcPacerLateTicks: 0,
    webrtcQueueCurrentFrames: 0,
    webrtcIngressQuietFrames: 0,
    webrtcIngressDecodeErrors: 0,
    webrtcDownlinkDecodedFrames: 0,
    webrtcDownlinkDecodeErrors: 0,
    webrtcDownlinkShortFrames: 0,
    dtxSkippedPackets: 0,
    ingressRtpPacketsLost: 0,
    ingressRtpOutOfOrder: 0,
    ingressRtpDuplicates: 0,
  };

  constructor(options: WebRtcAudioSessionOptions) {
    this.clock = options.now;
    this.logger = options.logger.child({ component: "webrtc-audio", connectionId: options.connectionId });
    this.onVoiceFrame = options.onVoiceFrame;
    this.onVoiceActivity = options.onVoiceActivity;
    const profile = options.profile ?? "legacy";
    this.adaptiveMixer = profile !== "legacy";
    this.mixerQueueFrames = profile === "legacy" ? LEGACY_MAX_MIXER_QUEUE_FRAMES : MAX_MIXER_QUEUE_FRAMES;
    this.maxMixerFrameAgeMs = profile === "legacy" ? LEGACY_MAX_MIXER_FRAME_AGE_MS : MAX_MIXER_FRAME_AGE_MS;
    this.mixerQueueAfterLateTick = profile === "legacy" ? LEGACY_MAX_MIXER_QUEUE_AFTER_LATE_TICK : MAX_MIXER_QUEUE_AFTER_LATE_TICK;
    this.rtpMarkerAlways = profile === "legacy";
    this.lastActiveAtMs = this.now();
    this.microphoneMuted = options.microphoneMuted === true;
    this.accompanimentActive = options.accompanimentActive === true;
    this.outgoingTrack = new MediaStreamTrack({ kind: "audio" });

    const iceAdditionalHostAddresses = options.publicAddresses ?? (options.publicHost ? [options.publicHost] : undefined);
    const udpPortRange = options.udpPortRange ?? WEBRTC_UDP_PORT_RANGE;
    const iceServers = options.iceServers?.length
      ? options.iceServers
      : options.stunServer ? [{ urls: options.stunServer }] : [];
    this.peer = new RTCPeerConnection({
      // Both audio routes carry Opus; accepting PCMU would label Opus output
      // as another codec and silently discard the peer's incoming audio.
      codecs: { audio: [useOPUS()] },
      iceServers,
      iceTransportPolicy: options.iceTransportPolicy ?? "all",
      iceUseIpv4: true,
      iceUseIpv6: options.ipv6Enabled === true,
      // This controls ICE-TCP host candidates, not TURN control transport.
      // werift parses `turns:` as a TLS TURN client independently; verified in
      // peerConnection.ts createTransport() -> parseIceServers().
      iceUseTcp: false,
      icePortRange: [...udpPortRange] as [number, number],
      ...(iceAdditionalHostAddresses ? { iceAdditionalHostAddresses } : {}),
    });

    const audio = this.peer.addTransceiver("audio", { direction: "sendrecv" });
    audio.onTrack.subscribe((track) => {
      track.onReceiveRtp.subscribe((rtp) => {
        if (this.closed) return;
        this.handleIngressRtp(rtp);
      });
      void audio.sender.replaceTrack(this.outgoingTrack).catch((error: unknown) => {
        this.logger.warn({ err: error instanceof Error ? error.message : String(error) }, "Could not attach WebRTC output track");
      });
    });
    void audio.sender.replaceTrack(this.outgoingTrack).catch((error: unknown) => {
      this.logger.warn({ err: error instanceof Error ? error.message : String(error) }, "Could not prepare WebRTC output track");
    });

    const createEncoder = options.createEncoder ?? (() => new OpusEncoder(AUDIO_SAMPLE_RATE, AUDIO_CHANNELS));
    try {
      this.encoder = createEncoder();
    } catch (error: unknown) {
      this.encoder = null;
      this.logger.error({ err: error instanceof Error ? error.message : String(error) }, "Could not create WebRTC mixer encoder");
    }
    if (!this.encoder) {
      // The constructor never returns, so the caller cannot clean up after us:
      // its `peer` handle stays null and `peer?.close()` is a no-op. Roll the
      // half-built peer back here instead of stranding it on the floor.
      this.outgoingTrack.stop();
      void this.peer.close().catch(() => { /* rollback is best effort */ });
      throw new Error("WebRTC Opus codec is unavailable");
    }

    this.nextAudioDeadline = this.now();
    this.scheduleAudioTick();
    this.activityTimer = setInterval(() => this.flushSpeakerActivity(), SPEAKER_ACTIVITY_INTERVAL_MS);
    this.activityTimer.unref?.();
    this.peer.onconnectionstatechange = () => {
      this.logger.info({ state: this.peer.connectionState }, "WebRTC connection state changed");
    };
  }

  get isConnected(): boolean {
    return !this.closed && this.peer.connectionState === "connected";
  }

  getStats(): WebRtcAudioStats {
    return { ...this.stats, webrtcQueueCurrentFrames: this.getQueueFrameCount() };
  }

  private now(): number {
    return this.clock ? this.clock() : performance.now();
  }

  private handleIngressRtp(rtp: RtpPacket): void {
    const receivedAt = this.now();
    if (this.lastIngressRtpAt !== null) this.stats.webrtcIngressRtpMaxGapMs = Math.max(this.stats.webrtcIngressRtpMaxGapMs, Math.round(receivedAt - this.lastIngressRtpAt));
    this.lastIngressRtpAt = receivedAt;
    this.stats.webrtcIngressRtpFirstAt ??= Date.now();
    this.stats.webrtcIngressRtpLastAt = Date.now();
    this.stats.webrtcIngressRtpFrames++;
    const header = rtp.header as { payloadType: number; sequenceNumber?: number; seqNumber?: number };
    const sequenceNumber = header.sequenceNumber ?? header.seqNumber;
    if (sequenceNumber !== undefined) {
      const duplicate = this.ingressSequenceTracker.observe(sequenceNumber);
      this.stats.ingressRtpPacketsLost = this.ingressSequenceTracker.counters.packetsLost;
      this.stats.ingressRtpOutOfOrder = this.ingressSequenceTracker.counters.outOfOrder;
      this.stats.ingressRtpDuplicates = this.ingressSequenceTracker.counters.duplicates;
      // Only the adaptive profile suppresses retransmitted duplicate RTP
      // packets. Legacy keeps forwarding everything byte-for-byte as before.
      if (duplicate && this.adaptiveMixer) return;
    }
    if (!this.opusPayloadTypes.has(rtp.header.payloadType)) return;
    const payload = Buffer.from(rtp.payload);
    // A muted microphone must stop the browser user's TeamSpeak voice
    // packets at the gateway. Browser-side track.enabled/gain changes
    // still produce RTP comfort-silence on some browsers, and forwarding
    // those packets makes TeamSpeak keep the user in the speaking state.
    // When accompaniment is active, keep forwarding the mixed track: the
    // browser has already removed only the microphone component.
    if (this.microphoneMuted && !this.accompanimentActive) return;
    // Forward every valid negotiated Opus payload unchanged. Do not
    // decode it for RMS analysis or pass it through a speech/silence gate:
    // quiet frames are still part of the codec timeline and dropping them
    // can cause downstream gaps, clicks, or decoder recovery artifacts.
    this.onVoiceFrame(payload, this.accompanimentActive ? 5 : 4);
  }

  async createAnswer(offer: WebRtcSessionDescription): Promise<WebRtcSessionDescription> {
    if (this.closed) throw new Error("WebRTC session is closed");
    await this.peer.setRemoteDescription(offer);
    const transceiver = this.peer.getTransceivers().find((candidate) => candidate.kind === "audio");
    const opus = transceiver?.codecs.filter(codec => codec.mimeType.toLowerCase() === "audio/opus" && codec.clockRate === AUDIO_SAMPLE_RATE) ?? [];
    if (!transceiver || !opus.length) throw new Error("WebRTC offer did not negotiate Opus audio");
    // Use negotiated audio codecs, not rtpmap lines from unrelated media or
    // a guessed payload type when the offer contains no usable audio.
    this.opusPayloadTypes.clear();
    for (const codec of opus) this.opusPayloadTypes.add(codec.payloadType);
    this.outgoingPayloadType = opus[0]!.payloadType;
    await transceiver.sender.replaceTrack(this.outgoingTrack);
    const answer = await this.peer.createAnswer();
    await this.peer.setLocalDescription({
      ...answer,
      sdp: addOpusFmtpParameters(answer.sdp ?? "", ["stereo=1", "sprop-stereo=1"]),
    });
    const description = this.peer.localDescription;
    if (!description) throw new Error("WebRTC answer was not created");
    if (description.type !== "answer" && description.type !== "offer") throw new Error("Unexpected WebRTC answer type");
    return {
      type: description.type,
      sdp: addOpusFmtpParameters(description.sdp, ["stereo=1", "sprop-stereo=1"]),
    };
  }

  pushTeamSpeakVoice(data: TSVoiceData): void {
    if (this.closed || (data.codec !== 4 && data.codec !== 5)) return;
    let decoder = this.decoderByClient.get(data.clientId);
    if (decoder && this.decoderCodecByClient.get(data.clientId) !== data.codec) {
      try { decoder.dispose(); } catch { /* a codec transition must still reset queued PCM */ }
      this.decoderByClient.delete(data.clientId);
      this.decoderCodecByClient.delete(data.clientId);
      this.partialPcmByClient.delete(data.clientId);
      this.lastEnqueueAtMs.delete(data.clientId);
      this.pendingFrames.delete(data.clientId);
      decoder = undefined;
    }
    if (!decoder) {
      try {
        // @discordjs/opus exposes decoding on OpusEncoder instances too;
        // there is no separate OpusDecoder constructor in that package.
        decoder = new OpusEncoder(AUDIO_SAMPLE_RATE, data.codec === 4 ? 1 : 2);
        this.decoderByClient.set(data.clientId, decoder);
        this.decoderCodecByClient.set(data.clientId, data.codec);
      } catch (error: unknown) {
        this.logger.warn({ err: error instanceof Error ? error.message : String(error) }, "Could not create WebRTC mixer decoder");
        return;
      }
    }
    try {
      const pcm = decoder.decode(data.data);
      this.stats.webrtcDownlinkDecodedFrames++;
      const inputChannels = data.codec === 4 ? 1 : 2;
      if (pcm.length < inputChannels * 2 || pcm.length % (inputChannels * 2) !== 0) {
        this.stats.webrtcDownlinkShortFrames++;
        return;
      }
      let stereoPcm = pcm;
      if (inputChannels === 1) {
        stereoPcm = Buffer.allocUnsafe(pcm.length * AUDIO_CHANNELS);
        for (let inputOffset = 0, outputOffset = 0; inputOffset < pcm.length; inputOffset += 2, outputOffset += 4) {
          const sample = pcm.readInt16LE(inputOffset);
          stereoPcm.writeInt16LE(sample, outputOffset);
          stereoPcm.writeInt16LE(sample, outputOffset + 2);
        }
      }
      // TeamSpeak may deliver 10/20/40/60 ms Opus frames. Keep a partial
      // decoded frame per speaker and split every decoded buffer into the
      // fixed 20 ms cadence used by the WebRTC mixer instead of discarding
      // anything after the first 20 ms.
      const receivedAt = this.now();
      if (this.adaptiveMixer) {
        const lastReceivedAt = this.lastEnqueueAtMs.get(data.clientId);
        if (lastReceivedAt !== undefined && receivedAt - lastReceivedAt > PARTIAL_PCM_MAX_GAP_MS) {
          // A partial 10 ms PCM tail left over from an earlier sentence must
          // never be glued onto the start of a new one.
          this.partialPcmByClient.delete(data.clientId);
          this.lastEnqueueAtMs.delete(data.clientId);
        }
        this.lastEnqueueAtMs.set(data.clientId, receivedAt);
      }
      const pendingPcm = this.partialPcmByClient.get(data.clientId);
      const combined = pendingPcm ? Buffer.concat([pendingPcm, stereoPcm]) : stereoPcm;
      const rms = this.calculateRms(pcm);
      // RMS is used only for the UI speaking indicator. Every decoded frame,
      // including quiet/comfort-noise frames, continues into the queue so the
      // receiver keeps an uninterrupted codec timeline.
      if (rms >= SPEAKER_ACTIVITY_RMS) this.activeSpeakerIds.add(data.clientId);
      let offset = 0;
      let enqueued = false;
      let queue = this.pendingFrames.get(data.clientId);
      while (offset + AUDIO_FRAME_BYTES <= combined.length) {
        if (!queue) {
          queue = [];
          this.pendingFrames.set(data.clientId, queue);
        }
        if (queue.length >= this.mixerQueueFrames) {
          queue.shift();
          this.stats.webrtcQueueDroppedFrames++;
        }
        queue.push({
          pcm: Buffer.from(combined.subarray(offset, offset + AUDIO_FRAME_BYTES)),
          receivedAt,
        });
        enqueued = true;
        offset += AUDIO_FRAME_BYTES;
      }
      if (offset < combined.length) this.partialPcmByClient.set(data.clientId, Buffer.from(combined.subarray(offset)));
      else this.partialPcmByClient.delete(data.clientId);
      if (enqueued) {
        this.lastQueueEnqueuedAt = receivedAt;
        this.stats.webrtcQueuePeakFrames = Math.max(this.stats.webrtcQueuePeakFrames, this.getQueueFrameCount());
      }
    } catch {
      this.stats.webrtcDownlinkDecodeErrors++;
      // A malformed or codec-transition packet is discarded without touching
      // the peer connection. The next valid Opus frame can recover the stream.
    }
  }

  close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.closed = true;
    if (this.audioTimer) clearTimeout(this.audioTimer);
    this.audioTimer = null;
    clearInterval(this.activityTimer);
    this.pendingFrames.clear();
    this.memberVolumes.clear();
    this.partialPcmByClient.clear();
    this.activeSpeakerIds.clear();
    this.lastEnqueueAtMs?.clear();
    // Publish the completion before disposing resources: even reentrant or
    // concurrent callers must wait for the same physical peer shutdown.
    this.closePromise = Promise.resolve().then(async () => {
      const decoders = [...this.decoderByClient.values()];
      this.decoderByClient.clear();
      this.decoderCodecByClient.clear();
      for (const decoder of decoders) {
        try { decoder.dispose(); } catch { /* continue releasing other resources */ }
      }
      const encoder = this.encoder;
      this.encoder = null;
      try { encoder?.dispose(); } catch { /* the track and peer still need closing */ }
      try { this.outgoingTrack.stop(); } catch { /* always attempt peer shutdown */ }
      await this.peer.close();
    });
    return this.closePromise;
  }

  private scheduleAudioTick(): void {
    if (this.closed) return;
    const delay = Math.max(0, this.nextAudioDeadline - this.now());
    this.audioTimer = setTimeout(() => this.flushAudio(), delay);
    this.audioTimer.unref?.();
  }

  private flushAudio(): void {
    if (this.closed) return;
    const now = this.now();
    if (now > this.nextAudioDeadline + MAX_MIXER_PACER_LAG_MS) {
      this.stats.webrtcPacerLateTicks++;
      this.nextAudioDeadline = now;
      this.trimQueuesAfterLateTick();
    }
    this.nextAudioDeadline += AUDIO_CLOCK_INTERVAL_MS;
    this.audioTimer = null;
    this.mixAndSendAudio();
    this.scheduleAudioTick();
  }

  private mixAndSendAudio(): void {
    if (!this.encoder) {
      return;
    }
    const now = this.now();
    if (this.adaptiveMixer) this.pruneAdaptiveMixerState(now);
    if (!this.pendingFrames.size) {
      if (this.lastQueueEnqueuedAt !== null && now - this.lastQueueEnqueuedAt <= MIXER_UNDERRUN_WINDOW_MS) {
        this.stats.webrtcQueueUnderrunTicks++;
      }
    }
    const mixed = new Int32Array(AUDIO_FRAME_SAMPLES * AUDIO_CHANNELS);
    const hasAudio = this.pendingFrames.size > 0;
    if (this.adaptiveMixer) {
      if (hasAudio) {
        this.lastActiveAtMs = now;
      } else if (this.shouldSuppressSilence(now)) {
        this.advanceRtpClockForDtx();
        return;
      }
    }
    for (const [clientId, queue] of this.pendingFrames) {
      const frame = queue.shift();
      if (queue.length === 0) this.pendingFrames.delete(clientId);
      if (!frame) continue;
      const volume = this.memberVolumes.get(clientId) ?? 1;
      for (let index = 0; index < AUDIO_FRAME_SAMPLES * AUDIO_CHANNELS; index++) {
        mixed[index] += Math.round(frame.pcm.readInt16LE(index * 2) * volume);
      }
    }
    if (this.adaptiveMixer) {
      // Converge any remaining burst backlog only after this tick consumed its
      // frame: a 40/60 ms TeamSpeak packet is split into 2-3 back-to-back 20 ms
      // frames, so shedding before the shift would drop the head of every
      // packet. The consumed frame always plays; excess above the steady bound
      // is collapsed oldest-first within the same tick.
      for (const [clientId, queue] of this.pendingFrames) {
        while (queue.length > ADAPTIVE_STEADY_MAX_FRAMES) {
          queue.shift();
          this.stats.webrtcQueueDroppedFrames++;
        }
        if (queue.length === 0) this.pendingFrames.delete(clientId);
      }
    }

    // One RTP stream needs one continuous Opus encoder state. Alternating
    // source packets with our encoded silence/mixes corrupts decoder history
    // and can suppress otherwise valid speech without any packet loss.
    const pcm = Buffer.allocUnsafe(AUDIO_FRAME_BYTES);
    for (let index = 0; index < AUDIO_FRAME_SAMPLES * AUDIO_CHANNELS; index++) {
      // Keep a fixed gain for the mixed path. Per-sample soft limiting changes
      // the waveform's apparent loudness as the source level changes, which
      // is especially noticeable on music. Only clip actual overflow caused
      // by simultaneous speakers; never normalize by the active speaker count.
      const sample = this.adaptiveMixer
        ? softLimitSample(mixed[index]!)
        : Math.max(-32_768, Math.min(32_767, mixed[index]!));
      pcm.writeInt16LE(sample, index * 2);
    }
    try {
      const encoded = this.encoder.encode(pcm);
      this.sendRtpAudio(encoded, hasAudio);
    } catch {
      // A peer closing concurrently may reject a packet; teardown owns the
      // session lifecycle and no per-frame error needs to reach the logs.
    }
  }

  private sendRtpAudio(encoded: Buffer, hasAudio: boolean): void {
    const now = this.now();
    const recoveringFromDtx = this.dtxRecoveryMarkerPending === true;
    const marker = this.rtpMarkerAlways
      ? true
      : hasAudio && (recoveringFromDtx || this.lastAudioRtpAt === null || now - this.lastAudioRtpAt > 40);
    if (recoveringFromDtx && hasAudio) this.dtxRecoveryMarkerPending = false;
    const packet = new RtpPacket(new RtpHeader({
      payloadType: this.outgoingPayloadType,
      sequenceNumber: this.sequenceNumber,
      timestamp: this.timestamp,
      ssrc: this.ssrc,
      marker,
    }), encoded);
    this.sequenceNumber = (this.sequenceNumber + 1) & 0xffff;
    this.timestamp = (this.timestamp + AUDIO_FRAME_SAMPLES) >>> 0;
    this.outgoingTrack.writeRtp(packet);
    const sentAt = this.now();
    if (hasAudio) this.lastAudioRtpAt = sentAt;
    if (this.lastEgressRtpAt !== null) this.stats.webrtcEgressRtpMaxGapMs = Math.max(this.stats.webrtcEgressRtpMaxGapMs, Math.round(sentAt - this.lastEgressRtpAt));
    this.lastEgressRtpAt = sentAt;
    this.stats.webrtcEgressRtpFirstAt ??= Date.now();
    this.stats.webrtcEgressRtpLastAt = Date.now();
    this.stats.webrtcEgressRtpFrames++;
  }

  private flushSpeakerActivity(): void {
    if (this.closed || !this.activeSpeakerIds.size) return;
    const ids = [...this.activeSpeakerIds];
    this.activeSpeakerIds.clear();
    this.onVoiceActivity(ids);
  }

  setMicrophoneMuted(muted: boolean): void {
    this.microphoneMuted = muted;
  }

  setAccompanimentActive(active: boolean): void {
    this.accompanimentActive = active;
  }

  setMemberVolume(clientId: number, volume: number): void {
    if (!Number.isInteger(clientId) || clientId <= 0 || clientId > 65535 || !Number.isFinite(volume)) return;
    const normalized = Math.max(0, Math.min(4, volume));
    if (normalized === 1) this.memberVolumes.delete(clientId);
    else this.memberVolumes.set(clientId, normalized);
  }

  removeClient(clientId: number): void {
    if (!Number.isInteger(clientId) || clientId <= 0 || clientId > 65535) return;
    this.pendingFrames.delete(clientId);
    this.partialPcmByClient.delete(clientId);
    this.memberVolumes.delete(clientId);
    this.activeSpeakerIds.delete(clientId);
    this.lastEnqueueAtMs?.delete(clientId);
    const decoder = this.decoderByClient.get(clientId);
    if (!decoder) return;
    this.decoderByClient.delete(clientId);
    this.decoderCodecByClient.delete(clientId);
    try { decoder.dispose(); } catch { /* continue after codec cleanup failures */ }
  }

  private calculateRms(pcm: Buffer): number {
    let sum = 0;
    let samples = 0;
    for (let index = 0; index + 1 < pcm.length; index += 2) {
      const sample = pcm.readInt16LE(index);
      sum += sample * sample;
      samples++;
    }
    return samples ? Math.sqrt(sum / samples) : 0;
  }

  private trimQueuesAfterLateTick(): void {
    const now = this.now();
    for (const [clientId, queue] of this.pendingFrames) {
      while (queue.length > this.mixerQueueAfterLateTick) {
        queue.shift();
        this.stats.webrtcQueueDroppedFrames++;
      }
      while (queue[0] && now - queue[0].receivedAt > this.maxMixerFrameAgeMs) {
        queue.shift();
        this.stats.webrtcQueueDroppedFrames++;
      }
      if (queue.length === 0) this.pendingFrames.delete(clientId);
    }
  }

  /** Adaptive-only stale frame and partial PCM cleanup. */
  private pruneAdaptiveMixerState(now: number): void {
    for (const [clientId, queue] of this.pendingFrames) {
      while (queue[0] && now - queue[0].receivedAt > this.maxMixerFrameAgeMs) {
        queue.shift();
        this.stats.webrtcQueueDroppedFrames++;
      }
      if (queue.length === 0) this.pendingFrames.delete(clientId);
    }
    for (const clientId of this.partialPcmByClient.keys()) {
      const lastReceivedAt = this.lastEnqueueAtMs.get(clientId);
      if (lastReceivedAt !== undefined && now - lastReceivedAt > PARTIAL_PCM_MAX_GAP_MS) {
        this.partialPcmByClient.delete(clientId);
        this.lastEnqueueAtMs.delete(clientId);
      }
    }
  }

  private shouldSuppressSilence(now: number): boolean {
    if (!this.adaptiveMixer) return false;
    const dtxSetting = (process.env.WEBSPEAK_VOICE_DTX ?? "").trim();
    if (/^(?:0|false|no|off)$/i.test(dtxSetting)) return false;
    return now - this.lastActiveAtMs > ADAPTIVE_DTX_HOLD_MS;
  }

  private advanceRtpClockForDtx(): void {
    // One suppressed 20 ms tick is indistinguishable on the wire from one
    // lost packet: advance sequence and timestamp exactly one frame so the
    // receiver's jitter buffer resumes with the correct RTP timeline.
    this.sequenceNumber = (this.sequenceNumber + 1) & 0xffff;
    this.timestamp = (this.timestamp + AUDIO_FRAME_SAMPLES) >>> 0;
    this.stats.dtxSkippedPackets = (this.stats.dtxSkippedPackets ?? 0) + 1;
    this.dtxRecoveryMarkerPending = true;
    // The suppressed tick still occupies the egress RTP timeline (sequence
    // and timestamp advanced above), so keep the egress gap clock in step;
    // otherwise the first packet after DTX reports the whole silence stretch
    // as one oversized egress gap.
    this.lastEgressRtpAt = this.now();
  }

  private getQueueFrameCount(): number {
    let count = 0;
    for (const queue of this.pendingFrames.values()) count += queue.length;
    return count;
  }

}
