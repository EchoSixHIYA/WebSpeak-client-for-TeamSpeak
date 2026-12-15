import assert from "node:assert/strict";
import test from "node:test";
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

test("theme compiler refuses unsafe skin ids", () => {
  const theme = parseSkinThemeJson(JSON.stringify({
    schemaVersion: 1,
    color: { canvas: "#ffffff" },
  }));
  assert.throws(() => compileSkinThemeCss('x"]{}', theme), SkinThemeTokenError);
});
