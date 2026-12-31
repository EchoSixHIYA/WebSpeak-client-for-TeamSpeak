/**
 * Optional semantic theme tokens for open skin packages.
 *
 * theme.json is intentionally limited to appearance values. It is compiled to
 * custom properties scoped to one skin id; it cannot contain selectors, URLs,
 * scripts, layout rules, or protected control overrides.
 */
export const SKIN_THEME_SCHEMA_VERSION = 1 as const;
export const SKIN_THEME_MAX_BYTES = 16 * 1024;

export type SkinThemeColorToken =
  | "canvas"
  | "surface"
  | "surfaceRaised"
  | "field"
  | "textPrimary"
  | "textSecondary"
  | "textTertiary"
  | "border"
  | "borderStrong"
  | "accent"
  | "accentHover"
  | "onAccent"
  | "accentSoft"
  | "success"
  | "warning"
  | "danger"
  | "info";

export type SkinThemeDimensionToken =
  | "radiusControl"
  | "radiusCard"
  | "radiusOverlay"
  | "spaceBase";

export interface SkinThemeDocument {
  schemaVersion: typeof SKIN_THEME_SCHEMA_VERSION;
  color?: Partial<Record<SkinThemeColorToken, string>>;
  dimension?: Partial<Record<SkinThemeDimensionToken, string>>;
  fontFamily?: string;
}

export class SkinThemeTokenError extends Error {
  constructor(message: string, readonly code = "SKIN_THEME_INVALID") {
    super(message);
    this.name = "SkinThemeTokenError";
  }
}

const COLOR_TOKENS: readonly SkinThemeColorToken[] = Object.freeze([
  "canvas", "surface", "surfaceRaised", "field",
  "textPrimary", "textSecondary", "textTertiary",
  "border", "borderStrong",
  "accent", "accentHover", "onAccent", "accentSoft",
  "success", "warning", "danger", "info",
]);

const DIMENSION_TOKENS: readonly SkinThemeDimensionToken[] = Object.freeze([
  "radiusControl", "radiusCard", "radiusOverlay", "spaceBase",
]);

const COLOR_TOKEN_SET = new Set<string>(COLOR_TOKENS);
const DIMENSION_TOKEN_SET = new Set<string>(DIMENSION_TOKENS);
const SKIN_ID_PATTERN = /^[a-z0-9](?:[a-z0-9.-]{0,78}[a-z0-9])?$/i;
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_COLOR = /^rgba?\(\s*(?:\d{1,3}|(?:\d{1,3}%)|none)(?:\s*[,\s]\s*(?:\d{1,3}|(?:\d{1,3}%)|none)){2}(?:\s*[,/]\s*(?:0|1|0?\.\d+|\d{1,3}%|none))?\s*\)$/i;
const HSL_COLOR = /^hsla?\(\s*(?:\d{1,3}(?:\.\d+)?(?:deg|rad|turn)?|none)(?:\s*[,\s]\s*(?:\d{1,3}%|none)){2}(?:\s*[,/]\s*(?:0|1|0?\.\d+|\d{1,3}%|none))?\s*\)$/i;
const DIMENSION_VALUE = /^(?:0|\d+(?:\.\d+)?(?:px|rem|em))$/i;
const FONT_FAMILY_VALUE = /^[\p{L}\p{N}\s,'"._-]+(?:\s*,\s*[\p{L}\p{N}\s,'"._-]+)*$/u;

const COLOR_VARIABLES: Record<SkinThemeColorToken, readonly string[]> = {
  canvas: ["--ws-color-canvas", "--ws-page-bg", "--surface-0"],
  surface: ["--ws-color-surface", "--ws-surface-1", "--surface-1"],
  surfaceRaised: ["--ws-color-surface-raised", "--ws-surface-raised", "--surface-raised"],
  field: ["--ws-color-field", "--ws-surface-2", "--surface-2"],
  textPrimary: ["--ws-color-text-primary", "--ws-text", "--text-primary"],
  textSecondary: ["--ws-color-text-secondary", "--ws-text-muted", "--text-muted"],
  textTertiary: ["--ws-color-text-tertiary", "--ws-text-tertiary"],
  border: ["--ws-color-border", "--ws-border", "--border"],
  borderStrong: ["--ws-color-border-strong", "--ws-border-strong"],
  accent: ["--ws-color-accent", "--ws-accent", "--accent"],
  accentHover: ["--ws-color-accent-hover", "--ws-accent-hover"],
  onAccent: ["--ws-color-on-accent", "--ws-on-accent"],
  accentSoft: ["--ws-color-accent-soft", "--ws-accent-soft"],
  success: ["--ws-color-success", "--ws-success", "--success"],
  warning: ["--ws-color-warning", "--ws-warning", "--warning"],
  danger: ["--ws-color-danger", "--ws-danger", "--danger"],
  info: ["--ws-color-info", "--ws-info", "--info"],
};

const DIMENSION_VARIABLES: Record<SkinThemeDimensionToken, readonly string[]> = {
  radiusControl: ["--ws-radius-control"],
  radiusCard: ["--ws-radius-card"],
  radiusOverlay: ["--ws-radius-overlay"],
  spaceBase: ["--ws-space-base"],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function reject(message: string, code = "SKIN_THEME_TOKEN_INVALID"): never {
  throw new SkinThemeTokenError(message, code);
}

function assertBoundedString(value: unknown, field: string, max: number): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    reject(`${field} must be a non-empty string shorter than ${max + 1} characters.`);
  }
}

