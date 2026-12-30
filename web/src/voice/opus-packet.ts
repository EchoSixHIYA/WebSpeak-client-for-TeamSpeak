export { opusPacketDurationUs } from "../../../src/shared/opus-packet.js";

/** Local decoder timestamps start at zero and advance in multiples of 2.5 ms.
 * Chromium can round a sample position one microsecond off (260000 → 259999).
 * Only correct that rounding error, leaving unrelated timestamps unmatched. */
export function opusOutputTimestampUs(timestamp: number): number {
  const slot = Math.round(timestamp / 2_500) * 2_500;
  return Math.abs(timestamp - slot) <= 1 ? slot : timestamp;
}
