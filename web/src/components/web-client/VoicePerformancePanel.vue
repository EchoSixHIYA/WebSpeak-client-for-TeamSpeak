<template>
  <div
    ref="root"
    class="network-performance"
    data-ws-part="voice.performance"
  >
    <button
      ref="trigger"
      type="button"
      class="performance-trigger"
      :title="t('voiceStatus')"
      :aria-label="t('voiceStatus')"
      :aria-expanded="performancePanelOpen"
      @click.stop="togglePerformancePanel"
      ><Icon
        name="activity"
        :size="16"
        data-ws-icon-slot="voice.performance" /><span class="performance-trigger-label">{{ t("voiceStatus") }}</span
      ><small v-if="performanceStats.ready">{{ voiceTransportLabel }}</small
      ><Icon
        name="chevron-down"
        :size="13"
    /></button>
    <div
      v-if="isMobileViewport && performancePanelOpen"
      class="ws-popover-backdrop ws-perf-backdrop"
      @click.stop="togglePerformancePanel"
    ></div>
    <Transition name="voice-performance-panel">
      <section
        v-if="performancePanelOpen"
        class="performance-panel"
        data-ws-part="voice.performance.panel"
        role="dialog"
        :aria-label="t('voiceStatus')"
        @click.stop
      >
      <div v-if="isMobileViewport" class="ws-sheet-grabber" aria-hidden="true"></div>
      <header
        ><div
          ><strong>{{ t("voiceStatus") }}</strong
          ><small>{{ t("voiceStatusHint") }}</small></div
        ><div class="performance-panel-tools"><button
          type="button"
          class="performance-refresh"
          :title="t('exportAudioTrace')"
          :aria-label="t('exportAudioTrace')"
          :disabled="!traceEvents.length"
          @click="exportTrace"
          ><Icon name="download" :size="15" /></button><button
          type="button"
          class="performance-refresh"
          :title="t('measureNow')"
          :aria-label="t('measureNow')"
          :disabled="performanceRunning"
          @click="refreshPerformanceProbe"
          ><Icon name="refresh" :size="15" /></button><button
          v-if="isMobileViewport"
          type="button"
          class="performance-refresh"
          :title="t('close')"
          :aria-label="t('close')"
          @click="togglePerformancePanel"
          ><Icon name="close" :size="15" /></button></div
      ></header>
      <nav
        class="performance-tabs"
        data-ws-part="voice.performance.tabs"
        role="tablist"
        :aria-label="t('voiceStatus')"
      >
        <button
          v-for="tab in performanceTabs"
          :key="tab.id"
          type="button"
          role="tab"
          :aria-selected="activeTab === tab.id"
          :data-active="activeTab === tab.id"
          data-ws-part="voice.performance.tab"
          @click="activeTab = tab.id"
        >{{ tab.label }}</button>
      </nav>
      <div
        v-show="activeTab === 'status'"
        class="voice-status-summary"
        :data-health="performanceStats.health"
        data-ws-part="voice.performance.route"
        ><i></i
        ><div
          ><strong>{{ voiceHealthLabel }}</strong
          ><small
            >{{ voiceTransportLabel
            }}<template v-if="performanceStats.connectionState">
              · {{ performanceStats.connectionState }}</template
            ></small
          ></div
        ></div
      >
      <div v-show="activeTab === 'status'" class="voice-transport-field">
        <label>
          <span>{{ t("voiceTransportMode") }}</span>
          <select
            v-model="transportMode"
            data-ws-part="voice.performance.transport-mode"
          >
            <option value="auto">{{ t("voiceTransportAuto") }}</option>
            <option value="webrtc">{{ t("voiceTransportPreferWebRTC") }}</option>
            <option value="websocket">{{ t("voiceTransportCompat") }}</option>
          </select>
        </label>
        <small role="status">{{ transportHint }}</small>
      </div>
      <div
        v-show="activeTab === 'metrics'"
        class="performance-metrics voice-audio-metrics"
        data-ws-part="voice.performance.metrics"
      >
        <article
          ><small>{{ t("voiceUplink") }}</small
          ><strong>{{
            performanceStats.uplinkFramesPerSecond == null
              ? "—"
              : `${performanceStats.uplinkFramesPerSecond} ${t("audioFramesPerSecondUnit")}`
          }}</strong
          ><span
            >{{ t("audioBitrate") }}
            {{
              performanceStats.uplinkBitrateKbps == null
                ? "—"
                : `${performanceStats.uplinkBitrateKbps} kbps`
            }}</span
          ><span v-if="performanceStats.transport === 'webrtc'"
            >{{ t("voicePacketLoss") }}
            {{
              performanceStats.uplinkLossPercent == null
                ? "—"
                : `${performanceStats.uplinkLossPercent.toFixed(2)}%`
            }}
            · {{ t("voiceRtt") }}
            {{
              performanceStats.uplinkRttMs == null
                ? "—"
                : `${Math.round(performanceStats.uplinkRttMs)} ms`
            }}</span
          ><span v-else>{{ t("voiceFallbackMetricHint") }}</span></article
        >
        <article
          ><small>{{ t("voiceDownlink") }}</small
          ><strong>{{
            performanceStats.downlinkFramesPerSecond == null
              ? "—"
              : `${performanceStats.downlinkFramesPerSecond} ${t("audioFramesPerSecondUnit")}`
          }}</strong
          ><span
            >{{ t("audioBitrate") }}
            {{
              performanceStats.downlinkBitrateKbps == null
                ? "—"
                : `${performanceStats.downlinkBitrateKbps} kbps`
            }}</span
          ><span v-if="performanceStats.transport === 'webrtc'"
            >{{ t("voicePacketLoss") }}
            {{
              performanceStats.downlinkLossPercent == null
                ? "—"
                : `${performanceStats.downlinkLossPercent.toFixed(2)}%`
            }}
            · {{ t("voiceJitter") }}
            {{
              performanceStats.downlinkJitterMs == null
                ? "—"
                : `${Math.round(performanceStats.downlinkJitterMs)} ms`
            }}</span
          ><span v-else>{{ t("voiceFallbackMetricHint") }}</span></article
        >
      </div>
      <div v-show="activeTab === 'status'" class="voice-audio-details"
        ><span>{{ t("microphone") }} · {{ voiceMicrophoneLabel }}</span
        ><span>{{ t("voicePlayback") }} · {{ voicePlaybackLabel }}</span
        ><span
          >{{ t("voiceSendErrors") }}
          {{ performanceStats.sendErrors == null ? "—" : performanceStats.sendErrors }} ·
          {{ t("voiceDroppedFrames") }}
          {{ performanceStats.droppedFrames == null ? "—" : performanceStats.droppedFrames }}</span
        ><span v-if="performanceStats.transport === 'webrtc'"
          >{{ t("voiceQueueUnderruns") }}
          {{
            performanceStats.queueUnderruns == null ? "—" : performanceStats.queueUnderruns
          }}</span
        ></div
      >
      <p
        class="performance-status"
        v-show="activeTab === 'status'" data-ws-part="voice.performance.status"
        >{{
          performanceRunning
            ? t("voiceStatusSampling")
            : performanceStats.ready
              ? t("voiceStatusLiveHint")
              : t("voiceStatusWaiting")
        }}</p
      >
      <p v-show="activeTab === 'status'" class="performance-status">{{ t("backgroundVoiceHint") }} · {{ t("audioTraceHint") }}</p>
      <section
        v-if="showScreenShare && screenShareWebRtcStats.peers.length"
        v-show="activeTab === 'metrics'"
        class="webrtc-stats"
        data-ws-part="voice.performance.webrtc-stats"
        aria-live="polite"
      >
        <header
          ><div
            ><strong>{{ t("webrtcStats") }}</strong
            ><small>{{ t("webrtcStatsHint") }}</small></div
          ></header
        >
        <div
          v-if="screenShareWebRtcStats.capture"
          class="webrtc-stats-capture"
          ><span>{{ t("screenShareCapture") }}</span
          ><strong
            >{{ screenShareWebRtcStats.capture.width ?? "—" }} ×
            {{ screenShareWebRtcStats.capture.height ?? "—" }}</strong
          ><small>{{
            screenShareWebRtcStats.capture.frameRate == null
              ? "—"
              : `${screenShareWebRtcStats.capture.frameRate.toFixed(1)} FPS`
          }}</small></div
        >
        <div
          v-for="peer in screenShareWebRtcStats.peers"
          :key="peer.role + peer.peerId"
          class="webrtc-stats-peer"
        >
          <div class="webrtc-stats-peer-heading"
            ><strong>{{
              peer.role === "helper" ? t("screenShareViaHelper") : peer.direction === "outbound" ? t("screenShareSending") : t("screenShareReceiving")
            }}</strong
            ><small>{{ peer.connectionState }} · {{ peer.candidateType ?? "—" }}</small></div
          >
          <div class="webrtc-stats-values"
            ><span v-if="peer.width && peer.height">{{ peer.width }} × {{ peer.height }}</span
            ><span>{{ peer.frameRate == null ? "—" : `${peer.frameRate.toFixed(1)} FPS` }}</span
            ><span>{{
              peer.bitrateKbps == null ? "—" : `${Math.round(peer.bitrateKbps)} kbps`
            }}</span
            ><span
              >{{ peer.lossPercent == null ? "—" : `${peer.lossPercent.toFixed(2)}%` }}
              {{ t("packetLoss") }}</span
            ><span
              >{{ peer.framesDropped == null ? "—" : peer.framesDropped }}
              {{ t("screenShareDroppedFrames") }}</span
            ><span
              >{{ peer.jitterMs == null ? "—" : `${Math.round(peer.jitterMs)} ms` }}
              {{ t("screenShareJitter") }}</span
            ><span
              >{{ peer.roundTripTimeMs == null ? "—" : `${Math.round(peer.roundTripTimeMs)} ms` }}
              {{ t("screenShareRtt") }}</span
            ></div
          >
          <small
            v-if="peer.codec || peer.qualityLimitationReason"
            class="webrtc-stats-detail"
            >{{ peer.codec ?? "—"
            }}<template v-if="peer.qualityLimitationReason">
              · {{ peer.qualityLimitationReason }}</template
            ></small
          >
        </div>
      </section>
      <section
        v-show="activeTab === 'events'"
        class="performance-events"
        data-ws-part="voice.performance.events"
      >
        <header class="performance-events-toolbar">
          <select
            v-model="eventCategory"
            :aria-label="t('diagnosticsAllCategories')"
            data-ws-part="voice.performance.event-filter"
          >
            <option value="all">{{ t("diagnosticsAllCategories") }}</option>
            <option v-for="category in eventCategories" :key="category" :value="category">{{ category }}</option>
          </select>
          <label class="performance-auto-scroll">
            <input v-model="autoScrollEvents" type="checkbox" />
            <span>{{ t("diagnosticsAutoScroll") }}</span>
          </label>
          <button
            type="button"
            class="performance-event-copy"
            :disabled="!filteredTraceEvents.length"
            data-ws-part="voice.performance.event-copy"
            @click="copyEvents"
          >{{ copyEventsLabel }}</button>
        </header>
        <div
          ref="eventListRef"
          class="performance-event-list"
          data-ws-part="voice.performance.trace-list"
        >
          <p v-if="!filteredTraceEvents.length" class="performance-event-empty">
            {{ t("diagnosticsEventsEmpty") }}
          </p>
          <article
            v-for="(item, index) in filteredTraceEvents"
            :key="`${item.at}-${item.event}-${index}`"
            class="performance-event-row"
            :data-level="eventLevel(item.event)"
            data-ws-part="voice.performance.trace-row"
          >
            <time>{{ formatEventTime(item.at) }}</time>
            <strong>{{ item.event }}</strong>
            <span v-if="eventDataText(item.data)">{{ eventDataText(item.data) }}</span>
          </article>
        </div>
      </section>
      </section>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import Icon from "../Icon.vue";
