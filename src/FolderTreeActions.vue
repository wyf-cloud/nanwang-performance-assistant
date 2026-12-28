<script setup lang="ts">
import {computed} from 'vue'
import {ChevronsDownUp,ChevronsUpDown} from 'lucide-vue-next'
import {folderKeys,type FileTreeNode} from './file-tree'

const props=defineProps<{roots:FileTreeNode[];label:string}>()
const collapsed=defineModel<Set<string>>({required:true})
const folders=computed(()=>folderKeys(props.roots))
const canExpand=computed(()=>folders.value.some(key=>collapsed.value.has(key)))
const canCollapse=computed(()=>folders.value.some(key=>!collapsed.value.has(key)))
</script>
<template>
 <div class="folder-actions" role="group" :aria-label="label">
  <button type="button" :disabled="!canExpand" title="展开所有文件夹" @click="collapsed=new Set<string>()"><ChevronsUpDown aria-hidden="true"/>全部展开</button>
  <button type="button" :disabled="!canCollapse" title="收起所有文件夹" @click="collapsed=new Set(folders)"><ChevronsDownUp aria-hidden="true"/>全部收起</button>
 </div>
</template>
<style scoped>
.folder-actions{display:inline-flex;align-items:center;gap:2px;margin-right:auto;flex:none}
.folder-actions button{display:inline-flex;align-items:center;gap:4px;padding:4px 7px;min-height:28px;white-space:nowrap;font-size:12px;color:var(--accent);background:transparent;border:0;border-radius:5px}
.folder-actions button:hover:not(:disabled){background:var(--tint)}
.folder-actions button:disabled{color:var(--muted);opacity:.65;cursor:default}
.folder-actions svg{width:15px;height:15px}
</style>
