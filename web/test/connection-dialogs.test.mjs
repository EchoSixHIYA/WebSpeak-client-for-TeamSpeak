import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { effectScope, nextTick, reactive, ref } from "vue";

let vite, useWebClientConnection;
before(async () => {
  vite = await createServer({ configFile: false, root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
  ({ useWebClientConnection } = await vite.ssrLoadModule("/src/composables/useWebClientConnection.ts"));
});
after(async () => { await vite?.close(); });
test("mode switches preserve explicit join links without forwarding credentials or reusing invitations", async () => {
  const { clientModePath } = await vite.ssrLoadModule("/src/services/client-mode.ts");
  const query = new URLSearchParams({
    tsHost: "example.org", tsPort: "9987", channel: "Team A & B",
    invite: "single-use", serverPassword: "private", identity: "private", redirect: "https://other.example",
  });
  const home = "/?tsHost=example.org&tsPort=9987&channel=Team+A+%26+B";
  assert.equal(clientModePath("/lite/plain/", query, true), "/lite/plain" + home + "&invite=single-use");
  assert.equal(clientModePath("/", query, false), home);
  assert.equal(clientModePath("/lite/", new URLSearchParams("invite=used"), false), "/lite/");
  assert.equal(clientModePath("/", new URLSearchParams(), true), "/");
});

function mount(t, { connected: initiallyConnected = false, channelDialog = false } = {}) {
  const scope = effectScope(), errors = ref(""), connected = ref(initiallyConnected), connecting = ref(false), calls = [], requests = [], connectCalls = [], disconnectCalls = [], toasts = [];
  const dialog = reactive({ open: channelDialog, channelId: channelDialog ? "2" : "", password: channelDialog ? "draft" : "", error: "", submitting: false });
  const serverPasswordDialog = reactive({ open: false, password: "", errorCode: "" });
  const inviteToken = ref(""), chatTab = ref("channel");
  const serverHost = ref("fixture.invalid"), serverPort = ref("9987");
  const selectedChannelId = ref("1"), channelName = ref("Lobby"), channels = ref([{ id: "1", name: "Lobby", members: [{ id: 1 }] }]);
  const connection = scope.run(() => useWebClientConnection({
    initialized: ref(true), accessMode: ref("fixed"), isConnecting: connecting, isConnected: connected, errorCode: errors,
    nickname: ref("Preview"), channelName, serverHost, serverPort,
    serverPassword: ref(""), rememberIdentity: ref(false), identityMaterial: ref(""), accelerationRelayId: ref(""),
    inviteToken, selectedChannelId, channels, clientId: ref(1),
    channelPasswordDialog: dialog, serverPasswordDialog,
    chatTab, switchChannel: (...args) => {
      calls.push(args);
      return new Promise((resolve, reject) => requests.push({ resolve, reject }));
    },
    connect: (...args) => connectCalls.push(args), disconnect() { disconnectCalls.push(true); connecting.value = false; }, saveNickname() {}, showToast: message => toasts.push(message),
    clearError: () => { errors.value = ""; }, localizedMessage: message => message, t: key => key,
  }));
  t.after(() => scope.stop());
  return { chatTab, dialog, serverPasswordDialog, connection, errors, calls, requests, connectCalls, disconnectCalls, toasts, connecting, connected, serverHost, serverPort, inviteToken, selectedChannelId, channelName, channels };
}

test("pasting a nickname clears the prefilled port and preserves a custom override", t => {
  const { connection, serverHost, serverPort } = mount(t);
  serverHost.value = "https://named.myteamspeak.com/lookup?name=team%20eco";
  assert.equal(serverPort.value, "");
  assert.equal(connection.currentServerTarget(), "team eco");
  serverPort.value = "10000";
  serverHost.value = "another guild";
  assert.equal(connection.currentServerTarget(), "another guild:10000");
});

test("a domain keeps automatic discovery through join and a pasted port overrides the form", async t => {
  const { connection, serverHost, serverPort, connectCalls } = mount(t);
  serverHost.value = "voice.example";
  assert.equal(serverPort.value, "");
  connection.doConnect();
  await nextTurn();
  assert.equal(connectCalls[0][0], "voice.example");
  serverPort.value = "9987";
  serverHost.value = "voice.example:18000";
  assert.equal(serverPort.value, "18000");
  assert.equal(connection.currentServerTarget(), "voice.example:18000");
});

test("a waiting channel password request cannot be submitted twice", t => {
  const { connection, calls, dialog } = mount(t, { connected: true, channelDialog: true });
  connection.submitChannelPassword(); connection.submitChannelPassword();
  assert.equal(dialog.submitting, true);
  assert.equal(connection.switchingChannelId.value, "2");
  assert.deepEqual(calls, [["2", "draft"]]);
});

test("a slow channel switch shows a waiting notice once and keeps one move pending", async t => {
  const { connection, calls, requests, toasts } = mount(t, { connected: true });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const room = { id: "2", name: "Gaming", members: [], passwordProtected: false };
  connection.selectChannel(room);
  t.mock.timers.tick(3000);
  connection.selectChannel(room);
  t.mock.timers.tick(6942);
  assert.deepEqual(toasts, ["channelSwitchWaiting"]);
  assert.equal(calls.length, 1);
  requests[0].resolve();
  await nextTurn();
  assert.equal(connection.switchingChannelId.value, "");
});

test("a lost switch reply reconciles the confirmed directory, including a late self move", async t => {
  const { connection, channels, selectedChannelId, channelName, requests, toasts, dialog } = mount(t, { connected: true, channelDialog: true });
  const timeout = () => Object.assign(new Error("timeout"), { code: "CHANNEL_SWITCH_TIMEOUT" });
  connection.submitChannelPassword();
  channels.value = [{ id: "2", name: "Confirmed", members: [{ id: 1 }] }];
  requests[0].reject(timeout());
  await nextTurn();
  assert.equal(selectedChannelId.value, "2");
  assert.equal(channelName.value, "Confirmed");
  assert.equal(dialog.open, false);
  assert.deepEqual(toasts, []);
  connection.selectChannel({ id: "3", name: "Next", members: [], passwordProtected: false });
  requests[1].reject(timeout());
  await nextTurn();
  assert.equal(selectedChannelId.value, "2");
  assert.deepEqual(toasts, ["channelSwitchTimeout"]);
  channels.value = [{ id: "3", name: "Next", members: [{ id: 1 }] }];
  await nextTurn();
  assert.equal(selectedChannelId.value, "3");
  assert.equal(channelName.value, "Next");
});

test("an ordinary channel error preserves the password and allows retry", async t => {
  const { connection, dialog, errors, requests, calls } = mount(t, { connected: true, channelDialog: true });
  connection.submitChannelPassword();
  errors.value = "COMMAND_TIMEOUT";
  requests[0].reject(Object.assign(new Error("Channel operation timed out"), { code: "COMMAND_TIMEOUT" }));
  await nextTurn();
  assert.equal(dialog.open, true);
  assert.equal(dialog.submitting, false);
  assert.equal(dialog.password, "draft");
  assert.equal(dialog.error, "Channel operation timed out");
  assert.equal(errors.value, "");
  connection.submitChannelPassword();
  assert.equal(calls.length, 2);
  assert.equal(dialog.error, "");
});

test("a successful channel switch closes and clears the password dialog", async t => {
  const { connection, dialog, requests, selectedChannelId } = mount(t, { connected: true, channelDialog: true });
  connection.submitChannelPassword(); requests[0].resolve();
  await nextTurn();
  assert.deepEqual({ ...dialog }, { open: false, channelId: "", password: "", error: "", submitting: false });
  assert.equal(selectedChannelId.value, "2");
});

test("a server-password retry proceeds when browser storage is unavailable", async t => {
  const { connection, connectCalls, connected, serverPasswordDialog } = mount(t);
  serverPasswordDialog.open = true;
  serverPasswordDialog.password = "server-secret";
  connection.submitServerPassword();
  await Promise.resolve();
  assert.equal(connectCalls.length, 1);
  assert.equal(connectCalls[0][0], "fixture.invalid:9987");
  assert.equal(connectCalls[0][3], "server-secret");
  connected.value = true;
  await nextTick();
  // IndexedDB is unavailable in this test runtime, so persistence is a no-op.
});

test("a pending server connection can be cancelled without showing the leave-room toast", t => {
  const { connection, connecting, disconnectCalls, toasts, dialog } = mount(t);
  connecting.value = true;
  dialog.open = false;

  connection.doDisconnect(false);

  assert.deepEqual(disconnectCalls, [true]);
  assert.equal(connecting.value, false);
  assert.deepEqual(toasts, []);
});

test("channel selection falls back to the normal switch when no local password exists", async t => {
  const { connection, calls } = mount(t, { connected: true });
  connection.selectChannel({ id: "42", name: "Locked room", members: [] });
  await nextTurn();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "42");
  assert.equal(calls[0][1], "");
});

test("a known public channel sends its switch without a password lookup", t => {
  const { connection, calls } = mount(t, { connected: true });
  connection.selectChannel({ id: "42", name: "Open room", members: [], passwordProtected: false });
  assert.deepEqual(calls, [["42", ""]]);
});

test("a failed channel change keeps the active chat and a pending switch respects subsequent navigation", async t => {
  const { connection, requests, chatTab, selectedChannelId } = mount(t, { connected: true });
  const room = { id: "2", name: "Gaming", members: [], passwordProtected: false };
  chatTab.value = "private";
  connection.selectChannel(room);
  requests[0].reject(Object.assign(new Error("This channel is full"), { code: "CHANNEL_FULL" }));
  await nextTurn();
  assert.equal(chatTab.value, "private");
  connection.selectChannel(room);
  assert.equal(chatTab.value, "private");
  chatTab.value = "events";
  requests[1].resolve();
  await nextTurn();
  assert.equal(selectedChannelId.value, "2");
  assert.equal(chatTab.value, "events");
  connection.selectChannel({ ...room, id: "3" });
  requests[2].resolve();
  await nextTurn();
  assert.equal(chatTab.value, "channel");
});

test("a tap holds one switch until the gateway confirms it, and a denied switch is visibly retryable", async t => {
  const { connection, calls, requests, selectedChannelId, channelName, toasts } = mount(t, { connected: true });
  const room = { id: "2", name: "Gaming", members: [], passwordProtected: false };
  const other = { id: "3", name: "Music", members: [], passwordProtected: false };
  connection.selectChannel(room);
  connection.selectChannel(room);
  connection.selectChannel(other);
  assert.deepEqual(calls, [["2", ""]]);
  assert.equal(connection.switchingChannelId.value, "2");
  assert.equal(selectedChannelId.value, "1");
  assert.equal(channelName.value, "Lobby");
  requests[0].reject(Object.assign(new Error("This channel is full"), { code: "CHANNEL_FULL" }));
  await nextTurn();
  assert.deepEqual(toasts, ["This channel is full"]);
  assert.equal(connection.switchingChannelId.value, "");
  assert.equal(selectedChannelId.value, "1");
  connection.selectChannel(other);
  requests[1].resolve();
  await nextTurn();
  assert.equal(selectedChannelId.value, "3");
  assert.equal(channelName.value, "Music");
  assert.equal(connection.switchingChannelId.value, "");
});

test("only the matching channel request opens its password dialog; a replaced session ignores late failures", async t => {
  const { connection, requests, connected, dialog } = mount(t, { connected: true });
  connection.selectChannel({ id: "2", name: "Old room", members: [], passwordProtected: false });
  connected.value = false;
  connected.value = true;
  connection.selectChannel({ id: "3", name: "New room", members: [], passwordProtected: false });
  requests[0].reject(Object.assign(new Error("Password required"), { code: "CHANNEL_PASSWORD_REQUIRED" }));
  await nextTurn();
  assert.equal(dialog.open, false);
  assert.equal(connection.switchingChannelId.value, "3");
  requests[1].reject(Object.assign(new Error("Password required"), { code: "CHANNEL_PASSWORD_REQUIRED" }));
  await nextTurn();
  assert.equal(dialog.open, true);
  assert.equal(dialog.channelId, "3");
  assert.equal(dialog.error, "");
  assert.equal(connection.switchingChannelId.value, "");
});

test("a blocked saved-channel-password lookup falls through to an ordinary switch", async t => {
  const { connection, calls } = mount(t, { connected: true });
  const original = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  let opening;
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: { open: () => opening = {} } });
  t.after(() => {
    opening?.onerror?.();
    if (original) Object.defineProperty(globalThis, "indexedDB", original);
    else Reflect.deleteProperty(globalThis, "indexedDB");
  });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  connection.selectChannel({ id: "2", name: "Unknown lock state", members: [] });
  assert.equal(connection.switchingChannelId.value, "2");
  assert.equal(calls.length, 0);
  t.mock.timers.tick(1_200);
  await nextTurn();
  assert.deepEqual(calls, [["2", ""]]);
});


test("saved-password lookup stays pending without duplicate connects and cancellation retires it", async t => {
  const { connection, connecting, connectCalls } = mount(t);
  connection.doConnect();
  connection.doConnect();
  // IndexedDB lookup is async; an idle transport at this point is not a failure.
  assert.equal(connecting.value, false);
  assert.equal(connectCalls.length, 0);
  await nextTurn();
  assert.equal(connectCalls.length, 1);
  connection.doConnect();
  connection.doDisconnect(false);
  await nextTurn();
  assert.equal(connectCalls.length, 1);
});


test("an invitation never asks the recipient to supply its server password", async t => {
 const f=mount(t);
 f.inviteToken.value="wi_"+"a".repeat(43);
 f.errors.value="SERVER_PASSWORD_REQUIRED";
 await nextTick();
 assert.equal(f.serverPasswordDialog.open,false);
 assert.ok(f.toasts.includes("inviteCredentialFailure"));
});
