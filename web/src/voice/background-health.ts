/**
 * 后台健康校验纯函数模块（桌面最小化保持处理链的事后判据）。
 *
 * 为什么存在这个模块：
 * - 早期方案用过 AudioContext 时钟比例（ΔctxTime / Δwall）判断后台是否停摆，但合盖
 *   睡眠、context 关闭重建、浏览器时钟分化都会让比值失真；v4.1 起改用 RTP 采样增量，
 *   本模块就是这套判据的纯函数部分。
 * - E1 实测（Chrome 158 / Edge 158，122 个样本）确认字段归属不可交叉读取：
 *   `packetsSent` / `bytesSent` 只在 `outbound-rtp` 上；`totalSamplesDuration` /
 *   `totalAudioEnergy` 只在 `media-source` 上（outbound-rtp 上这两项恒为 null）。
 *   跨读就是 bug。
 *
 * 判据语义（IMPLEMENTATION_CONTRACT.md §4，六个分支一个不少）：
 *   1. contextState !== "running" 或 trackState !== "live" 或 trackMuted === true
 *      → context-or-track，degrade=true（唯一允许降级的条件）
 *   2. 上下文字段缺失（contextState / trackState 为 null）→ healthy，fail-open，
 *      不误降级（缺证据时按健康处理，避免误切原始轨）
 *   3. ΔpacketsSent 任一侧为 null → healthy，fail-open
 *   4. ΔpacketsSent === 0 → no-rtp，networkSuspect=true（网络可疑，不动降噪）
 *   5. ΔpacketsSent > 0 且 ΔtotalSamplesDuration 可得且 === 0 → no-samples
 *   6. 其他 → healthy
 */

export type BackgroundHealthReason = "healthy" | "context-or-track" | "no-rtp" | "no-samples";

export interface MediaCounters {
  /** 仅 outbound-rtp。 */
  packetsSent: number | null;
  /** 仅 outbound-rtp。 */
  bytesSent: number | null;
  /** 仅 media-source。 */
  totalSamplesDuration: number | null;
  /** 仅 media-source。 */
  totalAudioEnergy: number | null;
}

export interface BackgroundHealthInput {
  /** hidden 时取的基线样本。 */
  before: MediaCounters;
  /** visible 时取的复测样本。 */
  after: MediaCounters;
  /** AudioContext.state；null 表示取不到，走 fail-open。 */
  contextState?: string | null;
  /** 采集轨 readyState；null 表示取不到，走 fail-open。 */
  trackState?: string | null;
  /** 采集轨 muted；true 视为上下文/轨异常。 */
  trackMuted?: boolean | null;
  /** 两次采样之间的墙钟毫秒数，仅用于记录，不参与判定。 */
  wallMs?: number | null;
}

export interface BackgroundHealthReport {
  reason: BackgroundHealthReason;
  /** 是否允许切回系统原始输入（仅 context-or-track 为 true）。 */
  degrade: boolean;
  /** 网络可疑（no-rtp）；与降噪降级严格区分。 */
  networkSuspect: boolean;
  /** 复测增量；任一侧为 null 的字段保持 null。 */
  delta: MediaCounters;
  wallMs: number | null;
}

/** 只接受有限数值；缺失/NaN/Infinity 一律 null，不臆造 0。 */
function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** 两次采样增量；任一侧为 null → null（不拿 0 补位）。 */
function diff(before: number | null, after: number | null): number | null {
  if (before === null || after === null) return null;
  return after - before;
}

/**
 * 汇总一次 getStats() 报告里的音频条目。
 * 字段归属严格按 §4：outbound-rtp 读包/字节，media-source 读时长/能量；
 * 非 audio 条目直接跳过，不跨类型取值。
 */
export function summarizeStats(entries: Iterable<Record<string, unknown>>): MediaCounters {
  const counters: MediaCounters = {
    packetsSent: null,
    bytesSent: null,
    totalSamplesDuration: null,
    totalAudioEnergy: null,
  };

  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const kind = entry.kind ?? entry.mediaType;
    if (kind !== "audio") continue;

    if (entry.type === "outbound-rtp") {
      const packets = finiteNumber(entry.packetsSent);
      if (packets !== null) counters.packetsSent = packets;
      const bytes = finiteNumber(entry.bytesSent);
      if (bytes !== null) counters.bytesSent = bytes;
    } else if (entry.type === "media-source") {
      const duration = finiteNumber(entry.totalSamplesDuration);
      if (duration !== null) counters.totalSamplesDuration = duration;
      const energy = finiteNumber(entry.totalAudioEnergy);
      if (energy !== null) counters.totalAudioEnergy = energy;
    }
  }

  return counters;
}

function healthyReport(delta: MediaCounters, wallMs: number | null): BackgroundHealthReport {
  return { reason: "healthy", degrade: false, networkSuspect: false, delta, wallMs };
}

/**
 * 按 §4 六行表判定后台健康度。
 * 缺证据一律 fail-open 返回 healthy，不做降级推断。
 */
export function evaluateBackgroundHealth(input: BackgroundHealthInput): BackgroundHealthReport {
  const { before, after, contextState, trackState, trackMuted, wallMs } = input;

  const delta: MediaCounters = {
    packetsSent: diff(before.packetsSent, after.packetsSent),
    bytesSent: diff(before.bytesSent, after.bytesSent),
    totalSamplesDuration: diff(before.totalSamplesDuration, after.totalSamplesDuration),
    totalAudioEnergy: diff(before.totalAudioEnergy, after.totalAudioEnergy),
  };

  const wallMsOut = typeof wallMs === "number" && Number.isFinite(wallMs) ? wallMs : null;

  // 2. 上下文字段缺失 → healthy（fail-open，优先于显式异常判定）。
  if (contextState == null || trackState == null) {
    return healthyReport(delta, wallMsOut);
  }

  // 1. 上下文/轨明确异常 → 唯一允许降级的条件。
  if (contextState !== "running" || trackState !== "live" || trackMuted === true) {
    return {
      reason: "context-or-track",
      degrade: true,
      networkSuspect: false,
      delta,
      wallMs: wallMsOut,
    };
  }

  // 3. ΔpacketsSent 任一侧取不到 → healthy（fail-open）。
  if (delta.packetsSent === null) {
    return healthyReport(delta, wallMsOut);
  }

  // 4. 包增量为 0：包没发出去，按网络可疑处理，不动降噪。
  if (delta.packetsSent === 0) {
    return { reason: "no-rtp", degrade: false, networkSuspect: true, delta, wallMs: wallMsOut };
  }

  // 5. 包在发但采集时长没涨：处理链/采集侧停摆；时长字段不可得时不判这条。
  if (delta.packetsSent > 0 && delta.totalSamplesDuration !== null && delta.totalSamplesDuration === 0) {
    return { reason: "no-samples", degrade: false, networkSuspect: false, delta, wallMs: wallMsOut };
  }

  // 6. 其他 → healthy。
  return healthyReport(delta, wallMsOut);
}
