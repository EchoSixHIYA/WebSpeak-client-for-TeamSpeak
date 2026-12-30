<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useData, withBase } from 'vitepress'

const { frontmatter, lang } = useData()
const page = computed(() => frontmatter.value.home)
const selected = ref(0)
watch(lang, () => { selected.value = 0 })
const preview = computed(() => page.value.previews[selected.value])
const symbols = [
  'M4 14v-3a8 8 0 0 1 16 0v3 M4 12h3v8H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2 M20 12h-3v8h2a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2',
  'M3 4h18v6H3z M3 14h18v6H3z M7 7h1 M7 17h1',
  'm7 7-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16',
]
</script>

<template>
  <main class="ws-home">
    <header class="intro">
      <div>
        <div class="wordmark">
          <svg width="34" height="24" viewBox="0 0 34 24" aria-hidden="true">
            <path d="M2 11v2m5-6v10m5-14v18m5-12v6m5-10v14m5-11v8m5-5v2" />
          </svg>
          {{ page.label }}
        </div>
        <h1>{{ page.heading }} <span>{{ page.accent }}</span></h1>
        <p class="lead">{{ page.summary }}</p>
        <div class="actions">
          <a v-for="action in page.actions" :key="action.link" :href="withBase(action.link)">{{ action.text }}</a>
        </div>
        <div class="demos">
          {{ page.try }}
          <a href="https://shanghai.webspeak.online/">{{ page.shanghai }} ↗</a>
          <a href="https://webspeak.online/">{{ page.hongKong }} ↗</a>
        </div>
      </div>
      <figure>
        <a class="preview" :href="withBase(preview.src)" target="_blank" rel="noopener" :aria-label="page.enlarge + ' · ' + preview.alt">
          <img :src="withBase(preview.src)" :alt="preview.alt" width="1912" height="914" fetchpriority="high" />
          <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
            <path d="M14 4h6v6m0-6-6 6M4 14v6h6m-6 0 6-6" />
          </svg>
        </a>
        <figcaption>
          <button v-for="(item, i) in page.previews" :key="item.src" :aria-pressed="selected === i" @click="selected = i">
            {{ item.text }}
          </button>
        </figcaption>
      </figure>
    </header>
    <div class="topics">
      <section v-for="(topic, i) in page.topics" :key="topic.title">
        <h2>
          <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true"><path :d="symbols[i]" /></svg>
          {{ topic.title }}
        </h2>
        <a v-for="item in topic.items" :key="item.link" :href="withBase(item.link)">
          {{ item.text }} <span aria-hidden="true">→</span>
        </a>
      </section>
    </div>
    <nav class="resources">
      <a v-for="resource in page.resources" :key="resource.link" :href="withBase(resource.link)">{{ resource.text }}</a>
    </nav>
  </main>
</template>

<style scoped>
.ws-home {
  max-width: 1216px;
  margin: 0 auto;
  padding: clamp(32px, 5vw, 76px) 32px 0;
}
svg {
  flex: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linejoin: round;
  stroke-linecap: round;
  fill: none;
}
.intro, .topics {
  display: grid;
  gap: clamp(30px, 5vw, 68px);
}
.intro {
  align-items: center;
  grid-template-columns: 10fr 13fr;
}
.wordmark, h2, .actions, .demos, figcaption, .resources {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.wordmark {
  color: var(--vp-c-brand-1);
  font-size: 15px;
  font-weight: 650;
  letter-spacing: .04em;
}
.wordmark svg { stroke-width: 2.8; }
h1 {
  margin: 16px 0;
  font-size: clamp(38px, 4vw, 55px);
  line-height: 1.13;
  letter-spacing: -.04em;
  font-weight: 760;
  text-wrap: balance;
}
h1 span { display: block; color: var(--vp-c-brand-1); }
.lead {
  max-width: 50ch;
  font-size: 17px;
  line-height: 1.75;
  color: var(--vp-c-text-2);
}
.actions { margin: 24px 0 16px; }
.actions a {
  padding: 10px 20px;
  font-size: 15px;
  line-height: 24px;
  font-weight: 600;
  background: var(--vp-c-default-soft);
  border-radius: 10px;
}
.actions a:first-child { background: #0f766e; color: white; }
.actions a:hover { background: var(--vp-c-default-3); }
.actions a:first-child:hover { background: #115e59; }
.demos, figcaption, .resources { font-size: 14px; color: var(--vp-c-text-2); }
.demos a, .resources a { color: var(--vp-c-brand-1); font-weight: 550; }
.demos a:hover, .resources a:hover { text-decoration: underline; }
figure { position: relative; min-width: 0; margin: 0; isolation: isolate; }
figure::before {
  content: '';
  position: absolute;
  inset: -24px -16px 0;
  background: radial-gradient(ellipse, var(--vp-c-brand-soft) 35%, transparent 71%);
  z-index: -1;
}
.preview {
  display: block;
  position: relative;
  overflow: hidden;
  border-radius: 14px;
  box-shadow: 0 16px 42px -18px #093e4b52;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  cursor: zoom-in;
}
.preview img { width: 100%; height: auto; aspect-ratio: 1912 / 914; object-fit: contain; }
.preview svg {
  position: absolute;
  right: 10px;
  bottom: 10px;
  padding: 4px;
  color: white;
  background: #102f3bbd;
  border-radius: 7px;
}
figcaption { justify-content: center; margin-top: 18px; gap: 4px; }
button { border-radius: 6px; padding: 6px 12px; }
button:hover { color: var(--vp-c-text-1); }
button[aria-pressed=true] { background: var(--vp-c-brand-soft); color: var(--vp-c-brand-1); font-weight: 600; }
.topics {
  grid-template-columns: repeat(3, minmax(0,1fr));
  margin-top: clamp(36px, 5vw, 68px);
  padding: 36px 0 28px;
  border-block: 1px solid var(--vp-c-divider);
}
h2 { margin-bottom: 14px; font-size: 21px; line-height: 1.4; font-weight: 680; }
h2 svg { color: var(--vp-c-brand-1); }
section a {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  padding: 9px 0;
  font-size: 16px;
  line-height: 1.5;
  color: var(--vp-c-text-2);
}
section a span { color: var(--vp-c-text-3); }
section a:hover, section a:focus-visible, section a:hover span { color: var(--vp-c-brand-1); }
.resources { padding-top: 24px; gap: 12px 26px; }
@media (max-width: 900px) {
  .intro { grid-template-columns: minmax(0,1fr); }
  .ws-home { max-width: 740px; }
  .lead { max-width: none; }
  .topics { gap: 24px; }
}
@media (max-width: 740px) {
  .ws-home { padding-inline: 22px; }
  .topics { grid-template-columns: 1fr; padding-top: 26px; }
  .topics section + section { border-top: 1px solid var(--vp-c-divider); padding-top: 22px; }
  .actions a { padding: 10px 14px; }
  button { padding: 7px 10px; }
  h1 { font-size: clamp(30px, 8vw, 40px); }
}
</style>
