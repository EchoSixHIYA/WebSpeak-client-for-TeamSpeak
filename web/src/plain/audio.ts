import { createWebRtcTransport } from "../voice/webrtc-transport.js";
import type { ServerMessage } from "../../../src/shared/server-messages.js";
import { saveLocalPreferences } from "../services/local-persistence.js";
import { button, el, input, t } from "./dom.js";

type Connected = Extract<ServerMessage, { type: "connected" }>;

export function createAudio(report: (message: string, offerCompatibility?: boolean) => void, sendMute: (muted: boolean) => void) {
  const mic = button("mic");
  const sound = button("sound");
  const volume = input("volume");
  let muted = false;
  let quiet = false;
  let capture: MediaStream | undefined;
  let socket: WebSocket | undefined;
  let generation = 0;
  let failed = false;
  let blocked = false;
  let ice: Pick<Connected, "voiceIceServers" | "voiceIceTransportPolicy" | "webRtcStunServer"> = {};
  const level = () => quiet ? 0 : volume.valueAsNumber;
  function paint() {
    el("mic-label").textContent = t(failed ? "microphonePermissionRetry" : muted ? "unmuteMic" : "muteMic");
    mic.setAttribute("aria-pressed", String(muted));
    el("sound-label").textContent = t(quiet || blocked ? "unmuteOutput" : "muteOutput");
    sound.setAttribute("aria-pressed", String(quiet));
    volume.disabled = quiet;
  }
  function stopCapture() {
    for (const track of capture?.getTracks() ?? []) {
      track.onended = null;
      track.stop();
    }
    capture = undefined;
  }
  function fail(message: string, offerCompatibility = false) {
    ++generation; // Invalidate any permission prompt still in flight.
    stopCapture();
    failed = true;
    paint();
    report(message, offerCompatibility);
  }
  const rtc = createWebRtcTransport({
    async prepareMicrophone() {
      // A replacement peer belongs to the same call. Never overwrite the
      // live capture: closing a peer does not release the microphone.
      if (capture?.getAudioTracks()[0]?.readyState === "live") {
        return { stream: capture, processedStream: capture, context: null };
      }
      stopCapture();
      const attempt = generation;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // A permission prompt can complete after a leave or a server switch.
      if (generation !== attempt || !socket) {
        stream.getTracks().forEach(track => track.stop());
        return null;
      }
      capture = stream;
      const track = stream.getAudioTracks()[0];
      track.enabled = !muted;
      track.onended = () => {
        if (capture !== stream) return;
        rtc.stop(true);
        fail(t("microphonePermissionRetry"));
      };
      return { stream, processedStream: stream, context: null };
    },
    iceServers: () => ice.voiceIceServers ?? [],
    iceTransportPolicy: () => ice.voiceIceTransportPolicy ?? "all",
    stunServer: () => ice.webRtcStunServer ?? "",
    muted: () => muted,
    inputVolume: () => 1,
    accompanimentActive: () => false,
    releaseAccompaniment() {},
    onLevel() {},
    onReady() { paint(); },
    async onFailure(reason, current) { if (current()) fail(reason, true); },
    playback: {
      volume: level, context: () => null, onEndpoint() {}, onPlaying() {},
      onBlocked(value) { blocked = value; paint(); },
    },
  });
  function start() {
    const current = socket;
    if (!current) return;
    const attempt = ++generation;
    failed = false;
    report("");
    paint();
    void rtc.start({
      isCurrent: () => socket === current && generation === attempt && current.readyState === WebSocket.OPEN,
      send: message => current.send(JSON.stringify(message)),
    }).catch(() => {
      if (generation === attempt) fail(t("microphonePermissionRetry"));
    });
  }
  mic.onclick = () => {
    if (failed) { start(); return; }
    muted = !muted;
    rtc.input?.setVolume(muted ? 0 : 1);
    sendMute(muted);
    paint();
    void saveLocalPreferences({ schemaVersion: 1, microphoneMuted: muted });
  };
  sound.onclick = () => {
    quiet = !blocked && !quiet;
    rtc.setOutputVolume(level());
    if (!quiet) rtc.resumePlayback();
    paint();
  };
  volume.setAttribute("aria-label", t("outputVolume"));
  volume.oninput = () => rtc.setOutputVolume(level());
  volume.onchange = () => void saveLocalPreferences({ schemaVersion: 1, outputVolume: volume.valueAsNumber });
  return {
    preferences(mute = false, gain = 1) {
      muted = mute;
      volume.value = String(gain);
      paint();
    },
    connect(ws: WebSocket, msg: Connected) {
      socket = ws;
      const { voiceIceServers, voiceIceTransportPolicy, webRtcStunServer } = msg;
      ice = { voiceIceServers, voiceIceTransportPolicy, webRtcStunServer };
      sendMute(muted);
      start();
    },
    handle(msg: ServerMessage) {
      if (msg.type === "webrtcAnswer") void rtc.applyAnswer(msg.payload.sdp, msg.requestId);
      if (msg.type === "webrtcError") void rtc.fail(msg.code || "WEBRTC_FAILED", msg.requestId);
    },
    stop() {
      ++generation;
      socket = undefined;
      rtc.stop(false);
      stopCapture();
      ice = {};
      blocked = failed = false;
    },
  };
}
