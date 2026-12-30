/**
 * VOX 语音激活状态机（纯函数、零外部依赖、仅在浏览器/Node 通用 TS 环境运行）。
 *
 * 为什么存在这个模块：
 * - 旧实现（useVoiceWebSocket.ts 的 voxGate）只取每帧前 256 个采样算 RMS（前 5.33ms），
 *   声音落在后半帧时会漏判；本模块默认对整帧全部采样计算 RMS，并允许调用方直接传入
 *   已算好的整帧 RMS（measuredRms）。
 * - 旧实现开门前直接丢弃音频，弱起音会被吞掉；本模块维护关门期间的预滚环形缓存，
 *   开门那一次 push 把门开之前的缓存帧一并交还调用方补发，并清空内部缓存避免重复补发。
 * - 旧实现只有一个阈值，容易在阈值附近抖动；本模块要求连续攻击帧确认开门，并用毫秒保持时间释放。
 * - 旧实现保持时间是按回调次数（VOX_HOLD = 15 帧）而不是毫秒；本模块按帧时长累计毫秒。
 * - 旧实现 1 帧攻击即开门，孤立键盘/鼠标敲击会误触发；本模块要求连续高电平帧累计达到
 *   attackConfirmMs 才开门。
 */

export interface VoiceActivationConfig {
  /** 开门 RMS 阈值（线性幅度 0..1），默认 0.008 */
  threshold?: number;
  /** 释放保持时间（毫秒），默认 350，限制在 [50, 3000] */
  holdMs?: number;
  /** 开门前预滚缓冲长度（毫秒），默认 240，限制在 [0, 400] */
  preRollMs?: number;
  /** 开门确认时间（毫秒），默认 40（需要连续高电平帧累计达到该时长才开门，滤除孤立键盘/鼠标敲击） */
  attackConfirmMs?: number;
}

export interface VoiceActivationFrameResult {
  /** 本帧是否属于说话传输段（true 时 frame 应当被编码发送；false 时只进入预滚缓存） */
  send: boolean;
  /**
   * 本帧若刚刚触发开门（从关门切换到开门的那一次 push 返回），这里包含在门开之前缓存的历史预滚帧
   * （按时间先后顺序，不包含本帧本身）；其他所有时刻返回空数组 []。
   */
  preRollFrames: Float32Array[];
  /** 当前门状态是否处于开启状态（供 UI 麦克风活动指示） */
  active: boolean;
}

export interface VoiceActivationController {
  /**
   * 推入一帧 PCM（任意非空长度，如 960 或 1024 采样），sampleRate 默认 48000。
   * measuredRms：若调用方已经算好整帧 RMS（>=0 的有限数），直接采用；未传或非法
   * （NaN/负数/Infinity）时内部对传入整帧全部采样计算 RMS，绝不只算前 256 个。
   */
  push(frame: Float32Array, sampleRate?: number, measuredRms?: number): VoiceActivationFrameResult;
  setThreshold(threshold: number): void;
  reset(): void;
}

const DEFAULT_SAMPLE_RATE = 48000;
const DEFAULT_THRESHOLD = 0.008;
const DEFAULT_HOLD_MS = 350;
const DEFAULT_PRE_ROLL_MS = 240;
const DEFAULT_ATTACK_CONFIRM_MS = 40;
const MIN_HOLD_MS = 50;
const MAX_HOLD_MS = 3000;
const MIN_PRE_ROLL_MS = 0;
const MAX_PRE_ROLL_MS = 400;
/** 预滚缓存帧数硬上限，防止异常小帧（如每帧几个采样）在 400ms 内撑爆内存。 */
const MAX_PRE_ROLL_FRAMES = 32;
/**
 * 毫秒比较的浮点容差：1024 采样 @48k 的帧时长是 21.333333333333332ms，
 * 3 帧累加得 63.99999999999999（期望 64）、15 帧累加后用 holdMs 320 相减剩 ~5.7e-14，
 * 严格 `>=` / `> 0` 会因浮点漂移晚一帧开门或多拖一帧尾音。
 */
const EPSILON_MS = 1e-6;

