import assert from "node:assert/strict";
import test from "node:test";
import { effectScope, ref } from "vue";
import { useRailSortable } from "./useRailSortable.js";

test("sort preview accepts custom identifiers for manifest-backed plugin entries", () => {
  const scope = effectScope();
  const sortable = scope.run(() => useRailSortable({
    container: ref(null),
    itemSelector: "[data-rail-drag-id]",
    onReorder: () => undefined,
  }))!;
  try {
    const apps = [
      { manifest: { id: "alpha" }, name: "Alpha" },
      { manifest: { id: "beta" }, name: "Beta" },
      { manifest: { id: "gamma" }, name: "Gamma" },
    ];
    sortable.previewIds.value = ["gamma", "missing", "alpha"];
    assert.deepEqual(
      sortable.applyPreview(apps, app => app.manifest.id).map(app => app.manifest.id),
      ["gamma", "alpha", "beta"],
    );
    assert.deepEqual(sortable.applyPreview([{ id: "a" }, { id: "b" }]).map(item => item.id), ["a", "b"]);
  } finally {
    scope.stop();
  }
});
