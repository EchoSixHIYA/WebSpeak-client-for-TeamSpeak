import type { ScreenGateway, ScreenGatewayFactory } from "./screen-share-sfu.js";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { normalizeTeamSpeakError } from "../errors.js";
import type { Logger } from "../logger.js";
import type { TSClient, TSRawNotification } from "./ts-client.js";
import { formatTeamSpeakTarget, teamSpeakTargetKey, type TeamSpeakTarget } from "../domain/teamspeak-target.js";
import type { ServerMessage } from "../shared/server-messages.js";
import type { ChannelInfo } from "../shared/voice-models.js";
import type { ScreenShareClientMessage, ScreenSharePeerSignal, ScreenShareStreamDescription, ScreenShareViewerDescription } from "../shared/screen-share.js";

export interface ScreenShareParticipant {
  id: string;
  screenPeerId: string;
  nickname: string;
  target: TeamSpeakTarget;
  members: ReadonlyMap<number, { avatar?: string }>;
  channelTree: ChannelInfo[];
  tsClient: Pick<TSClient, "getClientId" | "getChannelId" | "isConnected" | "sendProtocolCommand">;
}

interface ScreenStreamRecord extends Omit<ScreenShareStreamDescription, "viewerCount" | "viewers"> {
  targetKey: string;
  channelId: bigint;
  ownerEntryId: string;
  viewerEntryIds: Map<string, symbol>;
  routes: Map<string, {
    peerId: string;
    parent: string;
    routed: boolean;
    assist: boolean;
    triedDirect: boolean;
    triedHelper: boolean;
  }>;
  allowGateway?: boolean;
  gateway?: { id: string; relay: ScreenGateway };
  sourceClientId?: number;
  /** The gateway TS client that publishes a browser-owned stream to TS6. */
  teamSpeakPublisherEntryId?: string;
  /** The TS6 stream id paired with a browser-owned WebSpeak stream. */
  teamSpeakStreamId?: string;
  /** Native TS6 viewer client ids paired with a browser-owned stream. */
  nativeViewerClids: Set<number>;
}

// Stream ids are scoped to a TeamSpeak server. Keep the target in the key so
// two unrelated servers cannot overwrite each other's native stream record.
function screenStreamKey(targetKey: string, streamId: string): string {
  return `${targetKey}\u0000${streamId}`;
}

/** Coordinates channel-scoped browser/native sharing; only compatible browsers can be routed through the SFU. */
export class ScreenShareCoordinator {
  private readonly screenStreams = new Map<string, ScreenStreamRecord>();
  private readonly discoveries = new Map<string, {
    pendingEntry: ScreenShareParticipant | undefined;
    completion: Promise<void>;
  }>();

  constructor(
    private readonly entries: ReadonlyMap<string, ScreenShareParticipant>,
    private readonly sendToEntry: (entryId: string, message: ServerMessage) => boolean,
    private readonly logger: Pick<Logger, "debug" | "info" | "warn">,
    private readonly createGateway?: ScreenGatewayFactory,
    private readonly waitForDiscovery: (ms: number) => Promise<void> = ms => delay(ms, undefined, { ref: false }),
  ) {}

  handleMessage(
    entry: ScreenShareParticipant,
    message: ScreenShareClientMessage,
    sendJson: (message: ServerMessage) => void,
  ): void {
    if (message.type === "screenShareList") {
      sendJson({ type: "screenShareList", streams: this.listScreenStreamsFor(entry) });
      return;
    }

    if (message.type === "screenShareStart") {
      if ([...this.screenStreams.values()].some((stream) => stream.source === "browser" && stream.ownerEntryId === entry.id)) {
        sendJson({ type: "screenShareError", requestId: message.requestId, code: "SCREEN_SHARE_ALREADY_ACTIVE", message: "你已经在共享屏幕" });
        return;
      }
      const stream: ScreenStreamRecord = {
        streamId: `screen-${randomUUID()}`,
        source: "browser",
        ownerPeerId: entry.screenPeerId,
        ownerClientId: entry.tsClient.getClientId() || undefined,
        ownerNickname: entry.nickname,
        name: message.name?.trim() || `${entry.nickname} 的屏幕`,
        audio: message.audio === true,
        createdAt: Date.now(),
        targetKey: teamSpeakTargetKey(entry.target),
        channelId: entry.tsClient.getChannelId(),
        ownerEntryId: entry.id,
        routes: new Map(),
        ...(message.codec ? { codec: message.codec } : {}),
        allowGateway: message.allowGateway === true,
        viewerEntryIds: new Map(),
        teamSpeakPublisherEntryId: entry.id,
        nativeViewerClids: new Set(),
      };
      this.screenStreams.set(screenStreamKey(stream.targetKey, stream.streamId), stream);
      this.logger.info({
        entryId: entry.id,
        target: formatTeamSpeakTarget(entry.target),
        streamId: stream.streamId,
        ownerClientId: stream.ownerClientId ?? null,
        channelId: String(stream.channelId),
      }, "Started browser screen-share stream and requested TeamSpeak publication");
      sendJson({ type: "screenShareStarted", requestId: message.requestId, stream: this.describeScreenStream(stream), owner: true });
      this.broadcastScreenMessage(stream, {
        type: "screenShareStarted",
        stream: this.describeScreenStream(stream),
        owner: false,
      }, entry.id);
      void this.publishBrowserScreenStream(entry, stream);
      return;
    }

    const stream = this.screenStreams.get(screenStreamKey(teamSpeakTargetKey(entry.target), message.streamId));
    if (!stream) {
      if (message.type === "screenShareSignal") {
        this.logger.info({
          entryId: entry.id,
          target: formatTeamSpeakTarget(entry.target),
          streamId: message.streamId,
          targetPeerId: message.targetPeerId,
          signalKind: message.signal.kind,
        }, "Dropped screen-share signaling for an unknown stream");
      }
      sendJson({ type: "screenShareError", requestId: "requestId" in message ? message.requestId : undefined, code: "SCREEN_SHARE_NOT_FOUND", message: "屏幕共享已结束或不存在" });
      return;
    }
    if (stream.targetKey !== teamSpeakTargetKey(entry.target) || stream.channelId !== entry.tsClient.getChannelId()) {
      if (message.type === "screenShareSignal") {
        this.logger.info({
          entryId: entry.id,
          target: formatTeamSpeakTarget(entry.target),
          streamId: stream.streamId,
          targetPeerId: message.targetPeerId,
          signalKind: message.signal.kind,
          sameTarget: stream.targetKey === teamSpeakTargetKey(entry.target),
          sameChannel: stream.channelId === entry.tsClient.getChannelId(),
        }, "Dropped screen-share signaling because the stream target changed");
      }
      sendJson({ type: "screenShareError", requestId: "requestId" in message ? message.requestId : undefined, code: "SCREEN_SHARE_TARGET_MISMATCH", message: "屏幕共享不属于当前服务器或频道" });
      return;
    }

    if (message.type === "screenShareStop") {
      if (stream.ownerEntryId !== entry.id) {
        sendJson({ type: "screenShareError", requestId: message.requestId, code: "SCREEN_SHARE_NOT_OWNER", message: "只有共享者可以结束共享" });
        return;
      }
      this.stopScreenStream(stream, "owner-stopped");
      if (message.requestId) sendJson({ type: "screenShareCompleted", requestId: message.requestId });
      return;
    }

    if (message.type === "screenShareJoin") {
      if (stream.ownerEntryId === entry.id) {
        sendJson({ type: "screenShareError", requestId: message.requestId, code: "SCREEN_SHARE_OWNER_CANNOT_JOIN", message: "共享者不能作为观看者加入自己的共享" });
        return;
      }
      const alreadyJoined = stream.viewerEntryIds.has(entry.id);
      if (!alreadyJoined) stream.viewerEntryIds.set(entry.id, Symbol("screen-membership"));
      if (stream.source === "browser" && !alreadyJoined) {
        const helper = message.routed && this.childCount(stream, stream.ownerEntryId) >= 2
          ? this.pickHelper(stream, entry.id) : undefined;
        stream.routes.set(entry.id, {
          peerId: entry.screenPeerId, parent: helper ?? stream.ownerEntryId, routed: !!message.routed,
          assist: false, triedDirect: !helper, triedHelper: !!helper,
        });
      }
      const route = stream.routes.get(entry.id);
      sendJson({
        type: "screenShareJoined",
        requestId: message.requestId,
        stream: this.describeScreenStream(stream),
        ownerPeerId: stream.ownerPeerId,
        ...(route?.routed ? { upstreamPeerId: this.parentPeerId(stream, route.parent) } : {}),
        mode: stream.source,
      });
      if (route && !alreadyJoined) {
        this.sendToEntry(route.parent, {
          type: "screenShareViewerJoined",
          streamId: stream.streamId,
          viewerPeerId: entry.screenPeerId,
          viewerNickname: entry.nickname,
        });
      } else if (stream.source === "teamspeak" && !alreadyJoined) {
        void this.joinNativeScreenStream(entry, stream, sendJson, message.requestId);
      }
      if (!alreadyJoined) {
        this.broadcastScreenMessage(stream, this.screenShareViewerCountMessage(stream));
      }
      return;
    }

    if (message.type === "screenShareLeave") {
      this.leaveScreenStream(entry, stream);
      if (message.requestId) sendJson({ type: "screenShareCompleted", requestId: message.requestId });
      return;
    }

    if (message.type === "screenShareAssist" || message.type === "screenShareRouteFailed") {
      const route = stream.routes.get(entry.id);
      if (!route?.routed) return;
      if (message.type === "screenShareRouteFailed") {
        if (message.targetPeerId === this.parentPeerId(stream, route.parent)) this.reroute(stream, entry.id);
      } else if (route.parent === stream.ownerEntryId) {
        route.assist = message.enabled;
        if (!route.assist) this.releaseChildren(stream, entry.id);
      }
      return;
    }

    if (message.type === "screenShareSignal") {
      this.relayScreenShareSignal(entry, stream, message.targetPeerId, message.signal, sendJson);
    }
  }

