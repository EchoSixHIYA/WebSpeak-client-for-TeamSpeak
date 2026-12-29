/**
 * Compatibility-mode voice player.
 *
 * Runs on the audio rendering thread. The main thread only decodes Opus and
 * transfers planar Float32 PCM here; this processor owns the per-speaker queue,
 * start-up cushion, overflow policy and mixing. It never resets a decoder or
 * stops playback because a packet arrived late: an underrun outputs silence
 * and waits until the start-up cushion has accumulated again.
 */
const MIN_START_MS = 20;
const MAX_START_MS = 80;
const DEFAULT_START_MS = 40;
const MIN_MAX_BUFFER_MS = 180;
const MAX_MAX_BUFFER_MS = 300;
const DEFAULT_MAX_BUFFER_MS = 300;
const SPEAKER_IDLE_SECONDS = 5;
const TELEMETRY_QUANTA = 128;

class CompatVoicePlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.speakers = new Map();
    this.pendingVolumes = new Map();
    this.startBufferedSeconds = DEFAULT_START_MS / 1000;
    this.maxBufferedSeconds = DEFAULT_MAX_BUFFER_MS / 1000;
    this.maxBufferedObservedSamples = 0;
    this.droppedFrames = 0;
    this.underruns = 0;
    this.telemetryQuanta = 0;
    this.port.onmessage = event => this.handleMessage(event.data);
  }

  handleMessage(message) {
    if (!message || typeof message !== "object") return;
    if (message.type === "pcm") {
      this.enqueue(message);
      return;
    }
    if (message.type === "volume") {
      const gain = clampGain(message.gain);
      const speaker = this.speakers.get(message.clientId);
      if (speaker) speaker.gain = gain;
      else if (Number.isInteger(message.clientId) && message.clientId > 0 && message.clientId <= 65535) {
        this.pendingVolumes.set(message.clientId, gain);
      }
      return;
    }
    if (message.type === "clear") {
      this.clearSpeaker(message.clientId);
      return;
    }
    if (message.type === "clearAll") {
      this.speakers.clear();
      this.pendingVolumes.clear();
      return;
    }
    if (message.type === "configure") {
      const startMs = Number(message.startBufferedMs);
      const maxMs = Number(message.maxBufferedMs);
      if (Number.isFinite(startMs)) {
        this.startBufferedSeconds = Math.min(MAX_START_MS, Math.max(MIN_START_MS, startMs)) / 1000;
      }
      if (Number.isFinite(maxMs)) {
        this.maxBufferedSeconds = Math.min(MAX_MAX_BUFFER_MS, Math.max(MIN_MAX_BUFFER_MS, maxMs)) / 1000;
      }
      return;
    }
  }

  ensureSpeaker(clientId) {
    let speaker = this.speakers.get(clientId);
    if (!speaker) {
      speaker = {
        chunks: [],
        buffered: 0,
        started: false,
        drainedAt: null,
        gain: this.pendingVolumes.get(clientId) ?? 1,
        lastSeen: currentTime,
      };
      this.pendingVolumes.delete(clientId);
      this.speakers.set(clientId, speaker);
    }
    return speaker;
  }

  enqueue(message) {
    const clientId = message.clientId;
    const left = message.left;
    const right = message.right || null;
    if (!Number.isInteger(clientId) || clientId < 1 || clientId > 65535) return;
    if (!(left instanceof Float32Array)) return;
    const frames = Number.isInteger(message.frames) ? message.frames : left.length;
    if (frames <= 0 || frames > left.length) return;
    if (right !== null && (!(right instanceof Float32Array) || right.length < frames)) return;
    const speaker = this.ensureSpeaker(clientId);
    // The raw stream has no end-of-speech marker. Count a gap only if audio
    // resumes within the jitter window. A longer pause starts a new talk spurt.
    if (speaker.drainedAt !== null) {
      const gap = currentTime - speaker.drainedAt;
      if (gap > 0 && gap < this.maxBufferedSeconds) this.underruns += 1;
      speaker.drainedAt = null;
    }
    speaker.chunks.push({ left, right, frames, offset: 0 });
    speaker.buffered += frames;
    speaker.lastSeen = currentTime;
    this.maxBufferedObservedSamples = Math.max(this.maxBufferedObservedSamples, speaker.buffered);
    this.enforceCap(speaker);
  }

  enforceCap(speaker) {
    const maxSamples = Math.floor(sampleRate * this.maxBufferedSeconds);
    let excess = speaker.buffered - maxSamples;
    while (excess > 0 && speaker.chunks.length > 0) {
      const oldest = speaker.chunks[0];
      const remaining = oldest.frames - oldest.offset;
      if (remaining <= excess) {
        excess -= remaining;
        speaker.buffered -= remaining;
        this.droppedFrames += 1;
        speaker.chunks.shift();
      } else {
        oldest.offset += excess;
        speaker.buffered -= excess;
        this.droppedFrames += 1;
        excess = 0;
      }
    }
    // A queue trimmed down to a very small remainder should not start with a
    // burst of silence; let the normal start-up cushion fill again.
    if (speaker.started && speaker.buffered < Math.floor(sampleRate * 0.01)) {
      speaker.started = false;
    }
  }

  clearSpeaker(clientId) {
    this.speakers.delete(clientId);
    this.pendingVolumes.delete(clientId);
  }

  consume(speaker, leftOut, rightOut, gain, written) {
    while (written < leftOut.length && speaker.chunks.length > 0) {
      const chunk = speaker.chunks[0];
      const available = chunk.frames - chunk.offset;
      const count = Math.min(available, leftOut.length - written);
      for (let i = 0; i < count; i += 1) {
        const value = chunk.left[chunk.offset + i] * gain;
        leftOut[written + i] += value;
        if (rightOut) {
          rightOut[written + i] += chunk.right
            ? chunk.right[chunk.offset + i] * gain
            : value;
        }
      }
      written += count;
      chunk.offset += count;
      speaker.buffered -= count;
      if (chunk.offset >= chunk.frames) speaker.chunks.shift();
    }
    return written;
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const leftOut = output[0];
    const rightOut = output.length > 1 ? output[1] : null;
    leftOut.fill(0);
    if (rightOut) rightOut.fill(0);

    const now = currentTime;
    const startSamples = Math.max(1, Math.floor(sampleRate * this.startBufferedSeconds));
    for (const [clientId, speaker] of this.speakers) {
      if (now - speaker.lastSeen > SPEAKER_IDLE_SECONDS) {
        // Keep the selected gain for the next talk spurt. The decoder remains
        // on the host, so it won't send another volume message on resumption.
        if (speaker.gain !== 1) this.pendingVolumes.set(clientId, speaker.gain);
        this.speakers.delete(clientId);
        continue;
      }
      if (speaker.buffered <= 0) continue;
      if (!speaker.started) {
        // A final packet may be shorter than the start buffer. Drain it after
        // one quiet interval instead of replaying it with the next talk spurt.
        if (speaker.buffered < startSamples && now - speaker.lastSeen < this.startBufferedSeconds) continue;
        speaker.started = true;
      }
      const written = this.consume(speaker, leftOut, rightOut, speaker.gain, 0);
      if (speaker.buffered <= 0) {
        speaker.started = false;
        speaker.drainedAt = now + written / sampleRate;
      }
    }

    for (let i = 0; i < leftOut.length; i += 1) {
      leftOut[i] = Math.tanh(leftOut[i]);
      if (rightOut) rightOut[i] = Math.tanh(rightOut[i]);
    }

    this.telemetryQuanta += 1;
    if (this.telemetryQuanta >= TELEMETRY_QUANTA) {
      this.telemetryQuanta = 0;
      // maxBufferedMs / underruns / droppedFrames are per-window values: they
      // are reset right after this message, so each telemetry describes the
      // window that just ended. window* fields mirror them explicitly for
      // hosts that read window semantics, while targetMs reports the active
      // start-up cushion and bufferedMs the largest backlog (ms) currently
      // queued by any single speaker at the instant telemetry is emitted.
      const maxBufferedMs = Math.round((this.maxBufferedObservedSamples / sampleRate) * 1000);
      this.maxBufferedObservedSamples = 0;
      let bufferedSamples = 0;
      for (const speaker of this.speakers.values()) {
        if (speaker.buffered > bufferedSamples) bufferedSamples = speaker.buffered;
      }
      const bufferedMs = Math.round((bufferedSamples / sampleRate) * 1000);
      const targetMs = Math.round(this.startBufferedSeconds * 1000);
      this.port.postMessage({
        type: "telemetry",
        maxBufferedMs,
        underruns: this.underruns,
        droppedFrames: this.droppedFrames,
        windowMaxBufferedMs: maxBufferedMs,
        windowUnderruns: this.underruns,
        windowDroppedFrames: this.droppedFrames,
        bufferedMs,
        targetMs,
      });
      this.underruns = 0;
      this.droppedFrames = 0;
    }
    return true;
  }
}

function clampGain(value) {
  const gain = Number(value);
  return Number.isFinite(gain) ? Math.min(4, Math.max(0, gain)) : 1;
}

registerProcessor("webspeak-compat-player", CompatVoicePlayerProcessor);
