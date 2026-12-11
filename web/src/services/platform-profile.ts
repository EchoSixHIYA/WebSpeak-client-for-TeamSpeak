/**
 * 平台判定（桌面 / 移动 / 壳）纯函数模块。
 *
 * 为什么存在这个模块：
 * - 平台一旦被误判成桌面，移动/壳端锁屏时会走"保持处理链"的新路径，真机上可能
 *   出现锁屏静音（对方听不到）；代价不对称，所以判定方向是"反向兜底"——无法证实
 *   是桌面就按移动处理。
 * - 早期方案用过 AudioContext 时钟比例（ΔctxTime / Δwall）做后台停摆判据，但合盖
 *   睡眠、context 关闭重建、浏览器时钟分化都会让这个比值失真，因此平台判定本身
 *   不依赖任何时钟比例，只读取一次性的前端信号。
 *
 * 判定顺序严格对齐 IMPLEMENTATION_CONTRACT.md §3 的六行表（短路返回）：
 *   1. 壳（127.0.0.1:3040 / Capacitor native / publicConfigMobile / UA 含 `; wv)`）
 *   2. 移动 UA（Android / iPhone / iPad / iPod / CriOS / FxiOS / EdgiOS / Mobile /
 *      HarmonyOS / OpenHarmony）
 *   3. iPad 桌面站指纹（platform === "MacIntel" 且 maxTouchPoints >= 1）
 *   4. 其他移动指纹（userAgentData.mobile === true，或 platform ∈ 移动平台集合）
 *   5. 明确桌面 UA（Windows NT / CrOS / X11; Linux x86_64|i686），或纯 MacIntel
 *      且 maxTouchPoints === 0（macOS Safari）
 *   6. 兜底：任何字段缺失或无法判定 → mobile
 *
 * 反向约束（同 §3 末段）：
 * - `maxTouchPoints` 不得单独作为移动依据（带触摸屏的 Windows 桌面会被误伤）；
 * - 本模块不复用 740px 视口口径 `isMobileViewport`（那是 away 逻辑的旧口径）。
 */

export type PlatformProfile = "desktop" | "mobile" | "shell";

export interface PlatformSignals {
  userAgent?: string | null;
  platform?: string | null;
  maxTouchPoints?: number | null;
  /** 形如 "127.0.0.1:3040" 或 "127.0.0.1"。 */
  locationHost?: string | null;
  capacitorNative?: boolean | null;
  /** 来自 /api/public-config 的 mobile 标记；无全局来源，由调用方合并进 signals。 */
  publicConfigMobile?: boolean | null;
  userAgentDataMobile?: boolean | null;
}

/** 移动 UA 关键字（§3 第 2 行，大小写不敏感）。 */
const MOBILE_UA_RE = /Android|iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS|Mobile|HarmonyOS|OpenHarmony/i;

/** 明确桌面 UA（§3 第 5 行）。 */
const DESKTOP_UA_RE = /Windows NT|CrOS|X11; Linux (x86_64|i686)/;

/** §3 第 4 行：platform 直报的移动平台集合。 */
const MOBILE_PLATFORMS = new Set(["iPhone", "iPad", "Android", "Linux armv7l", "Linux aarch64"]);

/**
 * 未实测 UA 变体（plan §10.3/§10.4，E4 真机清单验收）：
 * - iPad 微信/QQ 内置浏览器、鸿蒙原生浏览器、Samsung DeX、折叠屏展开态、
 *   TBS/X5 WebView 的真实 UA 尚未采集；其中部分可能不带 `; wv)` 也不含 Mobile，
 *   本模块只能靠 Android/HarmonyOS 关键字与 platform 指纹兜底，命中不了就落 mobile。
 * - `userAgentData.mobile` 为 Chromium 系非标准字段，Firefox/Safari 不提供；
 *   读取失败按 null 处理，不臆造 false。
 */

/**
 * 从 host 字符串里拆出主机与端口。
 * 仅覆盖本仓库实际场景（127.0.0.1:3040 / 127.0.0.1 / 带协议 URL）；IPv6 字面量
 * 未做处理（壳网关不存在该地址）。
 */
function parseHostPort(locationHost: string): { host: string; port: string | null } {
  if (/^[a-z]+:\/\//i.test(locationHost)) {
    try {
      const url = new URL(locationHost);
      return { host: url.hostname, port: url.port || null };
    } catch {
      return { host: "", port: null };
    }
  }
  const lastColon = locationHost.lastIndexOf(":");
  if (lastColon >= 0) {
    return { host: locationHost.slice(0, lastColon), port: locationHost.slice(lastColon + 1) };
  }
  return { host: locationHost, port: null };
}

/** §3 第 1 行：壳网关地址信号。 */
function isShellHost(locationHost: string): boolean {
  const { host, port } = parseHostPort(locationHost);
  return host === "127.0.0.1" && port === "3040";
}

/**
 * 纯函数：按 §3 表判定平台。
 * 所有字段缺失/类型不符都走兜底 mobile，绝不抛异常、绝不依赖浏览器副作用。
 */
