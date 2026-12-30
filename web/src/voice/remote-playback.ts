import { opusOutputTimestampUs, opusPacketDurationUs } from "./opus-packet.js";
import { maxConcealmentFrames, synthesizeConcealmentFrames } from "./pcm-concealment.js";
import { JitterEstimator, shouldResetSchedule, SILENCE_RESET_MS } from "./jitter-buffer.js";

type RemotePlaybackMode = "legacy" | "adaptive";

export interface PlaybackTiming {
  /** Sender audio clock for the start of this v3 batch or v5 packet. */
  audioStartMs?: number;
  /** Per-speaker sequence number carried in a v3 batch entry or v5 packet. */
  seq?: number;
}

interface RemotePlaybackOptions {
  getContext(): AudioContext;
  getVolume(clientId: number): number;
  onDecodeError(): void;
  onDrop(): void;
  /**
   * Legacy keeps the original fixed 80 ms window and decoder teardown. Adaptive
   * is the CFT-oriented path. Defaults to legacy for direct deployments.
   */
  mode?: RemotePlaybackMode | (() => RemotePlaybackMode);
  /** Upper bound for the adaptive buffer; ignored in legacy mode. */
  maxBufferAheadMs?: number | (() => number);
}

interface SpeakerPlayback {
  mode: RemotePlaybackMode;
  codec: 4 | 5;
  context: AudioContext;
  decoder: AudioDecoder | null;
  gain: GainNode;
  sources: Set<AudioBufferSourceNode>;
  /** End of the audio already reserved for this speaker. */
  playTime: number;
  timestamp: number;
  jitter: JitterEstimator;
  anchorSet: boolean;
  usesSenderClock: boolean;
  anchorCtx: number;
  baseAudioMs: number;
  pendingStarts: Map<number, number>;
  lastSeq: number | null;
  lastSenderMs?: number;
  lastPcm: Float32Array[] | null;
  lastFrameSamples: number;
  lastPacketAt: number;
  lastCorrectionAt: number;
  resets: number;
  skippedFrames: number;
  concealedFrames: number;
  lateFrames: number;
  maxAheadMs: number;
}

export interface FallbackPlaybackStats {
  bufferTargetMs: number;
  bufferResets: number;
  maxBufferAheadMs: number;
  skippedFrames: number;
  concealedFrames: number;
  lateFrames: number;
}

// Preserve the compatibility path's bounded jitter buffer and decoder queue.
const LEGACY_MAX_PLAY_AHEAD_SECONDS = 0.08;
const LEGACY_MAX_DECODE_QUEUE_FRAMES = 3;
// A decoded-frame queue above this is unusual; adaptive keeps decoding instead
// of tearing down the decoder. Only a deeply stalled queue drops the newest frame.
const MAX_DECODE_QUEUE_FRAMES_HARD = 12;
const TARGET_CORRECTION_COOLDOWN_MS = 200;

