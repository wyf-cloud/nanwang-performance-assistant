<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {Search,ChevronDown,ChevronRight,UploadCloud,RefreshCw,FolderOpen,FolderTree,FileText} from 'lucide-vue-next'
import type {Recognition} from './ai'
import type {Config} from './model'
import ContractReview from './ContractReview.vue'
import {recognitionLabels,filterRecognitions,isImportableRecognition} from './recognition-list'
import {matchesModel} from './model-match'
import {matchesInvoiceTarget,normalizeTargetFilters,type TargetFilters} from './target-filters'
import {ElMessage} from 'element-plus'
import {confirmInvoiceReview,invoiceGrossValue} from './invoice-review'
import {guidedMessage} from './error-guide'
import {buildFileTree,flattenFileTree,type FileTreeItem} from './file-tree'
import FolderTreeActions from './FolderTreeActions.vue'

const invoiceHeadFields=[{key:'number',label:'发票号码'},{key:'date',label:'开票日期'},{key:'net',label:'不含税金额（元）'},{key:'gross',label:'含税金额（元）'},{key:'buyer',label:'购买方'},{key:'seller',label:'销售方'}] as const
const invoiceItemFields=[{key:'goods',label:'项目名称'},{key:'model',label:'规格型号'},{key:'qty',label:'数量'},{key:'unit',label:'单位'},{key:'price',label:'不含税单价（元）'},{key:'net',label:'不含税金额（元）'},{key:'rate',label:'税率'},{key:'tax',label:'税额（元）'},{key:'gross',label:'含税金额（元）'}] as const
const props=defineProps<{config:Config;records:Recognition[];targets:TargetFilters|string[];selectedPaths:string[];disabled:boolean;retryingPath?:string}>()
const retrySelection=defineModel<string[]>('retrySelection',{default:()=>[]})
const retryPaths=computed(()=>new Set(retrySelection.value))
function selectFailures(paths:string[],on:boolean){
 const next=new Set(retrySelection.value)
 for(const path of paths)on?next.add(path):next.delete(path)
 retrySelection.value=[...next]
}
function retryOne(record:Recognition){
 if(props.disabled||record.status!=='error')return
 emit('retry',record)
}
const filters=computed(()=>normalizeTargetFilters(props.targets))
const emit=defineEmits<{'update:selectedPaths':[paths:string[]];import:[];review:[record:Recognition];retry:[record:Recognition]}>()
const query=ref(''),status=ref(''),kind=ref(''),collapsed=ref(new Set<string>()),expanded=ref(new Set<string>()),scroll=ref<HTMLElement>()
const filtered=computed(()=>filterRecognitions(props.records,query.value,status.value,kind.value))
type RecognitionTreeItem=FileTreeItem & {record:Recognition}
const treeItems=computed<RecognitionTreeItem[]>(()=>filtered.value.map(record=>({...record.document,record})))
const roots=computed(()=>buildFileTree(treeItems.value))
const rows=computed(()=>flattenFileTree(roots.value,collapsed.value))
const ready=computed(()=>props.records.filter(r=>r.status==='ready'))
const importable=computed(()=>props.records.filter(isImportableRecognition))
const selected=computed(()=>new Set(props.selectedPaths))
const visibleRecords=computed(()=>rows.value.filter(row=>row.node.kind==='file'&&row.node.item).map(row=>row.node.item!.record))
const filteredFailures=computed(()=>filtered.value.filter(r=>r.status==='error').map(r=>r.document.path))
const checkedFailures=computed(()=>filteredFailures.value.filter(p=>retryPaths.value.has(p)).length)
const selectable=computed(()=>visibleRecords.value.filter(isImportableRecognition))
const selectedCount=computed(()=>importable.value.filter(r=>selected.value.has(r.document.path)).length)
const countOnPage=computed(()=>selectable.value.filter(r=>selected.value.has(r.document.path)).length)
const projectContracts=computed(()=>new Set(selectable.value.filter(r=>r.kind==='contract').map(r=>r.document.projectPath)))
const selectedProjectContracts=computed(()=>new Set(selectable.value.filter(r=>r.kind==='contract'&&selected.value.has(r.document.path)).map(r=>r.document.projectPath)))
const allOnPage=computed(()=>selectable.value.length>0&&selectable.value.filter(r=>r.kind==='invoice').every(r=>selected.value.has(r.document.path))&&[...projectContracts.value].every(p=>selectedProjectContracts.value.has(p)))
watch([query,status,kind],()=>{collapsed.value=new Set();expanded.value=new Set()})
watch(()=>props.records,records=>{
 const paths=new Set(records.map(record=>record.document.path))
 expanded.value=new Set([...expanded.value].filter(path=>paths.has(path)))
})
function isOpen(key:string){return !collapsed.value.has(key)}
function toggleNode(key:string){const next=new Set(collapsed.value);next.has(key)?next.delete(key):next.add(key);collapsed.value=next}
function toggleRecord(record:Recognition,on:boolean){
 const next=new Set(props.selectedPaths)
 if(record.kind==='contract')for(const other of props.records)if(other.kind==='contract'&&other.document.projectPath===record.document.projectPath)next.delete(other.document.path)
 if(on&&isImportableRecognition(record))next.add(record.document.path)
 else if(!on)next.delete(record.document.path)
 emit('update:selectedPaths',[...next])
}
function toggleRecords(records:Recognition[],on:boolean){
 const next=new Set(props.selectedPaths)
 for(const record of records.filter(isImportableRecognition)){
  if(record.kind==='contract'&&on)for(const other of props.records)if(other.kind==='contract'&&other.document.projectPath===record.document.projectPath)next.delete(other.document.path)
  if(on)next.add(record.document.path);else next.delete(record.document.path)
 }
 emit('update:selectedPaths',[...next])
}
function reviewed(record:Recognition){emit('review',record);toggleRecord(record,record.status==='ready')}
function confirmInvoice(record:Recognition){try{reviewed(confirmInvoiceReview(record,props.targets))}catch(error:any){ElMessage.error(guidedMessage(error,'review'))}}
function editableInvoice(record:Recognition){return record.kind==='invoice'&&!record.invoiceReview?.confirmed&&(record.status==='mixed'||record.status==='review')}
function editInvoiceField(record:Recognition,section:'head'|'item',key:string,value:string,index=0){
 const current=record.extracted?.invoice;if(!current)return
 const invoice={...current,head:{...current.head},items:current.items.map(item=>({...item}))}
 if(section==='head')(invoice.head as Record<string,string>)[key]=value
 else (invoice.items[index] as unknown as Record<string,string>)[key]=value
 reviewed({...record,status:'review',reason:'发票识别信息已修改，请对照原件核对后确认。',extracted:{...record.extracted!,invoice},invoiceReview:record.invoiceReview?{...record.invoiceReview,confirmed:false,confirmedAt:''}:undefined})
}
function summary(record:Recognition){return record.kind==='invoice'?[...new Set((record.extracted?.invoice?.items||[]).map(item=>[item.goods,item.model].filter(Boolean).join(' / ')).filter(Boolean))].join('、')||'暂无明细':[...new Set((record.extracted?.contract?.items||[]).map(item=>item.model).filter(Boolean))].join('、')||'暂无型号'}
function detail(path:string){const next=new Set(expanded.value);next.has(path)?next.delete(path):next.add(path);expanded.value=next}
</script>
<template>
 <div class="recognition-results">
  <div class="result-header"><div><h3>识别预览</h3><small>{{ready.length}} 份已完成 · {{importable.length-ready.length}} 份待复核可继续导入 · {{records.length-importable.length}} 份不可导入</small></div><button class="primary" :disabled="!selectedCount||disabled" @click="emit('import')"><UploadCloud/>确认导入 {{selectedCount}} 份</button></div>
  <div class="recognition-filters"><label class="result-search"><Search/><input v-model="query" type="search" aria-label="搜索识别结果" placeholder="搜索文件、项目名称、型号或发票号码"></label><select v-model="status" aria-label="筛选识别状态"><option value="">全部识别状态</option><option value="confirmed">已复核（{{records.filter(r=>r.contractReview?.confirmed||r.invoiceReview?.confirmed).length}}）</option><option v-for="(label,key) in recognitionLabels" :key="key" :value="key">{{label}}（{{records.filter(r=>r.status===key).length}}）</option></select><select v-model="kind" aria-label="筛选识别类型"><option value="">全部资料类型</option><option value="contract">合同</option><option value="invoice">发票</option></select></div>
  <div v-if="filteredFailures.length||retrySelection.length" class="retry-bar">
   <label><input type="checkbox" aria-label="全选当前筛选中的识别失败项"
    :checked="!!filteredFailures.length&&checkedFailures===filteredFailures.length"
    :indeterminate="checkedFailures>0&&checkedFailures<filteredFailures.length"
    :disabled="disabled||!filteredFailures.length"
    @change="selectFailures(filteredFailures,($event.target as HTMLInputElement).checked)">
    全选当前失败项（{{filteredFailures.length}}）</label>
   <span v-if="retrySelection.length" role="status">已选重试 {{retrySelection.length}} 份<template v-if="retrySelection.length>checkedFailures">（含筛选外 {{retrySelection.length-checkedFailures}} 份）</template></span>
   <span v-else>勾选失败项后，点击上方“重新 AI 识别”批量重试。</span>
   <button v-if="retrySelection.length" type="button" class="text" :disabled="disabled" @click="retrySelection=[]">清空重试选择</button>
  </div>
  <div class="recognition-info">
   <span><FolderTree/>项目文件夹树 · 共 {{filtered.length}} 份<span v-if="filtered.length!==records.length"> / 全部 {{records.length}} 份</span> · 已选导入 {{selectedCount}} 份</span>
   <FolderTreeActions v-model="collapsed" :roots="roots" label="识别预览文件夹操作"/>
   <small>同一项目合同使用单选，发票可多选，展开详情可查看识别明细</small>
  </div>
  <div ref="scroll" class="recognition-scroll" role="region" aria-label="识别结果项目树滚动区域" tabindex="0">
   <table class="recognition-table"><caption class="sr-only">按项目文件夹树展示合同与发票识别结果</caption><colgroup><col style="width:42px"><col><col style="width:72px"><col style="width:96px"><col style="width:90px"><col style="width:170px"><col style="width:78px"></colgroup>
    <thead><tr><th><input type="checkbox" aria-label="选择当前视图可导入记录" :checked="allOnPage" :indeterminate="countOnPage>0&&!allOnPage" :disabled="disabled||!selectable.length" @change="toggleRecords(selectable,($event.target as HTMLInputElement).checked)"></th><th>文件夹 / 文件</th><th>类型</th><th>识别状态</th><th>命中 / 明细</th><th>项目名称 / 型号</th><th>详情</th></tr></thead>
    <tbody>
     <template v-for="row in rows" :key="row.node.key">
      <tr v-if="row.node.kind!=='file'" class="recognition-tree-row"><td class="recognition-tree-spacer" aria-hidden="true"></td><td class="recognition-tree-name-cell" colspan="6"><button class="recognition-tree-toggle" :style="{'--tree-indent':(row.node.kind==='project'?0:Math.max(12,row.depth*12))+'px'}" :aria-label="(isOpen(row.node.key)?'收起 ':'展开 ')+row.node.name" @click="toggleNode(row.node.key)"><ChevronDown v-if="isOpen(row.node.key)"/><ChevronRight v-else/><FolderOpen/><b>{{row.node.name}}</b><small>{{row.node.kind==='project'?'项目根目录':'文件夹'}} · {{row.node.count}} 份资料</small></button></td></tr>
      <template v-else>
       <tr class="recognition-row" :class="{'is-selected':selected.has(row.node.item!.record.document.path),'is-retry':retryPaths.has(row.node.item!.path)}">
        <td>
         <input v-if="row.node.item!.record.status==='error'" type="checkbox" :disabled="disabled"
          :aria-label="'选择重试 '+row.node.item!.path" title="勾选此文件进行重试，可多选，不计入导入数量"
          :checked="retryPaths.has(row.node.item!.path)"
          @change="selectFailures([row.node.item!.path],($event.target as HTMLInputElement).checked)">
         <input v-else-if="row.node.item!.record.kind==='contract'" type="radio" :name="'recognition-contract-'+row.node.item!.record.document.projectPath" :aria-label="'选择合同识别结果 '+row.node.item!.record.document.name" :disabled="disabled||!isImportableRecognition(row.node.item!.record)" :checked="selected.has(row.node.item!.record.document.path)&&isImportableRecognition(row.node.item!.record)" @change="toggleRecord(row.node.item!.record,true)"><input v-else type="checkbox" :aria-label="'选择发票识别结果 '+row.node.item!.record.document.name" :disabled="disabled||!isImportableRecognition(row.node.item!.record)" :checked="selected.has(row.node.item!.record.document.path)&&isImportableRecognition(row.node.item!.record)" @change="toggleRecord(row.node.item!.record,($event.target as HTMLInputElement).checked)"></td><td class="result-name" :style="{paddingLeft:(row.depth*18+8)+'px'}"><span class="recognition-branch" aria-hidden="true"></span><FileText/><b :title="row.node.item!.record.document.name">{{row.node.item!.record.document.name}}</b><small>{{row.node.item!.record.document.path}}</small></td><td>{{row.node.item!.record.kind==='contract'?'合同':'发票'}}</td><td><span class="result-status" :class="row.node.item!.record.status">{{(row.node.item!.record.contractReview?.confirmed||row.node.item!.record.invoiceReview?.confirmed)?'已复核':recognitionLabels[row.node.item!.record.status]}}</span></td><td class="result-count">{{row.node.item!.record.matchedCount}} / {{row.node.item!.record.totalCount}}</td><td v-if="row.node.item!.record.status==='error'">
         <button type="button" class="retry-document retry-inline" :disabled="disabled"
          :title="'只重新识别：'+row.node.item!.path" @click="retryOne(row.node.item!.record)">
          <RefreshCw aria-hidden="true" :class="{spin:retryingPath===row.node.item!.path}"/>{{retryingPath===row.node.item!.path?'正在识别…':'仅重试此项'}}
         </button>
        </td><td v-else class="result-models" :title="summary(row.node.item!.record)">{{summary(row.node.item!.record)}}</td><td><button class="detail-button" :aria-label="(expanded.has(row.node.item!.record.document.path)?'收起':'展开')+'识别详情 '+row.node.item!.record.document.name" :aria-expanded="expanded.has(row.node.item!.record.document.path)" @click="detail(row.node.item!.record.document.path)"><ChevronDown v-if="expanded.has(row.node.item!.record.document.path)"/><ChevronRight v-else/>查看</button></td></tr>
       <tr v-if="expanded.has(row.node.item!.record.document.path)" class="recognition-detail"><td colspan="7"><div class="detail-content"><p class="result-reason" :class="row.node.item!.record.status">{{row.node.item!.record.reason}}</p><p class="result-path">{{row.node.item!.record.document.path}}</p><button v-if="row.node.item!.record.status==='error'" class="retry-document" :disabled="disabled" @click="retryOne(row.node.item!.record)"><RefreshCw/>{{retryingPath===row.node.item!.record.document.path?'正在重新识别':'重新识别此文件'}}</button>
        <template v-if="row.node.item!.record.kind==='contract'"><ContractReview :record="row.node.item!.record" :config="config" :targets="filters.contract" :disabled="disabled" @change="reviewed"/><p v-if="row.node.item!.record.extracted?.contract" class="original-items-label">原始识别产品明细（金额为元）</p><table v-if="row.node.item!.record.extracted?.contract" class="detail-table"><thead><tr><th>匹配</th><th>产品型号</th><th>数量 / 单位</th><th>含税金额（元）</th><th>备注</th></tr></thead><tbody><tr v-for="(item,i) in row.node.item!.record.extracted.contract.items" :key="i" :class="{target:matchesModel(item.model,filters.contract)}"><td>{{matchesModel(item.model,filters.contract)?'命中':'未命中'}}</td><td>{{item.model||'待核实'}}</td><td>{{item.qty}} {{item.unit}}</td><td>{{item.totalYuan||'待核实'}}</td><td>{{item.note||'—'}}</td></tr></tbody></table></template>
        <template v-if="row.node.item!.record.extracted?.invoice"><div v-if="editableInvoice(row.node.item!.record)" class="invoice-review-action"><div><b>{{row.node.item!.record.status==='mixed'?'该发票包含命中和未命中筛选条件的明细':'该发票信息待复核'}}</b><small>请对照原件检查下方字段，可直接修正识别错误或补充缺失值，再确认复核。混合发票只导入命中发票筛选条件的明细。</small></div><button class="primary" :disabled="disabled" @click="confirmInvoice(row.node.item!.record)">确认已复核</button></div><div v-else-if="row.node.item!.record.invoiceReview?.confirmed" class="invoice-review-confirmed">已确认人工复核，导入时仅保留命中发票筛选条件的明细。</div><dl class="result-fields"><div v-for="field in invoiceHeadFields" :key="field.key"><dt>{{field.label}}</dt><dd><input v-if="editableInvoice(row.node.item!.record)" class="invoice-review-input" :aria-label="field.label" :value="row.node.item!.record.extracted.invoice.head[field.key]" @input="editInvoiceField(row.node.item!.record,'head',field.key,($event.target as HTMLInputElement).value)"><span v-else>{{row.node.item!.record.extracted.invoice.head[field.key]||'待核实'}}</span></dd></div></dl><div class="invoice-detail-scroll"><table class="detail-table invoice-detail-table"><thead><tr><th>匹配</th><th v-for="field in invoiceItemFields" :key="field.key">{{field.label}}</th></tr></thead><tbody><tr v-for="(item,i) in row.node.item!.record.extracted.invoice.items" :key="i" :class="{target:matchesInvoiceTarget(item,filters.invoice)}"><td>{{matchesInvoiceTarget(item,filters.invoice)?'命中':'未命中'}}</td><td v-for="field in invoiceItemFields" :key="field.key"><input v-if="editableInvoice(row.node.item!.record)" class="invoice-review-input" :aria-label="'第 '+(i+1)+' 行 '+field.label" :value="field.key==='gross'?invoiceGrossValue(item):item[field.key]" @input="editInvoiceField(row.node.item!.record,'item',field.key,($event.target as HTMLInputElement).value,i)"><span v-else>{{(field.key==='gross'?invoiceGrossValue(item):item[field.key])||'待核实'}}</span></td></tr></tbody></table></div></template>
       </div></td></tr>
       </template>
     </template>
     <tr v-if="!rows.length"><td colspan="7" class="result-empty">没有符合当前筛选条件的识别结果</td></tr>
    </tbody>
   </table>
  </div>
  <div class="recognition-pagination"><span>当前显示 {{filtered.length}} 份，共 {{records.length}} 份识别结果</span><div><span>合同按项目单选 · 发票可多选</span></div></div>
 </div>