  private listScreenStreamsFor(entry: ScreenShareParticipant): ScreenShareStreamDescription[] {
    const targetKey = teamSpeakTargetKey(entry.target);
    return [...this.screenStreams.values()]
      .filter((stream) => stream.targetKey === targetKey && stream.channelId === entry.tsClient.getChannelId())
      .map((stream) => this.describeScreenStream(stream));
  }

  /**
   * A gateway session can connect after a native TeamSpeak stream has already
   * started. TS6 does not replay that stream in the normal welcome snapshot;
   * requeststreaminfo is the official client-protocol query for this case.
   * Rescan on each connection. Concurrent requests for the same server share
   * one running pass and one pending pass using the latest session directory.
   */
  discoverExistingStreams(entry: ScreenShareParticipant): Promise<void> {
    const targetKey = teamSpeakTargetKey(entry.target);
    const active = this.discoveries.get(targetKey);
    if (active) {
      active.pendingEntry = entry;
      return active.completion;
    }
    const discovery = {
      pendingEntry: entry as ScreenShareParticipant | undefined,
      completion: Promise.resolve(),
    };
    discovery.completion = Promise.resolve().then(async () => {
      try {
        while (discovery.pendingEntry) {
          // Leave room for subscriptions, mute sync and the user's first channel move.
          // Connections during this window share the latest directory on this target.
          await this.waitForDiscovery(3_000);
          const requestedEntry = discovery.pendingEntry;
          discovery.pendingEntry = undefined;
          const queryEntry = this.entries.get(requestedEntry.id) === requestedEntry && requestedEntry.tsClient.isConnected()
            ? requestedEntry
            : [...this.entries.values()].find(candidate => teamSpeakTargetKey(candidate.target) === targetKey && candidate.tsClient.isConnected());
          if (!queryEntry) continue;
          const selfId = queryEntry.tsClient.getClientId();
          const currentRoom = queryEntry.channelTree.find(channel => channel.id === String(queryEntry.tsClient.getChannelId()));
          const nearby = new Set(currentRoom?.members?.map(member => member.id));
          const clientIds = [...queryEntry.members.keys()]
            .filter(id => Number.isInteger(id) && id > 0 && id !== selfId)
            .sort((a, b) => Number(nearby.has(b)) - Number(nearby.has(a)));
          let queried = false;
          for (const clientId of clientIds) {
            if (queried) await this.waitForDiscovery(1_000);
            if (this.entries.get(queryEntry.id) !== queryEntry || !queryEntry.tsClient.isConnected() || queryEntry.tsClient.getClientId() !== selfId) break;
            if (!queryEntry.members.has(clientId)) continue;
            queried = true;
            try {
              await queryEntry.tsClient.sendProtocolCommand(`requeststreaminfo clid=${clientId}`);
            } catch (error: unknown) {
              this.logger.debug({
                target: formatTeamSpeakTarget(queryEntry.target),
                clientId,
                err: error instanceof Error ? error.message : String(error),
              }, "Could not query existing TeamSpeak screen stream");
              if (normalizeTeamSpeakError(error).code === "flooding") break;
            }
          }
        }
      } finally {
        this.discoveries.delete(targetKey);
      }
    });
    this.discoveries.set(targetKey, discovery);
    return discovery.completion;
  }

