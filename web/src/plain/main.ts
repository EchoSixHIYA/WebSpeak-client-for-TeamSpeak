import { parseServerMessage } from "../../../src/shared/server-messages.js";
import { clientModePath } from "../services/client-mode.js";
import { fetchPublicConfig } from "../services/public-config.js";
import { preferenceStorage } from "../services/preference-storage.js";
import { loadLocalPreferences, saveLocalPreferences, loadStoredIdentity, saveStoredIdentity,
  listRecentServers, recordRecentServer, loadStoredServerPassword } from "../services/local-persistence.js";
import { quickServerId } from "../services/quick-servers.js";
import { combineTeamSpeakTarget, inlineTeamSpeakTarget, isValidTeamSpeakPort, splitTeamSpeakTarget } from "../services/teamspeak-target.js";
import { createVoiceConnection } from "../voice/connection.js";
import { createVoiceCommands } from "../voice/commands.js";
import { classifyGatewayClose, classifyJoinFailure, gatewayReconnectDelayMs, GATEWAY_HEARTBEAT_INTERVAL_MS,
  GATEWAY_IDENTITY_MAX_RETRIES, GATEWAY_RECONNECT_MAX_ATTEMPTS, type GatewayCloseAction } from "../voice/gateway-reconnect.js";
import { createAudio } from "./audio.js";
import { button, el, input, t } from "./dom.js";
import { createRoom, promptValue } from "./room.js";
import { createShare } from "./share.js";

const query = new URLSearchParams(location.search);
const invite = query.get("invite") || "";
const nickname = input("nickname");
const host = input("server");
const port = input("port");
const password = input("password");
const channel = input("channel");
const inputs = el("inputs") as HTMLFieldSetElement;
const remember = preferenceStorage.getItem("webspeak:remember-identity") !== "0";
const back = el("back") as HTMLAnchorElement;
const compat = el("compat") as HTMLAnchorElement;
back.href = clientModePath("/", query, true);
compat.href = clientModePath("/lite/", query, true);
function switchMode(event: MouseEvent) {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || (!active && !joining)) return;
  if (!window.confirm(t("modeChangeConfirm"))) {
    event.preventDefault();
    return;
  }
  leave();
}
back.onclick = compat.onclick = switchMode;

const layoutKey = "webspeak:lite-layout";
function arrange(columns: boolean) {
  el("workspace").classList.toggle("columns", columns);
  button("stacked").setAttribute("aria-pressed", String(!columns));
  button("columns").setAttribute("aria-pressed", String(columns));
}
arrange(preferenceStorage.getItem(layoutKey) === "columns");
for (const id of ["stacked", "columns"]) {
  button(id).onclick = () => {
    arrange(id === "columns");
    preferenceStorage.setItem(layoutKey, id);
  };
}

let identity = "";
let open = false;
let mobile = false;
let ready = false;
let joining = false;
let active = false;
let recovery = 0;
let attempt = 0;
let heartbeat = 0;
let retry = 0;
let socket: WebSocket | null = null;
let ticket: { target: string; channel: string; nickname: string; serverPassword: string } | undefined;

function report(message: string, offerCompatibility = false) {
  compat.hidden = !offerCompatibility;
  el("notice-text").textContent = message;
  el("notice").hidden = !message;
}
function layout() {
  el("app").classList.toggle("room", active);
  for (const id of ["workspace", "controls", "leave", "server-name"]) el(id).hidden = !active;
  el("home").hidden = active;
  button("switch").hidden = !active || !open;
  inputs.disabled = !ready || joining;
  button("cancel").hidden = !joining;
  button("connect").textContent = t(joining ? "connecting" : "enterVoice");
}
const connection = createVoiceConnection({
  onSocket(ws) { socket = ws; },
  onMessage: receive,
  onAudio() {}, // This endpoint uses only WebRTC media. Never decode the parallel compatibility stream.
  onClose(event) { recover(classifyGatewayClose(event.code, event.reason), event.reason || "GATEWAY_CLOSED"); },
  onFailure({ code }) {
    const reason = String(code || "REQUEST_FAILED");
    recover(classifyJoinFailure(reason) === "retry" ? "reconnect" : "terminal", reason);
  },
});
const commands = createVoiceCommands({ socket: () => socket, generation: () => connection.generation });
const room = createRoom(commands, report);
const audio = createAudio(report, muted => commands.send("setMicrophoneMuted", { muted }));
const share = createShare(report);