import type { useWebClientPerformance } from "../../composables/useWebClientPerformance.js";
import type { ScreenShareWebRtcStats, useVoiceWebSocket } from "../../composables/useVoiceWebSocket.js";
import type { VoiceTraceEvent } from "../../voice/session-trace.js";
const props = defineProps<{
  model: ReturnType<typeof useWebClientPerformance> & { transport: ReturnType<typeof useVoiceWebSocket>["voiceTransport"] };
  screenShareWebRtcStats: ScreenShareWebRtcStats;
  showScreenShare?: boolean;
  isMobileViewport?: boolean;
  t: (key: string) => string;
}>();
const showScreenShare = props.showScreenShare !== false;
const { panelOpen: performancePanelOpen, running: performanceRunning, stats: performanceStats, traceEvents, togglePanel: togglePerformancePanel, refresh: refreshPerformanceProbe, exportTrace } = props.model;
const root = ref<HTMLElement | null>(null);
const trigger = ref<HTMLButtonElement | null>(null);
const t = props.t;
const transportMode = computed({
  get: () => props.model.transport.preference,
  set: value => {
    props.model.transport.setPreference(value);
    refreshPerformanceProbe();
  },
});
const transportHint = computed(() => {
  if (transportMode.value === "websocket") return t("voiceTransportCompatHint");
  if (!props.model.transport.webRtcAvailable && performanceStats.value.ready) return t("voiceTransportUnavailable");
  return t(transportMode.value === "webrtc" ? "voiceTransportPreferHint" : "voiceTransportAutoHint");
});
const voiceHealthLabel = computed(() => t(({ disconnected: "voiceHealthDisconnected", sampling: "voiceHealthSampling", connecting: "voiceHealthConnecting", warning: "voiceHealthWarning", active: "voiceHealthActive", quiet: "voiceHealthQuiet" } as const)[performanceStats.value.health]));
const voiceTransportLabel = computed(() => t(({ webrtc: "voiceTransportWebRTC", websocket: "voiceTransportWebSocket", negotiating: "voiceTransportNegotiating", disconnected: "voiceTransportDisconnected" } as const)[performanceStats.value.transport]));
const voicePlaybackLabel = computed(() => t(({ playing: "voicePlaybackReady", paused: "voicePlaybackPaused", unavailable: "voicePlaybackUnavailable" } as const)[performanceStats.value.playbackState ?? "unavailable"]));
const voiceMicrophoneLabel = computed(() => performanceStats.value.microphoneMuted
  ? t("voiceMicMuted")
  : performanceStats.value.microphoneReady
    ? t("voiceMicOpen")
    : performanceStats.value.microphonePermission === "denied" || performanceStats.value.microphonePermission === "granted"
      ? t("voiceMicUnavailable")
      : t("voiceMicWaiting"));