  private describeScreenStream(stream: ScreenStreamRecord): ScreenShareStreamDescription {
    return {
      streamId: stream.streamId,
      source: stream.source,
      ownerPeerId: stream.ownerPeerId,
      ...(typeof stream.ownerClientId === "number" ? { ownerClientId: stream.ownerClientId } : {}),
      ownerNickname: stream.ownerNickname,
      name: stream.name,
      ...(stream.codec ? { codec: stream.codec } : {}),
      audio: stream.audio,
      createdAt: stream.createdAt,
      viewerCount: this.screenShareViewerCount(stream),
      viewers: this.describeScreenViewers(stream),
    };
  }

  private describeScreenViewers(stream: ScreenStreamRecord): ScreenShareViewerDescription[] {
    return [...stream.viewerEntryIds.keys()]
      .map((entryId) => this.entries.get(entryId))
      .filter((entry): entry is ScreenShareParticipant => Boolean(entry))
      .slice(0, 64)
      .map((entry) => {
        // Send the client id, not the avatar: receivers already hold member
        // avatars from the directory, and this roster is rebroadcast to the
        // whole channel on every join and leave. Inlining avatars here scales
        // with (viewers x avatar size x channel members) per event.
        let clientId: number | undefined;
        try {
          clientId = entry.tsClient.getClientId();
        } catch {
          clientId = undefined;
        }
        return {
          peerId: entry.screenPeerId,
          nickname: entry.nickname,
          ...(typeof clientId === "number" && clientId > 0 ? { clientId } : {}),
        };
      });
  }

  private screenShareViewerCountMessage(stream: ScreenStreamRecord): ServerMessage {
    return {
      type: "screenShareViewerCount",
      streamId: stream.streamId,
      // Derive the count from the same call as the roster so the announced
      // number can never disagree with the entries actually listed.
      viewerCount: this.screenShareViewerCount(stream),
      viewers: this.describeScreenViewers(stream),
    };
  }

  private screenShareViewerCount(stream: ScreenStreamRecord): number {
    this.pruneStaleViewers(stream);
    return stream.viewerEntryIds.size + stream.nativeViewerClids.size;
  }

  /**
   * Drop viewer entries whose participant is gone. A client can disappear from
   * the entry map without passing through the leave path, and a lingering id
   * inflates the announced count while the roster silently omits it.
   */
  private pruneStaleViewers(stream: ScreenStreamRecord): void {
    for (const entryId of [...stream.viewerEntryIds.keys()]) {
      if (!this.entries.has(entryId)) {
        stream.viewerEntryIds.delete(entryId);
        this.releaseRoute(stream, entryId);
      }
    }
  }

  private broadcastScreenMessage(stream: ScreenStreamRecord, message: ServerMessage, excludeEntryId?: string): void {
    for (const candidate of this.entries.values()) {
      if (candidate.id === excludeEntryId || candidate.target && teamSpeakTargetKey(candidate.target) !== stream.targetKey) continue;
      // A stream is scoped to the source channel. Do not leak its card or
      // viewer roster to users who are connected to another channel on the
      // same TeamSpeak target.
      if (candidate.id !== stream.ownerEntryId) {
        try {
          if (candidate.tsClient.getChannelId() !== stream.channelId) continue;
        } catch {
          continue;
        }
      }
      this.sendToEntry(candidate.id, message);
    }
  }

  private stopScreenStream(stream: ScreenStreamRecord, reason: string): void {
    if (!this.screenStreams.delete(screenStreamKey(stream.targetKey, stream.streamId))) return;
    if (stream.source === "browser" && stream.teamSpeakStreamId && stream.teamSpeakPublisherEntryId) {
      const publisher = this.entries.get(stream.teamSpeakPublisherEntryId);
      if (publisher) {
        void publisher.tsClient.sendProtocolCommand(buildTeamSpeakCommand("stopstream", {
          id: stream.teamSpeakStreamId,
          reason: "1",
        })).catch((error: unknown) => {
          this.logger.warn({ streamId: stream.teamSpeakStreamId, err: error instanceof Error ? error.message : String(error) }, "Could not stop native screen publication");
        });
      }
    }
    const message: ServerMessage = { type: "screenShareStopped", streamId: stream.streamId, reason };
    this.broadcastScreenMessage(stream, message);
    stream.routes.clear();
    stream.gateway?.relay.close();
    stream.gateway = undefined;
    stream.viewerEntryIds.clear();
    stream.nativeViewerClids.clear();
  }

  private leaveScreenStream(entry: ScreenShareParticipant, stream: ScreenStreamRecord): void {
    if (!stream.viewerEntryIds.delete(entry.id)) return;
    if (stream.source === "browser") this.releaseRoute(stream, entry.id);
    else {
      void entry.tsClient.sendProtocolCommand(buildTeamSpeakCommand("removeclientfromstream", {
        id: stream.streamId,
        clid: String(entry.tsClient.getClientId()),
        reason: "1",
      })).catch(() => undefined);
    }
    this.sendToEntry(entry.id, { type: "screenShareLeft", streamId: stream.streamId });
    this.broadcastScreenMessage(stream, this.screenShareViewerCountMessage(stream));
  }

  private childCount(stream: ScreenStreamRecord, parent: string): number {
    let count = 0;
    for (const route of stream.routes.values()) if (route.parent === parent) count++;
    return count;
  }

  private participantInRoom(stream: ScreenStreamRecord, id: string): ScreenShareParticipant | undefined {
    const entry = this.entries.get(id);
    return entry?.tsClient.isConnected() && entry.tsClient.getChannelId() === stream.channelId
      && teamSpeakTargetKey(entry.target) === stream.targetKey ? entry : undefined;
  }

  private pickHelper(stream: ScreenStreamRecord, viewer: string): string | undefined {
    // One hop, two subscribers per volunteer. Prefer an idle volunteer first.
    let spare: string | undefined;
    for (const [id, route] of stream.routes) {
      if (!route.assist || id === viewer || route.parent !== stream.ownerEntryId || !this.participantInRoom(stream, id)) continue;
      const load = this.childCount(stream, id);
      if (!load) return id;
      if (load === 1) spare = id;
    }
    return spare;
  }

  private parentPeerId(stream: ScreenStreamRecord, parent: string): string | undefined {
    return parent === stream.gateway?.id ? parent : this.entries.get(parent)?.screenPeerId;
  }

  private releaseChildren(stream: ScreenStreamRecord, parent: string): void {
    for (const [id, route] of [...stream.routes]) {
      if (route.parent === parent) this.reroute(stream, id);
    }
  }

  private releaseRoute(stream: ScreenStreamRecord, id: string): void {
    const route = stream.routes.get(id);
    if (!route) return;
    stream.routes.delete(id);
    if (stream.gateway && stream.gateway.id === route.parent) {
      stream.gateway.relay.remove(id);
      if (!this.childCount(stream, route.parent)) {
        stream.gateway.relay.close();
        stream.gateway = undefined;
        this.sendToEntry(stream.ownerEntryId, { type: "screenShareViewerLeft", streamId: stream.streamId, viewerPeerId: route.parent });
      }
    } else {
      this.sendToEntry(route.parent, { type: "screenShareViewerLeft", streamId: stream.streamId, viewerPeerId: route.peerId });
    }
    if (route.assist) this.releaseChildren(stream, id);
  }