export function createRemotePlayback(options: RemotePlaybackOptions) {
  const speakers = new Map<number, SpeakerPlayback>();

  function mode(): RemotePlaybackMode {
    const configured = options.mode;
    try {
      return typeof configured === "function" ? configured() : configured ?? "legacy";
    } catch {
      return "legacy";
    }
  }

  function maxBufferAheadMs(): number {
    const configured = options.maxBufferAheadMs;
    try {
      return typeof configured === "function" ? configured() : configured ?? 300;
    } catch {
      return 300;
    }
  }

  function clear(clientId: number): void {
    const stream = speakers.get(clientId);
    if (!stream) return;
    // Invalidate callbacks before closing their resources.
    speakers.delete(clientId);
    try { stream.decoder?.close(); } catch { /* decoder may already be closed */ }
    for (const source of stream.sources) {
      try { source.stop(); } catch { /* not started or already ended */ }
      source.disconnect();
    }
    stream.sources.clear();
    stream.pendingStarts.clear();
    stream.gain.disconnect();
  }

  function stopSources(stream: SpeakerPlayback): void {
    for (const source of stream.sources) {
      try { source.stop(); } catch { /* not started or already ended */ }
      source.disconnect();
    }
    stream.sources.clear();
  }

  function resetSchedule(stream: SpeakerPlayback, targetSeconds: number): void {
    stopSources(stream);
    stream.pendingStarts.clear();
    stream.playTime = stream.context.currentTime + targetSeconds;
    stream.anchorSet = false;
    stream.resets++;
  }

  function attachSource(stream: SpeakerPlayback, buffer: AudioBuffer, startTime: number): AudioBufferSourceNode {
    const source = stream.context.createBufferSource();
    stream.sources.add(source);
    source.buffer = buffer;
    source.connect(stream.gain);
    source.addEventListener("ended", () => {
      source.disconnect();
      // The old stream owns this set; never delete a replacement's resources.
      stream.sources.delete(source);
    }, { once: true });
    source.start(Math.max(startTime, stream.context.currentTime));
    return source;
  }

  function rememberPcm(stream: SpeakerPlayback, chunk: AudioData): void {
    const channels = chunk.numberOfChannels;
    const pcm: Float32Array[] = [];
    for (let channel = 0; channel < channels; channel++) {
      const samples = new Float32Array(chunk.numberOfFrames);
      chunk.copyTo(samples, { planeIndex: channel, format: "f32-planar" });
      pcm.push(samples);
    }
    stream.lastPcm = pcm;
    stream.lastFrameSamples = chunk.numberOfFrames;
  }

  function enqueueChunk(stream: SpeakerPlayback, chunk: AudioData, startTime: number, remember: boolean): number {
    const { context } = stream;
    const { sampleRate, numberOfChannels, numberOfFrames } = chunk;
    const duration = numberOfFrames / sampleRate;
    const buffer = context.createBuffer(numberOfChannels, numberOfFrames, sampleRate);
    for (let channel = 0; channel < numberOfChannels; channel++) {
      const samples = new Float32Array(numberOfFrames);
      chunk.copyTo(samples, { planeIndex: channel, format: "f32-planar" });
      buffer.copyToChannel(samples, channel);
    }
    if (remember) rememberPcm(stream, chunk);
    attachSource(stream, buffer, startTime);
    return duration;
  }

  function insertConcealment(stream: SpeakerPlayback, startTime: number, count: number): number {
    const frameSamples = stream.lastFrameSamples || 960;
    const concealCount = Math.min(count, maxConcealmentFrames(frameSamples));
    const channels = stream.lastPcm?.length || (stream.codec === 4 ? 1 : 2);
    // Pitch-based extrapolation from the last decoded frame tail, per channel,
    // with a decaying envelope across the consecutive concealed frames.
    const perChannel: Float32Array[][] = [];
    for (let channel = 0; channel < channels; channel++) {
      const last = stream.lastPcm?.[channel] ?? stream.lastPcm?.[0];
      perChannel.push(synthesizeConcealmentFrames(last, concealCount, frameSamples));
    }
    let at = startTime;
    for (let index = 0; index < concealCount; index++) {
      const buffer = stream.context.createBuffer(channels, frameSamples, 48_000);
      for (let channel = 0; channel < channels; channel++) {
        buffer.copyToChannel(perChannel[channel]?.[index] ?? new Float32Array(frameSamples), channel);
      }
      attachSource(stream, buffer, at);
      at += frameSamples / 48_000;
      stream.concealedFrames++;
    }
    return at;
  }

  function outputLegacy(clientId: number, stream: SpeakerPlayback, chunk: AudioData): void {
    const context = stream.context;
    const playTime = Math.max(stream.playTime, context.currentTime);
    const duration = chunk.numberOfFrames / chunk.sampleRate;
    if (playTime + duration > context.currentTime + LEGACY_MAX_PLAY_AHEAD_SECONDS) {
      stream.resets++;
      clear(clientId);
      return;
    }
    enqueueChunk(stream, chunk, playTime, true);
    stream.playTime = playTime + duration;
    stream.maxAheadMs = Math.max(stream.maxAheadMs, (stream.playTime - context.currentTime) * 1_000);
  }

  function outputAdaptive(stream: SpeakerPlayback, chunk: AudioData): void {
    const context = stream.context;
    // Decoder output is asynchronous: a reset can discard older reservations
    // while their frames are still decoding. Match the frame's own timestamp
    // rather than letting stale output consume the next fresh reservation.
    const timestamp = opusOutputTimestampUs(chunk.timestamp);
    const start = stream.pendingStarts.get(timestamp);
    stream.pendingStarts.delete(timestamp);
    if (start === undefined) {
      // A schedule reset (or a decoder error) discarded this frame's slot.
      options.onDrop();
      return;
    }
    const actualStart = Math.max(start, context.currentTime + 0.005);
    if (start < context.currentTime) stream.lateFrames++;
    const duration = enqueueChunk(stream, chunk, actualStart, true);
    stream.playTime = Math.max(stream.playTime, actualStart + duration);
    stream.maxAheadMs = Math.max(stream.maxAheadMs, (stream.playTime - context.currentTime) * 1_000);
  }

  function output(clientId: number, stream: SpeakerPlayback, chunk: AudioData): void {
    try {
      if (speakers.get(clientId) !== stream) return;
      if (stream.mode === "legacy") outputLegacy(clientId, stream, chunk);
      else outputAdaptive(stream, chunk);
    } catch {
      if (speakers.get(clientId) === stream) {
        options.onDecodeError();
        clear(clientId);
      }
    } finally {
      chunk.close();
    }
  }

  function create(clientId: number, context: AudioContext, codec: 4 | 5, streamMode: RemotePlaybackMode): SpeakerPlayback {
    const stream: SpeakerPlayback = {
      mode: streamMode, codec, context, decoder: null, gain: context.createGain(), sources: new Set(),
      playTime: context.currentTime + (streamMode === "adaptive" ? 0.08 : 0), timestamp: 0,
      jitter: new JitterEstimator(), anchorSet: false, usesSenderClock: false,
      anchorCtx: 0, baseAudioMs: 0, pendingStarts: new Map(),
      lastSeq: null, lastPcm: null, lastFrameSamples: 960, lastPacketAt: 0, lastCorrectionAt: 0,
      resets: 0, skippedFrames: 0, concealedFrames: 0, lateFrames: 0, maxAheadMs: 0,
    };
    speakers.set(clientId, stream);
    stream.gain.gain.value = options.getVolume(clientId);
    stream.gain.connect(context.destination);
    stream.decoder = new AudioDecoder({
      output: chunk => output(clientId, stream, chunk),
      error: () => {
        if (speakers.get(clientId) !== stream) return;
        options.onDecodeError();
        clear(clientId);
      },
    });
    stream.decoder.configure({ codec: "opus", sampleRate: 48000, numberOfChannels: codec === 4 ? 1 : 2 });
    return stream;
  }

  function targetSecondsFor(stream: SpeakerPlayback): number {
    return stream.jitter.targetAheadMs(maxBufferAheadMs()) / 1_000;
  }

  /**
   * Decide when this packet should play. The sender's audio clock is the
   * primary anchor; the per-speaker play head only fills gaps and absorbs
   * bursts, so a TCP retransmit does not move every later packet.
   */
  function scheduleAdaptive(
    stream: SpeakerPlayback,
    timing: PlaybackTiming | undefined,
    duration: number,
  ): { startTime: number; targetMs: number } | null {
    const context = stream.context;
    const now = performance.now();
    if (stream.lastPacketAt > 0 && now - stream.lastPacketAt >= SILENCE_RESET_MS) {
      stream.jitter.noteSilence(now - stream.lastPacketAt);
    }
    stream.lastPacketAt = now;

    // A raw control-socket or v4 packet uses the local decoder clock.
    // Reset the jitter estimator and anchor when the clock domain changes.
    const usesSenderClock = timing?.audioStartMs !== undefined;
    const newTalkspurt = timing?.audioStartMs !== undefined && stream.lastSenderMs !== undefined
      && timing.audioStartMs - stream.lastSenderMs >= SILENCE_RESET_MS;
    stream.lastSenderMs = timing?.audioStartMs;
    if (stream.usesSenderClock !== usesSenderClock || newTalkspurt) {
      stream.usesSenderClock = usesSenderClock;
      stream.anchorSet = false;
      stream.jitter.reset();
      stream.lastSeq = null;
      stream.lastPcm = null;
    }
    const audioStartMs = timing?.audioStartMs ?? stream.timestamp / 1_000;
    const targetMs = stream.jitter.observe(audioStartMs, now, maxBufferAheadMs());
    const target = targetMs / 1_000;

    let desired: number;
    if (timing?.audioStartMs !== undefined) {
      if (!stream.anchorSet) {
        stream.baseAudioMs = audioStartMs;
        stream.anchorCtx = context.currentTime + target + 0.02;
        stream.anchorSet = true;
      }
      desired = stream.anchorCtx + (audioStartMs - stream.baseAudioMs) / 1_000;
      if (desired < context.currentTime - 0.2 || desired > context.currentTime + 1.5) {
        // The speaker restarted, the tab slept, or the clock drifted too far.
        stream.baseAudioMs = audioStartMs;
        stream.anchorCtx = context.currentTime + target + 0.02;
        stream.anchorSet = true;
        desired = stream.anchorCtx;
      }
    } else {
      desired = Math.max(stream.playTime, context.currentTime + 0.005);
    }

    let filledGap = false;
    if (timing?.seq !== undefined) {
      if (stream.lastSeq !== null) {
        const gap = (timing.seq - stream.lastSeq + 256) % 256;
        if (gap === 0) return null;
        const missing = gap - 1;
        if (missing > maxConcealmentFrames(stream.lastFrameSamples)) {
          // Too much missing audio to conceal; re-anchor rather than replay stale frames.
          stream.playTime = Math.max(desired, context.currentTime + target);
          stream.anchorSet = false;
          stream.pendingStarts.clear();
        } else if (missing > 0) {
          // The sender clock already includes the missing slots. Fill *before*
          // the returning packet and don't skip that packet to correct the lead.
          const fillStart = Math.max(stream.playTime, desired - missing * stream.lastFrameSamples / 48_000, context.currentTime + 0.005);
          stream.playTime = insertConcealment(stream, fillStart, missing);
          filledGap = true;
        }
      }
      stream.lastSeq = timing.seq;
    } else {
      stream.lastSeq = null;
    }

    let playTime = Math.max(stream.playTime, desired);
    const ahead = playTime - context.currentTime;
    if (shouldResetSchedule(ahead * 1_000, targetMs)) {
      resetSchedule(stream, target);
      playTime = stream.playTime;
    } else if (!filledGap && ahead > target + 0.06) {
      // This speaker is well ahead of the rest of the mix; skip one frame to
      // drain the lead instead of adding more latency.
      if (now - stream.lastCorrectionAt >= TARGET_CORRECTION_COOLDOWN_MS) {
        stream.skippedFrames++;
        stream.lastCorrectionAt = now;
        return null;
      }
    } else if (!filledGap && ahead < target - 0.02 && stream.lastPcm) {
      // The target just grew (or a burst drained the queue); stretch with a
      // concealed frame rather than waiting for the next arrival.
      if (now - stream.lastCorrectionAt >= TARGET_CORRECTION_COOLDOWN_MS) {
        const filled = insertConcealment(stream, Math.max(playTime, context.currentTime + 0.005), 1);
        stream.playTime = filled;
        stream.lastCorrectionAt = now;
        playTime = filled;
      }
    }

    const startTime = Math.max(playTime, context.currentTime + 0.005);
    stream.playTime = startTime + duration;
    stream.pendingStarts.set(stream.timestamp, startTime);
    stream.maxAheadMs = Math.max(stream.maxAheadMs, (stream.playTime - context.currentTime) * 1_000);
    return { startTime, targetMs };
  }

  function play(clientId: number, codec: 4 | 5, opusData: Uint8Array, timing?: PlaybackTiming): void {
    const duration = opusPacketDurationUs(opusData);
    if (!duration || opusData.length < 3) { options.onDrop(); return; }
    try {
      const context = options.getContext();
      const streamMode = mode();
      let stream = speakers.get(clientId);
      const legacyOverflow = stream !== undefined && streamMode === "legacy"
        && (stream.playTime > context.currentTime + LEGACY_MAX_PLAY_AHEAD_SECONDS
          || (stream.decoder?.decodeQueueSize ?? 0) >= LEGACY_MAX_DECODE_QUEUE_FRAMES);
      if (stream && (stream.codec !== codec || stream.context !== context || stream.mode !== streamMode || legacyOverflow)) {
        clear(clientId);
        stream = undefined;
      }
      stream ??= create(clientId, context, codec, streamMode);
      if (speakers.get(clientId) !== stream) return;

      if (streamMode === "legacy") {
        stream.decoder?.decode(new EncodedAudioChunk({ type: "key", timestamp: stream.timestamp, duration, data: opusData }));
        stream.timestamp += duration;
        return;
      }

      const scheduled = scheduleAdaptive(stream, timing, duration / 1_000_000);
      if (!scheduled) return;
      const queueSize = stream.decoder?.decodeQueueSize ?? 0;
      if (queueSize >= MAX_DECODE_QUEUE_FRAMES_HARD) {
        // The decoder is deeply backlogged (for example a suspended context).
        // Drop the newest frame rather than destroying a healthy decoder.
        stream.pendingStarts.delete(stream.timestamp);
        stream.playTime = Math.max(context.currentTime + 0.005, stream.playTime - duration / 1_000_000);
        options.onDrop();
        return;
      }
      stream.decoder?.decode(new EncodedAudioChunk({ type: "key", timestamp: stream.timestamp, duration, data: opusData }));
      stream.timestamp += duration;
    } catch {
      options.onDecodeError();
      clear(clientId);
    }
  }

  function getStats(): FallbackPlaybackStats {
    let target = 0;
    let resets = 0;
    let maxAhead = 0;
    let skipped = 0;
    let concealed = 0;
    let late = 0;
    for (const stream of speakers.values()) {
      target = Math.max(target, stream.mode === "legacy"
        ? LEGACY_MAX_PLAY_AHEAD_SECONDS * 1_000
        : stream.jitter.targetAheadMs(maxBufferAheadMs()));
      resets += stream.resets;
      maxAhead = Math.max(maxAhead, stream.maxAheadMs);
      skipped += stream.skippedFrames;
      concealed += stream.concealedFrames;
      late += stream.lateFrames;
    }
    return {
      bufferTargetMs: Math.round(target),
      bufferResets: resets,
      maxBufferAheadMs: Math.round(maxAhead),
      skippedFrames: skipped,
      concealedFrames: concealed,
      lateFrames: late,
    };
  }

  return {
    play,
    clear,
    clearAll() { for (const id of speakers.keys()) clear(id); },
    getStats,
    updateVolume(clientId: number) {
      const stream = speakers.get(clientId);
      if (stream) stream.gain.gain.value = options.getVolume(clientId);
    },
    updateVolumes() { for (const [id, stream] of speakers) stream.gain.gain.value = options.getVolume(id); },
  };
}
