<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {Search,X,ChevronDown,ChevronRight,FileText,FolderOpen,FolderTree} from 'lucide-vue-next'
import type {ProjectScan,ProjectDocument} from './project'
import {attachmentTypes,filterAttachmentDocuments,selectAttachmentDocument,selectAttachmentPage} from './attachment-list'
import {buildFileTree,flattenFileTree} from './file-tree'
import FolderTreeActions from './FolderTreeActions.vue'

const props=defineProps<{scan:ProjectScan;disabled?:boolean}>()
const selectedPaths=defineModel<string[]>('selectedPaths',{required:true})
const query=ref(''),project=ref('*'),type=ref(''),collapsed=ref(new Set<string>())
const filtered=computed(()=>filterAttachmentDocuments(props.scan.files,query.value,project.value,type.value===''?null:Number(type.value)))
const roots=computed(()=>buildFileTree(filtered.value))
const rows=computed(()=>flattenFileTree(roots.value,collapsed.value))
const selected=computed(()=>new Set(selectedPaths.value))
const selectable=computed(()=>filtered.value.filter(d=>d.directory<2))
const selectedOnView=computed(()=>selectable.value.filter(d=>selected.value.has(d.path)).length)
const allOnView=computed(()=>selectable.value.length>0&&selectable.value.every(d=>selected.value.has(d.path)))
const size=(n:number)=>n<1024*1024?`${(n/1024).toFixed(0)} KB`:`${(n/1024/1024).toFixed(1)} MB`
const treeIndent=(row:{node:{kind:string};depth:number})=>(row.node.kind==='project'?0:Math.max(12,row.depth*12))
function isOpen(key:string){return !collapsed.value.has(key)}
function toggleNode(key:string){const next=new Set(collapsed.value);next.has(key)?next.delete(key):next.add(key);collapsed.value=next}
function togglePage(on:boolean){selectedPaths.value=selectAttachmentPage(selectedPaths.value,selectable.value,on,props.scan.files)}
function toggleDocument(d:ProjectDocument,on:boolean){selectedPaths.value=selectAttachmentDocument(selectedPaths.value,d,on,props.scan.files)}
function clearFilters(){query.value='';project.value='*';type.value=''}
watch([query,project,type],()=>{collapsed.value=new Set()})
watch(()=>props.scan,()=>{query.value='';project.value='*';type.value='';collapsed.value=new Set()})
</script>
<template>
 <div class="attachment-list project-list">
  <div class="attachment-filters">
   <label class="attachment-search"><Search/><input v-model="query" type="search" aria-label="搜索附件" placeholder="搜索文件名、项目或路径" :disabled="disabled"><button v-if="query" class="icon" aria-label="清空搜索" :disabled="disabled" @click="query=''"> <X/></button></label>
   <select v-model="project" aria-label="筛选所属项目" :disabled="disabled"><option value="*">全部项目（{{scan.projects.length}}）</option><option v-for="p in scan.projects" :key="p.path" :value="p.path">{{p.name||'根目录项目'}}</option></select>
   <select v-model="type" aria-label="筛选附件类型" :disabled="disabled"><option value="">全部附件类型</option><option v-for="(label,i) in attachmentTypes" :key="i" :value="String(i)">{{label}}</option></select>
  </div>
  <div class="attachment-list-info">
   <span><FolderTree/>项目文件夹树 <b>{{filtered.length}}</b> 个文件<span v-if="filtered.length!==scan.files.length"> / 共 {{scan.files.length}} 个</span></span>
   <FolderTreeActions v-model="collapsed" :roots="roots" label="项目扫描文件夹操作"/>
   <small>合同和发票均可多选，其它附件随发票自动关联</small>
  </div>
  <div class="attachment-tree" role="tree" aria-label="项目文件夹树">
   <div class="attachment-tree-head"><span class="tree-check"><input type="checkbox" aria-label="选择当前视图可识别文件" :checked="allOnView" :indeterminate="selectedOnView>0&&!allOnView" :disabled="disabled||!selectable.length" @change="togglePage(($event.target as HTMLInputElement).checked)"></span><span>文件夹 / 文件</span><span>类型</span><span>大小</span></div>
   <div class="attachment-tree-scroll">
    <div v-for="row in rows" :key="row.node.key" class="attachment-tree-row" :class="['tree-'+row.node.kind,{'is-selected':row.node.kind==='file'&&row.node.item&&selected.has(row.node.item.path)}]" :role="row.node.kind==='file'?'treeitem':'group'">
     <template v-if="row.node.kind!=='file'">
      <button class="tree-toggle" :style="{'--tree-indent':treeIndent(row)+'px'}" :aria-label="(isOpen(row.node.key)?'收起 ':'展开 ')+row.node.name" @click="toggleNode(row.node.key)"><ChevronDown v-if="isOpen(row.node.key)"/><ChevronRight v-else/><FolderOpen/><b>{{row.node.name}}</b><small>{{row.node.kind==='project'?'项目根目录':'文件夹'}} · {{row.node.count}} 个文件</small></button>
      <span class="tree-kind">{{row.node.kind==='project'?'项目':'文件夹'}}</span><span class="tree-size">—</span>
     </template>
     <template v-else>
      <span class="tree-row-check"><input v-if="row.node.item!.directory===0" type="checkbox" :aria-label="'选择合同 '+row.node.item!.name" :checked="selected.has(row.node.item!.path)" :disabled="disabled" @change="toggleDocument(row.node.item!,($event.target as HTMLInputElement).checked)"><input v-else-if="row.node.item!.directory===1" type="checkbox" :aria-label="'选择发票 '+row.node.item!.name" :checked="selected.has(row.node.item!.path)" :disabled="disabled" @change="toggleDocument(row.node.item!,($event.target as HTMLInputElement).checked)"><span v-else class="tree-no-select" title="此附件随发票自动关联">—</span></span><div class="tree-file-name" :style="{'--tree-indent':(row.depth*18+8)+'px'}"><span class="tree-branch" aria-hidden="true"></span><FileText/><b :title="row.node.item!.name">{{row.node.item!.name}}</b></div>
      <span class="tree-kind"><span class="attachment-type" :class="'attachment-kind-'+row.node.item!.directory">{{attachmentTypes[row.node.item!.directory]}}</span></span><span class="tree-size">{{size(row.node.item!.size)}}</span>
     </template>
    </div>
    <div v-if="!rows.length" class="attachment-empty"><FolderOpen/><b>没有符合条件的文件</b><p>请调整搜索、项目或附件类型筛选。</p><button @click="clearFilters">清除筛选</button></div>
   </div>
  </div>
 </div>
