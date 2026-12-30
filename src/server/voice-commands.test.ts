import assert from "node:assert/strict";
import test from "node:test";
import { parseClientCommand, type ClientCommand } from "../shared/client-commands.js";
import { parseServerMessage, type ServerMessage } from "../shared/server-messages.js";
import { createAudioFlowStats } from "./audio-stats.js";
import { handleCommand, type VoiceCommandContext } from "./voice-commands.js";

function fixture() {
  const calls: Array<[string, ...unknown[]]> = [];
  const messages: ServerMessage[] = [];
  const members = new Map<number, { uid?: string }>([[1, {}], [2, {}]]);
  const context: VoiceCommandContext = {
    tsClient: {
      execCommandWithResponse: async request => { calls.push(["exec", request]); return []; },
      switchChannel: async (...args) => { calls.push(["switch", ...args]); },
      getClientId: () => 1, getChannelId: () => 5n,
      moveClient: async (...args) => { calls.push(["move", ...args]); },
      sendTextMessage: async (...args) => { calls.push(["text", ...args]); },
      poke: async (...args) => { calls.push(["poke", ...args]); },
      setAway: async (...args) => { calls.push(["away", ...args]); },
      setInputMuted: async (...args) => { calls.push(["mute", ...args]); },
      setAccompanimentActive: async (...args) => { calls.push(["accompaniment", ...args]); },
    },
    channelTree: [{ id: "18446744073709551615", parentID: "0", name: "Large ID" }],
    members,
    whisperTargetIds: new Set(), whisperActive: false,
    lastAudioStatsProbeAt: 0, lastLatencyProbeAt: 0,
    audio: createAudioFlowStats(), webrtc: null,
  };
  async function run(command: ClientCommand, now = 10_000) {
    // The same parsers used at both ends must accept the command and reply.
    const parsed = parseClientCommand(JSON.stringify(command));
    assert.ok(!("error" in parsed));
    await handleCommand(context, parsed, message => {
      assert.ok(parseServerMessage(JSON.parse(JSON.stringify(message))), `invalid response: ${message.type}`);
      messages.push(message);
    }, () => now);
  }
  return { context, members, calls, messages, run };
}

test("moving a visible member preserves bigint channel IDs and request correlation", async () => {
  const f = fixture();
  await f.run({ type: "moveClient", payload: { clientId: 2, channelId: "18446744073709551615", password: "ignored-for-admin-move" }, requestId: "move-1" });
  assert.deepEqual(f.calls, [["move", 2, 18446744073709551615n]]);
  assert.deepEqual(f.messages, [{ type: "commandCompleted", requestId: "move-1" }]);
});

test("private text rejects an ID now owned by a different UID and confirms the intended recipient", async () => {
  const f = fixture();
  f.members.set(2, { uid: "new-user" });
  await f.run({ type: "sendPrivateMessage", requestId: "old", payload: { clientId: 2, clientUid: "old-user", message: "Private" } });
  assert.deepEqual(f.calls, []);
  assert.equal(f.messages[0]?.type, "error");
  assert.equal(f.messages[0]?.requestId, "old");
  await f.run({ type: "sendPrivateMessage", requestId: "new", payload: { clientId: 2, clientUid: "new-user", message: "Private" } });
  assert.deepEqual(f.calls, [["text", "private", "Private", 2n]]);
  assert.deepEqual(f.messages.at(-1), { type: "commandCompleted", requestId: "new" });
});

test("channel text cannot silently go to a different channel after a failed or racing move", async () => {
  const f = fixture();
  await f.run({ type: "sendTextMessage", requestId: "wrong", payload: { channelId: "6", message: "Message" } });
  assert.deepEqual(f.calls, []);
  assert.equal(f.messages[0]?.type, "error");
  await f.run({ type: "sendTextMessage", requestId: "right", payload: { channelId: "5", message: "Message" } });
  assert.deepEqual(f.calls, [["text", "channel", "Message", 5n]]);
  await f.run({ type: "sendTextMessage", payload: { message: "Legacy" } });
  assert.deepEqual(f.calls.at(-1), ["text", "channel", "Legacy", 5n]);
});

test("invalid move targets are rejected before invoking the SDK", async () => {
  const f = fixture();
  for (const [clientId, channelId, code] of [[1, "18446744073709551615", "CANNOT_MOVE_SELF"], [3, "18446744073709551615", "CLIENT_NOT_FOUND"], [2, "9", "CHANNEL_NOT_FOUND"]] as const) {
    await f.run({ type: "moveClient", payload: { clientId, channelId }, requestId: code });
    const reply = f.messages.at(-1);
    assert.ok(reply?.type === "error");
    assert.equal(reply.error?.code, code);
    assert.equal(reply.requestId, code);
  }
  assert.deepEqual(f.calls, []);
});

test("a timed-out move publishes actual membership before reporting the timeout, without caching a password", async () => {
  const f = fixture();
  f.context.tsClient.switchChannel = async () => { throw new Error("clientmove timed out"); };
  f.context.events = { syncConfirmedChannel(id) { assert.equal(f.messages.length, 0); f.calls.push(["sync", id]); } };
  f.context.rememberChannelPassword = () => assert.fail("unconfirmed password");
  await f.run({ type: "switchChannel", payload: { channelId: "7", password: "guess" }, requestId: "slow" });
  assert.deepEqual(f.calls, [["sync", 5n]]);
  const result = f.messages[0];
  assert.ok(result?.type === "error" && result.requestId === "slow");
  assert.equal(result.error?.code, "CHANNEL_SWITCH_TIMEOUT");
});

