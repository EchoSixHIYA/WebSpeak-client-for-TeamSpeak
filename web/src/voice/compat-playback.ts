import { createRemotePlayback, type FallbackPlaybackStats, type PlaybackTiming } from "./remote-playback.js";
import { opusOutputTimestampUs, opusPacketDurationUs } from "./opus-packet.js";
import { SILENCE_RESET_MS } from "./jitter-buffer.js";
import { DEFAULT_CONCEALMENT_FRAME_SAMPLES, maxConcealmentFrames, synthesizeConcealmentFrames } from "./pcm-concealment.js";

/**
 * Compatibility-mode playback built around an AudioWorklet render thread.
 *
 * The worklet owns per-speaker FIFO queues, the 40-60 ms start-up cushion,
 * the ~300 ms bounded backlog and mixing. This host only decodes Opus (WebCodecs
 * with a WASM fallback), tracks sender sequence numbers per speaker, inserts
 * pitch-based concealment frames for small gaps and transfers planar PCM to the
 * worklet. No `AudioBufferSourceNode`, sender-clock anchor, p95 estimator or
 * periodic insert/skip correction lives on this path.
 */

export interface WasmOpusDecoderLike {
  ready?: Promise<unknown>;
  decodeFrame(data: Uint8Array): Promise<{
    channelData?: Float32Array[];
    samplesDecoded?: number;
    error?: unknown;
    errors?: unknown[];
  }>;
  free?(): void | Promise<void>;
  terminate?(): void;
}

interface CompatPlaybackOptions {
  getContext(): AudioContext;
  getVolume(clientId: number): number;
  onDecodeError(): void;
  onDrop(): void;
  mode?: "legacy" | "adaptive" | (() => "legacy" | "adaptive");
  maxBufferAheadMs?: number | (() => number);
  /** Test seam; production dynamically imports `opus-decoder`. */
  createWasmDecoder?: (channels: 1 | 2) => Promise<WasmOpusDecoderLike>;
}

interface CompatPlayback {
  play(clientId: number, codec: 4 | 5, opusData: Uint8Array, timing?: PlaybackTiming): void;
  clear(clientId: number): void;
  clearAll(): void;
  getStats(): FallbackPlaybackStats;
  updateVolume(clientId: number): void;
  updateVolumes(): void;
  dispose(): void;
}

interface PendingFrame {
  clientId: number;
  codec: 4 | 5;
  data: Uint8Array;
  timing?: PlaybackTiming;
}

/** Per-packet decode metadata kept in FIFO order with the decoder input. */
interface DecodeMeta extends PlaybackTiming {
  timestamp: number;
}

interface WorkletSpeaker {
  codec: 4 | 5;
  channels: 1 | 2;
  decoder: AudioDecoder | null;
  wasm: WasmOpusDecoderLike | null;
  wasmQueue: { data: Uint8Array; timing: PlaybackTiming }[];
  wasmPumping: boolean;
  switchingToWasm: boolean;
  timestamp: number;
  decodeQueueStrikes: number;
  decodedFrames: number;
  lastPacketAt: number;
  /** WebCodecs input metadata, one entry per successfully submitted decode(). */
  metaQueue: DecodeMeta[];
  /** Last sequence number emitted for this speaker; null until (re)baselined. */
  lastSeq: number | null;
  lastSenderMs?: number;
  /** Consecutive out-of-window forward jumps (delta > 128) seen since the last forward frame. */
  lateStreak: number;
  /** Last real decoded frame per channel, retained for pitch extrapolation. */
  plcHistoryLeft: Float32Array | null;
  plcHistoryRight: Float32Array | null;
}

const WORKLET_MODULE_URL = "/compat-voice-worklet.js";
const WORKLET_PROCESSOR_NAME = "webspeak-compat-player";
const START_BUFFER_MS = 48;
const MIN_MAX_BUFFER_MS = 180;
const MAX_MAX_BUFFER_MS = 300;
const DEFAULT_MAX_BUFFER_MS = 300;
const MAX_PENDING_FRAMES = 160;
const DECODE_QUEUE_HIGH_WATER = 24;
const DECODE_QUEUE_HIGH_WATER_STRIKES = 8;
const MAX_WASM_QUEUE = 120;
const WASM_INIT_TIMEOUT_MS = 4_000;
const MAX_WASM_FAILURES = 3;
const WASM_FAILURE_WINDOW_MS = 30_000;
// Conceal at most three 20 ms frames (60 ms) from a seq gap. Larger forward
// jumps within delta [1, 128] (80 ms .. ~2.5 s missing) re-anchor the worklet
// queue (clear); out-of-window deltas (> 128) are dropped as late until this
// many in a row prove the sender re-synced its seq baseline and re-anchor too.
const LATE_REANCHOR_STREAK = 4;
// Dynamic `configure` updates: ignore noise below 16 ms and throttle to 500 ms.
const CONFIGURE_DELTA_MS = 16;
const CONFIGURE_THROTTLE_MS = 500;
// maxBufferAheadMs reflects the maximum over the most recent telemetry windows
// instead of a lifetime high-water mark.
const TELEMETRY_WINDOW = 5;

