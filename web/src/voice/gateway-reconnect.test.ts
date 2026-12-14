import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GATEWAY_FOREGROUND_DEBOUNCE_MS,
  GATEWAY_IDENTITY_RETRY_DELAY_MS,
  GATEWAY_RECONNECT_MAX_ATTEMPTS,
  GATEWAY_RECONNECT_MAX_DELAY_MS,
  classifyGatewayClose,
  classifyJoinFailure,
  gatewayReconnectDelayMs,
} from "./gateway-reconnect.js";

test("transport-level closes are reconnected and terminal decisions are not", () => {
  assert.equal(classifyGatewayClose(1006, ""), "reconnect");
  assert.equal(classifyGatewayClose(1011, ""), "reconnect");
  assert.equal(classifyGatewayClose(1015, ""), "reconnect");
  assert.equal(classifyGatewayClose(1000, "websocket-close"), "reconnect");
  assert.equal(classifyGatewayClose(4005, ""), "identity-in-use");
  assert.equal(classifyGatewayClose(1008, "protocol-error"), "terminal");
  assert.equal(classifyGatewayClose(4001, ""), "terminal");
  assert.equal(classifyGatewayClose(4002, ""), "terminal");
  assert.equal(classifyGatewayClose(4003, ""), "terminal");
  assert.equal(classifyGatewayClose(4004, ""), "terminal");
  assert.equal(classifyGatewayClose(4006, ""), "terminal");
});

test("server teardown reasons stay terminal even on a clean close", () => {
  assert.equal(classifyGatewayClose(1000, "teamSpeak-kicked"), "terminal");
  assert.equal(classifyGatewayClose(1000, "teamSpeak-connect-failed"), "terminal");
  assert.equal(classifyGatewayClose(1000, "admin-terminated"), "terminal");
  assert.equal(classifyGatewayClose(1000, "session-replaced"), "terminal");
  assert.equal(classifyGatewayClose(1000, " teamSpeak-kicked "), "terminal");
});

test("ordinary closes back off exponentially and cap at the maximum", () => {
  const random = () => 0.5; // no jitter offset
  assert.equal(gatewayReconnectDelayMs(1, "reconnect", random), 1_000);
  assert.equal(gatewayReconnectDelayMs(2, "reconnect", random), 2_000);
  assert.equal(gatewayReconnectDelayMs(3, "reconnect", random), 4_000);
  assert.equal(gatewayReconnectDelayMs(4, "reconnect", random), 8_000);
  assert.equal(gatewayReconnectDelayMs(5, "reconnect", random), GATEWAY_RECONNECT_MAX_DELAY_MS);
  assert.equal(gatewayReconnectDelayMs(99, "reconnect", random), GATEWAY_RECONNECT_MAX_DELAY_MS);
  assert.equal(gatewayReconnectDelayMs(0, "reconnect", random), 1_000);
});

test("jitter stays within twenty percent and never goes negative", () => {
  assert.equal(gatewayReconnectDelayMs(1, "reconnect", () => 0), 800);
  assert.equal(gatewayReconnectDelayMs(1, "reconnect", () => 1), 1_200);
  assert.equal(gatewayReconnectDelayMs(1, "reconnect", () => 0.999), 1_200);
  assert.equal(gatewayReconnectDelayMs(2, "reconnect", () => 0), 1_600);
});

test("the jittered delay never exceeds the capped maximum", () => {
  // Before the clamp, attempt >= 5 with random = 1 produced 18 000 ms.
  assert.equal(gatewayReconnectDelayMs(5, "reconnect", () => 1), GATEWAY_RECONNECT_MAX_DELAY_MS);
  assert.equal(gatewayReconnectDelayMs(10, "reconnect", () => 1), GATEWAY_RECONNECT_MAX_DELAY_MS);
  assert.equal(gatewayReconnectDelayMs(99, "reconnect", () => 0.999), GATEWAY_RECONNECT_MAX_DELAY_MS);
  assert.equal(gatewayReconnectDelayMs(5, "reconnect", () => 0), 12_000);
  assert.equal(gatewayReconnectDelayMs(4, "reconnect", () => 1), 9_600);
});

test("join failures are retried only for transport-level codes", () => {
  for (const code of ["REQUEST_FAILED", "REQUEST_TIMEOUT", "VOICE_GATEWAY_UNAVAILABLE", "CONNECTION_FAILED"]) {
    assert.equal(classifyJoinFailure(code), "retry", code);
  }
  assert.equal(classifyJoinFailure(" request_failed "), "retry");
  for (const code of [
    "ORIGIN_REJECTED", "NOT_INITIALIZED", "RATE_LIMITED", "INVITE_INVALID",
    "TARGET_NOT_ALLOWED", "HOST_NOT_FOUND", "INVALID_NICKNAME", "ACCELERATION_UNAVAILABLE",
    "IDENTITY_IN_USE",
  ]) {
    assert.equal(classifyJoinFailure(code), "terminal", code);
  }
  // An unknown or empty code must not burn the ten-attempt budget.
  assert.equal(classifyJoinFailure(""), "terminal");
  assert.equal(classifyJoinFailure("SOMETHING_NEW"), "terminal");
});

test("the foreground debounce window is short but not zero", () => {
  assert.equal(GATEWAY_FOREGROUND_DEBOUNCE_MS, 3_000);
});

test("identity conflicts use one short fixed retry delay", () => {
  assert.equal(gatewayReconnectDelayMs(1, "identity-in-use"), GATEWAY_IDENTITY_RETRY_DELAY_MS);
  assert.equal(gatewayReconnectDelayMs(9, "identity-in-use"), GATEWAY_IDENTITY_RETRY_DELAY_MS);
});

test("the retry budget is bounded", () => {
  assert.equal(GATEWAY_RECONNECT_MAX_ATTEMPTS, 10);
  assert.ok(GATEWAY_RECONNECT_MAX_DELAY_MS >= 1_000);
});
