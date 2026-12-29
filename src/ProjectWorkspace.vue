<script setup lang="ts">
import {computed,onUnmounted,ref,watch} from 'vue'
import {ElMessage,ElMessageBox} from 'element-plus'
import {BrainCircuit,RefreshCw,FolderSearch,ScanLine,KeyRound,LoaderCircle,Check,TriangleAlert,X} from 'lucide-vue-next'
import {db as legacyDb,type LocalDB} from './runner'
import {apiKeyStorageName,accountApiKeyStorageName,loadSavedApiKey,saveApiKey} from './ai-credentials'
import {file,type Root} from './library'
import type {Config} from './model'
import {classifyRecognition,DEFAULT_AI_MODEL,listAIModels,testAIConnection,recognizeDocuments,type Recognition} from './ai'
import {projectDirs,projectDataDir} from './model'
import RecognitionList from './RecognitionList.vue'
import TargetFilterLists from './TargetFilterLists.vue'
import {emptyTargetFilters,hasTargetForKind,normalizeTargetFilters,type TargetFilters} from './target-filters'
import ProjectAttachmentList from './ProjectAttachmentList.vue'
import {scanProjects,type ProjectScan} from './project'
import {guidedMessage,type Area} from './error-guide'
import {applySingleRetry,isImportableRecognition,selectedFailures} from './recognition-list'
import {selectAttachmentPage} from './attachment-list'

