import { createShareControls } from "../lite/share-controls.js";
import { releaseShareVideo } from "../voice/screen-share-video.js";
import { createScreenShareEngine, screenShareState } from "../voice/screen-share-engine.js";
import { readPlatformSignals, resolvePlatform } from "../services/platform-profile.js";
import { action, button, el, oncePerTurn, t } from "./dom.js";
import type { ServerMessage } from "../../../src/shared/server-messages.js";

export function createShare(report: (message: string) => void) {
  const list = el("streams");
  const start = button("share");
  const stop = button("stop-share");
  const settings = button("share-settings");
  settings.title = t("screenShareSettings");
  settings.setAttribute("aria-label", settings.title);
  let player: HTMLVideoElement | undefined;
  let socket: WebSocket | undefined;
  let self = 0;
  const schedule = oncePerTurn(render);
  // The peer can change asynchronously (a track ends or ICE fails), outside
  // message handling. Observe just the top-level presentation properties.
  const state = new Proxy(screenShareState(), {
    set(target, key, value) {
      if (Reflect.get(target, key) !== value) schedule();
      return Reflect.set(target, key, value);
    },
  });
  const engine = createScreenShareEngine({
    isOpen: () => socket?.readyState === WebSocket.OPEN,
    send: message => socket?.send(JSON.stringify(message)),
  }, state);
  const api = engine.api;
  const controls = createShareControls(t, (audio, output) => {
    report("");
    return api.startScreenShare(audio, output);
  }, () => state.screenShareGateway, () => state.screenShareActive, api.updateScreenShareQuality);
  let active = false;
  function render() {
    if (active !== state.screenShareActive) {
      active = state.screenShareActive;
      controls.close();
    }
    // Keep shared audio, picture-in-picture and stream teardown independent
    // of visibility. Only the toolbar can wait for the user to return.
    const stream = state.screenShareRemoteStream;
    if (player && player.srcObject !== stream) {
      releaseShareVideo(player);
      player.remove();
      player = undefined;
    }
    if (!player && stream) {
      player = document.createElement("video");
      player.controls = player.autoplay = player.playsInline = true;
      player.srcObject = stream;
      el("workspace").prepend(player);
    }
    if (document.hidden && socket) return;
    const sharing = state.screenShareActive || state.screenShareStarting;
    start.hidden = !socket || sharing || typeof navigator.mediaDevices?.getDisplayMedia !== "function";
    settings.hidden = start.hidden && !active;
    stop.hidden = !sharing;
    if (state.screenShareError) report(state.screenShareError);
    const items = [];
    for (const s of state.screenShareStreams) {
      if (s.source !== "browser" || s.ownerClientId === self || s.streamId === state.screenShareActiveStreamId) continue;
      const item = action(t("watchScreenShare") + " · " + s.ownerNickname, () => api.joinScreenShare(s.streamId));
      item.disabled = state.screenShareViewingStreamId === s.streamId;
      items.push(item);
    }
    if (state.screenShareViewingStreamId) items.unshift(action(t("leaveScreenShare"), api.leaveScreenShare));
    list.hidden = !items.length;
    list.replaceChildren(...items);
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && socket) schedule();
  });
  start.onclick = controls.start;
  settings.onclick = controls.open;
  stop.onclick = () => api.stopScreenShare();
  return {
    connect(ws: WebSocket, msg: Extract<ServerMessage, { type: "connected" }>, mobile: boolean) {
      if (resolvePlatform(readPlatformSignals({ publicConfigMobile: mobile })) !== "desktop") return;
      socket = ws;
      self = msg.tsClientId;
      engine.setIceServers(msg.screenShareIceServers, msg.screenShareGateway === true);
      engine.refreshStreams();
      render();
    },
    handle(msg: ServerMessage) {
      if (socket && engine.handleMessage(msg)) schedule();
    },
    stop() {
      controls.close();
      engine.stopTransport(socket?.readyState === WebSocket.OPEN);
      socket = undefined;
      state.screenShareError = "";
      render();
    },
  };
}