  private gatewayParent(stream: ScreenStreamRecord): string | undefined {
    if (!stream.allowGateway || !this.createGateway) return;
    if (stream.gateway) return this.childCount(stream, stream.gateway.id) < 8 ? stream.gateway.id : undefined;
    const id = "sfu-" + randomUUID();
    const owner = stream.ownerEntryId;
    const relay = this.createGateway(owner, stream.audio, (target, signal) => {
      if (stream.gateway?.id !== id || !this.participantInRoom(stream, target)) return;
      if (target !== owner && stream.routes.get(target)?.parent !== id) return;
      this.sendToEntry(target, { type: "screenShareSignal", streamId: stream.streamId, fromPeerId: id, signal });
    }, failed => {
      if (stream.gateway?.id !== id) return;
      if (failed === owner) this.releaseChildren(stream, id);
      else if (stream.routes.get(failed)?.parent === id) this.reroute(stream, failed);
    });
    if (!relay) return;
    stream.gateway = { id, relay };
    this.sendToEntry(owner, { type: "screenShareViewerJoined", streamId: stream.streamId, gateway: true, viewerPeerId: id });
    return id;
  }

  private reroute(stream: ScreenStreamRecord, id: string): void {
    const old = stream.routes.get(id);
    if (!old) return;
    const wasGateway = old.parent === stream.gateway?.id;
    this.releaseRoute(stream, id);
    const viewer = this.participantInRoom(stream, id);
    const owner = this.participantInRoom(stream, stream.ownerEntryId);
    let parent: string | undefined;
    if (owner && viewer && !wasGateway) {
      if (!old.triedDirect) parent = stream.ownerEntryId;
      else if (!old.triedHelper) parent = this.pickHelper(stream, id);
      parent ??= this.gatewayParent(stream);
    }
    if (!parent || !viewer) {
      stream.viewerEntryIds.delete(id);
      this.sendToEntry(id, { type: "screenShareLeft", streamId: stream.streamId });
      this.sendToEntry(id, { type: "screenShareError", requestId: "screen-route-" + stream.streamId,
        code: "SCREEN_SHARE_ROUTE_FAILED", message: "屏幕共享可用线路均连接失败，请检查网络或中继配置" });
      this.broadcastScreenMessage(stream, this.screenShareViewerCountMessage(stream));
      return;
    }
    stream.routes.set(id, { ...old, parent, assist: false, triedDirect: true, triedHelper: true });
    if (parent !== stream.gateway?.id) {
      this.sendToEntry(parent, { type: "screenShareViewerJoined", streamId: stream.streamId,
        viewerPeerId: viewer.screenPeerId, viewerNickname: viewer.nickname });
    }
    this.sendToEntry(id, { type: "screenShareJoined", stream: this.describeScreenStream(stream), rerouted: true,
      ownerPeerId: stream.ownerPeerId, mode: "browser", upstreamPeerId: this.parentPeerId(stream, parent) });
  }

