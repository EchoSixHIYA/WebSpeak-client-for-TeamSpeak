import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeVoiceBatch,
  decodeVoiceV5Frame,
  encodeVoiceBatch,
  encodeVoiceV5Frame,
  VOICE_BATCH_HEADER_BYTES,
  VOICE_BATCH_TAG,
  VOICE_MAX_OPUS_FRAME_BYTES,
  VOICE_V5_FRAME_TAG,
  VOICE_V5_HEADER_BYTES,
} from "./voice-audio.js";

test("voice batch round-trips the audio clock and per-speaker entries", () => {
  const encoded = encodeVoiceBatch(123_456, [
    { codec: 4, clientId: 2, seq: 7, data: Uint8Array.from([1, 2, 3]) },
    { codec: 5, clientId: 65_535, seq: 255, data: Uint8Array.from([9]) },
  ]);
  assert.ok(encoded);
  assert.equal(encoded[0], VOICE_BATCH_TAG);
  assert.equal(encoded[1], 2);
  assert.equal(encoded.length, VOICE_BATCH_HEADER_BYTES + (6 + 3) + (6 + 1));
  const decoded = decodeVoiceBatch(encoded);
  assert.ok(decoded);
  assert.equal(decoded.audioStartMs, 123_456);
  assert.deepEqual(decoded.entries.map(({ codec, clientId, seq, data }) => ({ codec, clientId, seq, data: [...data] })), [
    { codec: 4, clientId: 2, seq: 7, data: [1, 2, 3] },
    { codec: 5, clientId: 65_535, seq: 255, data: [9] },
  ]);
});

test("voice batch rejects framing the decoder could not reproduce", () => {
  const good = encodeVoiceBatch(1, [{ codec: 4, clientId: 2, seq: 1, data: Uint8Array.from([1, 2, 3]) }])!;
  assert.equal(decodeVoiceBatch(Uint8Array.from([...good, 0])), null, "trailing byte");
  assert.equal(decodeVoiceBatch(Uint8Array.from([0xf2, ...good.subarray(1)])), null, "wrong tag");
  assert.equal(decodeVoiceBatch(Uint8Array.from([good[0]!, 0, ...good.subarray(2)])), null, "zero entries");
  const truncated = good.slice(0, -1);
  assert.equal(decodeVoiceBatch(truncated), null, "truncated payload");
  assert.equal(encodeVoiceBatch(1, []), null);
  assert.equal(encodeVoiceBatch(1, [{ codec: 4, clientId: 0, seq: 1, data: Uint8Array.from([1]) }]), null);
  assert.equal(encodeVoiceBatch(1, [{ codec: 4, clientId: 1, seq: 1, data: new Uint8Array(VOICE_MAX_OPUS_FRAME_BYTES + 1) }]), null);
});