type DiagnosticsTab = "status" | "metrics" | "events";
const activeTab = ref<DiagnosticsTab>("status");
const eventCategory = ref("all");
const autoScrollEvents = ref(true);
const eventListRef = ref<HTMLElement | null>(null);
const copyState = ref<"idle" | "copied" | "failed">("idle");
let copyResetTimer: number | undefined;

const performanceTabs = computed(() => [
  { id: "status" as const, label: t("diagnosticsTabStatus") },
  { id: "metrics" as const, label: t("diagnosticsTabMetrics") },
  { id: "events" as const, label: t("diagnosticsTabEvents") },
]);

const eventCategories = computed(() => {
  const categories = new Set<string>();
  for (const item of traceEvents.value) categories.add(eventCategoryOf(item.event));
  return [...categories].sort();
});

const filteredTraceEvents = computed(() => {
  if (eventCategory.value === "all") return traceEvents.value;
  return traceEvents.value.filter(item => eventCategoryOf(item.event) === eventCategory.value);
});

const copyEventsLabel = computed(() => {
  if (copyState.value === "copied") return t("diagnosticsCopyEventsCopied");
  if (copyState.value === "failed") return t("diagnosticsCopyEventsFailed");
  return t("diagnosticsCopyEvents");
});

function eventCategoryOf(event: string): string {
  return event.split(".")[0] || "event";
}