  private relayScreenShareSignal(
    entry: ScreenShareParticipant,
    stream: ScreenStreamRecord,
    targetPeerId: string,
    signal: ScreenSharePeerSignal,
    sendJson: (message: ServerMessage) => void,
  ): void {
    this.logger.info({
      entryId: entry.id,
      target: formatTeamSpeakTarget(entry.target),
      streamId: stream.streamId,
      targetPeerId,
      source: stream.source,
      signalKind: signal.kind,
    }, "Received browser screen-share signaling");
    if (stream.source === "teamspeak") {
      if (!stream.viewerEntryIds.has(entry.id) || targetPeerId !== stream.ownerPeerId) {
        sendJson({ type: "screenShareError", code: "SCREEN_SHARE_SIGNAL_FORBIDDEN", message: "无权发送该屏幕共享信令" });
        return;
      }
      const sourceClientId = stream.sourceClientId;
      if (!sourceClientId) {
        sendJson({ type: "screenShareError", code: "SCREEN_SHARE_SOURCE_UNAVAILABLE", message: "共享来源暂不可用" });
        return;
      }
      if (signal.kind === "close") {
        this.leaveScreenStream(entry, stream);
        return;
      }
      if (signal.kind === "offer") {
        sendJson({ type: "screenShareError", code: "SCREEN_SHARE_INVALID_SIGNAL", message: "观看端不能向 TeamSpeak 来源发送 offer" });
        return;
      }
      const payload = signal.kind === "iceCandidate"
        ? { cmd: "iceCandidate", args: { sdp: signal.candidate, ...(signal.sdpMid !== undefined ? { mid: signal.sdpMid } : {}), ...(signal.sdpMLineIndex !== undefined ? { mLine: signal.sdpMLineIndex } : {}) } }
        : { cmd: "answer", args: { answer: signal.sdp } };
      void entry.tsClient.sendProtocolCommand(buildTeamSpeakCommand("streamsignaling", {
        id: stream.streamId,
        clid: String(sourceClientId),
        json: JSON.stringify(payload),
      })).catch((error: unknown) => {
        sendJson({ type: "screenShareError", code: "SCREEN_SHARE_SIGNAL_FAILED", message: error instanceof Error ? error.message : "屏幕共享信令发送失败" });
        this.logger.warn({
          entryId: entry.id,
          target: formatTeamSpeakTarget(entry.target),
          streamId: stream.streamId,
          targetPeerId,
          signalKind: signal.kind,
          errorName: error instanceof Error ? error.name : "unknown",
        }, "Could not forward browser screen-share signaling to TeamSpeak source");
      });
      return;
    }

    if (stream.source === "browser" && entry.id === stream.ownerEntryId && targetPeerId.startsWith("ts-viewer-")) {
      const viewerClid = parseNativeViewerPeerId(targetPeerId);
      const publisher = stream.teamSpeakPublisherEntryId ? this.entries.get(stream.teamSpeakPublisherEntryId) : undefined;
      if (!viewerClid || !publisher || !stream.teamSpeakStreamId || !stream.nativeViewerClids.has(viewerClid)) {
        this.logger.info({
          entryId: entry.id,
          streamId: stream.streamId,
          teamSpeakStreamId: stream.teamSpeakStreamId,
          targetPeerId,
          viewerClid: viewerClid ?? null,
          publisherAvailable: Boolean(publisher),
          viewerRegistered: viewerClid ? stream.nativeViewerClids.has(viewerClid) : false,
          signalKind: signal.kind,
        }, "Dropped browser screen-share signaling because the TeamSpeak viewer was not ready");
        sendJson({ type: "screenShareError", code: "SCREEN_SHARE_PEER_NOT_FOUND", message: "TeamSpeak 观看者已离开" });
        return;
      }
      if (signal.kind === "close") {
        void publisher.tsClient.sendProtocolCommand(buildTeamSpeakCommand("removeclientfromstream", {
          id: stream.teamSpeakStreamId,
          clid: String(viewerClid),
          reason: "1",
        })).then(() => {
          if (this.entries.get(entry.id) !== entry
            || this.screenStreams.get(screenStreamKey(stream.targetKey, stream.streamId)) !== stream
            || !stream.nativeViewerClids.delete(viewerClid)) return;
          // The native notification may already have removed this viewer.
          this.sendToEntry(entry.id, { type: "screenShareViewerLeft", streamId: stream.streamId, viewerPeerId: targetPeerId });
          this.broadcastScreenMessage(stream, this.screenShareViewerCountMessage(stream));
        }).catch((error: unknown) => {
          if (this.entries.get(entry.id) !== entry
            || this.screenStreams.get(screenStreamKey(stream.targetKey, stream.streamId)) !== stream) return;
          sendJson({ type: "screenShareError", code: "SCREEN_SHARE_SIGNAL_FAILED", message: error instanceof Error ? error.message : "无法移除 TeamSpeak 观看者" });
        });
        return;
      }
      if (signal.kind === "answer") {
        sendJson({ type: "screenShareError", code: "SCREEN_SHARE_INVALID_SIGNAL", message: "TeamSpeak 观看端不能先发送 answer" });
        return;
      }
      let command: string;
      if (signal.kind === "offer") {
        command = buildTeamSpeakCommand("respondjoinstreamrequest", {
          id: stream.teamSpeakStreamId,
          clid: String(viewerClid),
          msg: "",
          offer: signal.sdp,
          decision: "1",
        });
      } else if (signal.kind === "iceCandidate") {
        command = buildTeamSpeakCommand("streamsignaling", {
          id: stream.teamSpeakStreamId,
          clid: String(viewerClid),
          json: JSON.stringify({ cmd: "iceCandidate", args: { sdp: signal.candidate, ...(signal.sdpMid !== undefined ? { mid: signal.sdpMid } : {}), ...(signal.sdpMLineIndex !== undefined ? { mLine: signal.sdpMLineIndex } : {}) } }),
        });
      } else {
        return;
      }
      const signalContext = {
        entryId: entry.id,
        target: formatTeamSpeakTarget(entry.target),
        streamId: stream.streamId,
        teamSpeakStreamId: stream.teamSpeakStreamId,
        viewerClid,
        signalKind: signal.kind,
      };
      this.logger.info(signalContext, "Forwarding browser screen-share signaling to TeamSpeak viewer");
      void publisher.tsClient.sendProtocolCommand(command).then(() => {
        this.logger.info(signalContext, "Forwarded browser screen-share signaling to TeamSpeak viewer");
      }).catch((error: unknown) => {
        sendJson({ type: "screenShareError", code: "SCREEN_SHARE_SIGNAL_FAILED", message: error instanceof Error ? error.message : "屏幕共享信令发送失败" });
        this.logger.warn({
          ...signalContext,
          errorName: error instanceof Error ? error.name : "unknown",
        }, "Could not forward browser screen-share signaling to TeamSpeak viewer");
      });
      return;
    }

    const owner = this.entries.get(stream.ownerEntryId);
    const isOwner = entry.id === stream.ownerEntryId;
    const isViewer = stream.viewerEntryIds.has(entry.id);
    if (!owner || (!isOwner && !isViewer)) {
      sendJson({ type: "screenShareError", code: "SCREEN_SHARE_SIGNAL_FORBIDDEN", message: "无权发送该屏幕共享信令" });
      return;
    }
    // Only an assigned edge may exchange SDP/ICE. A viewer cannot nominate another peer.
    const route = stream.routes.get(entry.id);
    if (stream.gateway?.id === targetPeerId && (isOwner || route?.parent === targetPeerId)) {
      stream.gateway.relay.signal(entry.id, signal);
      return;
    }
    const targetId = route && this.parentPeerId(stream, route.parent) === targetPeerId
      ? route.parent
      : [...stream.routes].find(([, child]) => child.parent === entry.id && child.peerId === targetPeerId)?.[0];
    const targetEntry = targetId ? this.participantInRoom(stream, targetId) : undefined;
    if (!targetEntry || targetEntry.id === entry.id) {
      if (signal.kind === "iceCandidate" || signal.kind === "close") return;
      sendJson({ type: "screenShareError", code: "SCREEN_SHARE_PEER_NOT_FOUND", message: "观看者已离开" });
      return;
    }
    this.sendToEntry(targetEntry.id, { type: "screenShareSignal", streamId: stream.streamId, fromPeerId: entry.screenPeerId, signal });
  }

  private async publishBrowserScreenStream(entry: ScreenShareParticipant, stream: ScreenStreamRecord): Promise<void> {
    try {
      await entry.tsClient.sendProtocolCommand(buildTeamSpeakCommand("setupstream", {
        name: stream.name,
        type: "3",
        bitrate: "4608",
        accessibility: "1",
        mode: "1",
        viewer_limit: "0",
        audio: stream.audio ? "1" : "0",
      }));
      this.logger.info({
        entryId: entry.id,
        target: formatTeamSpeakTarget(entry.target),
        streamId: stream.streamId,
      }, "TeamSpeak accepted browser screen-share publication request");
    } catch (error: unknown) {
      this.logger.warn({
        target: formatTeamSpeakTarget(entry.target),
        streamId: stream.streamId,
        err: error instanceof Error ? error.message : String(error),
      }, "Could not publish browser screen share to TeamSpeak");
    }
  }

  private async joinNativeScreenStream(
    entry: ScreenShareParticipant,
    stream: ScreenStreamRecord,
    sendJson: (message: ServerMessage) => void,
    requestId?: string,
  ): Promise<void> {
    const membership = stream.viewerEntryIds.get(entry.id);
    const sourceClientId = stream.sourceClientId;
    if (!entry.tsClient.getClientId() || !sourceClientId) {
      sendJson({ type: "screenShareError", requestId, code: "SCREEN_SHARE_SOURCE_UNAVAILABLE", message: "共享来源暂不可用" });
      return;
    }
    try {
      await entry.tsClient.sendProtocolCommand(buildTeamSpeakCommand("joinstreamrequest", {
        id: stream.streamId,
        // TS6 uses the source client id on joinstreamrequest. The requesting
        // gateway session is identified later by the response/signaling
        // notification delivered to this TS connection.
        clid: String(sourceClientId),
        msg: "",
        is_remove: "0",
        muted: "0",
        volume: "0",
        hidden: "0",
      }));
    } catch (error: unknown) {
      if (this.entries.get(entry.id) !== entry
        || this.screenStreams.get(screenStreamKey(stream.targetKey, stream.streamId)) !== stream
        || stream.viewerEntryIds.get(entry.id) !== membership) return;
      this.leaveScreenStream(entry, stream);
      sendJson({ type: "screenShareError", requestId, code: "SCREEN_SHARE_JOIN_FAILED", message: error instanceof Error ? error.message : "无法加入屏幕共享" });
    }
  }

