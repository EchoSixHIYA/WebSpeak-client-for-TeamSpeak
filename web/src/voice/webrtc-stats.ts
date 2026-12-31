/**
 * WebRTC getStats() 快照解析纯函数模块（零外部依赖、不触碰 DOM/Node API）。
 *
 * 为什么存在这个模块：
 * - 客户端质量监测需要把 RTCStatsReport 里散落的候选对、本地候选、inbound/outbound-rtp、
 *   remote-inbound-rtp 聚合成一个稳定、可序列化的快照，并在连续采样间计算增量窗口丢包率。
 * - 隐私要求：输出快照只包含聚合数值与 transport 枚举字符串，绝不携带 ip / address /
 *   candidate / id 等原始候选信息。
 * - 健壮性要求：输入可以是标准 RTCStatsReport（Map 风格 forEach，回调参数顺序
 *   (value, key, map)）、普通对象字典或数组，也可以是 null/undefined/垃圾值；解析过程绝不 throw。
 *
 * 数值约定：
 * - 毫秒类字段（rttMs / roundTripTimeMs / jitterMs）保留 2 位小数；
 * - availableOutgoingBitrateKbps 保留 1 位小数；
 * - 百分比字段（packetLossPercent / fractionLostPercent）clamp 到 [0, 100] 后保留 2 位小数；
 * - 缺失/非有限/不该为负却为负的字段一律返回 null 或文档规定的默认值，不臆造数据。
 */

export type WebRtcTransportKind = "host" | "srflx" | "prflx" | "relay" | "unknown";

export interface WebRtcMediaStatsSnapshot {
  timestamp: number;
  transport: WebRtcTransportKind;
  rttMs: number | null;
  availableOutgoingBitrateKbps: number | null;
  inbound: {
    packetsReceived: number;
    packetsLost: number;
    /** 优先增量窗口丢包率；无差值可用时用累计；分母 <= 0 时 null。 */
    packetLossPercent: number | null;
    jitterMs: number | null;
    concealedSamples: number | null;
    concealmentEvents: number | null;
    totalAudioEnergy: number | null;
  } | null;
  outbound: {
    packetsSent: number;
    retransmittedPacketsSent: number | null;
  } | null;
  remoteInbound: {
    packetsLost: number | null;
    /** 有 fractionLost 时直接取它的百分比；否则用 packetsLost / 本地 packetsSent 粗略估算；都不行则 null。 */
    packetLossPercent: number | null;
    roundTripTimeMs: number | null;
    /**
     * 浏览器 getStats 通常返回 0..1 的比例；兼容直接提供 8 位 RTCP 原始值（>1）的报告。
     */
    fractionLostPercent: number | null;
  } | null;
}

type StatRecord = Record<string, unknown>;

interface StatEntry {
  id: string;
  record: StatRecord;
}

function isRecord(value: unknown): value is StatRecord {
  return typeof value === "object" && value !== null;
}

/** 只接受有限数值；缺失/NaN/Infinity 一律 null。 */
function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** 非负有限数值；负数/非有限/缺失一律 null。 */
function nonNegativeNumber(value: unknown): number | null {
  const numeric = finiteNumber(value);
  return numeric !== null && numeric >= 0 ? numeric : null;
}

/** 非负有限整数（向下截断）；不合法返回 fallback。 */
function nonNegativeInt(value: unknown, fallback: number | null = null): number | null {
  const numeric = nonNegativeNumber(value);
  return numeric === null ? fallback : Math.trunc(numeric);
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  const scaled = value * factor;
  return Number.isFinite(scaled) ? Math.round(scaled) / factor : value;
}

function secondsToMs(value: unknown): number | null {
  const seconds = nonNegativeNumber(value);
  const ms = seconds === null ? NaN : seconds * 1_000;
  return Number.isFinite(ms) ? roundTo(ms, 2) : null;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = value < 0 ? 0 : value > 100 ? 100 : value;
  return roundTo(clamped, 2);
}

function attempt<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

function typeOf(record: StatRecord): string {
  try {
    const type = record.type;
    return typeof type === "string" ? type : "";
  } catch {
    return "";
  }
}

/**
 * 统一迭代三种 report 形式：Map 风格 forEach（RTCStatsReport）、普通对象字典、数组。
 * 逐条包装，坏条目（非对象/读取即抛错）直接跳过，绝不向外抛出。
 */
