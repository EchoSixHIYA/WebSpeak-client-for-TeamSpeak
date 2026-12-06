import assert from 'node:assert/strict';
import test from 'node:test';
import { clampDraggedPluginWindowPosition, clampInitialPluginWindowPosition } from './plugin-window-geometry.js';

test('clampInitialPluginWindowPosition keeps centered windows put and pulls oversized/offscreen windows inside', () => {
  assert.deepEqual(
    clampInitialPluginWindowPosition({ left: 100, top: 80, width: 1080, height: 640 }, { width: 1280, height: 800 }),
    { left: 100, top: 80 },
  );
  assert.deepEqual(
    clampInitialPluginWindowPosition({ left: 400, top: 300, width: 1080, height: 640 }, { width: 1280, height: 800 }),
    { left: 192, top: 152 },
  );
  assert.deepEqual(
    clampInitialPluginWindowPosition({ left: -20, top: -10, width: 1200, height: 820 }, { width: 980, height: 720 }),
    { left: 8, top: 8 },
  );
});

test('clampDraggedPluginWindowPosition lets wide windows slide aside on narrower viewports while keeping titlebar reachable', () => {
  const wide = { width: 1080, height: 640 };
  const narrowViewport = { width: 980, height: 720 };

  assert.deepEqual(
    clampDraggedPluginWindowPosition(220, 120, wide, narrowViewport),
    { left: 220, top: 120 },
  );
  assert.deepEqual(
    clampDraggedPluginWindowPosition(-2500, -50, wide, narrowViewport),
    { left: 160 - 1080, top: 8 },
  );
  assert.deepEqual(
    clampDraggedPluginWindowPosition(2500, 1200, wide, narrowViewport),
    { left: 980 - 160, top: 720 - 62 - 8 },
  );
});

test('clampDraggedPluginWindowPosition bounds compact windows and custom titlebar heights', () => {
  const small = { width: 320, height: 240 };
  const viewport = { width: 1280, height: 800 };

  assert.deepEqual(
    clampDraggedPluginWindowPosition(-300, 900, small, viewport, { margin: 8, minVisibleX: 160, titlebarHeight: 56 }),
    { left: -160, top: 800 - 56 - 8 },
  );
  assert.deepEqual(
    clampDraggedPluginWindowPosition(Number.NaN, Number.POSITIVE_INFINITY, { width: 100, height: 100 }, { width: 400, height: 300 }),
    { left: 8, top: 8 },
  );
  assert.deepEqual(
    clampDraggedPluginWindowPosition(50, 50, { width: 200, height: 200 }, { width: 100, height: 100 }),
    { left: 8, top: 30 },
  );
  assert.deepEqual(
    clampDraggedPluginWindowPosition(50, 50, { width: 200, height: 200 }, { width: 100, height: 50 }),
    { left: 8, top: 8 },
  );
});