</template>
<style scoped>
.attachment-list{border:1px solid var(--line);border-radius:9px;overflow:hidden;margin:16px 0;background:#fff;min-width:0}.attachment-filters{display:grid;grid-template-columns:minmax(0,1fr) 190px 150px;gap:10px;padding:12px 14px;background:#f9fbfb;border-bottom:1px solid var(--line)}.attachment-search{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:7px;padding:0 10px;background:#fff;min-width:0}.attachment-search svg{width:16px;color:var(--muted);flex:none}.attachment-search input{min-width:0;width:100%;padding:8px 0;border:0;background:none;height:38px;outline-offset:0}.attachment-search button{padding:2px;flex:none}.attachment-search input::-webkit-search-cancel-button{display:none}.attachment-filters select{width:100%;height:40px;font-size:13px}.attachment-list-info{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 14px 12px;background:#f9fbfb;font-size:13px;color:var(--muted)}.attachment-list-info>span{display:flex;align-items:center;gap:6px}.attachment-list-info>span>svg{width:16px;color:var(--accent)}.attachment-list-info b{color:var(--ink);margin:0 3px}.attachment-list-info small{font-size:12px}.attachment-tree{border-top:1px solid var(--line)}.attachment-tree-head,.attachment-tree-row{display:grid;grid-template-columns:38px minmax(0,1fr) 100px 82px;align-items:center;gap:10px}.attachment-tree-head{padding:10px 12px;background:#edf4f4;border-bottom:1px solid #ceddde;color:#42616d;font-size:12px;font-weight:600}.tree-check,.tree-row-check{text-align:center}.tree-check input,.tree-row-check input{width:16px;height:16px;margin:0;accent-color:var(--accent);cursor:pointer}.attachment-tree-scroll{max-height:500px;overflow:auto}.attachment-tree-row{min-height:44px;border-bottom:1px solid #edf1f2;font-size:13px}.attachment-tree-row:hover{background:#f5f9f9}.attachment-tree-row.is-selected{background:#edf8f4}.tree-project .tree-row-check,.tree-folder .tree-row-check{display:none}.tree-project,.tree-folder{grid-template-columns:minmax(0,1fr) 100px 82px}.tree-project .tree-toggle,.tree-folder .tree-toggle{grid-column:1}.tree-project .tree-kind,.tree-folder .tree-kind{grid-column:2}.tree-project .tree-size,.tree-folder .tree-size{grid-column:3}.tree-toggle,.tree-file-name{min-width:0;display:flex;align-items:center;gap:7px;border:0;background:transparent;color:var(--ink);text-align:left}.tree-toggle{width:100%;height:44px;justify-content:flex-start!important;padding:0 0 0 var(--tree-indent)!important}.tree-toggle svg:first-child{width:15px;color:#6d8a92;flex:none}.tree-toggle svg:nth-child(2){width:17px;color:var(--accent);flex:none}.tree-toggle b,.tree-file-name b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}.tree-toggle small{color:var(--muted);font-size:11px;white-space:nowrap}.tree-file-name{padding-top:9px;padding-bottom:9px}.tree-file-name .tree-branch{width:15px;height:1px;background:#c6d7da;flex:none}.tree-file-name>svg{width:16px;color:#6d8790;flex:none}.tree-file-name input[type=radio]{border-radius:50%}.tree-no-select{width:16px;text-align:center;color:#9aabb1}.tree-kind{font-size:12px;color:#617982}.tree-size{text-align:right;padding-right:12px;white-space:nowrap;color:#647d86;font-size:12px}.attachment-type{display:inline-block;white-space:nowrap;padding:3px 7px;font-size:11px;border-radius:4px;background:#e9f2f7;color:#3d6275}.attachment-kind-0{background:#e1f1ed;color:#006e62}.attachment-kind-1{background:#e9f2f7;color:#3d6275}.attachment-kind-2{background:#f1edf8;color:#695385}.attachment-kind-3{background:#f8f1e5;color:#826431}.attachment-empty{text-align:center;padding:34px 16px;color:var(--muted)}.attachment-empty>svg{display:block;margin:0 auto 12px;width:25px;height:25px;color:#8ba5ad}.attachment-empty>b{display:block;color:#456572;font-weight:500}.attachment-empty p{margin:8px 0;font-size:12px}.attachment-empty button{font-size:12px}.attachment-empty button{border:0;background:transparent;color:var(--accent);cursor:pointer}@media(max-width:680px){.attachment-filters{grid-template-columns:1fr 1fr;padding:10px;gap:8px}.attachment-search{grid-column:1/-1}.attachment-list-info{padding:6px 10px 10px}.attachment-list-info small{font-size:11px}.attachment-tree-head,.attachment-tree-row{grid-template-columns:minmax(0,1fr) 78px 66px;gap:5px}.tree-project,.tree-folder{grid-template-columns:minmax(0,1fr) 78px 66px}.attachment-tree-head{padding:10px 6px}.tree-size{padding-right:6px}.tree-toggle{padding-left:var(--tree-indent)!important}.tree-file-name{padding-left:5px!important}.tree-toggle small{display:none}.tree-file-name b{font-size:12px}.attachment-tree-scroll{max-height:440px}}
</style>
