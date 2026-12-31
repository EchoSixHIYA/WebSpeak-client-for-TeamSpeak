import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  compileSkinThemeCss,
  parseSkinThemeJson,
  SkinThemeTokenError,
} from "./skin-theme-tokens.js";

test("theme tokens compile to scoped semantic and legacy variables", () => {
  const theme = parseSkinThemeJson(JSON.stringify({
    schemaVersion: 1,
    color: {
      canvas: "#F5F7F8",
      accent: "rgb(12, 118, 110)",
      textPrimary: "rgba(23, 32, 36, 0.96)",
    },
    dimension: { radiusCard: "12px" },
    fontFamily: "'Segoe UI Variable', 'Microsoft YaHei UI', sans-serif",
  }));

  const css = compileSkinThemeCss("community.demo", theme);
  assert.match(css, /^\.ws-skin-root\[data-ws-skin="community\.demo"\] \{/);
  assert.match(css, /--ws-color-canvas: #F5F7F8;/);
  assert.match(css, /--ws-page-bg: #F5F7F8;/);
  assert.match(css, /--surface-0: #F5F7F8;/);
  assert.match(css, /--accent: rgb\(12, 118, 110\);/);
  assert.match(css, /--ws-radius-card: 12px;/);
  assert.match(css, /--ws-font-family: 'Segoe UI Variable', 'Microsoft YaHei UI', sans-serif;/);
});

test("theme parser rejects unknown tokens and unsafe values", () => {
  assert.throws(() => parseSkinThemeJson(JSON.stringify({
    schemaVersion: 1,
    color: { unknown: "#fff" },
  })), SkinThemeTokenError);

  assert.throws(() => parseSkinThemeJson(JSON.stringify({
    schemaVersion: 1,
    color: { canvas: "red; body { display: none }" },
  })), SkinThemeTokenError);

  assert.throws(() => parseSkinThemeJson(JSON.stringify({
    schemaVersion: 1,
    color: { canvas: "url(https://example.com/x.png)" },
  })), SkinThemeTokenError);

  assert.throws(() => parseSkinThemeJson(JSON.stringify({
    schemaVersion: 1,
    dimension: { radiusCard: "9999px" },
  })), SkinThemeTokenError);

  assert.throws(() => parseSkinThemeJson(JSON.stringify({
    schemaVersion: 2,
    color: { canvas: "#fff" },
  })), SkinThemeTokenError);
});

test("surfaceRaised bridges to raised legacy aliases without rewriting the field slot", () => {
  const theme = parseSkinThemeJson(JSON.stringify({
    schemaVersion: 1,
    color: { surfaceRaised: "#ffffff" },
  }));
  const css = compileSkinThemeCss("community.demo", theme);
  assert.match(css, /--ws-color-surface-raised: #ffffff;/);
  assert.match(css, /--ws-surface-raised: #ffffff;/);
  assert.match(css, /--surface-raised: #ffffff;/);
  assert.doesNotMatch(css, /--ws-surface-2:/);
  assert.doesNotMatch(css, /--surface-2:/);
});

test("compiled theme dimension and font tokens stay wired to the host stylesheet and host token whitelist", () => {
  const stylesheet = readFileSync(
    fileURLToPath(new URL("../../web/src/styles/design-tokens.css", import.meta.url)),
    "utf8",
  );
  for (const variable of [
    "--ws-radius-control",
    "--ws-radius-card",
    "--ws-radius-overlay",
    "--ws-space-base",
    "--ws-font-family",
  ]) {
    assert.match(stylesheet, new RegExp(`${variable}:`));
  }
  assert.match(stylesheet, /font-family:\s*var\(--ws-font-family/);
  assert.match(stylesheet, /--ws-radius-sm:\s*var\(--ws-radius-control\)/);
  assert.match(stylesheet, /--ws-space-4:\s*calc\(var\(--ws-space-base\) \* 4\)/);

  const panel = readFileSync(
    fileURLToPath(new URL("../../web/src/components/PluginPanel.vue", import.meta.url)),
    "utf8",
  );
  for (const variable of ["--ws-radius-control", "--ws-radius-card", "--ws-radius-overlay", "--ws-space-base", "--ws-font-family"]) {
    assert.ok(panel.includes(`'${variable}'`), `PluginPanel must export ${variable}`);
  }
});

test("theme compiler refuses unsafe skin ids", () => {
  const theme = parseSkinThemeJson(JSON.stringify({
    schemaVersion: 1,
    color: { canvas: "#ffffff" },
  }));
  assert.throws(() => compileSkinThemeCss('x"]{}', theme), SkinThemeTokenError);
});

test("explicit field and state tokens also reach legacy controls without changing raised surfaces", () => {
  const css = compileSkinThemeCss("community.demo", parseSkinThemeJson(JSON.stringify({
    schemaVersion: 1, color: { field: "#26272a", textSecondary: "#a0a2a8", border: "#363739", warning: "#ffa846" },
  })));
  for (const alias of ["--ws-color-field", "--ws-surface-2", "--surface-2"]) assert.ok(css.includes(alias + ": #26272a;"));
  assert.match(css, /--border: #363739;/);
  assert.match(css, /--warning: #ffa846;/);
  assert.doesNotMatch(css, /--surface-raised:/);
});
