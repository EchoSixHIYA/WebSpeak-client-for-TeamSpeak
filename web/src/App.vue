<template>
  <router-view />
  <SkinLayoutEditor />
</template>

<script setup lang="ts">
import SkinLayoutEditor from "./components/SkinLayoutEditor.vue";
</script>

<style>
/* Reserve the fullscreen layer before a route can activate an open skin. */
@layer ws-native-fullscreen;

* { box-sizing: border-box; }
body { margin: 0; font-family: var(--ws-font-sans, system-ui, -apple-system, BlinkMacSystemFont, ui-sans-serif, "Noto Sans SC", "Noto Sans", sans-serif); }
button, input { font: inherit; }
button { border: 0; }

:root {
  --ui-scale: 1;
}

/* Scale the complete application from the 1920×1080 reference viewport so
   typography, spacing, controls, and icons grow together instead of drifting
   apart when the browser has a high-resolution viewport. */
#app {
  zoom: var(--ui-scale);
}
</style>