function release() {
  window.clearInterval(heartbeat);
  window.clearTimeout(retry);
  active = false;
  commands.clear(new Error("SESSION_CLOSED"));
  share.stop();
  audio.stop();
  room.reset();
}
function leave() {
  ++attempt;
  release();
  connection.stop();
  ticket = undefined;
  joining = false;
  recovery = 0;
  password.value = "";
  el("server-name").textContent = "";
  report("");
  layout();
}
function recover(action: GatewayCloseAction, reason: string) {
  const limit = action === "identity-in-use" ? GATEWAY_IDENTITY_MAX_RETRIES : GATEWAY_RECONNECT_MAX_ATTEMPTS;
  if ((!active && !recovery) || invite || action === "terminal" || recovery >= limit) {
    leave();
    report(t("quickConnectFailed") + " · " + reason.slice(0, 100));
    if (open && /^(INVALID_SERVER_PASSWORD|SERVER_PASSWORD_REQUIRED|PASSWORD_REQUIRED|INVALID_PASSWORD)$/.test(reason)) {
      promptValue(t("serverPasswordTitle"), true, value => { password.value = value; void join(); });
    }
    return;
  }
  release();
  joining = true;
  layout();
  retry = window.setTimeout(start, gatewayReconnectDelayMs(++recovery, action));
}
function start() {
  if (!ticket) return;
  connection.start(JSON.stringify({
    ...ticket, ...(invite ? { invite } : {}),
    ...(remember ? { rememberIdentity: true, ...(identity ? { identity } : {}) } : {}),
  }), Promise.resolve());
}
async function join() {
  if (!ready || joining || active || !nickname.value.trim()) return;
  const target = combineTeamSpeakTarget(host.value, port.value);
  if (open && (!target || !isValidTeamSpeakPort(port.value))) {
    report(t("serverAddress") + " / " + t("serverPort"));
    return;
  }
  const id = ++attempt;
  joining = true;
  report("");
  layout();
  const serverPassword = open ? password.value || await loadStoredServerPassword(target) : "";
  if (id !== attempt) return;
  ticket = { target, nickname: nickname.value.trim(), serverPassword, channel: invite ? "" : channel.value.trim() };
  password.value = "";
  preferenceStorage.setItem("webspeak:nickname", ticket.nickname);
  void saveLocalPreferences({ schemaVersion: 1, lastNickname: ticket.nickname });
  start();
}

function receive(raw: unknown) {
  const msg = parseServerMessage(raw);
  if (!msg || !socket) return;
  switch (msg.type) {
    case "connected": {
      // Invitations may only be used once, even if media negotiation fails.
      back.href = clientModePath("/", query, false);
      compat.href = clientModePath("/lite/", query, false);
      if (msg.webrtcAvailable !== true) {
        leave();
        report("WebRTC " + (msg.webrtcUnavailableReason || "UNAVAILABLE"), true);
        return;
      }
      if (active) release();
      joining = false;
      active = true;
      recovery = 0;
      if (remember && msg.identity && msg.identity.length <= 8192) {
        identity = msg.identity;
        void saveStoredIdentity(identity);
      }
      if (open && ticket) void rememberServer(ticket.target, ticket.nickname);
      if (!el("server-name").textContent) el("server-name").textContent = host.value || el("site").textContent;
      layout();
      room.handle(msg);
      audio.connect(socket, msg);
      share.connect(socket, msg, mobile);
      heartbeat = window.setInterval(() => {
        commands.send("clientPing", { visibility: document.visibilityState });
      }, GATEWAY_HEARTBEAT_INTERVAL_MS);
      break;
    }
    case "serverInfo": el("server-name").textContent = msg.name; break;
    case "disconnected":
      if (msg.recoverable === false) { leave(); report("SESSION_CLOSED"); break; }
      // The gateway owns TeamSpeak retries while the control socket is alive.
      release();
      joining = true;
      layout();
      break;
    case "reconnecting":
      release();
      joining = true;
      layout();
      break;
    case "connectionFailed":
    case "reconnectFailed": recover("terminal", msg.code || "CONNECTION_FAILED"); break;
    case "channelSwitched": commands.settle(msg.requestId ?? "", undefined, String(msg.channelId)); break;
    case "commandCompleted": commands.settle(msg.requestId); break;
    case "error": {
      const reason = msg.error?.code || msg.error?.message || msg.message || "OPERATION_FAILED";
      if (!commands.settle(msg.requestId ?? "", new Error(reason))) {
        if (!active) recover("terminal", reason);
        else report(reason);
      }
      break;
    }
    case "audioError": report(msg.code || "AUDIO_ERROR"); break;
    case "webrtcAnswer": case "webrtcError": audio.handle(msg); break;
    default:
      if (!active) break;
      if (msg.type.startsWith("screenShare")) share.handle(msg);
      else room.handle(msg);
  }
}