function eventLevel(event: string): "warning" | "debug" | "info" {
  if (/(error|failed|denied|timeout|closed|disconnected|reconnect)/i.test(event)) return "warning";
  if (event === "audio.sample") return "debug";
  return "info";
}

function eventDataText(data: VoiceTraceEvent["data"]): string {
  return Object.entries(data)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(" · ")
    .slice(0, 180);
}

function formatEventTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleTimeString([], { hour12: false });
}

async function copyEvents(): Promise<void> {
  try {
    await navigator.clipboard.writeText(JSON.stringify(filteredTraceEvents.value, null, 2));
    copyState.value = "copied";
  } catch {
    copyState.value = "failed";
  }
  if (copyResetTimer !== undefined) window.clearTimeout(copyResetTimer);
  copyResetTimer = window.setTimeout(() => {
    copyState.value = "idle";
    copyResetTimer = undefined;
  }, 1800);
}

watch([filteredTraceEvents, activeTab, autoScrollEvents], async () => {
  if (!autoScrollEvents.value || activeTab.value !== "events" || !performancePanelOpen.value) return;
  await nextTick();
  const list = eventListRef.value;
  if (list) list.scrollTop = list.scrollHeight;
}, { flush: "post" });

function onOutsidePointerDown(event: PointerEvent): void {
  if (performancePanelOpen.value && !root.value?.contains(event.target as Node)) {
    togglePerformancePanel();
  }
}

function onEscape(event: KeyboardEvent): void {
  if (!performancePanelOpen.value || event.key !== "Escape") return;
  event.preventDefault();
  event.stopPropagation();
  togglePerformancePanel();
  void nextTick(() => trigger.value?.focus());
}

onMounted(() => {
  document.addEventListener("pointerdown", onOutsidePointerDown, true);
  document.addEventListener("keydown", onEscape, true);
});

onBeforeUnmount(() => {
  if (copyResetTimer !== undefined) window.clearTimeout(copyResetTimer);
  document.removeEventListener("pointerdown", onOutsidePointerDown, true);
  document.removeEventListener("keydown", onEscape, true);
});

</script>