function supportsAudioWorklet(context: AudioContext): boolean {
  return typeof AudioWorkletNode !== "undefined"
    && Boolean(context.audioWorklet)
    && typeof context.audioWorklet.addModule === "function";
}

function clampMaxBufferMs(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MAX_BUFFER_MS;
  return Math.min(MAX_MAX_BUFFER_MS, Math.max(MIN_MAX_BUFFER_MS, Math.round(value)));
}

function normalizeSeq(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255 ? value : undefined;
}

async function defaultCreateWasmDecoder(channels: 1 | 2): Promise<WasmOpusDecoderLike> {
  const module = await import("opus-decoder") as unknown as {
    OpusDecoderWebWorker?: new (options: { sampleRate: number; channels: number }) => WasmOpusDecoderLike;
    OpusDecoder?: new (options: { sampleRate: number; channels: number }) => WasmOpusDecoderLike;
  };
  const Decoder = module.OpusDecoderWebWorker ?? module.OpusDecoder;
  if (!Decoder) throw new Error("opus-decoder exports no decoder");
  return new Decoder({ sampleRate: 48_000, channels });
}

function releaseWasmDecoder(decoder: WasmOpusDecoderLike): void {
  // A worker stuck in startup cannot acknowledge an asynchronous free command.
  try {
    if (decoder.terminate) decoder.terminate();
    else void Promise.resolve(decoder.free?.()).catch(() => undefined);
  } catch { /* already released */ }
}

export function createCompatPlayback(options: CompatPlaybackOptions): CompatPlayback {
  let chosen: "worklet" | "fallback" | null = null;
  let worklet: WorkletEngine | null = null;
  let fallback: ReturnType<typeof createRemotePlayback> | null = null;

  function currentMode(): "legacy" | "adaptive" {
    try {
      const configured = options.mode;
      const value = typeof configured === "function" ? configured() : configured ?? "adaptive";
      return value === "legacy" ? "legacy" : "adaptive";
    } catch {
      return "adaptive";
    }
  }

  function bufferCapMs(): number {
    try {
      const configured = options.maxBufferAheadMs;
      return clampMaxBufferMs(typeof configured === "function" ? configured() : configured ?? DEFAULT_MAX_BUFFER_MS);
    } catch {
      return DEFAULT_MAX_BUFFER_MS;
    }
  }

  function fallbackPlayback(mode: "legacy" | "adaptive") {
    fallback ??= createRemotePlayback({
      getContext: options.getContext,
      getVolume: options.getVolume,
      onDecodeError: options.onDecodeError,
      onDrop: options.onDrop,
      mode,
      maxBufferAheadMs: options.maxBufferAheadMs,
    });
    return fallback;
  }

  function switchToFallback(replay: PendingFrame[]): void {
    worklet?.dispose();
    worklet = null;
    chosen = "fallback";
    const target = fallbackPlayback("adaptive");
    for (const frame of replay) {
      target.play(frame.clientId, frame.codec, frame.data, frame.timing);
    }
  }

  function select(context: AudioContext): "worklet" | "fallback" {
    const desired = currentMode();
    if (desired === "legacy") {
      if (chosen === "worklet") {
        worklet?.dispose();
        worklet = null;
        fallback = null;
      }
      chosen = "fallback";
      fallbackPlayback("legacy");
      return "fallback";
    }
    if (chosen === "worklet") return "worklet";
    if (chosen === "fallback") {
      // A fallback created for legacy cannot carry adaptive semantics, but the
      // server never switches profile mid-session; keep the existing instance.
      return "fallback";
    }
    if (!supportsAudioWorklet(context)) {
      chosen = "fallback";
      fallbackPlayback("adaptive");
      return "fallback";
    }
    chosen = "worklet";
    worklet = new WorkletEngine(options, bufferCapMs(), replay => switchToFallback(replay));
    return "worklet";
  }

  return {
    play(clientId, codec, opusData, timing) {
      try {
        if (opusData.length < 3 || !opusPacketDurationUs(opusData)) {
          options.onDrop();
          return;
        }
        const context = options.getContext();
        // Profile changes happen before audio starts; if one lands later, move
        // the engine rather than mixing schedules.
        if (chosen === "worklet" && currentMode() === "legacy") {
          const pending = worklet?.drainPending() ?? [];
          worklet?.dispose();
          worklet = null;
          fallback = null;
          chosen = "fallback";
          const target = fallbackPlayback("legacy");
          for (const frame of pending) target.play(frame.clientId, frame.codec, frame.data, frame.timing);
        }
        const engine = select(context);
        if (engine === "fallback") {
          fallback?.play(clientId, codec, opusData, timing);
          return;
        }
        worklet?.play(clientId, codec, opusData, timing);
      } catch {
        options.onDecodeError();
      }
    },
    clear(clientId) {
      worklet?.clear(clientId);
      fallback?.clear(clientId);
    },
    clearAll() {
      worklet?.clearAll();
      fallback?.clearAll();
    },
    getStats() {
      if (chosen === "worklet" && worklet) return worklet.getStats();
      return fallback?.getStats() ?? {
        bufferTargetMs: 0,
        bufferResets: 0,
        maxBufferAheadMs: 0,
        skippedFrames: 0,
        concealedFrames: 0,
        lateFrames: 0,
      };
    },
    updateVolume(clientId) {
      worklet?.updateVolume(clientId, options.getVolume(clientId));
      fallback?.updateVolume(clientId);
    },
    updateVolumes() {
      worklet?.updateVolumes(clientId => options.getVolume(clientId));
      fallback?.updateVolumes();
    },
    dispose() {
      worklet?.dispose();
      worklet = null;
      fallback?.clearAll();
      fallback = null;
      chosen = null;
    },
  };
}

