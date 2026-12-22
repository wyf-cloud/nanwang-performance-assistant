<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {Search,X,ChevronLeft,ChevronRight,FolderOpen} from 'lucide-vue-next'
import type {ProjectScan,ProjectDocument} from './project'
import {attachmentTypes,filterAttachmentDocuments,selectAttachmentPage} from './attachment-list'

const tableScroll=ref<HTMLElement|null>(null)
const props=defineProps<{scan:ProjectScan;disabled?:boolean}>()
const selectedPaths=defineModel<string[]>('selectedPaths',{required:true})
const query=ref(''),project=ref('*'),type=ref(''),page=ref(1),pageSize=ref(20),expanded=ref('')
const filtered=computed(()=>filterAttachmentDocuments(props.scan.files,query.value,project.value,type.value===''?null:Number(type.value)))
const pages=computed(()=>Math.max(1,Math.ceil(filtered.value.length/pageSize.value)))
const visible=computed(()=>filtered.value.slice((page.value-1)*pageSize.value,page.value*pageSize.value))
const selected=computed(()=>new Set(selectedPaths.value))
const selectable=computed(()=>visible.value.filter(d=>d.directory<2))
const selectedOnPage=computed(()=>selectable.value.filter(d=>selected.value.has(d.path)).length)
const allOnPage=computed(()=>selectable.value.length>0&&selectedOnPage.value===selectable.value.length)
const first=computed(()=>filtered.value.length?(page.value-1)*pageSize.value+1:0)
const last=computed(()=>Math.min(page.value*pageSize.value,filtered.value.length))
const size=(n:number)=>n<1024*1024?`${(n/1024).toFixed(0)} KB`:`${(n/1024/1024).toFixed(1)} MB`
watch([query,project,type,pageSize],()=>{page.value=1;expanded.value=''})
watch(pages,n=>{page.value=Math.min(page.value,n)})
watch(()=>props.scan,()=>{query.value='';project.value='*';type.value='';page.value=1;expanded.value=''})
watch([page,query,project,type,pageSize,()=>props.scan],()=>{expanded.value='';if(tableScroll.value)tableScroll.value.scrollTop=0})
function togglePage(on:boolean){selectedPaths.value=selectAttachmentPage(selectedPaths.value,visible.value,on)}
function toggleDocument(d:ProjectDocument,on:boolean){selectedPaths.value=selectAttachmentPage(selectedPaths.value,[d],on)}
function clearFilters(){query.value='';project.value='*';type.value=''}
</script>
<template>
 <div class="attachment-list project-list">
  <div class="attachment-filters">
   <label class="attachment-search"><Search/><input v-model="query" type="search" aria-label="搜索附件" placeholder="搜索文件名、项目或路径" :disabled="disabled"><button v-if="query" class="icon" aria-label="清空搜索" :disabled="disabled" @click="query=''"><X/></button></label>
   <select v-model="project" aria-label="筛选所属项目" :disabled="disabled"><option value="*">全部项目（{{scan.projects.length}}）</option><option v-for="p in scan.projects" :key="p.path" :value="p.path">{{p.name||'根目录项目'}}</option></select>
   <select v-model="type" aria-label="筛选附件类型" :disabled="disabled"><option value="">全部附件类型</option><option v-for="(label,i) in attachmentTypes" :key="i" :value="String(i)">{{label}}</option></select>
  </div>
  <div class="attachment-list-info"><span>附件列表 <b>{{filtered.length}}</b> 个文件<span v-if="filtered.length!==scan.files.length"> / 共 {{scan.files.length}} 个</span></span><small>仅合同、发票可勾选进行 AI 识别</small></div>
  <div ref="tableScroll" class="attachment-table-scroll" tabindex="0" role="region" aria-label="附件列表滚动区域">
   <table class="attachment-table">
    <caption class="attachment-sr-only">项目附件列表，可按文件名搜索，并按项目和附件类型筛选</caption>
    <colgroup><col class="attachment-col-check"><col><col class="attachment-col-type"><col class="attachment-col-project"><col class="attachment-col-size"><col class="attachment-col-detail"></colgroup>
    <thead><tr><th scope="col" class="attachment-check"><input type="checkbox" aria-label="选择本页合同和发票" :checked="allOnPage" :indeterminate="selectedOnPage>0&&!allOnPage" :disabled="disabled||!selectable.length" @change="togglePage(($event.target as HTMLInputElement).checked)"></th><th scope="col">文件名</th><th scope="col">类型</th><th scope="col" class="attachment-project">所属项目</th><th scope="col" class="attachment-size">大小</th><th scope="col"><span class="attachment-sr-only">完整路径</span></th></tr></thead>
    <tbody>
     <template v-for="doc in visible" :key="doc.path">
      <tr class="attachment-row" :class="{'is-selected':selected.has(doc.path)}">
       <td class="attachment-check document-check"><input v-if="doc.directory<2" type="checkbox" :aria-label="'选择 '+doc.name" :checked="selected.has(doc.path)" :disabled="disabled" @change="toggleDocument(doc,($event.target as HTMLInputElement).checked)"><span v-else class="attachment-no-select" title="此附件随发票关联，无需单独进行 AI 识别">—</span></td>
       <td class="attachment-name"><b :title="doc.name">{{doc.name}}</b><small class="attachment-short-path" :title="doc.path">{{doc.path}}</small><small class="attachment-mobile-meta">{{doc.project||'根目录项目'}} · {{size(doc.size)}}</small></td>
       <td><span class="attachment-type" :class="'attachment-kind-'+doc.directory">{{attachmentTypes[doc.directory]}}</span></td>
       <td class="attachment-project"><span :title="doc.projectPath||'根目录项目'">{{doc.project||'根目录项目'}}</span></td>
       <td class="attachment-size">{{size(doc.size)}}</td>
       <td class="attachment-detail"><button class="icon" :aria-label="(expanded===doc.path?'收起路径 ':'查看完整路径 ')+doc.name" :aria-expanded="expanded===doc.path" @click="expanded=expanded===doc.path?'':doc.path"><FolderOpen/></button></td>
      </tr>
      <tr v-if="expanded===doc.path" class="attachment-path-row"><td colspan="6"><span>相对资料库路径</span><code>{{doc.path}}</code></td></tr>
     </template>
     <tr v-if="!visible.length"><td colspan="6" class="attachment-empty"><Search/><b>{{scan.files.length?'未找到符合条件的附件':'项目目录内暂无支持的附件'}}</b><p>{{scan.files.length?'请调整搜索词、项目或附件类型。':'放入 PDF、JPG、JPEG 或 PNG 文件后，点击“扫描刷新项目”。'}}</p><button v-if="scan.files.length" class="text" @click="clearFilters">清除筛选</button></td></tr>
    </tbody>
   </table>
  </div>
  <div class="attachment-pagination"><span>第 {{first}}–{{last}} 条，共 {{filtered.length}} 条</span><div><select v-model.number="pageSize" aria-label="每页条数" :disabled="disabled"><option :value="20">20 条 / 页</option><option :value="50">50 条 / 页</option><option :value="100">100 条 / 页</option></select><button :disabled="page<=1||disabled" aria-label="上一页附件" @click="page--"><ChevronLeft/></button><span class="attachment-page-number" aria-live="polite">{{page}} / {{pages}}</span><button :disabled="page>=pages||disabled" aria-label="下一页附件" @click="page++"><ChevronRight/></button></div></div>
 </div>