  removePeer(entryId: string): void {
    for (const stream of [...this.screenStreams.values()]) {
      if (stream.ownerEntryId === entryId) {
        this.stopScreenStream(stream, "owner-disconnected");
        continue;
      }
      const entry = this.entries.get(entryId);
      if (entry && stream.viewerEntryIds.has(entryId)) this.leaveScreenStream(entry, stream);
    }
    const departing = this.entries.get(entryId);
    if (!departing) return;
    const targetKey = teamSpeakTargetKey(departing.target);
    if (![...this.entries.values()].some(entry => entry.id !== entryId && teamSpeakTargetKey(entry.target) === targetKey)) {
      // Native notifications are not observed while no session is attached.
      // Rediscover on the next connection instead of retaining stale cards.
      for (const stream of [...this.screenStreams.values()]) {
        if (stream.targetKey === targetKey) this.stopScreenStream(stream, "target-disconnected");
      }
    }
  }

  onClientMove(entry: ScreenShareParticipant, movedClientId: number, targetChannelId: bigint): void {
    const targetKey = teamSpeakTargetKey(entry.target);
    const selfMoved = movedClientId === entry.tsClient.getClientId();
    for (const stream of [...this.screenStreams.values()]) {
      if (stream.targetKey !== targetKey) continue;
      // A browser share belongs to the gateway user's current channel. Stop
      // it when that user moves so existing viewers cannot keep a cross-
      // channel peer alive.
      if (selfMoved && stream.source === "browser" && stream.ownerEntryId === entry.id && stream.channelId !== targetChannelId) {
        this.stopScreenStream(stream, "owner-moved-channel");
        continue;
      }
      // Native TS6 shares are channel-scoped as well. The notification is
      // observed by every gateway session, so stop the shared record once the
      // native source changes channels.
      if (stream.source === "teamspeak" && stream.sourceClientId === movedClientId && stream.channelId !== targetChannelId) {
        this.stopScreenStream(stream, "source-moved-channel");
        continue;
      }
      if (selfMoved && stream.viewerEntryIds.has(entry.id) && stream.channelId !== targetChannelId) {
        this.leaveScreenStream(entry, stream);
      }
    }
  }

  onClientLeave(entry: ScreenShareParticipant, clientId: number): void {
    const targetKey = teamSpeakTargetKey(entry.target);
    for (const stream of [...this.screenStreams.values()]) {
      if (stream.targetKey === targetKey && stream.source === "teamspeak" && stream.sourceClientId === clientId) {
        this.stopScreenStream(stream, "source-left");
      }
    }
  }