function collectEntries(report: unknown): StatEntry[] {
  const entries: StatEntry[] = [];

  const add = (key: unknown, value: unknown): void => {
    try {
      if (!isRecord(value)) return;
      const record = value as StatRecord;
      const recordId = typeof record.id === "string" && record.id.length > 0 ? record.id : null;
      const keyId = typeof key === "string" && key.length > 0 ? key : null;
      entries.push({ id: recordId ?? keyId ?? "", record });
    } catch {
      // 读取 id 即抛错的坏条目：跳过
    }
  };

  try {
    if (report === null || report === undefined) return entries;
    if (Array.isArray(report)) {
      for (let i = 0; i < report.length; i++) {
        try {
          add(String(i), report[i]);
        } catch {
          // 跳过坏条目
        }
      }
      return entries;
    }
    if (typeof report !== "object") return entries;

    const maybeForEach = (report as { forEach?: unknown }).forEach;
    if (typeof maybeForEach === "function") {
      // Map.prototype.forEach 的回调参数顺序是 (value, key, map)，不是 (key, value)。
      try {
        (maybeForEach as (this: unknown, callback: (value: unknown, key: unknown, map: unknown) => void) => void)
          .call(report, (value: unknown, key: unknown) => {
            add(key, value);
          });
      } catch {
        // RTCStatsReport 自定义迭代抛错：保留已收集的条目
      }
      return entries;
    }

    const dictionary = report as Record<string, unknown>;
    for (const key of Object.keys(dictionary)) {
      try {
        add(key, dictionary[key]);
      } catch {
        // 读取属性即抛错的条目：跳过
      }
    }
  } catch {
    // 绝不向外抛出
  }
  return entries;
}

function resolveTimestamp(entries: StatEntry[]): number {
  for (const entry of entries) {
    try {
      const ts = entry.record.timestamp;
      if (typeof ts === "number" && Number.isFinite(ts)) return ts;
    } catch {
      // 跳过读 timestamp 抛错的条目
    }
  }
  return Date.now();
}

function mediaKind(record: StatRecord): string | null {
  return attempt(() => {
    const kind = record.kind ?? record.mediaType;
    return typeof kind === "string" && kind.length > 0 ? kind : null;
  }, null);
}

function looksLikeAudio(record: StatRecord): boolean {
  try {
    return record.audioLevel !== undefined
      || record.concealedSamples !== undefined
      || record.totalAudioEnergy !== undefined
      || record.totalSamplesReceived !== undefined;
  } catch {
    return false;
  }
}

/**
 * 在指定 type 的条目里挑选音频条目：
 * 1. 明确 kind/mediaType === "audio" 的优先；
 * 2. 否则从未标记媒体类型的条目中寻找音频特征字段；
 * 3. 否则仅当该 type 只有一条未标记媒体类型的条目时采用它；
 * 4. 多条又无任何音频线索时返回 null，不瞎猜。
 */
function selectAudioEntry(entries: StatEntry[], type: string): StatEntry | null {
  const candidates = entries.filter(entry => typeOf(entry.record) === type);
  if (candidates.length === 0) return null;
  const explicit = candidates.find(entry => mediaKind(entry.record) === "audio");
  if (explicit) return explicit;
  const untyped = candidates.filter(entry => mediaKind(entry.record) === null);
  const audioLike = untyped.find(entry => looksLikeAudio(entry.record));
  if (audioLike) return audioLike;
  if (untyped.length === 1) return untyped[0] ?? null;
  return null;
}

/**
 * 选择当前生效的候选对（优先级从高到低）：
 * 1. transport.selectedCandidatePairId 精确指向的 candidate-pair（W3C 权威来源；ICE restart 后
 *    残留的旧 nominated 候选对不会盖过它）；
 * 2. nominated === true 且 state === "succeeded" 的（多个时优先 selected === true，否则取第一个）；
 * 3. 任一 nominated === true（不要求 state，兼容缺 state 的精简报告）；
 * 4. 任一 selected === true；
 * 5. 兜底：全局恰好只有一个 state === "succeeded" 的 candidate-pair 才采用，否则 null（不瞎猜）。
 */