test("voice v5 frames keep the 9-byte header and round-trip seq, audioMs and payload", () => {
  const frame = encodeVoiceV5Frame(4, 0x0201, 7, 0x01020304, Uint8Array.from([0xaa, 0xbb]));
  assert.equal(VOICE_V5_HEADER_BYTES, 9);
  assert.equal(VOICE_V5_FRAME_TAG, 0xf4);
  assert.equal(frame.length, 9 + 2);
  assert.deepEqual([...frame], [0xf4, 4, 0x02, 0x01, 7, 1, 2, 3, 4, 0xaa, 0xbb]);
  const decoded = decodeVoiceV5Frame(frame);
  assert.ok(decoded);
  assert.equal(decoded.codec, 4);
  assert.equal(decoded.clientId, 0x0201);
  assert.equal(decoded.seq, 7);
  assert.equal(decoded.audioMs, 0x01020304);
  assert.deepEqual([...decoded.payload], [0xaa, 0xbb]);

  // Boundary values: first and last sequence numbers, maximum audio clock,
  // biggest client id and the largest legal Opus payload.
  const max = encodeVoiceV5Frame(5, 65_535, 255, 4_000_000_000, new Uint8Array(VOICE_MAX_OPUS_FRAME_BYTES).fill(7));
  assert.equal(max.length, 9 + VOICE_MAX_OPUS_FRAME_BYTES);
  const decodedMax = decodeVoiceV5Frame(max);
  assert.ok(decodedMax);
  assert.equal(decodedMax.codec, 5);
  assert.equal(decodedMax.clientId, 65_535);
  assert.equal(decodedMax.seq, 255);
  assert.equal(decodedMax.audioMs, 4_000_000_000);
  assert.equal(decodedMax.payload.length, VOICE_MAX_OPUS_FRAME_BYTES);
  assert.equal(decodedMax.payload[0], 7);

  // A subarray view must decode the same as the backing buffer's slice.
  const backing = Buffer.from(frame);
  const view = backing.subarray(1);
  const viewed = decodeVoiceV5Frame(view);
  assert.equal(viewed, null, "a shifted view starts with the wrong tag");
  const padded = Buffer.concat([Buffer.from([0]), frame]);
  const sliced = decodeVoiceV5Frame(padded.subarray(1));
  assert.equal(sliced?.seq, 7);
  assert.equal(sliced?.audioMs, 0x01020304);
});

test("voice v5 encoding and decoding reject framing the encoder could never produce", () => {
  const payload = Uint8Array.from([1, 2, 3]);
  for (const codec of [0, 3, 6, 255, 4.5]) {
    assert.throws(() => encodeVoiceV5Frame(codec, 1, 0, 0, payload), RangeError, `codec ${codec}`);
  }
  for (const clientId of [0, -1, 65_536, 1.5, Number.NaN]) {
    assert.throws(() => encodeVoiceV5Frame(4, clientId, 0, 0, payload), RangeError, `clientId ${clientId}`);
  }
  for (const seq of [-1, 256, 1.5, Number.NaN]) {
    assert.throws(() => encodeVoiceV5Frame(4, 1, seq, 0, payload), RangeError, `seq ${seq}`);
  }
  for (const audioMs of [-1, 0x1_0000_0000, 1.5, Number.NaN]) {
    assert.throws(() => encodeVoiceV5Frame(4, 1, 0, audioMs, payload), RangeError, `audioMs ${audioMs}`);
  }
  assert.throws(() => encodeVoiceV5Frame(4, 1, 0, 0, new Uint8Array(0)), RangeError);
  assert.throws(() => encodeVoiceV5Frame(4, 1, 0, 0, new Uint8Array(VOICE_MAX_OPUS_FRAME_BYTES + 1)), RangeError);

  const good = encodeVoiceV5Frame(4, 1, 0, 0, payload);
  assert.equal(decodeVoiceV5Frame(Uint8Array.from([0xf3, ...good.subarray(1)])), null, "wrong tag");
  assert.equal(decodeVoiceV5Frame(good.subarray(0, 9)), null, "header without payload");
  assert.equal(decodeVoiceV5Frame(good.subarray(0, 8)), null, "truncated header");
  const zeroClient = Uint8Array.from(good);
  zeroClient[2] = 0; zeroClient[3] = 0;
  assert.equal(decodeVoiceV5Frame(zeroClient), null, "client id zero");
  for (const codec of [0, 3, 6, 255]) {
    const badCodec = Uint8Array.from(good);
    badCodec[1] = codec;
    assert.equal(decodeVoiceV5Frame(badCodec), null, `codec ${codec}`);
  }
  assert.equal(decodeVoiceV5Frame(new Uint8Array(9 + VOICE_MAX_OPUS_FRAME_BYTES + 1).fill(0).map((_, index) => index === 0 ? 0xf4 : index === 1 ? 4 : index)), null, "oversized payload");
  assert.equal(decodeVoiceV5Frame(null as unknown as Uint8Array), null, "non-byte input");
});