interface CachedFrame {
  samples: Float32Array;
  durationMs: number;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * 对整帧全部采样计算 RMS（线性幅度）。空帧返回 0；
 * 结果非有限（如采样含 NaN/Infinity）时返回 0，避免污染状态机比较。
 */
export function computeFrameRms(frame: Float32Array): number {
  const length = frame.length;
  if (length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < length; i++) {
    const sample = frame[i] ?? 0;
    sum += sample * sample;
  }
  const rms = Math.sqrt(sum / length);
  return Number.isFinite(rms) ? rms : 0;
}

export function createVoiceActivation(config: VoiceActivationConfig = {}): VoiceActivationController {
  const configuredThreshold = finiteNumber(config.threshold);
  let threshold = configuredThreshold !== null && configuredThreshold > 0
    ? configuredThreshold
    : DEFAULT_THRESHOLD;

  const configuredHold = finiteNumber(config.holdMs);
  const holdMs = configuredHold === null
    ? DEFAULT_HOLD_MS
    : clamp(configuredHold, MIN_HOLD_MS, MAX_HOLD_MS);

  const configuredPreRoll = finiteNumber(config.preRollMs);
  const preRollMs = configuredPreRoll === null
    ? DEFAULT_PRE_ROLL_MS
    : clamp(configuredPreRoll, MIN_PRE_ROLL_MS, MAX_PRE_ROLL_MS);

  const configuredAttack = finiteNumber(config.attackConfirmMs);
  const attackConfirmMs = configuredAttack === null
    ? DEFAULT_ATTACK_CONFIRM_MS
    : Math.max(0, configuredAttack);

  /** 门状态：false = 关门（closed），true = 开门（open）。 */
  let open = false;
  /** 关门态下的连续高电平累计时长（毫秒），只在关门态累计，低于开门阈值立即归零。 */
  let attackElapsedMs = 0;
  /** 开门态下的保持剩余时间（毫秒），只在开门态递减。 */
  let holdRemainingMs = 0;
  /** 预滚环形缓存（按时间先后顺序），只保存「已过去、未发送」的帧副本。 */
  let preRoll: CachedFrame[] = [];
  let preRollDurationMs = 0;

  function clearPreRoll(): void {
    preRoll = [];
    preRollDurationMs = 0;
  }

  function bufferClosedFrame(frame: Float32Array, dtMs: number): void {
    if (preRollMs <= 0) return;
    // 必须拷贝副本：调用方（采集 worklet/AudioWorklet 转发）可能复用同一个 Float32Array。
    preRoll.push({ samples: new Float32Array(frame), durationMs: dtMs });
    preRollDurationMs += dtMs;
    // 淘汰最早的帧直到总时长 <= preRollMs；至少保留最新 1 帧（即使单帧本身超过 preRollMs）。
    while (preRoll.length > 1 && preRollDurationMs > preRollMs) {
      const removed = preRoll.shift();
      if (removed) preRollDurationMs -= removed.durationMs;
    }
    if (preRollDurationMs < 0) preRollDurationMs = 0;
    // 帧数硬上限：超过 32 帧时丢弃最早的帧。
    while (preRoll.length > MAX_PRE_ROLL_FRAMES) {
      const removed = preRoll.shift();
      if (removed) preRollDurationMs -= removed.durationMs;
    }
    if (preRollDurationMs < 0) preRollDurationMs = 0;
  }

  function push(frame: Float32Array, sampleRate?: number, measuredRms?: number): VoiceActivationFrameResult {
    // 空帧：只返回当前状态快照，不推进任何计时器，也不进入预滚缓存。
    // 开门态收到空帧也不返回 send = true：避免集成侧对空帧编码出 0 字节包；active 仍反映当前门状态。
    if (frame.length === 0) {
      return { send: false, active: open, preRollFrames: [] };
    }

    const rateValue = finiteNumber(sampleRate);
    const rate = rateValue !== null && rateValue > 0 ? rateValue : DEFAULT_SAMPLE_RATE;
    const dtMs = (frame.length / rate) * 1000;

    const measured = finiteNumber(measuredRms);
    const rms = measured !== null && measured >= 0 ? measured : computeFrameRms(frame);

    if (open) {
      // 开门态：本帧总是发送（send = true），预滚为空。
      if (rms >= threshold) {
        // 达到/超过开门阈值的强音：刷新保持时间。
        // 低于开门阈值的帧不刷新保持时间，否则持续底噪会永远重置
        // holdRemainingMs，导致门永不关闭。
        holdRemainingMs = holdMs;
        return { send: true, active: true, preRollFrames: [] };
      }
      holdRemainingMs -= dtMs;
      // 用 EPSILON_MS 吸收浮点漂移：剩余量只剩 ~1e-14 正数时同样视为保持已耗尽。
      if (holdRemainingMs <= EPSILON_MS) {
        // 尾音帧约定：使保持时间耗尽的那一帧仍返回 send = true，保证最后一段尾音连续发出去；
        // 但 active = false 并在此帧把内部状态切回关门态，下一帧起按关门逻辑处理（进预滚、不发送）。
        // 本帧已经发送过，不重复写入预滚缓存（避免下次开门时把已发过的尾音再补发一次）。
        open = false;
        holdRemainingMs = 0;
        attackElapsedMs = 0;
        return { send: true, active: false, preRollFrames: [] };
      }
      return { send: true, active: true, preRollFrames: [] };
    }

    // 关门态
    if (rms >= threshold) {
      attackElapsedMs += dtMs;
      // 用 EPSILON_MS 吸收浮点漂移：3 × 21.333333333333332 = 63.99999999999999 应视为达到 64ms。
      if (attackElapsedMs + EPSILON_MS >= attackConfirmMs) {
        // 确认开门：把门开之前缓存的所有预滚帧副本交还调用方，并清空内部缓存防止重复补发。
        // 本帧是触发开门的当前帧，不含在 preRollFrames 里（调用方直接发送本帧）。
        open = true;
        holdRemainingMs = holdMs;
        attackElapsedMs = 0;
        const preRollFrames = preRoll.map(entry => entry.samples);
        clearPreRoll();
        return { send: true, active: true, preRollFrames };
      }
      // 候选帧（尚未达到 attackConfirmMs）：同样进入预滚，开门时会作为历史一并补发。
      bufferClosedFrame(frame, dtMs);
      return { send: false, active: false, preRollFrames: [] };
    }

    // 低于开门阈值：未开门前要求连续过阈值，立即重置攻击累计。
    attackElapsedMs = 0;
    bufferClosedFrame(frame, dtMs);
    return { send: false, active: false, preRollFrames: [] };
  }

  function setThreshold(next: number): void {
    const value = finiteNumber(next);
    if (value !== null && value > 0 && value !== threshold) {
      threshold = value;
      // 候选帧是在旧阈值下计算的，更新阈值后重新确认攻击时长。
      attackElapsedMs = 0;
    }
  }

  function reset(): void {
    open = false;
    attackElapsedMs = 0;
    holdRemainingMs = 0;
    clearPreRoll();
  }

  return { push, setThreshold, reset };
}
