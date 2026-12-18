import assert from "node:assert/strict";
import { test } from "node:test";
import { SKIN_PLUGIN_PERMISSIONS } from "./skin-plugin.js";
import { diffSkinPermissions, groupSkinPermissions } from "./skin-permission-groups.js";

test("permission groups cover every declared permission exactly once", () => {
  const permissions = Object.keys(SKIN_PLUGIN_PERMISSIONS) as (keyof typeof SKIN_PLUGIN_PERMISSIONS)[];
  const groups = groupSkinPermissions(permissions);
  const grouped = groups.flatMap((group) => group.permissions).sort();
  assert.deepEqual(grouped, [...permissions].sort());
});

test("groupSkinPermissions preserves requested permissions inside stable groups", () => {
  const groups = groupSkinPermissions([
    "audio.noise.control",
    "plugin.storage.local",
    "audio.status.read",
  ]);
  assert.deepEqual(groups.map((group) => group.id), ["audio", "storage"]);
  assert.deepEqual(groups[0].permissions, ["audio.noise.control", "audio.status.read"]);
  assert.deepEqual(groups[1].permissions, ["plugin.storage.local"]);
});

test("diffSkinPermissions reports added removed and unchanged capabilities", () => {
  const diff = diffSkinPermissions(
    ["audio.microphone.control", "ui.toast.show"],
    ["audio.noise.control", "ui.toast.show", "plugin.storage.local"],
  );
  assert.deepEqual(diff.added, ["audio.noise.control", "plugin.storage.local"]);
  assert.deepEqual(diff.removed, ["audio.microphone.control"]);
  assert.deepEqual(diff.unchanged, ["ui.toast.show"]);
});
