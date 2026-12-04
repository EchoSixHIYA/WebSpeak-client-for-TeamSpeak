export interface MicrophoneTestStreams {
  /** Raw pre-denoise stream (graph dry tap, or a raw getUserMedia stream). */
  dry: MediaStream;
  /** Graph output that is actually sent to the room. */
  processed: MediaStream;
}

interface MicrophoneTestOptions {
  prepare(): Promise<MicrophoneTestStreams | null>;
  onActive(active: boolean): void;
  onUrl(url: string): void;
  onDryUrl(url: string): void;
  onStopped(): void;
  onError(error: unknown): void;
}

type RecordingKind = "dry" | "processed";

interface RecorderSlot {
  kind: RecordingKind;
  recorder: MediaRecorder;
  chunks: Blob[];
  stopped: boolean;
  release(): void;
}

interface Recording {
  slots: RecorderSlot[];
  timer: number | null;
  stopped: boolean;
  inactive: boolean;
}

export const MICROPHONE_TEST_DURATION_MS = 5_000;


function scheduleTimeout(callback: () => void, ms: number): number {
  const host = typeof window !== "undefined" ? window : globalThis;
  return host.setTimeout(callback, ms) as unknown as number;
}

function cancelTimeout(timer: number): void {
  const host = typeof window !== "undefined" ? window : globalThis;
  host.clearTimeout(timer);
}


export type MicTestPlaybackVariant = "dry" | "processed";

export function micTestPlaybackSource(
  variant: MicTestPlaybackVariant,
  urls: { processed: string; dry: string },
): {
  src: string;
  missing: boolean;
  missingKey: "micTestOriginalUnavailable" | "micTestDenoisedUnavailable";
} {
  // Each tab shows only its own take. Falling back to the other URL would
  // hide a missing recording by swapping in the wrong audio.
  const src = variant === "dry" ? urls.dry : urls.processed;
  return {
    src,
    missing: !src,
    missingKey: variant === "dry" ? "micTestOriginalUnavailable" : "micTestDenoisedUnavailable",
  };
}

function preferredRecorderOptions(): MediaRecorderOptions | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  for (const mimeType of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]) {
    try {
      if (MediaRecorder.isTypeSupported(mimeType)) return { mimeType };
    } catch { /* some stubs throw */ }
  }
  return undefined;
}

function cloneForRecording(stream: MediaStream): { stream: MediaStream; release(): void } {
  const cloned = typeof stream.clone === "function" ? stream.clone() : stream;
  const owns = cloned !== stream;
  return {
    stream: cloned,
    release() {
      if (!owns) return;
      for (const track of cloned.getTracks()) {
        try { track.stop(); } catch { /* already ended */ }
      }
    },
  };
}

