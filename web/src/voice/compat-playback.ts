import { createRemotePlayback, type FallbackPlaybackStats, type PlaybackTiming } from "./remote-playback.js";
import { opusPacketDurationUs } from "./opus-packet.js";

/**
 * Compatibility-mode playback built around an AudioWorklet render thread.
 *
 * The worklet owns per-speaker FIFO queues, the 40-60 ms start-up cushion,
 * the ~300 ms bounded backlog and mixing. This host only decodes Opus (WebCodecs
 * with a WASM fallback) and transfers planar PCM to the worklet. No
 * `AudioBufferSourceNode`, sender-clock anchor, p95 estimator or periodic
 * insert/skip correction lives on this path.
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
}

interface WorkletSpeaker {
  codec: 4 | 5;
  channels: 1 | 2;
  decoder: AudioDecoder | null;
  wasm: WasmOpusDecoderLike | null;
  wasmQueue: Uint8Array[];
  wasmPumping: boolean;
  switchingToWasm: boolean;
  timestamp: number;
  decodeQueueStrikes: number;
  decodedFrames: number;
  lastPacketAt: number;
}

interface WorkletTelemetry {
  maxBufferedMs: number;
  underruns: number;
  droppedFrames: number;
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

function supportsAudioWorklet(context: AudioContext): boolean {
  return typeof AudioWorkletNode !== "undefined"
    && Boolean(context.audioWorklet)
    && typeof context.audioWorklet.addModule === "function";
}

function clampMaxBufferMs(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MAX_BUFFER_MS;
  return Math.min(MAX_MAX_BUFFER_MS, Math.max(MIN_MAX_BUFFER_MS, Math.round(value)));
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
      target.play(frame.clientId, frame.codec, frame.data);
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
          for (const frame of pending) target.play(frame.clientId, frame.codec, frame.data);
        }
        const engine = select(context);
        if (engine === "fallback") {
          fallback?.play(clientId, codec, opusData, timing);
          return;
        }
        worklet?.play(clientId, codec, opusData);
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
  private telemetry: WorkletTelemetry = { maxBufferedMs: 0, underruns: 0, droppedFrames: 0 };

  constructor(
    private readonly options: CompatPlaybackOptions,
    private readonly maxBufferMs: number,
    private readonly onUnavailable: (replay: PendingFrame[]) => void,
  ) {}

  play(clientId: number, codec: 4 | 5, opusData: Uint8Array): void {
    if (this.disposed) return;
    if (!this.node) {
      this.enqueuePending(clientId, codec, opusData);
      this.ensureNode(this.options.getContext());
      return;
    }
    this.feed(clientId, codec, opusData);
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
        node.port.postMessage({
          type: "configure",
          startBufferedMs: START_BUFFER_MS,
          maxBufferedMs: this.maxBufferMs,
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

  private enqueuePending(clientId: number, codec: 4 | 5, opusData: Uint8Array): void {
    if (this.pending.length >= MAX_PENDING_FRAMES) {
      this.pending.shift();
      this.options.onDrop();
    }
    // Copy: callers reuse or slice their transport buffers.
    this.pending.push({ clientId, codec, data: new Uint8Array(opusData) });
  }

  private flushPending(): void {
    const queued = this.pending.splice(0);
    for (const frame of queued) {
      if (!this.node || this.disposed) break;
      this.feed(frame.clientId, frame.codec, frame.data);
    }
  }

  drainPending(): PendingFrame[] {
    return this.pending.splice(0);
  }

  private handleTelemetry(message: unknown): void {
    if (!message || typeof message !== "object") return;
    const data = message as Record<string, unknown>;
    if (data.type !== "telemetry") return;
    if (typeof data.maxBufferedMs === "number" && Number.isFinite(data.maxBufferedMs)) {
      this.telemetry.maxBufferedMs = Math.max(this.telemetry.maxBufferedMs, data.maxBufferedMs);
    }
    if (typeof data.underruns === "number" && Number.isFinite(data.underruns)) {
      this.telemetry.underruns += Math.max(0, Math.round(data.underruns));
    }
    if (typeof data.droppedFrames === "number" && Number.isFinite(data.droppedFrames)) {
      this.telemetry.droppedFrames += Math.max(0, Math.round(data.droppedFrames));
    }
  }

  private feed(clientId: number, codec: 4 | 5, opusData: Uint8Array): void {
    let speaker = this.speakers.get(clientId);
    if (!speaker || speaker.codec !== codec) {
      this.closeSpeaker(clientId);
      speaker = this.createSpeaker(codec);
      this.speakers.set(clientId, speaker);
      this.startWebCodecs(speaker);
      this.updateVolume(clientId, this.options.getVolume(clientId));
    }
    speaker.lastPacketAt = performance.now();
    if (speaker.switchingToWasm || speaker.wasm) {
      this.queueWasm(speaker, opusData);
      return;
    }
    const decoder = speaker.decoder;
    if (!decoder) return;
    const decodeQueueSize = typeof decoder.decodeQueueSize === "number" ? decoder.decodeQueueSize : 0;
    if (decodeQueueSize > DECODE_QUEUE_HIGH_WATER) {
      speaker.decodeQueueStrikes += 1;
      this.options.onDrop();
      if (speaker.decodeQueueStrikes >= DECODE_QUEUE_HIGH_WATER_STRIKES) {
        void this.switchToWasm(speaker);
      }
      return;
    }
    speaker.decodeQueueStrikes = 0;
    const duration = opusPacketDurationUs(opusData);
    if (!duration) {
      this.options.onDrop();
      return;
    }
    try {
      decoder.decode(new EncodedAudioChunk({
        type: "key",
        timestamp: speaker.timestamp,
        duration,
        data: opusData,
      }));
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
      node.port.postMessage(
        { type: "pcm", clientId: clientIdFor(this.speakers, speaker), left, right, frames },
        right ? [left.buffer, right.buffer] : [left.buffer],
      );
      speaker.decodedFrames += 1;
    } catch {
      this.options.onDecodeError();
      if (speakerStillOwned(this.speakers, speaker)) void this.switchToWasm(speaker);
    } finally {
      chunk.close();
    }
  }

  private async switchToWasm(speaker: WorkletSpeaker): Promise<void> {
    if (speaker.switchingToWasm || speaker.wasm) return;
    speaker.switchingToWasm = true;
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
    for (let index = 0; index < dropped; index += 1) this.options.onDrop();
    const now = performance.now();
    const previous = this.wasmFailures.get(clientId);
    const count = previous && now - previous.lastAt < WASM_FAILURE_WINDOW_MS ? previous.count + 1 : 1;
    this.wasmFailures.set(clientId, { count, lastAt: now });
    if (count >= MAX_WASM_FAILURES) {
      this.wasmFailures.delete(clientId);
      this.fail();
    }
  }

  private queueWasm(speaker: WorkletSpeaker, opusData: Uint8Array): void {
    if (speaker.wasmQueue.length >= MAX_WASM_QUEUE) {
      speaker.wasmQueue.shift();
      this.options.onDrop();
    }
    speaker.wasmQueue.push(new Uint8Array(opusData));
    if (speaker.wasm) this.pumpWasm(clientIdFor(this.speakers, speaker), speaker);
  }

  private pumpWasm(clientId: number, speaker: WorkletSpeaker): void {
    if (speaker.wasmPumping || !speaker.wasm) return;
    speaker.wasmPumping = true;
    void (async () => {
      try {
        while (speaker.wasmQueue.length && speaker.wasm && !this.disposed && speakerStillOwned(this.speakers, speaker)) {
          const data = speaker.wasmQueue.shift()!;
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
          const node = this.node;
          if (!node) break;
          node.port.postMessage(
            { type: "pcm", clientId, left, right, frames },
            right ? [left.buffer, right.buffer] : [left.buffer],
          );
          // Initialization alone does not prove that this decoder can play packets.
          this.wasmFailures.delete(clientId);
          speaker.decodedFrames += 1;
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
    this.closeSpeaker(clientId);
    this.wasmFailures.delete(clientId);
    this.node?.port.postMessage({ type: "clear", clientId });
    for (let index = this.pending.length - 1; index >= 0; index -= 1) {
      if (this.pending[index].clientId === clientId) this.pending.splice(index, 1);
    }
  }

  clearAll(): void {
    for (const clientId of [...this.speakers.keys()]) this.closeSpeaker(clientId);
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
    return {
      bufferTargetMs: this.maxBufferMs,
      bufferResets: 0,
      maxBufferAheadMs: Math.round(this.telemetry.maxBufferedMs),
      skippedFrames: this.telemetry.droppedFrames,
      concealedFrames: 0,
      lateFrames: this.telemetry.underruns,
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