const props=defineProps<{root?:Root;config:Config;library:string;busy:string;database?:LocalDB;accountId?:string;runWorker:(kind:string,result?:any)=>Promise<any>}>()
const emit=defineEmits<{changed:[]}>()
const db=props.database||legacyDb
const credentialName=props.accountId?accountApiKeyStorageName(props.accountId):apiKeyStorageName
const savedCredential=loadSavedApiKey(undefined,credentialName),keyStorageError=ref(savedCredential.error)
const scan=ref<ProjectScan>(),scanError=ref(''),model=ref(DEFAULT_AI_MODEL),models=ref<string[]>([DEFAULT_AI_MODEL]),apiKey=ref(savedCredential.value),targetFilters=ref<TargetFilters>(emptyTargetFilters()),autoRenameDuplicates=ref(true),duplicateNamePosition=ref<'suffix'|'prefix'>('suffix'),selectedPaths=ref<string[]>([]),records=ref<Recognition[]>([]),acceptedPaths=ref<string[]>([]),status=ref(''),localError=ref(''),loading=ref(false),connected=ref(false),retryingPath=ref('')
let controller:AbortController|undefined,saveTimer:number|undefined,settingsVersion=0
const settingsLoading=ref(true)
let pendingSettings:{library:string;value:Record<string,unknown>}|undefined
const retrySelection=ref<string[]>([])
const failedSelection=computed(()=>selectedFailures(records.value,retrySelection.value))
const selectedPathSet=computed(()=>new Set(selectedPaths.value))
const selectedDocs=computed(()=>scan.value?.files.filter(x=>selectedPathSet.value.has(x.path)&&x.directory<2)||[])
const eligible=computed(()=>records.value.filter(isImportableRecognition))
const chosenRecognitions=computed(()=>eligible.value.filter(x=>acceptedPaths.value.includes(x.document.path)))
const activeFilters=computed(()=>normalizeTargetFilters(targetFilters.value))
const missingFilter=computed(()=>selectedDocs.value.some(doc=>!hasTargetForKind(activeFilters.value,doc.directory===0?'contract':'invoice')))
const totalSelectedSize=computed(()=>selectedDocs.value.reduce((sum,x)=>sum+x.size,0))
const bytes=(n:number)=>n<1024*1024?`${(n/1024).toFixed(0)} KB`:`${(n/1024/1024).toFixed(1)} MB`
const duplicateNameExample=computed(()=>duplicateNamePosition.value==='prefix'?'01_电力设备买卖合同书':'电力设备买卖合同书_01')
async function flushSettings(){
 if(saveTimer){window.clearTimeout(saveTimer);saveTimer=undefined}
 const pending=pendingSettings;pendingSettings=undefined
 if(pending)try{await db.keep('ai:'+pending.library,pending.value)}catch(error){localError.value='筛选设置保存失败，'+guidedMessage(error,'library')}
}
async function loadSettings(){
 const library=props.library,version=++settingsVersion
 settingsLoading.value=true
 await flushSettings()
 if(library!==props.library||version!==settingsVersion)return
 try{
  const saved=library?await db.read('ai:'+library):undefined
  if(library!==props.library||version!==settingsVersion)return
  model.value=saved?.model||DEFAULT_AI_MODEL
  targetFilters.value=normalizeTargetFilters(saved?.targetFilters||saved?.targetModels||'')
  autoRenameDuplicates.value=saved?.autoRenameDuplicates!==false
  duplicateNamePosition.value=saved?.duplicateNamePosition==='prefix'?'prefix':'suffix'
 }catch(error){localError.value='筛选设置读取失败，'+guidedMessage(error,'library')}
 finally{if(library===props.library&&version===settingsVersion)settingsLoading.value=false}
}
function saveSettings(){
 if(settingsLoading.value||!props.library)return
 if(saveTimer)window.clearTimeout(saveTimer)
 pendingSettings={library:props.library,value:{model:model.value,targetFilters:JSON.parse(JSON.stringify(targetFilters.value)),autoRenameDuplicates:autoRenameDuplicates.value,duplicateNamePosition:duplicateNamePosition.value}}
 saveTimer=window.setTimeout(()=>void flushSettings(),400)
}
watch(()=>props.library,()=>{retrySelection.value=[];records.value=[];acceptedPaths.value=[];void loadSettings()},{immediate:true})
watch([model,targetFilters,autoRenameDuplicates,duplicateNamePosition],saveSettings,{deep:true,flush:'sync'})
watch(activeFilters,()=>{if(records.value.length){records.value=records.value.map(r=>classifyRecognition(r,activeFilters.value,props.config));acceptedPaths.value=acceptedPaths.value.filter(path=>records.value.some(r=>r.document.path===path&&r.status==='ready'))}})
watch(apiKey,()=>{connected.value=false})
function persistApiKey(event:Event){
 keyStorageError.value=saveApiKey((event.target as HTMLInputElement).value,undefined,credentialName).error
}
function reloadSavedApiKey(event:StorageEvent){
 if(event.storageArea!==window.localStorage||event.key!==credentialName&&event.key!==null)return
 const saved=loadSavedApiKey(undefined,credentialName)
 apiKey.value=saved.value;keyStorageError.value=saved.error
}
window.addEventListener('storage',reloadSavedApiKey)
onUnmounted(()=>{settingsVersion++;window.removeEventListener('storage',reloadSavedApiKey);void flushSettings();controller?.abort()})
function fail(error:unknown,area:Area){
 status.value=''
 localError.value=guidedMessage(error,area)
}
async function scanNow(){
 if(!props.root)return fail('请先打开资料库','scan')
 loading.value=true;localError.value='';status.value='正在扫描项目文件夹'
 try{const result=await props.runWorker('project-scan') as ProjectScan;scan.value=result;selectedPaths.value=[];retrySelection.value=[];records.value=[];acceptedPaths.value=[];status.value=`扫描完成，共发现 ${result.projects.length} 个项目、${result.invoices.length} 个发票文件和 ${result.contracts.length} 个合同文件`;ElMessage.success(status.value)}catch(e:any){fail(e,'scan')}finally{loading.value=false}
}
function toggleKind(kind:0|1,on:boolean){const docs=scan.value?.files.filter(x=>x.directory===kind)||[];selectedPaths.value=selectAttachmentPage(selectedPaths.value,docs,on,scan.value?.files||[])}
async function syncPaths(){
 loading.value=true;localError.value='';status.value='正在扫描并同步全部项目的附件路径'
 try{
  const result=await props.runWorker('project-paths'),counts=result.counts
  const summary=`合同 ${counts.contractFile}、发票 ${counts.invoiceFile}、查验截图 ${counts.screenFile}、更名证明 ${counts.proofFile} 个单元格`
  status.value=result.updated?`已同步 ${result.updatedPaths} 个附件路径，更新 ${result.updated} 个单元格（${summary}）。新增合同 ${result.addedContracts} 行、发票 ${result.addedInvoices} 行。备份保存在 ${result.backup}`:`已核对 ${result.scanned} 个附件，总表附件路径无需更新。`
  if(result.warnings.length)status.value+=`\n待核对 ${result.warnings.length} 项\n`+result.warnings.join('\n')
  emit('changed');if(result.warnings.length)ElMessage.warning('附件同步已完成，部分资料需要核对');else ElMessage.success(result.updated?'已写入并复读验证全部附件路径':'附件路径已是最新')
 }catch(e:any){fail(e,'sync')}finally{loading.value=false}
}
async function refreshModels(test=false){
 localError.value='';connected.value=false
 try{const result=test?await testAIConnection(apiKey.value):{models:await listAIModels(apiKey.value)};models.value=result.models;if(!models.value.includes(model.value))model.value=models.value.includes(DEFAULT_AI_MODEL)?DEFAULT_AI_MODEL:models.value[0]||DEFAULT_AI_MODEL;connected.value=true;status.value=`已连接 DeepSeek，可用模型 ${'count' in result?result.count:result.models.length} 个`;ElMessage.success(test?'DeepSeek 连接成功':'模型列表已刷新')}catch(e:any){fail(e,'model')}
}
async function startRecognition(){
 if(loading.value||props.busy)return
 if(failedSelection.value.length)return retryRecognition(failedSelection.value)
 if(!apiKey.value.trim())return fail('请输入 DeepSeek API Key','model')
 const targets=activeFilters.value
 if(missingFilter.value)return fail('请为所选资料添加对应的合同或发票筛选条件','ai')
 const docs=selectedDocs.value;if(!docs.length)return fail('请勾选要识别的合同或发票文件','ai')
 const large=docs.find(x=>x.size>100*1024*1024)
 if(large)return fail('文件“'+large.name+'”超过 100 MiB，请压缩或拆分后重新扫描。','ai')
 acceptedPaths.value=[];records.value=[];controller=new AbortController();loading.value=true;localError.value=''
 try{
  records.value=await recognizeDocuments(docs,{apiKey:apiKey.value,model:model.value},props.config,targets,text=>{status.value=text},fetch,controller.signal)
  status.value=`识别结束，可导入 ${records.value.filter(x=>x.status==='ready').length} 份，待复核 ${records.value.filter(x=>['review','mixed'].includes(x.status)).length} 份`
  const readyRecords=records.value.filter(x=>x.status==='ready'),selected=new Set(readyRecords.filter(x=>x.kind==='invoice').map(x=>x.document.path)),contractProjects=new Set<string>()
  for(const record of readyRecords.filter(x=>x.kind==='contract').sort((a,b)=>a.document.path.localeCompare(b.document.path,'zh-CN'))){if(contractProjects.has(record.document.projectPath))continue;contractProjects.add(record.document.projectPath);selected.add(record.document.path)}
  acceptedPaths.value=[...selected]
 }catch(e:any){if(controller.signal.aborted)status.value='已停止当前识别';else fail(e,'ai')}finally{controller=undefined;loading.value=false}
}
function updateReview(record:Recognition){records.value=records.value.map(r=>r.document.path===record.document.path?record:r)}
async function retryRecognition(input:Recognition|Recognition[]){
 if(loading.value||props.busy||settingsLoading.value)return
 const requested=Array.isArray(input)?input:[input]
 const queue=selectedFailures(records.value,requested.map(r=>r.document.path))
 if(!queue.length)return
 const targets=activeFilters.value,settings={apiKey:apiKey.value,model:model.value}
 if(!settings.apiKey.trim())return fail('请输入 DeepSeek API Key 后重新识别','model')
 if(!settings.model.trim())return fail('请选择 AI 模型后重新识别','model')
 if(queue.some(r=>!hasTargetForKind(targets,r.kind)))return fail('请添加所选失败文件对应的合同或发票筛选条件后重新识别','ai')
 const batch=new AbortController()
 controller=batch;loading.value=true;localError.value=''
 let finished=0,failed=0
 try{
  for(const record of queue){
   batch.signal.throwIfAborted()
   const path=record.document.path,prefix='正在重试 '+(finished+1)+' / '+queue.length+'：'
   retryingPath.value=path
   status.value=prefix+record.document.name
   let next:Recognition
   try{
    // Refresh this file only. Do not rescan the project or clear other results.
    const original=props.root?await file(props.root,path):record.document.file
    batch.signal.throwIfAborted()
    if(original.size>100*1024*1024)throw Error('文件超过 100 MiB，请压缩或拆分后再试。')
    const document={...record.document,file:original,size:original.size}
    const [result]=await recognizeDocuments([document],settings,props.config,targets,text=>{status.value=prefix+text.replace(/^AI 识别 1 \/ 1：/,'')},fetch,batch.signal)
    if(!result)throw Error('单文件识别未返回结果')
    next=result
   }catch(error){
    batch.signal.throwIfAborted()
    next={...record,status:'error',reason:guidedMessage(error,'ai')}
   }
   batch.signal.throwIfAborted()
   const result=applySingleRetry(records.value,acceptedPaths.value,path,next)
   records.value=result.records
   acceptedPaths.value=result.selectedPaths
   if(next.status==='error')failed++
   else retrySelection.value=retrySelection.value.filter(p=>p!==path)
   finished++
  }
  status.value='重新识别完成：已处理 '+finished+' 份，仍失败 '+failed+' 份。请在识别预览中核对结果。'
  if(failed)ElMessage.warning(status.value);else ElMessage.success(status.value)
 }catch(error){
  if(batch.signal.aborted)status.value='已停止重试，保留已处理的 '+finished+' 份结果，未完成的文件可继续重试。'
  else fail(error,'ai')
 }finally{controller=undefined;retryingPath.value='';loading.value=false}
}
function cancel(){controller?.abort(new DOMException('用户停止识别','AbortError'))}
async function importResults(){
 if(!chosenRecognitions.value.length)return fail('请勾选至少一份“可导入”识别结果','import')
 const pending=chosenRecognitions.value.filter(record=>record.status!=='ready')
 if(pending.length){
  const names=pending.map(record=>record.document.name).join('、')
  try{await ElMessageBox.confirm(`当前选择中还有 ${pending.length} 份待复核数据。继续导入时，未补全的字段会在总表中留空。\n\n${names}`,'仍有待复核数据',{confirmButtonText:'继续导入',cancelButtonText:'返回补全',closeOnClickModal:false})}catch{status.value='已取消导入，未写入总表';ElMessage.info('已返回复核，当前没有写入总表');return}
 }
 loading.value=true;localError.value=''
 try{
  const records=chosenRecognitions.value.map(({document,...recognition})=>{const {file,...metadata}=document;return {...recognition,document:metadata}})
  const options={autoRenameDuplicates:autoRenameDuplicates.value,duplicateNamePosition:duplicateNamePosition.value}
  status.value='正在检查合同名称和导入映射，尚未写入总表'
  const preview=await props.runWorker('ai-name-preview',{records,targetFilters:activeFilters.value,...options})
  if(preview.renamedContracts.length){
   const list=preview.renamedContracts.map((x:any)=>`${x.from} → ${x.to}`).join('\n')
   status.value=`发现 ${preview.renamedContracts.length} 个重复合同名称，等待确认自动编号`
   try{
    await ElMessageBox.confirm(`以下合同名称将自动调整\n\n${list}\n\n点击“确认并导入”后才会写入总表。点击“返回检查”则不会写入任何数据。`,'确认合同名称编号',{confirmButtonText:'确认并导入',cancelButtonText:'返回检查',closeOnClickModal:false})
   }catch{
    status.value='已取消导入，未写入总表'
    ElMessage.info('已返回检查，当前没有写入总表')
    return
   }
  }
  status.value='正在写入总表并复读验证'
  const result=await props.runWorker('ai-import',{records,targetFilters:activeFilters.value,...options,expectedNameChanges:preview.renamedContracts})
  status.value=`导入并复读验证完成。合同新增 ${result.contractsAdded}、补全 ${result.contractsMerged}；发票新增 ${result.invoicesAdded}、补全 ${result.invoicesMerged}；写入 ${result.detailsAdded} 条物资明细。${result.renamedContracts?.length?`自动编号 ${result.renamedContracts.length} 个合同名称：${result.renamedContracts.map((x:any)=>`${x.from} → ${x.to}`).join('、')}。`:''}备份：${result.backup}`
  emit('changed')
  ElMessage.success('AI 识别结果已写入并复读验证')
 }catch(e:any){fail(e,'import')}finally{loading.value=false}
}
</script>
<template>
 <section class="project-workspace block">
  <div class="workspace-title"><div><span class="tile"><FolderSearch/></span><div><h2>项目扫描与 AI 识别</h2><p>扫描项目目录，一键同步全部附件路径，并筛选型号后识别合同与发票。</p></div></div><button :disabled="!root||loading||!!busy" @click="scanNow"><RefreshCw/>{{scan?'扫描刷新项目':'扫描项目'}}</button></div>
  <div v-if="!root" class="workspace-empty"><FolderSearch/><p>打开资料库后即可扫描 01_项目数据 内的各项目文件夹。</p></div>
  <template v-else>
   <div class="workspace-actions"><div><b>{{scan?`${scan.projects.length} 个项目 · ${scan.contracts.length} 份合同文件 · ${scan.invoices.length} 张发票`:'尚未扫描'}}</b><small>实际项目统一放在 {{projectDataDir}} 内，合同直接放在合同附件目录，发票按逐票目录归档，分别放入发票、查验截图和更名证明。</small></div><button class="text" :disabled="!scan||loading" title="选择所有项目的发票，包含其他分页和筛选外的文件" @click="toggleKind(1,true)">全选发票</button><button class="text" :disabled="!scan||loading" title="选择所有项目的合同，包含其他分页和筛选外的文件" @click="toggleKind(0,true)">全选合同</button><button class="text" :disabled="!selectedPaths.length||loading" @click="selectedPaths=[]">清除选择</button></div>
   <div v-if="scan&&!scan.projects.length" class="muted">未发现完整项目目录，请在 {{projectDataDir}} 内创建项目，并确认每个项目均包含 {{projectDirs.join('、')}}。</div>
   <ProjectAttachmentList v-if="scan?.projects.length" :scan="scan" v-model:selected-paths="selectedPaths" :disabled="loading||!!busy"/>
   <div v-if="scan?.unsupported.length" class="scan-warning"><TriangleAlert/>有 {{scan.unsupported.length}} 个发票目录内文件格式未支持，请将原件转换为 PDF、JPG、JPEG 或 PNG 后重新扫描，直接改扩展名无效。</div>
   <div class="workspace-actions"><div><b>已选 {{selectedDocs.length}} 个文件 · {{bytes(totalSelectedSize)}}</b><small>同步会扫描全部项目的四类附件，无需勾选。勾选仅用于 AI 识别合同和发票。</small></div><button :disabled="!root||loading||!!busy" @click="syncPaths"><RefreshCw/>同步总表附件路径</button></div>
  </template>
  <div v-if="localError" class="workspace-error" role="alert"><TriangleAlert/>{{localError}}</div><p v-if="status&&!loading" class="workspace-status"><Check/>{{status}}</p>
 </section>
 <section class="block ai-settings">
  <div class="workspace-title ai-settings-heading">
   <div class="ai-settings-heading-main"><span class="tile"><BrainCircuit/></span><div><h2>AI 模型与筛选</h2><p>设置识别模型，分别管理合同和发票的筛选条件。</p></div></div>
   <span class="connection" :class="{connected}" role="status"><span class="connection-dot" aria-hidden="true"></span>{{connected?'已连接':'待连接'}}</span>
  </div>
  <div class="ai-grid">
   <div class="ai-field"><label for="ai-model">识别模型</label><select id="ai-model" v-model="model" :disabled="loading" aria-describedby="ai-model-help"><option v-for="item in models" :key="item" :value="item">{{item}}</option></select><small id="ai-model-help">默认 deepseek-flash，可刷新当前账户可用模型。</small></div>
   <div class="ai-field"><label for="ai-api-key">DeepSeek API Key</label><input id="ai-api-key" v-model="apiKey" @input="persistApiKey" type="password" autocomplete="off" placeholder="粘贴 API Key" aria-describedby="ai-key-help" :disabled="loading"><small id="ai-key-help" :class="{'key-storage-error':keyStorageError}" :role="keyStorageError?'alert':undefined">{{keyStorageError||(apiKey.trim()?'已自动保存在本机，重新打开网页会自动填入。清空输入框可删除已保存的密钥。':'填写后自动保存在当前浏览器，刷新或关闭网页后仍会记住。请仅在可信电脑上保存。')}}</small></div>
  </div>
  <div class="ai-buttons"><button @click="refreshModels(false)" :disabled="!apiKey.trim()||loading"><RefreshCw/>刷新模型列表</button><button @click="refreshModels(true)" :disabled="!apiKey.trim()||loading"><KeyRound/>测试连接</button></div>
  <TargetFilterLists v-model="targetFilters" :disabled="loading||!!busy||settingsLoading"/>
  <div class="duplicate-name-settings">
   <div class="duplicate-name-toggle"><label for="ai-auto-rename">AI 导入遇到合同名称重复时自动编号</label><input id="ai-auto-rename" v-model="autoRenameDuplicates" type="checkbox" :disabled="loading" aria-describedby="ai-auto-rename-help"></div>
   <div class="duplicate-name-position"><label for="ai-name-position">编号位置</label><select id="ai-name-position" v-model="duplicateNamePosition" :disabled="loading||!autoRenameDuplicates" aria-describedby="ai-auto-rename-help"><option value="suffix">后缀（合同名称_01）</option><option value="prefix">前缀（01_合同名称）</option></select></div>
   <small id="ai-auto-rename-help">自动编号默认开启，导入前会列出名称变化供确认。示例：{{duplicateNameExample}}。设置保存在当前资料库。</small>
  </div>
  <div class="ai-disclosure"><p>勾选的 PDF 或图片将发送至 DeepSeek OCR 与模型接口，并产生 API 用量。PDF 整份 OCR 截断时会逐页重试，增加 API 用量。取消识别后，已提交的云端 OCR 任务仍可能完成并计入用量。</p><p>合同与发票分别按各自列表筛选，同一列表命中任意一条即可。原始名称和规格均保留。合同缺失字段可在详情中补充，混合发票需人工复核后导入命中明细。</p></div>
  <div class="ai-run">
   <div class="ai-run-buttons">
    <button v-if="failedSelection.length" class="primary" @click="retryRecognition(failedSelection)" :disabled="loading||!!busy||settingsLoading"><RefreshCw/>重新 AI 识别（{{failedSelection.length}} 份）</button>
    <button v-else class="primary" @click="startRecognition" :disabled="!selectedDocs.length||!apiKey.trim()||missingFilter||settingsLoading||loading||!!busy"><ScanLine/>开始 AI 扫描</button>
    <button v-if="loading&&controller" @click="cancel"><X/>停止等待</button>
   </div>
   <span v-if="loading" class="ai-run-status" role="status"><LoaderCircle class="spin"/>{{status||'处理中'}}</span>
   <span v-else-if="failedSelection.length" class="ai-run-hint">仅重试勾选的失败文件，其他识别和复核结果保留。</span>
   <span v-else class="ai-run-hint">{{missingFilter?'请为所选资料添加对应的筛选条件':selectedDocs.length?'已选 '+selectedDocs.length+' 个文件用于 AI 识别':'请先在上方勾选合同或发票'}}</span>
  </div>
  <RecognitionList v-if="records.length" v-model:retry-selection="retrySelection" :config="config" :records="records" :targets="activeFilters" :selected-paths="acceptedPaths" :disabled="loading||!!busy" :retrying-path="retryingPath" @update:selected-paths="acceptedPaths=$event" @import="importResults" @review="updateReview" @retry="retryRecognition"/>
 </section>