function findSelectedPair(entries: StatEntry[]): StatEntry | null {
  const pairs = entries.filter(entry => typeOf(entry.record) === "candidate-pair");
  if (pairs.length === 0) return null;

  for (const transport of entries) {
    if (typeOf(transport.record) !== "transport") continue;
    const pairId = transport.record.selectedCandidatePairId;
    if (typeof pairId !== "string" || pairId.length === 0) continue;
    const pair = pairs.find(entry => entry.id === pairId);
    if (pair) return pair;
  }

  const nominatedSucceeded = pairs.filter(entry =>
    entry.record.nominated === true && entry.record.state === "succeeded");
  if (nominatedSucceeded.length > 0) {
    return nominatedSucceeded.find(entry => entry.record.selected === true) ?? nominatedSucceeded[0] ?? null;
  }

  const nominated = pairs.filter(entry => entry.record.nominated === true);
  if (nominated.length > 0) {
    return nominated.find(entry => entry.record.selected === true) ?? nominated[0] ?? null;
  }

  const selected = pairs.find(entry => entry.record.selected === true);
  if (selected) return selected;

  const succeeded = pairs.filter(entry => entry.record.state === "succeeded");
  if (succeeded.length === 1) return succeeded[0] ?? null;
  return null;
}

const TRANSPORT_KINDS: Readonly<Record<string, WebRtcTransportKind>> = {
  host: "host",
  srflx: "srflx",
  prflx: "prflx",
  relay: "relay",
};

function resolveTransport(entries: StatEntry[], pair: StatEntry | null): WebRtcTransportKind {
  if (!pair) return "unknown";
  const localCandidateId = pair.record.localCandidateId;
  if (typeof localCandidateId !== "string" || localCandidateId.length === 0) return "unknown";
  const local = entries.find(entry =>
    typeOf(entry.record) === "local-candidate" && entry.id === localCandidateId);
  if (!local) return "unknown";
  const candidateType = local.record.candidateType;
  if (typeof candidateType !== "string") return "unknown";
  // 只映射白名单枚举，绝不把原始 candidateType 字符串透传出去。
  if (Object.prototype.hasOwnProperty.call(TRANSPORT_KINDS, candidateType)) {
    return TRANSPORT_KINDS[candidateType] ?? "unknown";
  }
  return "unknown";
}

function resolveRttMs(entries: StatEntry[], pair: StatEntry | null): number | null {
  if (pair) {
    const fromPair = secondsToMs(pair.record.currentRoundTripTime);
    if (fromPair !== null) return fromPair;
  }
  const remote = selectAudioEntry(entries, "remote-inbound-rtp");
  if (remote) {
    const fromRemote = secondsToMs(remote.record.roundTripTime);
    if (fromRemote !== null) return fromRemote;
  }
  return null;
}

function resolveBitrateKbps(pair: StatEntry | null): number | null {
  if (!pair) return null;
  const bps = nonNegativeNumber(pair.record.availableOutgoingBitrate);
  if (bps === null) return null;
  return roundTo(bps / 1000, 1);
}

function parseInbound(
  entries: StatEntry[],
  previous: WebRtcMediaStatsSnapshot | null | undefined,
): WebRtcMediaStatsSnapshot["inbound"] {
  const entry = selectAudioEntry(entries, "inbound-rtp");
  if (!entry) return null;
  const record = entry.record;

  const packetsReceived = nonNegativeInt(record.packetsReceived, 0) ?? 0;
  // WebRTC 的 packetsLost 理论非负，但实现里偶见负值，统一 clamp 到 >= 0 的整数。
  const packetsLost = nonNegativeInt(record.packetsLost, 0) ?? 0;

  let prevInbound: WebRtcMediaStatsSnapshot["inbound"] = null;
  try {
    prevInbound = previous && typeof previous === "object" ? previous.inbound ?? null : null;
  } catch {
    prevInbound = null;
  }

  let packetLossPercent: number | null = null;
  let usedDelta = false;

  if (
    prevInbound
    && Number.isFinite(prevInbound.packetsReceived)
    && Number.isFinite(prevInbound.packetsLost)
    && packetsReceived >= prevInbound.packetsReceived
    && packetsLost >= prevInbound.packetsLost
  ) {
    // 增量窗口：两次采样之间的丢包率更能反映当前网络质量。
    // 不要求 packetsReceived 严格增加：dReceived === 0 && dLost > 0 的「停滞但持续丢包」窗口
    // 应报 100%（分子分母都在窗口内），退回累计率会被历史收包数稀释。
    // 计数回退（会话重建）或窗口内两计数都没动（dReceived + dLost === 0）才回退累计率。
    const dReceived = packetsReceived - prevInbound.packetsReceived;
    const dLost = packetsLost - prevInbound.packetsLost;
    const denominator = dReceived + dLost;
    if (denominator > 0) {
      packetLossPercent = clampPercent((dLost / denominator) * 100);
      usedDelta = true;
    }
  }
  if (!usedDelta) {
    // 回退累计丢包率。
    const denominator = packetsReceived + packetsLost;
    packetLossPercent = denominator > 0
      ? clampPercent((packetsLost / denominator) * 100)
      : null;
  }

  return {
    packetsReceived,
    packetsLost,
    packetLossPercent,
    jitterMs: secondsToMs(record.jitter),
    concealedSamples: nonNegativeNumber(record.concealedSamples),
    concealmentEvents: nonNegativeNumber(record.concealmentEvents),
    totalAudioEnergy: nonNegativeNumber(record.totalAudioEnergy),
  };
}