export function resolvePlatform(signals: PlatformSignals): PlatformProfile {
  const {
    userAgent,
    platform,
    maxTouchPoints,
    locationHost,
    capacitorNative,
    publicConfigMobile,
    userAgentDataMobile,
  } = signals;

  // 1. 壳信号优先于 UA 文本：WebView 重载后 location 仍是最可靠的壳标记。
  const shellFromHost =
    typeof locationHost === "string" && locationHost.trim() !== "" && isShellHost(locationHost);
  const shellFromUa = typeof userAgent === "string" && userAgent.includes("; wv)");
  if (shellFromHost || capacitorNative === true || publicConfigMobile === true || shellFromUa) {
    return "shell";
  }

  // 2. 移动 UA。
  if (typeof userAgent === "string" && MOBILE_UA_RE.test(userAgent)) return "mobile";

  // 3. iPadOS 13+ 桌面站：UA 里既无 iPad 也无 Mobile，只能靠 MacIntel + 触摸点指纹。
  if (platform === "MacIntel" && typeof maxTouchPoints === "number" && maxTouchPoints >= 1) {
    return "mobile";
  }

  // 4. 其他移动指纹。userAgentData.mobile 是 Chromium 系非标准字段，Firefox/Safari 无此属性。
  if (userAgentDataMobile === true) return "mobile";
  if (typeof platform === "string" && MOBILE_PLATFORMS.has(platform)) return "mobile";

  // 5. 明确桌面：UA 命中 Windows NT / CrOS / X11 Linux；或纯 MacIntel 且无触摸点
  //    （macOS Safari，plan §3.1 反向约束 / 契约 §7 用例）。注意这里不能拿
  //    maxTouchPoints 单独判移动——带触摸屏的 Windows 桌面会被误伤。
  if (typeof userAgent === "string" && DESKTOP_UA_RE.test(userAgent)) return "desktop";
  if (platform === "MacIntel" && typeof maxTouchPoints === "number" && maxTouchPoints === 0) {
    return "desktop";
  }

  // 6. 兜底：判定失败 → mobile（不能证实是桌面就按移动处理）。
  return "mobile";
}

/** 安全读取：任何访问抛错都返回 null，Node / 无头环境下不炸。 */
function safeRead<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

/**
 * 读取浏览器全局信号（允许不纯）。全部经可选链 + try/catch + globalThis 判断，
 * 在 Node 环境下不抛异常；读不到的字段一律 null，由 resolvePlatform 兜底。
 *
 * `publicConfigMobile` 没有对应的浏览器全局变量（来自 /api/public-config），
 * 所以由调用方通过 `overrides` 传入；不传时保持 null（等价于"配置未知"），
 * 判定方向仍由 resolvePlatform 兜底到 mobile。
 */
export function readPlatformSignals(
  overrides?: Pick<PlatformSignals, "publicConfigMobile">,
): PlatformSignals {
  const g =
    typeof globalThis === "undefined"
      ? undefined
      : (globalThis as Record<string, unknown>);

  const navigatorRef = g?.navigator as
    | (Navigator & { userAgentData?: { mobile?: boolean } })
    | undefined;
  const locationRef = g?.location as { host?: string } | undefined;
  const windowRef = g?.window as { Capacitor?: { isNativePlatform?: () => boolean } } | undefined;

  let userAgent: string | null = null;
  let platform: string | null = null;
  let maxTouchPoints: number | null = null;
  let userAgentDataMobile: boolean | null = null;
  let locationHost: string | null = null;
  let capacitorNative: boolean | null = null;

  if (navigatorRef) {
    userAgent = safeRead(
      () => (typeof navigatorRef.userAgent === "string" ? navigatorRef.userAgent : null),
      null,
    );
    platform = safeRead(
      () => (typeof navigatorRef.platform === "string" ? navigatorRef.platform : null),
      null,
    );
    maxTouchPoints = safeRead(
      () =>
        typeof navigatorRef.maxTouchPoints === "number" &&
        Number.isFinite(navigatorRef.maxTouchPoints)
          ? navigatorRef.maxTouchPoints
          : null,
      null,
    );
    userAgentDataMobile = safeRead(
      () =>
        typeof navigatorRef.userAgentData?.mobile === "boolean"
          ? navigatorRef.userAgentData.mobile
          : null,
      null,
    );
  }

  if (locationRef) {
    locationHost = safeRead(
      () => (typeof locationRef.host === "string" ? locationRef.host : null),
      null,
    );
  }

  if (windowRef?.Capacitor?.isNativePlatform) {
    capacitorNative = safeRead(() => {
      const native = windowRef.Capacitor?.isNativePlatform?.();
      return typeof native === "boolean" ? native : null;
    }, null);
  }

  return {
    userAgent,
    platform,
    maxTouchPoints,
    locationHost,
    capacitorNative,
    publicConfigMobile:
      typeof overrides?.publicConfigMobile === "boolean" ? overrides.publicConfigMobile : null,
    userAgentDataMobile,
  };
}