test("channel switching preserves already-member success and authoritative password errors", async () => {
  const f = fixture();
  f.context.tsClient.switchChannel = async () => { throw new Error("already member"); };
  await f.run({ type: "switchChannel", payload: { channelId: "2" }, requestId: "same" });
  assert.deepEqual(f.messages, [{ type: "channelSwitched", requestId: "same", channelId: "2" }]);
  f.context.tsClient.switchChannel = async () => { throw Object.assign(new Error("generic failure"), { id: 781 }); };
  await f.run({ type: "switchChannel", payload: { channelId: "3" }, requestId: "password" });
  const failure = f.messages.at(-1);
  assert.ok(failure?.type === "error");
  assert.equal(failure.error?.code, "CHANNEL_PASSWORD_REQUIRED");
  assert.equal(failure.requestId, "password");
});

test("whisper transitions reject unavailable targets and deactivate when targets are cleared", async () => {
  const f = fixture();
  await f.run({ type: "setWhisperActive", payload: { active: true } });
  assert.equal(f.context.whisperActive, false);
  await f.run({ type: "setWhisperTargets", payload: { targetIds: [1] } });
  assert.equal(f.context.whisperTargetIds.size, 0);
  await f.run({ type: "setWhisperTargets", payload: { targetIds: [2] } });
  await f.run({ type: "setWhisperActive", payload: { active: true } });
  assert.equal(f.context.whisperActive, true);
  await f.run({ type: "setWhisperTargets", payload: { targetIds: [] } });
  assert.equal(f.context.whisperActive, false);
  assert.deepEqual(f.messages.at(-1), { type: "whisperTargets", targetIds: [], active: false });
});

test("mute state reaches the mixer only after TeamSpeak accepts the change", async () => {
  const f = fixture();
  f.context.webrtc = {
    getStats: createAudioFlowStats,
    setMicrophoneMuted: value => { f.calls.push(["mixer-mute", value]); },
    setAccompanimentActive() {}, setMemberVolume() {},
  };
  await f.run({ type: "setMicrophoneMuted", payload: { muted: true }, requestId: "mute" });
  assert.deepEqual(f.calls, [["mute", true], ["mixer-mute", true]]);
  f.context.tsClient.setInputMuted = async () => { throw Object.assign(new Error("denied"), { id: 2568 }); };
  await f.run({ type: "setMicrophoneMuted", payload: { muted: false }, requestId: "unmute" });
  assert.equal(f.calls.length, 2);
  const reply = f.messages.at(-1);
  assert.ok(reply?.type === "error");
  assert.equal(reply.error?.code, "PERMISSION_DENIED");
});

test("chat routing uses the current channel, server scope, and private target independently", async () => {
  const f = fixture();
  await f.run({ type: "sendTextMessage", payload: { message: " channel " } });
  await f.run({ type: "sendServerMessage", payload: { message: " server " } });
  await f.run({ type: "sendPrivateMessage", payload: { clientId: 2, message: " private " } });
  await f.run({ type: "sendTextMessage", payload: { message: "   " }, requestId: "empty" });
  assert.deepEqual(f.calls, [["text", "channel", "channel", 5n], ["text", "server", "server"], ["text", "private", "private", 2n]]);
  assert.deepEqual(f.messages.at(-1), { type: "commandCompleted", requestId: "empty" });
});

test("accompaniment changes reach the mixer only after TeamSpeak accepts them", async () => {
  const f = fixture();
  let active = false;
  f.context.webrtc = {
    getStats: createAudioFlowStats, setMicrophoneMuted() {}, setMemberVolume() {},
    setAccompanimentActive: value => { active = value; },
  };
  f.context.tsClient.setAccompanimentActive = async () => { throw Object.assign(new Error("denied"), { id: 2568 }); };
  await f.run({ type: "setAccompanimentActive", payload: { active: true }, requestId: "music-denied" });
  assert.equal(active, false);
  assert.equal(f.messages.at(-1)?.type, "error");
  f.context.tsClient.setAccompanimentActive = async () => {};
  await f.run({ type: "setAccompanimentActive", payload: { active: true }, requestId: "music-ok" });
  assert.equal(active, true);
  assert.deepEqual(f.messages.at(-1), { type: "commandCompleted", requestId: "music-ok" });
});

test("audio probing is bounded per session and accepts the next request at the interval boundary", async () => {
  const f = fixture();
  f.context.audio.ingressFrames = 8;
  const request = (sequence: string): ClientCommand => ({ type: "audioStatsProbe", payload: { sequence } });
  await f.run(request("first"), 1000);
  await f.run(request("early"), 1749);
  await f.run(request("next"), 1750);
  assert.equal(f.messages.length, 2);
  assert.ok(f.messages[1]?.type === "audioStats");
  assert.equal(f.messages[1].sequence, "next");
  assert.equal(f.messages[1].stats.ingressFrames, 8);
});
