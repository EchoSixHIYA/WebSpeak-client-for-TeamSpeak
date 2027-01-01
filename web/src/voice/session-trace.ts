import { shallowRef } from "vue";

export interface VoiceTraceEvent {
  at: string;
  event: string;
  data: Record<string, string | number | boolean | null>;
}

const TRACE_WINDOW_MS = 120_000;
const LIFECYCLE_WINDOW_MS = 20 * 60_000;
const TRACE_MAX_EVENTS = 240;

/** Keeps a short, local-only trace. Callers must pass state and counters, never user content. */
export function createVoiceSessionTrace(enabled = true) {
  const events = shallowRef<VoiceTraceEvent[]>([]);
  const recent = (item: VoiceTraceEvent, now: number) => now - Date.parse(item.at)
    <= (item.event === "audio.sample" ? TRACE_WINDOW_MS : LIFECYCLE_WINDOW_MS);
  function record(event: string, data: Record<string, string | number | boolean | null> = {}): void {
    if (!enabled) return;
    const safeEvent = event.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 64);
    if (!safeEvent) return;
    const safeData: VoiceTraceEvent["data"] = {};
    for (const [key, value] of Object.entries(data)) {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(key)) continue;
      if (value === null) safeData[key] = null;
      else if (typeof value === "boolean") safeData[key] = value;
      else if (typeof value === "number" && Number.isFinite(value)) safeData[key] = Math.round(value * 100) / 100;
      else if (typeof value === "string") safeData[key] = value.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 80);
    }
    const now = Date.now();
    const next = [...events.value.filter(item => recent(item, now)), {
      at: new Date(now).toISOString(), event: safeEvent, data: safeData,
    }];
    while (next.length > TRACE_MAX_EVENTS) {
      const sample = next.findIndex(item => item.event === "audio.sample");
      next.splice(sample < 0 ? 0 : sample, 1);
    }
    events.value = next;
  }

  const visibility = () => record("page.visibility", { state: document.visibilityState });
  const pageHide = () => record("page.lifecycle", { state: "pagehide" });
  const pageShow = () => record("page.lifecycle", { state: "pageshow" });
  if (enabled) {
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", pageHide);
    window.addEventListener("pageshow", pageShow);
  }
  record("page.lifecycle", { state: "loaded" });
  visibility();

  return {
    events,
    record,
    snapshot: () => events.value
      .filter(item => recent(item, Date.now()))
      .map(item => ({ ...item, data: { ...item.data } })),
    dispose() {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", pageHide);
      window.removeEventListener("pageshow", pageShow);
    },
  };
}

export type VoiceSessionTrace = ReturnType<typeof createVoiceSessionTrace>;
