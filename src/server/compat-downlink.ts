import { randomBytes } from "node:crypto";
import { VOICE_MAX_OPUS_FRAME_BYTES } from "../shared/voice-audio.js";

/** Ticket lifetime mirrors the voice-downlink design in PowerfulTS. */
export const COMPAT_DOWNLINK_TICKET_TTL_MS = 30_000;
/** Raw per-packet voice sockets get a generous kernel/TLS queue before dropping. */
export const COMPAT_DOWNLINK_MAX_BUFFERED_BYTES = 256 * 1024;
export const COMPAT_DOWNLINK_MAX_TICKETS_PER_ENTRY = 3;
export const COMPAT_DOWNLINK_TICKET_ISSUE_WINDOW_MS = 10_000;
export const COMPAT_DOWNLINK_MAX_ISSUES_PER_WINDOW = 6;
const MAX_TICKETS = 512;

export class CompatDownlinkTicketRateLimitError extends Error {
  constructor() {
    super("Too many compatibility downlink tickets requested");
    this.name = "CompatDownlinkTicketRateLimitError";
  }
}

export interface CompatDownlinkTicket {
  ticket: string;
  entryId: string;
  expiresAt: number;
}

/**
 * One-time tickets for the dedicated compatibility-mode audio WebSocket.
 * Keeping them separate from join tickets means a leaked audio URL cannot be
 * reused and cannot outlive the browser session that requested it.
 */
export class CompatDownlinkTicketStore {
  private readonly tickets = new Map<string, CompatDownlinkTicket>();
  private readonly issueHistory = new Map<string, number[]>();

  issue(entryId: string, now = Date.now(), ttlMs = COMPAT_DOWNLINK_TICKET_TTL_MS): CompatDownlinkTicket {
    this.prune(now);
    const history = (this.issueHistory.get(entryId) ?? []).filter(at => now - at < COMPAT_DOWNLINK_TICKET_ISSUE_WINDOW_MS);
    if (history.length >= COMPAT_DOWNLINK_MAX_ISSUES_PER_WINDOW) {
      this.issueHistory.set(entryId, history);
      throw new CompatDownlinkTicketRateLimitError();
    }
    history.push(now);
    this.issueHistory.set(entryId, history);

    const entryTickets = [...this.tickets.values()].filter(stored => stored.entryId === entryId);
    while (entryTickets.length >= COMPAT_DOWNLINK_MAX_TICKETS_PER_ENTRY) {
      const oldest = entryTickets.shift();
      if (oldest) this.tickets.delete(oldest.ticket);
    }
    if (this.tickets.size >= MAX_TICKETS) {
      const sameEntry = [...this.tickets.values()].find(stored => stored.entryId === entryId);
      const oldest = sameEntry ?? this.tickets.values().next().value;
      if (oldest) this.tickets.delete(oldest.ticket);
    }
    const ticket = randomBytes(24).toString("base64url");
    const issued = { ticket, entryId, expiresAt: now + ttlMs };
    this.tickets.set(ticket, issued);
    return issued;
  }

  consume(ticket: string, now = Date.now()): CompatDownlinkTicket | null {
    if (!ticket) return null;
    const stored = this.tickets.get(ticket);
    if (!stored) return null;
    this.tickets.delete(ticket);
    if (stored.expiresAt <= now) return null;
    return stored;
  }

  revokeAll(): void {
    this.tickets.clear();
    this.issueHistory.clear();
  }

  revokeEntry(entryId: string): void {
    for (const [ticket, stored] of this.tickets) {
      if (stored.entryId === entryId) this.tickets.delete(ticket);
    }
    this.issueHistory.delete(entryId);
  }

  private prune(now: number): void {
    for (const [ticket, stored] of this.tickets) {
      if (stored.expiresAt <= now) this.tickets.delete(ticket);
    }
    for (const [entryId, history] of this.issueHistory) {
      const recent = history.filter(at => now - at < COMPAT_DOWNLINK_TICKET_ISSUE_WINDOW_MS);
      if (recent.length) this.issueHistory.set(entryId, recent);
      else this.issueHistory.delete(entryId);
    }
  }
}

/**
 * Same per-packet framing as the v2 compatibility downlink:
 * `[codec:u8][clientId:u16be][opus payload]`. No batch envelope or tag byte, so
 * old and new frames never need timestamp-based reordering in the browser.
 */
export function encodeCompatDownlinkPacket(codec: number, clientId: number, payload: Buffer): Buffer {
  if (payload.length < 1 || payload.length > VOICE_MAX_OPUS_FRAME_BYTES) {
    throw new RangeError("Invalid Opus payload length");
  }
  const packet = Buffer.allocUnsafe(3 + payload.length);
  packet[0] = codec;
  packet.writeUInt16BE(clientId, 1);
  payload.copy(packet, 3);
  return packet;
}