  handleNotification(entry: ScreenShareParticipant, notification: TSRawNotification): void {
    if (this.entries.get(entry.id) !== entry) {
      if (["notifyjoinstreamrequest", "notifystreamstarted", "notifystreaminfo", "notifyrespondjoinstreamrequest", "notifystreamsignaling"].includes(notification.name)) {
        this.logger.info({
          entryId: entry.id,
          target: formatTeamSpeakTarget(entry.target),
          notification: notification.name,
        }, "Ignored screen-share notification from a stale TeamSpeak connection");
      }
      return;
    }
    const params = notification.params;
    if (notification.name === "notifyjoinstreamrequest") {
      const streamId = params.id || params.stream_id;
      const viewerClientId = parseNumber(params.clid);
      if (!streamId || !viewerClientId) {
        this.logger.info({
          entryId: entry.id,
          target: formatTeamSpeakTarget(entry.target),
          hasStreamId: Boolean(streamId),
          hasViewerClientId: Boolean(viewerClientId),
        }, "Ignored TeamSpeak screen-share join request with incomplete identifiers");
        return;
      }
      const targetKey = teamSpeakTargetKey(entry.target);
      const activeBrowserStreams = [...this.screenStreams.values()].filter((candidate) => candidate.targetKey === targetKey
        && candidate.source === "browser"
        && candidate.teamSpeakPublisherEntryId === entry.id);
      const stream = activeBrowserStreams.find((candidate) => candidate.teamSpeakStreamId === streamId);
      if (!stream) {
        this.logger.info({
          entryId: entry.id,
          target: formatTeamSpeakTarget(entry.target),
          teamSpeakStreamId: streamId,
          viewerClientId,
          activeBrowserStreamIds: activeBrowserStreams.map((candidate) => candidate.teamSpeakStreamId ?? null),
        }, "TeamSpeak screen-share join request did not match an active browser stream");
        return;
      }
      const alreadyRegistered = stream.nativeViewerClids.has(viewerClientId);
      stream.nativeViewerClids.add(viewerClientId);
      const deliveredToBrowser = this.sendToEntry(stream.ownerEntryId, {
        type: "screenShareNativeViewerJoined",
        streamId: stream.streamId,
        viewerPeerId: nativeViewerPeerId(viewerClientId),
        viewerClientId,
      });
      this.logger.info({
        entryId: entry.id,
        ownerEntryId: stream.ownerEntryId,
        target: formatTeamSpeakTarget(entry.target),
        streamId: stream.streamId,
        teamSpeakStreamId: streamId,
        viewerClientId,
        duplicateRequest: alreadyRegistered,
        deliveredToBrowser,
      }, deliveredToBrowser
        ? "Forwarded TeamSpeak screen-share join request to browser owner"
        : "Could not forward TeamSpeak screen-share join request because browser WebSocket is unavailable");
      this.broadcastScreenMessage(stream, this.screenShareViewerCountMessage(stream));
      return;
    }
    if (notification.name === "notifystreamstarted" || notification.name === "notifystreaminfo") {
      const streamId = params.id || params.stream_id;
      const sourceClientId = parseNumber(params.clid);
      if (!streamId || !sourceClientId) {
        this.logger.info({
          entryId: entry.id,
          target: formatTeamSpeakTarget(entry.target),
          notification: notification.name,
          hasStreamId: Boolean(streamId),
          hasSourceClientId: Boolean(sourceClientId),
        }, "Ignored TeamSpeak screen-stream notification with incomplete identifiers");
        return;
      }
      const targetKey = teamSpeakTargetKey(entry.target);
      const publisherEntry = [...this.entries.values()].find((candidate) => candidate.target
        && teamSpeakTargetKey(candidate.target) === targetKey
        && candidate.tsClient.getClientId() === sourceClientId);
      const browserStream = publisherEntry
        ? [...this.screenStreams.values()].find((candidate) => candidate.targetKey === targetKey
          && candidate.source === "browser"
          && candidate.teamSpeakPublisherEntryId === publisherEntry.id
          && (!candidate.teamSpeakStreamId || candidate.teamSpeakStreamId === streamId))
        : undefined;
      if (browserStream) {
        browserStream.teamSpeakStreamId = streamId;
        this.logger.info({
          entryId: entry.id,
          target: formatTeamSpeakTarget(entry.target),
          streamId: browserStream.streamId,
          teamSpeakStreamId: streamId,
          sourceClientId,
        }, "Linked TeamSpeak publication to browser screen-share stream");
        return;
      }
      if (publisherEntry) {
        this.logger.info({
          entryId: entry.id,
          publisherEntryId: publisherEntry.id,
          target: formatTeamSpeakTarget(entry.target),
          teamSpeakStreamId: streamId,
          sourceClientId,
          activeBrowserStreamIds: [...this.screenStreams.values()]
            .filter((candidate) => candidate.targetKey === targetKey && candidate.source === "browser" && candidate.teamSpeakPublisherEntryId === publisherEntry.id)
            .map((candidate) => candidate.teamSpeakStreamId ?? null),
        }, "TeamSpeak screen-stream notification did not match the browser publisher stream");
        // A delayed setup acknowledgement can arrive after the browser stopped.
        // A gateway-owned publication is never a second native source.
        void publisherEntry.tsClient.sendProtocolCommand(buildTeamSpeakCommand("stopstream", { id: streamId, reason: "1" })).catch(() => undefined);
        return;
      }
      // Prefer the observer's directory; another connection can still be
      // processing an older snapshot of the same source.
      const sourceChannel = [entry, ...this.entries.values()]
        .filter(candidate => teamSpeakTargetKey(candidate.target) === targetKey && candidate.tsClient.isConnected())
        .map(candidate => candidate.channelTree.find(channel => channel.id !== "0" && channel.members?.some(member => member.id === sourceClientId)))
        .find(channel => channel !== undefined);
      // Do not guess a channel from the observer, or from a colliding client id
      // on another server. Discovery will retry after the directory is ready.
      if (!sourceChannel) return;
      const key = screenStreamKey(targetKey, streamId);
      let current = this.screenStreams.get(key);
      if (current && current.channelId !== BigInt(sourceChannel.id)) {
        // Retire the old channel's card and memberships before announcing the
        // corrected source. Never carry viewers across a channel boundary.
        for (const viewerId of current.viewerEntryIds.keys()) {
          const viewer = this.entries.get(viewerId);
          if (viewer) this.leaveScreenStream(viewer, current);
        }
        this.stopScreenStream(current, "source-moved-channel");
        current = undefined;
      }
      const stream: ScreenStreamRecord = current ?? {
        streamId,
        source: "teamspeak",
        ownerPeerId: `ts-${sourceClientId}`,
        ownerClientId: sourceClientId,
        ownerNickname: params.name || `TeamSpeak 用户 ${sourceClientId}`,
        name: params.name || "TeamSpeak 屏幕共享",
        audio: params.audio === "1",
        createdAt: Date.now(),
        targetKey,
        channelId: BigInt(sourceChannel.id),
        ownerEntryId: "",
        viewerEntryIds: new Map(),
        routes: new Map(),
        nativeViewerClids: new Set(),
        sourceClientId,
      };
      stream.sourceClientId = sourceClientId;
      stream.ownerNickname = params.name || stream.ownerNickname;
      stream.name = params.name || stream.name;
      stream.audio = params.audio === "1";
      this.screenStreams.set(key, stream);
      // Every gateway session attached to the same TS target sees the same
      // raw notification. Only the first one should announce a new stream to
      // browsers; otherwise each connected user receives duplicate cards.
      if (!current) {
        this.broadcastScreenMessage(stream, { type: "screenShareStarted", stream: this.describeScreenStream(stream), owner: false });
      }
      return;
    }
    if (notification.name === "notifystreamstopped") {
      const streamId = params.id || params.stream_id;
      if (!streamId) return;
      const targetKey = teamSpeakTargetKey(entry.target);
      const stream = this.screenStreams.get(screenStreamKey(targetKey, streamId));
      if (stream) {
        this.stopScreenStream(stream, "source-stopped");
        return;
      }
      const browserStream = [...this.screenStreams.values()].find((candidate) => candidate.targetKey === targetKey
        && candidate.source === "browser"
        && candidate.teamSpeakStreamId === streamId);
      if (browserStream) {
        browserStream.teamSpeakStreamId = undefined;
        browserStream.nativeViewerClids.clear();
        this.sendToEntry(browserStream.ownerEntryId, {
          type: "screenShareError",
          code: "SCREEN_SHARE_NATIVE_PUBLISHER_STOPPED",
          message: "TeamSpeak 客户端屏幕共享通道已停止，网页共享仍可继续",
        });
        this.broadcastScreenMessage(browserStream, this.screenShareViewerCountMessage(browserStream));
      }
      return;
    }
    if (notification.name === "notifystreamclientleft") {
      const streamId = params.id || params.stream_id;
      const viewerClientId = parseNumber(params.clid);
      if (!streamId || !viewerClientId) return;
      const targetKey = teamSpeakTargetKey(entry.target);
      const stream = [...this.screenStreams.values()].find((candidate) => candidate.targetKey === targetKey
        && candidate.source === "browser"
        && candidate.teamSpeakStreamId === streamId
        && candidate.nativeViewerClids.has(viewerClientId));
      if (!stream) return;
      stream.nativeViewerClids.delete(viewerClientId);
      this.sendToEntry(stream.ownerEntryId, {
        type: "screenShareViewerLeft",
        streamId: stream.streamId,
        viewerPeerId: nativeViewerPeerId(viewerClientId),
      });
      this.broadcastScreenMessage(stream, this.screenShareViewerCountMessage(stream));
      return;
    }
    if (notification.name === "notifyrespondjoinstreamrequest" || notification.name === "notifystreamsignaling") {
      const streamId = params.id || params.stream_id;
      if (!streamId) {
        this.logger.info({
          entryId: entry.id,
          target: formatTeamSpeakTarget(entry.target),
          notification: notification.name,
          hasStreamId: false,
        }, "Ignored TeamSpeak screen-share signaling without a stream id");
        return;
      }
      const targetKey = teamSpeakTargetKey(entry.target);
      const browserStream = notification.name === "notifystreamsignaling"
        ? [...this.screenStreams.values()].find((candidate) => candidate.targetKey === targetKey
          && candidate.source === "browser"
          && candidate.teamSpeakPublisherEntryId === entry.id
          && candidate.teamSpeakStreamId === streamId)
        : undefined;
      if (browserStream) {
        const viewerClientId = parseNumber(params.clid);
        if (!viewerClientId || !browserStream.nativeViewerClids.has(viewerClientId)) {
          this.logger.info({
            entryId: entry.id,
            target: formatTeamSpeakTarget(entry.target),
            notification: notification.name,
            teamSpeakStreamId: streamId,
            viewerClientId: viewerClientId ?? null,
            viewerRegistered: viewerClientId ? browserStream.nativeViewerClids.has(viewerClientId) : false,
          }, "Ignored TeamSpeak signaling for an unregistered browser-share viewer");
          return;
        }
        const payload = parseStreamSignalPayload(params.json || params.data || "");
        if (!payload) {
          this.logger.info({
            entryId: entry.id,
            target: formatTeamSpeakTarget(entry.target),
            notification: notification.name,
            teamSpeakStreamId: streamId,
            viewerClientId,
            hasSignalPayload: Boolean(params.json || params.data),
          }, "Ignored unparseable TeamSpeak browser-share signaling payload");
          return;
        }
        const signal = toBrowserScreenSignal(payload);
        if (!signal) {
          this.logger.info({
            entryId: entry.id,
            target: formatTeamSpeakTarget(entry.target),
            notification: notification.name,
            teamSpeakStreamId: streamId,
            viewerClientId,
            signalKind: payload.cmd,
          }, "Ignored unsupported TeamSpeak browser-share signaling kind");
          return;
        }
        const deliveredToBrowser = this.sendToEntry(browserStream.ownerEntryId, {
          type: "screenShareSignal",
          streamId: browserStream.streamId,
          fromPeerId: nativeViewerPeerId(viewerClientId),
          signal,
        });
        this.logger.info({
          entryId: entry.id,
          ownerEntryId: browserStream.ownerEntryId,
          target: formatTeamSpeakTarget(entry.target),
          streamId: browserStream.streamId,
          teamSpeakStreamId: streamId,
          viewerClientId,
          signalKind: signal.kind,
          deliveredToBrowser,
        }, deliveredToBrowser
          ? "Forwarded TeamSpeak screen-share signaling to browser owner"
          : "Could not forward TeamSpeak screen-share signaling because browser WebSocket is unavailable");
        return;
      }
      const stream = this.screenStreams.get(screenStreamKey(targetKey, streamId));
      if (!stream || stream.source !== "teamspeak" || !stream.viewerEntryIds.has(entry.id)) {
        this.logger.info({
          entryId: entry.id,
          target: formatTeamSpeakTarget(entry.target),
          notification: notification.name,
          teamSpeakStreamId: streamId,
          knownStreamSource: stream?.source ?? null,
          viewerJoined: stream?.viewerEntryIds.has(entry.id) ?? false,
        }, "Ignored TeamSpeak signaling that did not match an active native stream viewer");
        return;
      }
      const payload = notification.name === "notifyrespondjoinstreamrequest"
        ? { cmd: "offer", args: { offer: params.offer || "" } }
        : parseStreamSignalPayload(params.json || params.data || "");
      if (!payload) {
        this.logger.info({
          entryId: entry.id,
          target: formatTeamSpeakTarget(entry.target),
          notification: notification.name,
          teamSpeakStreamId: streamId,
          hasSignalPayload: Boolean(params.json || params.data || params.offer),
        }, "Ignored unparseable TeamSpeak native-share signaling payload");
        return;
      }
      const signal = toBrowserScreenSignal(payload);
      if (!signal) {
        this.logger.info({
          entryId: entry.id,
          target: formatTeamSpeakTarget(entry.target),
          notification: notification.name,
          teamSpeakStreamId: streamId,
          signalKind: payload.cmd,
        }, "Ignored unsupported TeamSpeak native-share signaling kind");
        return;
      }
      this.sendToEntry(entry.id, { type: "screenShareSignal", streamId, fromPeerId: stream.ownerPeerId, signal });
      this.logger.info({
        entryId: entry.id,
        target: formatTeamSpeakTarget(entry.target),
        streamId,
        signalKind: signal.kind,
      }, "Forwarded TeamSpeak native-share signaling to browser viewer");
    }
  }

}