</template>

<style scoped>
.ai-settings{min-width:0}
.ai-settings-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:24px}
.ai-settings-heading-main{display:flex;align-items:center;gap:12px;min-width:0}
.ai-settings-heading-main .tile{flex:none}
.ai-settings-heading h2{font-size:18px;line-height:1.4;margin:0 0 5px}
.ai-settings-heading p{font-size:12px;line-height:1.7;color:var(--muted);margin:0}
.connection{display:inline-flex;align-items:center;gap:6px;flex:none;white-space:nowrap;border:1px solid var(--line);background:#f7f9fa;color:var(--muted);border-radius:20px;padding:5px 10px;font-size:12px;line-height:1.5}
.connection-dot{width:6px;height:6px;border-radius:50%;background:#8a9da5}
.connection.connected{color:var(--accent);border-color:#c7e4dc;background:var(--tint)}
.connection.connected .connection-dot{background:var(--accent)}
.ai-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:20px}
.ai-field{display:flex;flex-direction:column;gap:8px;min-width:0}
.ai-field label{font-size:13px;font-weight:600;line-height:1.5;color:var(--ink)}
.ai-field input,.ai-field select{width:100%;height:42px;box-sizing:border-box;margin:0;font-size:14px}
.ai-field small{font-size:12px;line-height:1.7;color:var(--muted);overflow-wrap:anywhere}
.ai-field small.key-storage-error{color:#9f3a29}
.ai-field input:disabled,.ai-field select:disabled{background:#f5f7f8;color:#70858d}
.ai-buttons{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:10px;margin:14px 0 22px}
.ai-settings button{min-height:40px;font-size:13px;padding:9px 14px;justify-content:center}
.ai-settings button svg{width:16px;height:16px;flex:none}
.ai-settings input::placeholder{color:#81949d;opacity:1}
.ai-settings input:focus-visible,.ai-settings select:focus-visible,.ai-settings textarea:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.duplicate-name-settings{display:grid;grid-template-columns:minmax(0,1fr) minmax(220px,320px);gap:10px 18px;align-items:center;margin-top:16px;padding:14px 16px;border:1px solid var(--line);border-radius:8px;background:#fbfcfc}
.duplicate-name-settings>small{grid-column:1/-1;font-size:12px;line-height:1.7;color:var(--muted)}
.duplicate-name-toggle{display:flex;align-items:center;gap:10px;min-height:40px}
.duplicate-name-toggle label,.duplicate-name-position label{font-size:13px;font-weight:600;color:var(--ink)}
.duplicate-name-toggle input{width:17px;height:17px;accent-color:var(--accent)}
.duplicate-name-position{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:10px}
.duplicate-name-position select{height:40px;width:100%;box-sizing:border-box;border:1px solid #c8d7db;border-radius:6px;background:#fff;color:var(--ink);font:inherit;padding:0 10px}
.duplicate-name-position select:disabled{background:#f5f7f8;color:#70858d}
.ai-disclosure{margin-top:16px;padding:12px 14px;background:#f5f8f9;border-left:3px solid #d6e5e8;border-radius:0 5px 5px 0;font-size:12px;line-height:1.8;color:var(--muted)}
.ai-disclosure p{margin:0}.ai-disclosure p+p{margin-top:4px}
.ai-run{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:18px;margin-top:20px}
.ai-run-buttons{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.ai-run .primary{min-height:42px;padding:10px 18px}
.ai-run-hint,.ai-run-status{font-size:12px;color:var(--muted);line-height:1.7;overflow-wrap:anywhere}
.ai-run-status{display:flex;align-items:center;gap:6px;min-width:0}
.ai-run-status svg{width:16px;height:16px;flex:none}
@media(max-width:700px){
 .ai-settings-heading{align-items:flex-start;flex-wrap:wrap;margin-bottom:20px;gap:12px}
 .ai-settings-heading-main{flex:1 1 250px}
 .ai-grid{grid-template-columns:minmax(0,1fr);gap:18px}
 .ai-buttons{justify-content:flex-start;margin:14px 0 20px}
 .duplicate-name-settings{grid-template-columns:minmax(0,1fr)}
 .duplicate-name-settings>small{grid-column:auto}
 .duplicate-name-position{grid-template-columns:1fr}
 .ai-run{align-items:flex-start;flex-direction:column;gap:10px}
 .ai-disclosure{padding:10px 12px}
}
</style>
