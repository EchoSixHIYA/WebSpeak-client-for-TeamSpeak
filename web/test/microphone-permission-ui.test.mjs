import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import vue from "@vitejs/plugin-vue";
import { createServer } from "vite";
import { createSSRApp, ref } from "vue";
import { renderToString } from "@vue/server-renderer";

let vite, AudioSettingsDialog, MicrophonePermissionNotice;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [vue()],
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: "custom",
  });
  ({ default: AudioSettingsDialog } = await vite.ssrLoadModule("/src/components/web-client/AudioSettingsDialog.vue"));
  ({ default: MicrophonePermissionNotice } = await vite.ssrLoadModule("/src/components/web-client/MicrophonePermissionNotice.vue"));
});

after(async () => { await vite?.close(); });

function settingsModel(overrides = {}) {
  const merge = {
    microphoneUnavailable: false,
    microphoneReady: true,
    audioPermission: "granted",
    microphonePermissionFailure: null,
    ...overrides,
  };
  return {
    backgroundCallActive: ref(false),
    backgroundCallInterrupted: ref(false),
    inputDevices: [],
    outputDevices: [],
    selectedInputDeviceId: ref(""),
    selectedOutputDeviceId: ref(""),
    outputDeviceSupported: ref(false),
    audioPermission: ref(merge.audioPermission),
    microphonePermissionState: ref("unsupported"),
    microphonePermissionFailure: ref(merge.microphonePermissionFailure),
    microphonePermissionRetryPending: ref(false),
    microphoneGuidanceTarget: ref("chromium"),
    microphoneReady: ref(merge.microphoneReady),
    microphoneUnavailable: ref(merge.microphoneUnavailable),
    audioContextState: ref("running"),
    microphoneMuted: ref(false),
    noiseSuppressionMode: ref("off"),
    microphoneProcessing: { fallback: "", warning: "", engine: "off", requestedEngine: "off" },
    inputVolume: ref(0.6),
    microphoneAgc: ref(true),
    outputVolume: ref(0.8),
    voxThreshold: ref(0.02),
    notificationVolume: ref(50),
    notificationSoundsEnabled: ref(true),
    micLevel: ref(0),
    microphoneTestActive: ref(false),
    testAudioUrl: ref(""),
    testAudioDryUrl: ref(""),
    accompanimentWhileHidden: ref(false),
  };
}

function settingsControls() {
  return {
    settingsError: ref(""),
    onInputVolume() {},
    onMicrophoneAgc() {},
    onNoiseSuppressionChange() {},
    onOutputVolume() {},
    onVoxThreshold() {},
    onNotificationVolume() {},
    onNotificationSoundsChange() {},
    onInputDeviceChange() {},
    onOutputDeviceChange() {},
    toggleMicTest() {},
    micMeterBars: ref(0),
    meterBarHeight: () => "0px",
    toggleMicrophone() {},
  };
}

async function renderSettings({ model = settingsModel(), microphoneError = "" } = {}) {
  const app = createSSRApp(AudioSettingsDialog, {
    model,
    controls: settingsControls(),
    microphoneError,
    t: key => key,
    localizedMessage: message => message,
    rangeStyle: () => ({}),
  });
  return renderToString(app);
}

test("the settings microphone toggle mirrors the unavailable state instead of pretending to mute", async () => {
  const html = await renderSettings({
    model: settingsModel({ microphoneUnavailable: true, microphoneReady: false }),
    microphoneError: "Requested device not found",
  });
  assert.match(html, /data-ws-part="voice\.microphone-recovery"/);
  assert.match(html, /class="muted microphone-toggle"/);
  assert.match(html, /aria-label="microphonePermissionRetryHint"/);
  assert.match(html, />\s*microphoneUnavailable\s*</);
  assert.match(html, /title="microphonePermissionRetryHint"/);
  assert.doesNotMatch(html, /class="muted microphone-toggle"[^>]*aria-pressed/);
  assert.match(html, />\s*microphonePermissionRetry\s*</);
  assert.doesNotMatch(html, /muteMic|unmuteMic/);
});

test("a device error is shown once in settings, while permission failures keep their diagnostic paragraph", async () => {
  const deviceHtml = await renderSettings({
    model: settingsModel({
      microphoneUnavailable: true,
      microphoneReady: false,
      audioPermission: "denied",
    }),
    microphoneError: "Requested device not found",
  });
  assert.equal((deviceHtml.match(/Requested device not found/g) ?? []).length, 1);
  assert.match(deviceHtml, /class="microphone-recovery-error"/);

  const permissionHtml = await renderSettings({
    model: settingsModel({
      microphoneUnavailable: true,
      microphoneReady: false,
      audioPermission: "denied",
      microphonePermissionFailure: "dismissed",
    }),
    microphoneError: "Permission dismissed",
  });
  assert.equal((permissionHtml.match(/Permission dismissed/g) ?? []).length, 1);
  assert.match(permissionHtml, /microphonePermissionDismissedHint/);
});

test("a healthy settings dialog keeps the normal mute control and hides recovery UI", async () => {
  const html = await renderSettings({ model: settingsModel() });
  assert.doesNotMatch(html, /data-ws-part="voice\.microphone-recovery"/);
  assert.match(html, /class="microphone-toggle"/);
  assert.match(html, />\s*muteMic\s*</);
  assert.doesNotMatch(html, /microphonePermissionRetryHint/);
});

test("the floating notice is dismissible and keeps browser steps collapsed", async () => {
  const html = await renderToString(createSSRApp(MicrophonePermissionNotice, {
    failure: "blocked",
    target: "chromium",
    retrying: false,
    errorMessage: "",
    t: key => key,
    floating: true,
    dismissible: true,
  }));
  assert.match(html, /microphone-recovery-floating/);
  assert.match(html, /microphone-recovery-dismiss/);
  assert.match(html, /aria-label="close"/);
  assert.match(html, /<details[^>]*class="microphone-recovery-steps"[^>]*><summary\b[^>]*>/);
  assert.doesNotMatch(html, /<details[^>]*open/);
  assert.match(html, /microphonePermissionBlockedHint/);
});

test("the compact settings notice stays inline without a dismiss button", async () => {
  const html = await renderToString(createSSRApp(MicrophonePermissionNotice, {
    failure: "blocked",
    target: "chromium",
    retrying: false,
    errorMessage: "",
    t: key => key,
    compact: true,
  }));
  assert.match(html, /microphone-recovery compact/);
  assert.doesNotMatch(html, /microphone-recovery-floating/);
  assert.doesNotMatch(html, /microphone-recovery-dismiss/);
});