async function recentServers() {
  const recent = await listRecentServers();
  el("recent").replaceChildren(...recent.map(s => new Option(s.address, s.address)));
}
async function rememberServer(address: string, name: string) {
  const id = quickServerId(address);
  const previous = (await listRecentServers()).find(s => s.id === id);
  await recordRecentServer({ ...previous, id, address, nickname: name, lastConnectedAt: Date.now() });
  await recentServers();
}
function target(value: string, fallback?: string) {
  const fields = splitTeamSpeakTarget(value, fallback);
  host.value = fields.address;
  port.value = fields.port;
  password.value = "";
}
host.oninput = () => { password.value = ""; };
port.oninput = () => { password.value = ""; };
host.onchange = () => {
  if (inlineTeamSpeakTarget(host.value)) target(host.value);
};
button("switch").onclick = () => promptValue(t("mobileSwitchServer"), false, address => {
  leave();
  target(address);
  channel.value = "";
  void join();
});
el("join").onsubmit = event => { event.preventDefault(); void join(); };
button("cancel").onclick = leave;
button("leave").onclick = () => {
  leave();
  channel.value = "";
  if (invite) location.replace("/lite/plain/");
};
// A tab can accumulate a frozen Lite document for each round trip through
// the full client. Notify only cached copies when a newer Lite page appears.
// This is a best-effort hint to the browser, never a cross-tab disconnect.
function manageCachedPages() {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const key = "webspeak:lite-tab";
    const id = sessionStorage.getItem(key) || crypto.randomUUID();
    sessionStorage.setItem(key, id);
    const name = key + ":" + id;
    let cached: BroadcastChannel | undefined;
    window.addEventListener("pagehide", event => {
      if (!event.persisted) return;
      cached = new BroadcastChannel(name);
      cached.onmessage = () => cached?.close();
    });
    window.addEventListener("pageshow", () => {
      cached?.close();
      cached = undefined;
      const current = new BroadcastChannel(name);
      current.postMessage("active");
      current.close();
    });
  } catch {
    // Private contexts may disallow session storage.
  }
}
manageCachedPages();
window.addEventListener("pagehide", leave);

async function init() {
  const [config, prefs, saved] = await Promise.all([
    fetchPublicConfig(), loadLocalPreferences(), remember ? loadStoredIdentity() : null,
  ]);
  if (!config?.initialized) { report(t("notConfigured")); return; }
  if (typeof RTCPeerConnection === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    report("WebRTC · HTTPS", true);
    return;
  }
  if (typeof config.siteName === "string" && config.siteName.trim()) el("site").textContent = config.siteName;
  identity = saved?.privateMaterial ?? "";
  nickname.value = preferenceStorage.getItem("webspeak:nickname") ?? prefs.lastNickname ?? "";
  audio.preferences(prefs.microphoneMuted, prefs.outputVolume);
  open = config.accessMode === "open" && !invite;
  mobile = config.mobile === true;
  el("target").hidden = el("secret-field").hidden = !open;
  host.required = open;
  el("channel-field").hidden = Boolean(invite);
  channel.value = query.get("channel") ?? "";
  const explicit = query.get("server") || query.get("target") || query.get("tsHost");
  if (open && explicit) target(explicit, query.get("tsPort") || undefined);
  else if (typeof config.target === "string" && !(open && config.targetPrefillBlocked)) target(config.target);
  if (open) void recentServers();
  ready = true;
  layout();
}
void init().catch(() => report(t("quickConnectFailed")));
