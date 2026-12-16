import assert from "node:assert/strict";
import test from "node:test";
import { createMicrophoneAgcWorklet } from "./microphone-agc.js";

class FakeWorkletNode {
  port = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    messages: [] as unknown[],
    postMessage(message: unknown) { this.messages.push(message); },
    close() {},
  };
  connected = false;
  constructor(_context: unknown, public name: string) {}
  connect() { this.connected = true; return this; }
  disconnect() { this.connected = false; }
}

(globalThis as unknown as { AudioWorkletNode: typeof FakeWorkletNode }).AudioWorkletNode = FakeWorkletNode;

const context = {} as AudioContext;

test("creates the AGC worklet after its module loads", async () => {
  let loads = 0;
  const node = await createMicrophoneAgcWorklet(context, async () => { loads++; }, true);
  assert.equal(loads, 1);
  assert.ok(node, "the worklet node is created");
  assert.equal(node?.name, "webspeak-mic-agc");
  assert.deepEqual(node?.port.messages, [{ type: "enabled", value: true }]);
});

test("a failed AGC module load falls back without a node", async () => {
  const node = await createMicrophoneAgcWorklet(context, async () => { throw new Error("unavailable"); }, true);
  assert.equal(node, null);
});

test("the initial switch state is forwarded before activation", async () => {
  const node = await createMicrophoneAgcWorklet(context, async () => {}, false);
  assert.deepEqual(node?.port.messages, [{ type: "enabled", value: false }]);
});