function validateColor(value: string, field: string): void {
  if (value.length > 96
    || /[<>{};\\]|url\s*\(|expression\s*\(|@import|javascript:|data:/i.test(value)
    || (!HEX_COLOR.test(value) && !RGB_COLOR.test(value) && !HSL_COLOR.test(value) && value !== "transparent")) {
    reject(`${field} must be a hex, rgb(), rgba(), hsl(), hsla(), or transparent color.`);
  }
}

function validateDimension(value: string, field: string): void {
  if (value.length > 24 || !DIMENSION_VALUE.test(value)) {
    reject(`${field} must be a finite px, rem, em, or zero dimension.`);
  }
  const number = Number.parseFloat(value);
  if (!Number.isFinite(number) || number < 0 || number > 128) {
    reject(`${field} is outside the supported range.`);
  }
}

function validateFontFamily(value: string): void {
  if (value.length > 320
    || /[<>{};\\/]|url\s*\(|expression\s*\(|@import|javascript:|data:|var\s*\(/i.test(value)
    || !FONT_FAMILY_VALUE.test(value)) {
    reject("fontFamily must contain only local font family names and commas.");
  }
}

export function parseSkinThemeJson(text: string): SkinThemeDocument {
  if (typeof text !== "string" || !text || text.length > SKIN_THEME_MAX_BYTES) {
    throw new SkinThemeTokenError("theme.json must be a non-empty file smaller than 16 KiB.", "SKIN_THEME_SIZE");
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SkinThemeTokenError("theme.json must contain valid JSON.", "SKIN_THEME_JSON");
  }

  if (!isRecord(raw)) reject("theme.json must be a JSON object.");
  const allowedTopLevel = new Set(["schemaVersion", "color", "dimension", "fontFamily"]);
  for (const key of Object.keys(raw)) {
    if (!allowedTopLevel.has(key)) reject(`theme.json contains an unsupported field: ${key}.`);
  }
  if (raw.schemaVersion !== SKIN_THEME_SCHEMA_VERSION) {
    reject("theme.json schemaVersion must be 1.", "SKIN_THEME_SCHEMA_UNSUPPORTED");
  }

  const document: SkinThemeDocument = { schemaVersion: SKIN_THEME_SCHEMA_VERSION };

  if (raw.color !== undefined) {
    if (!isRecord(raw.color)) reject("theme.json color must be an object.");
    for (const [key, value] of Object.entries(raw.color)) {
      if (!COLOR_TOKEN_SET.has(key)) reject(`Unsupported color token: ${key}.`);
      assertBoundedString(value, `color.${key}`, 96);
      validateColor(value, `color.${key}`);
    }
    document.color = Object.freeze({ ...raw.color }) as SkinThemeDocument["color"];
  }

  if (raw.dimension !== undefined) {
    if (!isRecord(raw.dimension)) reject("theme.json dimension must be an object.");
    for (const [key, value] of Object.entries(raw.dimension)) {
      if (!DIMENSION_TOKEN_SET.has(key)) reject(`Unsupported dimension token: ${key}.`);
      assertBoundedString(value, `dimension.${key}`, 24);
      validateDimension(value, `dimension.${key}`);
    }
    document.dimension = Object.freeze({ ...raw.dimension }) as SkinThemeDocument["dimension"];
  }

  if (raw.fontFamily !== undefined) {
    assertBoundedString(raw.fontFamily, "fontFamily", 320);
    validateFontFamily(raw.fontFamily);
    document.fontFamily = raw.fontFamily;
  }

  if (!document.color && !document.dimension && !document.fontFamily) {
    reject("theme.json must define at least one supported token.");
  }

  return Object.freeze(document);
}

function declaration(variable: string, value: string): string {
  return `  ${variable}: ${value};`;
}

/** Compile validated tokens into a skin-scoped custom-property block. */
export function compileSkinThemeCss(skinId: string, theme: SkinThemeDocument): string {
  if (!SKIN_ID_PATTERN.test(skinId)) {
    throw new SkinThemeTokenError("Refusing to compile theme tokens for an unsafe skin id.", "SKIN_THEME_SKIN_ID");
  }

  const lines: string[] = [];
  for (const token of COLOR_TOKENS) {
    const value = theme.color?.[token];
    if (!value) continue;
    for (const variable of COLOR_VARIABLES[token]) lines.push(declaration(variable, value));
  }
  for (const token of DIMENSION_TOKENS) {
    const value = theme.dimension?.[token];
    if (!value) continue;
    for (const variable of DIMENSION_VARIABLES[token]) lines.push(declaration(variable, value));
  }
  if (theme.fontFamily) {
    lines.push(declaration("--ws-font-family", theme.fontFamily));
    lines.push(declaration("--font-family", theme.fontFamily));
  }

  if (!lines.length) return "";
  return `.ws-skin-root[data-ws-skin="${skinId}"] {\n${lines.join("\n")}\n}\n`;
}
