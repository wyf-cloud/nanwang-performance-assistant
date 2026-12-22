<script setup lang="ts">
import { useId } from 'vue'

// A unique gradient per instance keeps the symbols independent across a page.
const id = useId()
defineProps<{ kind: 'folder' | 'project' | 'pdf' | 'png' | 'xlsx' }>()
</script>

<template>
  <svg class="guide-symbol" viewBox="0 0 40 36" fill="none" aria-hidden="true">
    <template v-if="kind === 'folder' || kind === 'project'">
      <defs>
        <linearGradient :id="id" x1="0" y1="0" x2="0.22" y2="1">
          <stop :stop-color="kind === 'folder' ? '#ffe59a' : '#8ce2cb'" />
          <stop offset="1" :stop-color="kind === 'folder' ? '#ffba3e' : '#26ac98'" />
        </linearGradient>
      </defs>
      <path :fill="kind === 'folder' ? '#e29724' : '#087b74'" d="M2 7q0-3 3-3h10q2 0 3 1.5L21 9h13q3 0 3 3v17q0 3-3 3H5q-3 0-3-3Z"/>
      <path d="M6 12l26-2v15H6Z" fill="#fff"/>
      <path d="M5 14h30l-1 12H5Z" fill="#e1f1f4"/>
      <path d="M2 16h34q3 0 2.6 3l-1.5 10q-.4 3-3.4 3H5q-3 0-3-3Z" :fill="`url(#${id})`"/>
      <path d="M5 17h31M6 29h9" stroke="#fff" stroke-opacity=".6" stroke-width="1.5" stroke-linecap="round"/>
    </template>
    <g v-else :fill="{pdf:'#d75449',png:'#367ec4',xlsx:'#15875f'}[kind]">
      <path d="M10 2h15l8 8v21q0 3-3 3H10q-3 0-3-3V5q0-3 3-3Z" fill="#fff" stroke="#a3bac3"/>
      <path d="M25 2v6q0 2 2 2h6Z" opacity=".5"/>
      <path d="M12 9h9m-9 4h15" stroke="#b4c7cf" stroke-width="1.5" stroke-linecap="round"/>
      <rect x="2" y="16" width="30" height="14" rx="3"/>
      <text x="17" y="26.2" text-anchor="middle" fill="white" font-family="Arial,sans-serif" font-weight="bold" :font-size="kind === 'xlsx' ? 9 : 11">{{kind.toUpperCase()}}</text>
    </g>
  </svg>
</template>

<style scoped>
.guide-symbol { width: 34px; height: 31px; flex: none; filter: drop-shadow(0 2px 1px #25455916); }
</style>