function parseOutbound(entries: StatEntry[]): WebRtcMediaStatsSnapshot["outbound"] {
  const entry = selectAudioEntry(entries, "outbound-rtp");
  if (!entry) return null;
  const record = entry.record;
  return {
    packetsSent: nonNegativeInt(record.packetsSent, 0) ?? 0,
    retransmittedPacketsSent: nonNegativeInt(record.retransmittedPacketsSent, null),
  };
}

/**
 * libwebrtc 将 RTCP 的 8 位定点丢包率归一化为 getStats 的 0..1 小数。
 * 有些精简报告仍提供原始定点数；大于 1 且不超过 255 时兼容该格式。
 */
function fractionLostToPercent(value: unknown): number | null {
  const fraction = nonNegativeNumber(value);
  if (fraction === null || fraction > 255) return null;
  return clampPercent((fraction <= 1 ? fraction : fraction / 256) * 100);
}

function parseRemoteInbound(
  entries: StatEntry[],
  outbound: WebRtcMediaStatsSnapshot["outbound"],
): WebRtcMediaStatsSnapshot["remoteInbound"] {
  const entry = selectAudioEntry(entries, "remote-inbound-rtp");
  if (!entry) return null;
  const record = entry.record;

  const packetsLost = nonNegativeInt(record.packetsLost, null);
  const fractionLostPercent = fractionLostToPercent(record.fractionLost);
  let packetLossPercent: number | null = null;
  if (fractionLostPercent !== null) {
    packetLossPercent = fractionLostPercent;
  } else if (packetsLost !== null && outbound && outbound.packetsSent > 0) {
    // remote-inbound-rtp 只有对端累计丢包数、没有对端收包数：
    // 以本地 outbound-rtp.packetsSent 作分母做粗略估算（重传会让分母略大、结果略低估，仅供趋势参考）。
    packetLossPercent = clampPercent((packetsLost / outbound.packetsSent) * 100);
  }

  return {
    packetsLost,
    packetLossPercent,
    roundTripTimeMs: secondsToMs(record.roundTripTime),
    fractionLostPercent,
  };
}

export function parseWebRtcStats(
  report: unknown,
  previous?: WebRtcMediaStatsSnapshot | null,
): WebRtcMediaStatsSnapshot {
  const entries = collectEntries(report);
  const pair = attempt(() => findSelectedPair(entries), null);
  const transport = attempt(() => resolveTransport(entries, pair), "unknown" as WebRtcTransportKind);
  const inbound = attempt(() => parseInbound(entries, previous), null);
  const outbound = attempt(() => parseOutbound(entries), null);
  const remoteInbound = attempt(() => parseRemoteInbound(entries, outbound), null);
  const rttMs = attempt(() => resolveRttMs(entries, pair), null);
  const availableOutgoingBitrateKbps = attempt(() => resolveBitrateKbps(pair), null);
  const timestamp = attempt(() => resolveTimestamp(entries), Date.now());

  return {
    timestamp,
    transport,
    rttMs,
    availableOutgoingBitrateKbps,
    inbound,
    outbound,
    remoteInbound,
  };
}