function parseNumber(value: string | undefined): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function nativeViewerPeerId(clientId: number): string {
  return `ts-viewer-${clientId}`;
}

function parseNativeViewerPeerId(peerId: string): number | undefined {
  const match = /^ts-viewer-(\d+)$/.exec(peerId);
  if (!match) return undefined;
  return parseNumber(match[1]);
}

function buildTeamSpeakCommand(command: string, params: Record<string, string>): string {
  return [command, ...Object.entries(params).map(([key, value]) => `${key}=${escapeTeamSpeakValue(value)}`)].join(" ");
}

function parseStreamSignalPayload(raw: string): { cmd: string; args: Record<string, unknown> } | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || typeof value.cmd !== "string" || !isRecord(value.args)) return null;
    return { cmd: value.cmd, args: value.args };
  } catch {
    return null;
  }
}

function toBrowserScreenSignal(payload: { cmd: string; args: Record<string, unknown> }): ScreenSharePeerSignal | null {
  const args = payload.args;
  // TeamSpeak's native screen-share source wraps the initial SDP in a
  // `joinResponse` message after it accepts a viewer's join request. The
  // browser-side protocol uses the regular offer shape, so normalize it here
  // before forwarding it. Without this mapping the native source can accept a
  // viewer while the browser waits forever for its first SDP.
  if (payload.cmd === "joinResponse") {
    const decision = args.decision;
    if (decision === false || decision === 0 || decision === "0") return { kind: "close" };
    const sdp = typeof args.offer === "string" ? args.offer : typeof args.sdp === "string" ? args.sdp : "";
    return sdp ? { kind: "offer", sdp } : null;
  }
  if (payload.cmd === "offer" || payload.cmd === "reconnectOffer") {
    const sdp = typeof args.offer === "string" ? args.offer : typeof args.sdp === "string" ? args.sdp : "";
    return sdp ? { kind: "offer", sdp } : null;
  }
  if (payload.cmd === "answer") {
    const sdp = typeof args.answer === "string" ? args.answer : typeof args.sdp === "string" ? args.sdp : "";
    return sdp ? { kind: "answer", sdp } : null;
  }
  if (payload.cmd === "iceCandidate") {
    const candidate = typeof args.sdp === "string" ? args.sdp : typeof args.candidate === "string" ? args.candidate : "";
    if (!candidate) return null;
    return {
      kind: "iceCandidate",
      candidate,
      ...(typeof args.mid === "string" ? { sdpMid: args.mid } : {}),
      ...(typeof args.mLine === "number" ? { sdpMLineIndex: args.mLine } : {}),
    };
  }
  return null;
}

function escapeTeamSpeakValue(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/ /g, "\\s")
    .replace(/\//g, "\\/")
    .replace(/\|/g, "\\p")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