// Capture belongs to the caller. This controller owns only the test operation,
// recorders, deadline and both playback URLs, including results queued after stop().
export function createMicrophoneTest(options: MicrophoneTestOptions) {
  let current: Recording | null = null;
  const urls: Record<RecordingKind, string> = { dry: "", processed: "" };

  function clearUrl(kind: RecordingKind): void {
    const url = urls[kind];
    if (url) URL.revokeObjectURL(url);
    urls[kind] = "";
    if (kind === "dry") options.onDryUrl("");
    else options.onUrl("");
  }

  function clearUrls(): void {
    clearUrl("dry");
    clearUrl("processed");
  }

  function markInactive(recording: Recording): void {
    if (recording.timer !== null) cancelTimeout(recording.timer);
    recording.timer = null;
    if (recording.inactive) return;
    recording.inactive = true;
    options.onActive(false);
  }

  function finishCapture(recording: Recording): void {
    markInactive(recording);
    if (recording.stopped) return;
    recording.stopped = true;
    options.onStopped();
  }

  function releaseSlots(recording: Recording): void {
    for (const slot of recording.slots) {
      if (slot.recorder.state !== "inactive") {
        try { slot.recorder.stop(); } catch { /* already ended */ }
      }
      slot.release();
      slot.chunks.length = 0;
    }
    recording.slots.length = 0;
  }

  function dispose(): void {
    const recording = current;
    current = null;
    if (recording) {
      finishCapture(recording);
      releaseSlots(recording);
    }
    clearUrls();
  }

  function stop(): void {
    const recording = current;
    if (!recording) return;
    // A pending permission or device enumeration must not create a recorder.
    if (!recording.slots.length) {
      current = null;
      finishCapture(recording);
      return;
    }
    // Stop recorders first, while source tracks are still live. Releasing the
    // standalone microphone is deferred until finalizeSlot so the last chunk
    // can flush. Active is cleared immediately so the UI can leave the
    // recording state.
    markInactive(recording);
    for (const slot of recording.slots) {
      if (slot.recorder.state === "inactive") continue;
      try {
        if (typeof slot.recorder.requestData === "function" && slot.recorder.state === "recording") {
          try { slot.recorder.requestData(); } catch { /* optional flush */ }
        }
        slot.recorder.stop();
      } catch (error) {
        dispose();
        options.onError(error);
        return;
      }
    }
  }

  function publishSlot(candidate: RecorderSlot): void {
    if (!candidate.chunks.length) {
      if (candidate.kind === "dry") options.onDryUrl("");
      else options.onUrl("");
      return;
    }
    try {
      const url = URL.createObjectURL(new Blob(candidate.chunks, { type: candidate.recorder.mimeType || "audio/webm" }));
      clearUrl(candidate.kind);
      urls[candidate.kind] = url;
      if (candidate.kind === "dry") options.onDryUrl(url);
      else options.onUrl(url);
    } catch (error) { options.onError(error); }
    candidate.chunks.length = 0;
  }

  function finalizeSlot(recording: Recording, slot: RecorderSlot): void {
    slot.stopped = true;
    if (current !== recording) {
      slot.release();
      return;
    }
    // Wait for every recorder's onstop. `state === "inactive"` only means
    // stop() was called; the last dataavailable may not have arrived yet.
    if (!recording.slots.every(candidate => candidate.stopped)) return;
    current = null;
    finishCapture(recording);
    for (const candidate of recording.slots) publishSlot(candidate);
    for (const candidate of recording.slots) candidate.release();
  }

  function armDeadline(recording: Recording): void {
    if (recording.timer !== null || recording.inactive) return;
    recording.timer = scheduleTimeout(() => {
      if (current === recording) stop();
    }, MICROPHONE_TEST_DURATION_MS);
  }

  async function start(): Promise<void> {
    dispose();
    const recording: Recording = { slots: [], timer: null, stopped: false, inactive: false };
    current = recording;
    options.onActive(true);
    try {
      const streams = await options.prepare();
      if (current !== recording) return;
      // Keep the existing level-meter-only test on browsers without recording.
      if (typeof MediaRecorder === "undefined" || !streams) return;
      let startError: unknown = null;
      const optionsForRecorder = preferredRecorderOptions();
      for (const kind of ["processed", "dry"] as const) {
        const cloned = cloneForRecording(streams[kind]);
        try {
          const recorder = optionsForRecorder
            ? new MediaRecorder(cloned.stream, optionsForRecorder)
            : new MediaRecorder(cloned.stream);
          const slot: RecorderSlot = { kind, recorder, chunks: [], stopped: false, release: cloned.release };
          recorder.ondataavailable = event => {
            if (current === recording && event.data?.size) slot.chunks.push(event.data);
          };
          recorder.onstop = () => finalizeSlot(recording, slot);
          recorder.onerror = event => {
            if (current !== recording) return;
            dispose();
            options.onError("error" in event ? event.error : new Error("Microphone recording failed"));
          };
          recorder.start(1_000);
          recording.slots.push(slot);
        } catch (error) {
          // One path failing must not disable the other; A/B degrades to mono.
          cloned.release();
          startError ??= error;
        }
      }
      // Nothing could record: surface the recorder failure, not a silent test.
      if (!recording.slots.length) {
        if (startError) throw startError;
        return;
      }
      armDeadline(recording);
    } catch (error) {
      if (current !== recording) return;
      dispose();
      throw error;
    }
  }

  return { start, stop, dispose };
}
