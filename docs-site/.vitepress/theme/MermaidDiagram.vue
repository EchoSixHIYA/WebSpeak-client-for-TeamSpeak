<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useData } from 'vitepress'

const props = defineProps<{ code: string }>()
const { isDark, lang } = useData()
const loading: Record<string, string> = {
  'zh-CN': '正在加载图表…',
  'en-US': 'Loading diagram…',
  'de-DE': 'Diagramm wird geladen…',
  'ru-RU': 'Загрузка схемы…',
  'ja-JP': '図を読み込んでいます…',
}
const svg = ref('')
const errorText = ref('')
const id = `mermaid-${Math.random().toString(36).slice(2, 10)}`

async function renderDiagram() {
  if (typeof window === 'undefined') return
  try {
    const mermaid = (await import('mermaid')).default
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'loose',
      suppressErrorRendering: true,
      theme: isDark.value ? 'dark' : 'default',
      fontFamily: 'var(--vp-font-family-base)',
    })
    const source = decodeURIComponent(props.code)
    const rendered = await mermaid.render(`${id}-${Date.now()}`, source)
    svg.value = rendered.svg
    errorText.value = ''
  } catch (err) {
    errorText.value = err instanceof Error ? err.message : String(err)
  }
}

onMounted(renderDiagram)
watch(isDark, renderDiagram)
</script>

<template>
  <div class="ws-mermaid">
    <div v-if="svg" class="ws-mermaid-svg" v-html="svg" />
    <pre v-else-if="errorText" class="ws-mermaid-error">{{ errorText }}</pre>
    <div v-else class="ws-mermaid-loading">{{ loading[lang] }}</div>
  </div>
</template>

<style scoped>
.ws-mermaid {
  margin: 1.25rem 0;
  padding: 1rem;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  overflow-x: auto;
}

.ws-mermaid-svg :deep(svg) {
  display: block;
  margin: 0 auto;
  max-width: 100%;
  height: auto;
}

.ws-mermaid-loading,
.ws-mermaid-error {
  font-size: 0.875rem;
  color: var(--vp-c-text-2);
  text-align: center;
  margin: 0;
}
</style>