</template>
<style scoped>
.recognition-info{align-items:center}
.recognition-results{margin-top:24px;border-top:1px solid var(--line);padding-top:22px;min-width:0}
.result-header{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:16px;flex-wrap:wrap}.result-header h3{margin:0 0 5px;font-size:16px}.result-header small,.recognition-info{color:var(--muted);font-size:12px;line-height:1.6}
.recognition-results button{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:32px;padding:5px 10px;font-size:12px}.result-header .primary{min-height:40px;padding:8px 14px;font-size:13px}.recognition-results svg{width:16px;height:16px;flex:none}
.recognition-filters{display:grid;grid-template-columns:minmax(0,1fr) 175px 135px;gap:10px}.result-search{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:7px;padding:0 10px;background:white;min-width:0}.result-search svg{color:var(--muted)}.result-search input{border:0!important;box-shadow:none;width:100%;min-width:0;margin:0;padding:9px 0}.recognition-filters select{width:100%;height:38px;margin:0;font-size:12px}.recognition-info{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:12px 0 9px}
.recognition-scroll{container-type:inline-size;overflow:auto;max-height:520px;border:1px solid var(--line);border-radius:8px;isolation:isolate}.recognition-table{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;min-width:800px;font-size:12px}.recognition-table>thead{position:sticky;top:0;z-index:1;background:#f3f6f7}.recognition-table th{height:40px;text-align:left;font-size:12px;font-weight:600;color:var(--muted);padding:8px 10px;border-bottom:1px solid var(--line)}.recognition-table td{padding:11px 10px;border-bottom:1px solid var(--line);vertical-align:middle}.recognition-table th:first-child,.recognition-table td:first-child{text-align:center}.recognition-table input[type=checkbox]{width:16px;height:16px;padding:0;margin:0;accent-color:var(--accent);cursor:pointer}.recognition-table input:disabled{cursor:default}.recognition-row:hover{background:#f8fafb}.recognition-row.is-selected{background:#f0f8f5}.result-name{overflow:hidden}.result-name b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:500}.result-name small{display:block;margin-top:5px;color:var(--muted);font-size:11px}.result-count{font-variant-numeric:tabular-nums}.result-models{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.result-status{display:inline-block;border-radius:4px;padding:4px 7px;font-size:11px;white-space:nowrap;background:#edf1f3;color:#60717c}.result-status.ready{background:#def1e8;color:#156a4b}.result-status.review,.result-status.mixed{background:#fff1dc;color:#98601c}.result-status.error{background:#fce9e7;color:#a73c35}.detail-button{border:0;background:transparent;color:var(--accent);padding:4px 0!important;white-space:nowrap}
.recognition-detail>td{padding:0!important;text-align:left!important;background:#f8fafb}.detail-content{padding:16px 20px;width:100cqw;box-sizing:border-box}.original-items-label{font-weight:600;margin:16px 0 8px}.result-reason{margin:0 0 8px;line-height:1.7;color:var(--muted)}.result-reason.review,.result-reason.mixed{color:#98601c}.result-reason.error{color:#a73c35}.invoice-review-action{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 14px;margin:0 0 16px;background:#fff7df;border:1px solid #f0dfbd;border-radius:7px;color:#78561b}.invoice-review-action b{display:block;font-size:13px}.invoice-review-action small{margin-top:5px;color:#87601b;line-height:1.6}.invoice-review-action button{flex:none}.invoice-detail-scroll{overflow:auto;max-width:100%}.invoice-detail-table{min-width:1120px}.invoice-review-input{width:100%;min-width:82px;margin:0;padding:5px 6px;border:1px solid #c9d9dc;border-radius:4px;background:#fff;font-size:12px}.invoice-review-confirmed{margin:0 0 16px;padding:11px 14px;background:#e7f5ef;border:1px solid #c7e4dc;border-radius:7px;color:#08765f;font-size:12px;line-height:1.6}.retry-document{margin:0 0 12px;color:var(--accent);border:1px solid var(--line);border-radius:6px;background:white}.retry-document:disabled{opacity:.65}.result-path{margin:0 0 16px;overflow-wrap:anywhere;color:var(--muted);font-size:11px}.result-fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 20px;margin:0 0 16px}.result-fields dt{color:var(--muted);font-size:11px;margin-bottom:4px}.result-fields dd{margin:0;overflow-wrap:anywhere;line-height:1.7}.detail-table{width:100%;table-layout:fixed;border-collapse:collapse;background:white}.detail-table th,.detail-table td{text-align:left!important;padding:9px!important;overflow-wrap:anywhere;border:1px solid var(--line)}.detail-table tr.target{background:#edf8f2}.result-empty{text-align:center!important;padding:30px!important;color:var(--muted)}
.recognition-pagination{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:12px;font-size:12px;color:var(--muted)}.recognition-pagination>div{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.recognition-pagination label{display:flex;align-items:center;gap:6px}.recognition-pagination select{width:64px;height:32px;margin:0;padding:4px 6px;font-size:12px}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media(max-width:700px){.invoice-review-action{align-items:flex-start;flex-direction:column}.invoice-review-action button{width:100%}.recognition-filters{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.result-search{grid-column:1/-1}.recognition-scroll{max-height:460px}.recognition-pagination{align-items:flex-start;flex-direction:column}.result-header{gap:12px}.recognition-info small{width:100%}}
.recognition-info>span{display:flex;align-items:center;gap:6px}.recognition-info>span>svg{width:16px;color:var(--accent)}.recognition-tree-row td{padding:0!important;background:#f2f7f7;border-bottom:1px solid #ceddde}.recognition-tree-toggle{display:flex!important;justify-content:flex-start!important;padding:0 10px 0 var(--tree-indent)!important;align-items:center;gap:7px;width:100%;min-height:43px;border:0;background:transparent;color:var(--ink);text-align:left}.recognition-tree-toggle svg:first-child{width:15px;color:#6d8a92;flex:none}.recognition-tree-toggle svg:nth-child(2){width:17px;color:var(--accent);flex:none}.recognition-tree-toggle b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}.recognition-tree-toggle small{color:var(--muted);font-size:11px;white-space:nowrap}.recognition-row .result-name{display:flex;align-items:center;gap:7px;min-width:0}.recognition-row .result-name>.recognition-branch{width:15px;height:1px;background:#c6d7da;flex:none}.recognition-row .result-name>svg{width:16px;color:#6d8790;flex:none}.recognition-table input[type=radio]{width:16px;height:16px;padding:0;margin:0;accent-color:var(--accent);cursor:pointer}.recognition-table input:disabled{cursor:default}
.recognition-row .result-name{display:grid;grid-template-columns:15px 16px minmax(0,1fr);row-gap:3px}
.recognition-row .result-name small{grid-column:3;overflow-wrap:anywhere;margin-top:0}
.retry-bar{display:flex;align-items:center;gap:6px 16px;flex-wrap:wrap;padding:9px 12px;background:#fff8ed;border:1px solid #f1dfbf;border-radius:7px;font-size:12px;color:#80511c;margin:12px 0}
.retry-bar label{display:inline-flex;align-items:center;gap:8px;font-weight:600;cursor:pointer}
.retry-bar input{width:16px;height:16px;margin:0;accent-color:var(--accent)}
.retry-bar button{margin-left:auto;padding:3px 0;font-size:12px}
.recognition-row.is-retry{background:#fff6e9}
.recognition-row.is-retry td:first-child{box-shadow:inset 3px 0 #c47b24}
.retry-document.retry-inline{display:inline-flex;align-items:center;justify-content:center;gap:5px;margin:0;padding:6px 9px;font-size:12px;white-space:nowrap}
.retry-inline svg{width:14px;height:14px}
</style>