class WorkletEngine {
  private node: AudioWorkletNode | null = null;
  private loading = false;
  private failed = false;
  private disposed = false;
  private readonly pending: PendingFrame[] = [];
  private readonly speakers = new Map<number, WorkletSpeaker>();
  private readonly pendingVolumes = new Map<number, number>();
  private readonly wasmFailures = new Map<number, { count: number; lastAt: number }>();
  // Recent telemetry windows' maxBufferedMs values (sliding window).
  private readonly windowMaxBuffered: number[] = [];
  private telemetryUnderruns = 0;
  private telemetryDroppedFrames = 0;
  private workletTargetMs: number | null = null;
  private hostDroppedFrames = 0;
  private hostLateFrames = 0;
  private concealedFrames = 0;
  private bufferResets = 0;
  private syncedMaxBufferMs: number;
  private lastConfigureAt = 0;

  constructor(
    private readonly options: CompatPlaybackOptions,
    maxBufferMs: number,
    private readonly onUnavailable: (replay: PendingFrame[]) => void,
  ) {
    this.syncedMaxBufferMs = maxBufferMs;
  }

  play(clientId: number, codec: 4 | 5, opusData: Uint8Array, timing?: PlaybackTiming): void {
    if (this.disposed) return;
    if (!this.node) {
      this.enqueuePending(clientId, codec, opusData, timing);
      this.ensureNode(this.options.getContext());
      return;
    }
    this.syncConfigure();
    this.feed(clientId, codec, opusData, timing);
  }

  private resolveMaxBufferMs(): number {
    try {
      const configured = this.options.maxBufferAheadMs;
      return clampMaxBufferMs(typeof configured === "function" ? configured() : configured ?? DEFAULT_MAX_BUFFER_MS);
    } catch {
      return DEFAULT_MAX_BUFFER_MS;
    }
  }

  /** Push a throttled `configure` update when the caller's buffer cap moved. */
  private syncConfigure(): void {
    const node = this.node;
    if (!node) return;
    const desired = this.resolveMaxBufferMs();
    if (Math.abs(desired - this.syncedMaxBufferMs) < CONFIGURE_DELTA_MS) return;
    const now = performance.now();
    if (now - this.lastConfigureAt < CONFIGURE_THROTTLE_MS) return;
    this.syncedMaxBufferMs = desired;
    this.lastConfigureAt = now;
    node.port.postMessage({
      type: "configure",
      startBufferedMs: START_BUFFER_MS,
      maxBufferedMs: desired,
    });
  }