</template>
<style scoped>
.attachment-list{border:1px solid var(--line);border-radius:9px;overflow:hidden;margin:16px 0;background:#fff;min-width:0}
.attachment-filters{display:grid;grid-template-columns:minmax(180px,1fr) minmax(130px,180px) minmax(120px,156px);gap:10px;padding:14px 14px 10px;background:#f9fbfb}
.attachment-search{display:flex;align-items:center;gap:8px;padding:0 10px;border:1px solid #c8d7db;border-radius:6px;background:#fff;min-width:0}
.attachment-search>svg{color:var(--muted);width:16px}.attachment-search input{min-width:0;width:100%;padding:8px 0;border:0;background:none;height:38px;outline-offset:0}.attachment-search button{padding:2px;flex:none}.attachment-search input::-webkit-search-cancel-button{display:none}
.attachment-filters select{width:100%;height:40px;font-size:13px}
.attachment-list-info{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 14px 12px;background:#f9fbfb;font-size:13px;color:var(--muted)}.attachment-list-info b{color:var(--ink);margin:0 3px}.attachment-list-info small{font-size:12px}
.attachment-table-scroll{max-height:430px;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;outline-offset:-3px}
.attachment-table{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;font-size:13px;line-height:1.5}
.attachment-col-check{width:42px}.attachment-col-type{width:86px}.attachment-col-project{width:144px}.attachment-col-size{width:84px}.attachment-col-detail{width:42px}
.attachment-table th{position:sticky;top:0;z-index:1;background:#edf4f4;border-top:1px solid var(--line);border-bottom:1px solid #ceddde;padding:10px 8px;text-align:left;font-size:12px;font-weight:600;color:#42616d}
.attachment-table td{padding:11px 8px;border-bottom:1px solid #edf1f2;vertical-align:middle}
.attachment-row:hover{background:#f5f9f9}.attachment-row.is-selected{background:#edf8f4}.attachment-row.is-selected:hover{background:#e6f3ef}
.attachment-table .attachment-check{text-align:center}.attachment-check input{height:16px;width:16px;padding:0;margin:0;vertical-align:middle;accent-color:var(--accent);cursor:pointer}.attachment-check input:disabled{cursor:default}.attachment-no-select{color:#9aabb1}
.attachment-name{min-width:0}.attachment-name>b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13px;font-weight:600;color:var(--ink)}.attachment-short-path{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11px;color:#78909a;margin-top:4px}
.attachment-mobile-meta{display:none}.attachment-type{display:inline-block;white-space:nowrap;padding:3px 7px;font-size:11px;border-radius:4px;background:#e9f2f7;color:#3d6275}.attachment-kind-0{background:#e1f1ed;color:#006e62}.attachment-kind-2{background:#f1edf8;color:#695385}.attachment-kind-3{background:#f8f1e5;color:#826431}
.attachment-project span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#58727c}.attachment-table .attachment-size{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;color:#647d86;font-size:12px}.attachment-detail{text-align:center}.attachment-detail button{padding:4px}.attachment-detail svg{width:16px;height:16px}
.attachment-path-row td{background:#f3f7f8;padding:12px 16px}.attachment-path-row span{display:block;color:var(--muted);font-size:11px;margin-bottom:6px}.attachment-path-row code{display:block;font:12px/1.7 'Microsoft YaHei UI',sans-serif;overflow-wrap:anywhere;color:var(--ink)}
.attachment-table .attachment-empty{text-align:center;padding:34px 16px;color:var(--muted)}.attachment-empty>svg{display:block;margin:0 auto 12px;width:25px;height:25px;color:#8ba5ad}.attachment-empty>b{display:block;color:#456572;font-weight:500}.attachment-empty p{margin:8px 0;font-size:12px}.attachment-empty button{font-size:12px}
.attachment-pagination{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;border-top:1px solid var(--line);padding:10px 14px;background:#fafcfc;color:var(--muted);font-size:12px}.attachment-pagination>div{display:flex;align-items:center;gap:6px}.attachment-pagination select{height:32px;padding:4px 7px;font-size:12px;margin-right:5px}.attachment-pagination button{width:30px;height:30px;padding:5px}.attachment-page-number{min-width:48px;text-align:center;color:#34545f;font-variant-numeric:tabular-nums}
.attachment-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(max-width:680px){.attachment-filters{grid-template-columns:1fr 1fr;padding:10px;gap:8px}.attachment-search{grid-column:1/-1}.attachment-list-info{padding:3px 10px 10px;gap:4px}.attachment-list-info small{font-size:11px}.attachment-col-project,.attachment-col-size{width:0}.attachment-project,.attachment-size{display:none}.attachment-col-check{width:32px}.attachment-col-type{width:74px}.attachment-col-detail{width:30px}.attachment-table th,.attachment-table td{padding-left:5px;padding-right:5px}.attachment-name>b{font-size:12px}.attachment-short-path{display:none}.attachment-mobile-meta{display:block;margin-top:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11px;color:var(--muted)}.attachment-type{padding:3px 5px;font-size:10px}.attachment-pagination{padding:10px;gap:8px}.attachment-pagination>span{width:100%}.attachment-pagination>div{width:100%;justify-content:flex-end}.attachment-table-scroll{max-height:400px}.attachment-detail button{padding:3px}}
</style>