  private ensureNode(context: AudioContext): void {
    if (this.node || this.loading || this.failed || this.disposed) return;
    this.loading = true;
    void context.audioWorklet.addModule(WORKLET_MODULE_URL).then(() => {
      if (this.disposed || this.failed) return;
      try {
        const node = new AudioWorkletNode(context, WORKLET_PROCESSOR_NAME, {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        // After processorerror the node produces silence for the rest of its lifetime.
        node.onprocessorerror = () => this.fail();
        node.port.onmessage = event => this.handleTelemetry(event.data);
        node.connect(context.destination);
        this.lastConfigureAt = performance.now();
        node.port.postMessage({
          type: "configure",
          startBufferedMs: START_BUFFER_MS,
          maxBufferedMs: this.syncedMaxBufferMs,
        });
        this.node = node;
        for (const [clientId, gain] of this.pendingVolumes) {
          node.port.postMessage({ type: "volume", clientId, gain });
        }
        this.pendingVolumes.clear();
        this.flushPending();
      } catch {
        this.fail();
      }
    }).catch(() => this.fail());
  }

  private fail(): void {
    if (this.failed || this.disposed) return;
    this.failed = true;
    this.options.onDecodeError();
    const replay = this.drainPending();
    this.onUnavailable(replay);
  }

  private noteDrop(): void {
    this.hostDroppedFrames += 1;
    this.options.onDrop();
  }

  private enqueuePending(clientId: number, codec: 4 | 5, opusData: Uint8Array, timing?: PlaybackTiming): void {
    if (this.pending.length >= MAX_PENDING_FRAMES) {
      this.pending.shift();
      this.noteDrop();
    }
    // Copy: callers reuse or slice their transport buffers.
    this.pending.push({
      clientId,
      codec,
      data: new Uint8Array(opusData),
      timing: timing ? { ...timing } : undefined,
    });
  }

  private flushPending(): void {
    const queued = this.pending.splice(0);
    for (const frame of queued) {
      if (!this.node || this.disposed) break;
      this.feed(frame.clientId, frame.codec, frame.data, frame.timing);
    }
  }

  drainPending(): PendingFrame[] {
    return this.pending.splice(0);
  }

  private handleTelemetry(message: unknown): void {
    if (!message || typeof message !== "object") return;
    const data = message as Record<string, unknown>;
    if (data.type !== "telemetry") return;
    const pick = (...keys: string[]): number | null => {
      for (const key of keys) {
        const value = data[key];
        if (typeof value === "number" && Number.isFinite(value)) return value;
      }
      return null;
    };
    const windowMax = pick("windowMaxBufferedMs", "maxBufferedMs");
    if (windowMax !== null && windowMax >= 0) {
      this.windowMaxBuffered.push(windowMax);
      if (this.windowMaxBuffered.length > TELEMETRY_WINDOW) this.windowMaxBuffered.shift();
    }
    const underruns = pick("windowUnderruns", "underruns");
    if (underruns !== null) this.telemetryUnderruns += Math.max(0, Math.round(underruns));
    const dropped = pick("windowDroppedFrames", "droppedFrames");
    if (dropped !== null) this.telemetryDroppedFrames += Math.max(0, Math.round(dropped));
    const target = pick("targetMs");
    if (target !== null && target > 0) this.workletTargetMs = Math.round(target);
  }

  private feed(clientId: number, codec: 4 | 5, opusData: Uint8Array, timing?: PlaybackTiming): void {
    let speaker = this.speakers.get(clientId);
    if (!speaker || speaker.codec !== codec) {
      const codecChanged = Boolean(speaker && speaker.codec !== codec);
      this.closeSpeaker(clientId);
      if (codecChanged && this.node?.port) {
        // The previous channel layout may still have PCM in the worklet FIFO;
        // drop it before the new speaker starts, then restore the cached gain.
        this.node.port.postMessage({ type: "clear", clientId });
      }
      speaker = this.createSpeaker(codec);
      this.speakers.set(clientId, speaker);
      this.startWebCodecs(speaker);
      this.updateVolume(clientId, this.options.getVolume(clientId));
    }
    speaker.lastPacketAt = performance.now();
    const meta = { seq: normalizeSeq(timing?.seq), audioStartMs: timing?.audioStartMs };
    if (speaker.switchingToWasm || speaker.wasm) {
      this.queueWasm(speaker, opusData, meta);
      return;
    }
    const decoder = speaker.decoder;
    if (!decoder) return;
    const decodeQueueSize = typeof decoder.decodeQueueSize === "number" ? decoder.decodeQueueSize : 0;
    if (decodeQueueSize > DECODE_QUEUE_HIGH_WATER || speaker.metaQueue.length > DECODE_QUEUE_HIGH_WATER) {
      speaker.decodeQueueStrikes += 1;
      this.noteDrop();
      if (speaker.decodeQueueStrikes >= DECODE_QUEUE_HIGH_WATER_STRIKES) {
        void this.switchToWasm(speaker);
      }
      return;
    }
    speaker.decodeQueueStrikes = 0;
    const duration = opusPacketDurationUs(opusData);
    if (!duration) {
      this.noteDrop();
      return;
    }
    try {
      decoder.decode(new EncodedAudioChunk({
        type: "key",
        timestamp: speaker.timestamp,
        duration,
        data: opusData,
      }));
      speaker.metaQueue.push({ ...meta, timestamp: speaker.timestamp });
      speaker.timestamp += duration;
    } catch {
      this.options.onDecodeError();
      void this.switchToWasm(speaker);
    }
  }

  private createSpeaker(codec: 4 | 5): WorkletSpeaker {
    return {
      codec,
      channels: codec === 4 ? 1 : 2,
      decoder: null,
      wasm: null,
      wasmQueue: [],
      wasmPumping: false,
      switchingToWasm: false,
      timestamp: 0,
      decodeQueueStrikes: 0,
      decodedFrames: 0,
      lastPacketAt: performance.now(),
      metaQueue: [],
      lastSeq: null,
      lateStreak: 0,
      plcHistoryLeft: null,
      plcHistoryRight: null,
    };
  }

  private startWebCodecs(speaker: WorkletSpeaker): void {
    if (typeof AudioDecoder === "undefined") {
      void this.switchToWasm(speaker);
      return;
    }
    try {
      const decoder = new AudioDecoder({
        output: chunk => this.handleDecoded(speaker, chunk),
        error: () => {
          if (!speakerStillOwned(this.speakers, speaker)) return;
          this.options.onDecodeError();
          void this.switchToWasm(speaker);
        },
      });
      decoder.configure({ codec: "opus", sampleRate: 48_000, numberOfChannels: speaker.channels });
      speaker.decoder = decoder;
    } catch {
      this.options.onDecodeError();
      void this.switchToWasm(speaker);
    }
  }

  private handleDecoded(speaker: WorkletSpeaker, chunk: AudioData): void {
    try {
      const node = this.node;
      if (!node || this.disposed || !speakerStillOwned(this.speakers, speaker)) return;
      // A decoder may skip an input. Match the timestamp so the following
      // output never inherits its sequence, even after a delayed callback.
      const timestamp = opusOutputTimestampUs(chunk.timestamp);
      if (Number.isFinite(timestamp)) {
        while (speaker.metaQueue.length && speaker.metaQueue[0]!.timestamp < timestamp) {
          speaker.metaQueue.shift();
          this.noteDrop();
        }
        if (speaker.metaQueue[0]?.timestamp !== timestamp) return;
      }
      const meta = speaker.metaQueue.shift();
      if (meta === undefined) return;
      const frames = chunk.numberOfFrames;
      if (frames <= 0) return;
      const channels = chunk.numberOfChannels;
      const format = chunk.format;
      let left: Float32Array;
      let right: Float32Array | null = null;
      if (format === "f32-planar") {
        left = new Float32Array(frames);
        chunk.copyTo(left, { planeIndex: 0, format: "f32-planar" });
        if (channels > 1) {
          right = new Float32Array(frames);
          chunk.copyTo(right, { planeIndex: 1, format: "f32-planar" });
        }
      } else if (format === "f32") {
        const interleaved = new Float32Array(frames * Math.max(1, channels));
        chunk.copyTo(interleaved, { planeIndex: 0, format: "f32" });
        left = new Float32Array(frames);
        if (channels > 1) {
          right = new Float32Array(frames);
          for (let frame = 0; frame < frames; frame += 1) {
            left[frame] = interleaved[frame * channels] ?? 0;
            right[frame] = interleaved[frame * channels + 1] ?? 0;
          }
        } else {
          left.set(interleaved.subarray(0, frames));
        }
      } else {
        throw new Error(`Unsupported AudioData format: ${String(format)}`);
      }
      const clientId = clientIdFor(this.speakers, speaker);
      if (clientId < 0) return;
      this.emitDecodedPcm(clientId, speaker, left, right, meta);
    } catch {
      this.options.onDecodeError();
      if (speakerStillOwned(this.speakers, speaker)) void this.switchToWasm(speaker);
    } finally {
      chunk.close();
    }
  }

  /**
   * Shared WebCodecs/WASM output path: applies per-speaker seq gap handling
   * (pitch concealment for 1-3 lost frames, clear+re-anchor for larger gaps,
   * dropping duplicates and isolated out-of-order frames, re-anchoring after a
   * sustained out-of-window seq jump) and posts the real PCM frame.
   */
  private emitDecodedPcm(
    clientId: number,
    speaker: WorkletSpeaker,
    left: Float32Array,
    right: Float32Array | null,
    { seq, audioStartMs }: PlaybackTiming,
  ): void {
    const node = this.node;
    if (!node || this.disposed) return;
    const frames = left.length;
    // Do not synthesize the previous utterance after a pause, even if
    // congestion dropped a frame just before or just after the silence.
    if (audioStartMs !== undefined && speaker.lastSenderMs !== undefined
      && audioStartMs - speaker.lastSenderMs >= SILENCE_RESET_MS) {
      speaker.lastSeq = null;
      speaker.lateStreak = 0;
    }
    if (typeof seq === "number" && Number.isInteger(seq) && seq >= 0 && seq <= 255) {
      if (speaker.lastSeq === null) {
        speaker.lastSeq = seq;
      } else {
        const delta = (seq - speaker.lastSeq) & 0xff;
        if (delta === 0) {
          // Duplicate of the last played packet: dropping it avoids double audio.
          this.hostLateFrames += 1;
          return;
        }
        if (delta > 128) {
          // Ambiguous backward step modulo 256: an isolated packet is a late
          // out-of-order frame, but a sustained run outside the forward window
          // means the sender re-synced its seq baseline.
          speaker.lateStreak += 1;
          if (speaker.lateStreak < LATE_REANCHOR_STREAK) {
            this.hostLateFrames += 1;
            return;
          }
          this.flushWorkletSpeaker(node, clientId, speaker);
          speaker.lastSeq = seq;
          speaker.lateStreak = 0;
        } else {
          // delta in [1, 128]: lost = delta - 1 missing frames in [0, 127].
          // Larger out-of-window discontinuities are handled by the lateStreak
          // re-anchor above.
          speaker.lateStreak = 0;
          const lost = delta - 1;
          if (lost > 0) {
            const frameSamples = speaker.plcHistoryLeft?.length ?? DEFAULT_CONCEALMENT_FRAME_SAMPLES;
            if (lost <= maxConcealmentFrames(frameSamples)) {
              this.insertConcealment(node, clientId, speaker, lost);
            } else {
              this.flushWorkletSpeaker(node, clientId, speaker);
            }
          }
          speaker.lastSeq = seq;
        }
      }
    } else {
      // Raw packets may arrive on the control socket during a compat socket
      // reconnect or a v4/v5 switch. Their sequence is unknown.
      speaker.lastSeq = null;
      speaker.lateStreak = 0;
    }
    speaker.lastSenderMs = audioStartMs;
    // Retain a private copy for PLC: transferring the originals detaches them.
    const historyLeft = new Float32Array(left);
    const historyRight = right ? new Float32Array(right) : null;
    node.port.postMessage(
      { type: "pcm", clientId, left, right, frames },
      right ? [left.buffer, right.buffer] : [left.buffer],
    );
    speaker.plcHistoryLeft = historyLeft;
    speaker.plcHistoryRight = historyRight;
    speaker.decodedFrames += 1;
  }

  /**
   * Flush the worklet's buffered audio for one speaker and restore its gain so
   * the next real frame starts clean. Leaves `metaQueue` and the decoder alone:
   * packets already submitted are still in flight and need their seq metadata.
   * `clear` also drops the worklet's cached speaker volume, so immediately
   * re-send the user's gain (the worklet caches it in pendingVolumes until the
   * speaker is recreated).
   */
  private flushWorkletSpeaker(node: AudioWorkletNode, clientId: number, speaker: WorkletSpeaker): void {
    node.port.postMessage({ type: "clear", clientId });
    this.updateVolume(clientId, this.options.getVolume(clientId));
    this.bufferResets += 1;
    speaker.plcHistoryLeft = null;
    speaker.plcHistoryRight = null;
  }

  private insertConcealment(node: AudioWorkletNode, clientId: number, speaker: WorkletSpeaker, lost: number): void {
    const history = speaker.plcHistoryLeft;
    if (!history || history.length === 0) return;
    const frameSamples = history.length;
    const leftFrames = synthesizeConcealmentFrames(history, lost, frameSamples);
    const rightFrames = speaker.plcHistoryRight
      ? synthesizeConcealmentFrames(speaker.plcHistoryRight, lost, frameSamples)
      : null;
    for (let index = 0; index < lost; index += 1) {
      const frameLeft = leftFrames[index]!;
      const frameRight = rightFrames ? rightFrames[index]! : null;
      node.port.postMessage(
        { type: "pcm", clientId, left: frameLeft, right: frameRight, frames: frameLeft.length, concealed: true },
        frameRight ? [frameLeft.buffer, frameRight.buffer] : [frameLeft.buffer],
      );
      this.concealedFrames += 1;
    }
  }

  private async switchToWasm(speaker: WorkletSpeaker): Promise<void> {
    if (speaker.switchingToWasm || speaker.wasm) return;
    speaker.switchingToWasm = true;
    // Outputs still in flight with the WebCodecs decoder are abandoned; clear
    // their metadata and let the next WASM frame re-establish the seq baseline
    // so never-decoded packets are not mistaken for a wire gap.
    speaker.metaQueue.length = 0;
    speaker.lastSeq = null;
    speaker.lateStreak = 0;
    try { speaker.decoder?.close(); } catch { /* already closed */ }
    speaker.decoder = null;
    const factory = this.options.createWasmDecoder ?? defaultCreateWasmDecoder;
    // Keep ownership of the decoder even when its ready promise never settles.
    const created = Promise.resolve().then(() => factory(speaker.channels));
    const load = created.then(async wasm => {
      await wasm.ready;
      return wasm;
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const wasm = await Promise.race([
        load,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("WASM decoder init timed out")), WASM_INIT_TIMEOUT_MS);
        }),
      ]);
      if (this.disposed || !speakerStillOwned(this.speakers, speaker)) {
        releaseWasmDecoder(wasm);
        return;
      }
      speaker.wasm = wasm;
      speaker.switchingToWasm = false;
      if (speaker.wasmQueue.length) this.pumpWasm(clientIdFor(this.speakers, speaker), speaker);
    } catch {
      void created.then(releaseWasmDecoder, () => undefined);
      if (this.disposed || !speakerStillOwned(this.speakers, speaker)) return;
      speaker.switchingToWasm = false;
      this.options.onDecodeError();
      this.recoverWasmFailure(speaker);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private recoverWasmFailure(speaker: WorkletSpeaker): void {
    const clientId = clientIdFor(this.speakers, speaker);
    if (clientId < 0) return;
    const dropped = speaker.wasmQueue.length;
    this.closeSpeaker(clientId);
    for (let index = 0; index < dropped; index += 1) this.noteDrop();
    const now = performance.now();
    const previous = this.wasmFailures.get(clientId);
    const count = previous && now - previous.lastAt < WASM_FAILURE_WINDOW_MS ? previous.count + 1 : 1;
    this.wasmFailures.set(clientId, { count, lastAt: now });
    if (count >= MAX_WASM_FAILURES) {
      this.wasmFailures.delete(clientId);
      this.fail();
    }
  }

  private queueWasm(speaker: WorkletSpeaker, opusData: Uint8Array, timing: PlaybackTiming): void {
    if (speaker.wasmQueue.length >= MAX_WASM_QUEUE) {
      speaker.wasmQueue.shift();
      this.noteDrop();
    }
    speaker.wasmQueue.push({ data: new Uint8Array(opusData), timing });
    if (speaker.wasm) this.pumpWasm(clientIdFor(this.speakers, speaker), speaker);
  }

  private pumpWasm(clientId: number, speaker: WorkletSpeaker): void {
    if (speaker.wasmPumping || !speaker.wasm) return;
    speaker.wasmPumping = true;
    void (async () => {
      try {
        while (speaker.wasmQueue.length && speaker.wasm && !this.disposed && speakerStillOwned(this.speakers, speaker)) {
          const { data, timing } = speaker.wasmQueue.shift()!;
          const result = await speaker.wasm.decodeFrame(data);
          if (this.disposed || !speakerStillOwned(this.speakers, speaker)) break;
          if (result?.error || (Array.isArray(result?.errors) && result.errors.length > 0)) {
            throw result.error ?? new Error("Opus WASM decode failed");
          }
          const channelData = result?.channelData;
          if (!channelData?.length || !channelData[0].length) continue;
          const frames = channelData[0].length;
          const left = new Float32Array(frames);
          left.set(channelData[0].subarray(0, frames));
          let right: Float32Array | null = null;
          if (channelData.length > 1) {
            right = new Float32Array(frames);
            right.set(channelData[1].subarray(0, frames));
          }
          if (!this.node) break;
          this.emitDecodedPcm(clientId, speaker, left, right, timing);
          // Initialization alone does not prove that this decoder can play packets.
          this.wasmFailures.delete(clientId);
        }
      } catch {
        if (this.disposed || !speakerStillOwned(this.speakers, speaker)) return;
        this.options.onDecodeError();
        this.recoverWasmFailure(speaker);
      } finally {
        speaker.wasmPumping = false;
      }
    })();
  }

  clear(clientId: number): void {
    const hadSpeaker = this.speakers.has(clientId);
    this.closeSpeaker(clientId);
    this.wasmFailures.delete(clientId);
    if (hadSpeaker) this.bufferResets += 1;
    this.node?.port.postMessage({ type: "clear", clientId });
    for (let index = this.pending.length - 1; index >= 0; index -= 1) {
      if (this.pending[index].clientId === clientId) this.pending.splice(index, 1);
    }
  }

  clearAll(): void {
    const hadSpeakers = this.speakers.size > 0;
    for (const clientId of [...this.speakers.keys()]) this.closeSpeaker(clientId);
    if (hadSpeakers) this.bufferResets += 1;
    this.pending.length = 0;
    this.pendingVolumes.clear();
    this.wasmFailures.clear();
    this.node?.port.postMessage({ type: "clearAll" });
  }

  private closeSpeaker(clientId: number): void {
    this.pendingVolumes.delete(clientId);
    const speaker = this.speakers.get(clientId);
    if (!speaker) return;
    this.speakers.delete(clientId);
    speaker.metaQueue.length = 0;
    speaker.plcHistoryLeft = null;
    speaker.plcHistoryRight = null;
    try { speaker.decoder?.close(); } catch { /* already closed */ }
    if (speaker.wasm) releaseWasmDecoder(speaker.wasm);
    speaker.wasmQueue.length = 0;
  }

  updateVolume(clientId: number, gain: number): void {
    if (!this.node) {
      this.pendingVolumes.set(clientId, gain);
      return;
    }
    this.node.port.postMessage({ type: "volume", clientId, gain });
  }

  updateVolumes(getGain: (clientId: number) => number): void {
    for (const clientId of this.speakers.keys()) this.updateVolume(clientId, getGain(clientId));
  }

  getStats(): FallbackPlaybackStats {
    const windowMax = this.windowMaxBuffered.length > 0 ? Math.max(...this.windowMaxBuffered) : 0;
    return {
      bufferTargetMs: this.workletTargetMs ?? START_BUFFER_MS,
      bufferResets: this.bufferResets,
      maxBufferAheadMs: Math.round(windowMax),
      skippedFrames: this.telemetryDroppedFrames + this.hostDroppedFrames,
      concealedFrames: this.concealedFrames,
      lateFrames: this.hostLateFrames + this.telemetryUnderruns,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const clientId of [...this.speakers.keys()]) this.closeSpeaker(clientId);
    this.pending.length = 0;
    this.pendingVolumes.clear();
    this.wasmFailures.clear();
    if (this.node) {
      this.node.onprocessorerror = null;
      try { this.node.port.onmessage = null; } catch { /* node already gone */ }
      try { this.node.disconnect(); } catch { /* node already disconnected */ }
      this.node = null;
    }
  }
}

function speakerStillOwned(speakers: Map<number, WorkletSpeaker>, speaker: WorkletSpeaker): boolean {
  return clientIdFor(speakers, speaker) >= 0;
}

function clientIdFor(speakers: Map<number, WorkletSpeaker>, speaker: WorkletSpeaker): number {
  for (const [clientId, candidate] of speakers) {
    if (candidate === speaker) return clientId;
  }
  return -1;
}
