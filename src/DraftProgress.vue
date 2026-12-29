<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {CheckCircle2,LoaderCircle,Clock3,TriangleAlert,ChevronRight} from 'lucide-vue-next'
import {progressTotals,progressMessage,progressSteps,phaseLabels,statusLabels,itemLabels,formatElapsed,type DraftProgress} from './draft-progress'
const props=defineProps<{progress:DraftProgress,live:boolean,storageWarning?:string}>()
defineEmits<{records:[],reconnect:[]}>()
const clock=ref(Date.now()),expanded=ref(new Set<string>())
let interval:ReturnType<typeof setInterval>|undefined
onMounted(()=>{interval=setInterval(()=>{clock.value=Date.now()},1000)})
onBeforeUnmount(()=>{if(interval)clearInterval(interval)})
const totals=computed(()=>progressTotals(props.progress))
const active=computed(()=>props.progress.jobs.find(j=>j.id===props.progress.currentJobId))
const activeIndex=computed(()=>props.progress.jobs.findIndex(j=>j.id===props.progress.currentJobId)+1)
const invoiceIndex=computed(()=>active.value?.invoices.findIndex(v=>v.id===props.progress.currentInvoiceId)??-1)
const steps=computed(()=>progressSteps(props.progress))
const isRunning=computed(()=>props.live&&['running','pausing'].includes(props.progress.status))
const stopped=computed(()=>!['running','pausing','completed'].includes(props.progress.status))
const elapsed=computed(()=>formatElapsed((isRunning.value?clock.value:props.progress.endedAt||props.progress.updatedAt)-props.progress.startedAt))
const phaseElapsed=computed(()=>formatElapsed((isRunning.value?clock.value:props.progress.endedAt||props.progress.updatedAt)-props.progress.phaseStartedAt))
watch(()=>props.progress.currentJobId,id=>{if(id)expanded.value=new Set([...expanded.value,id])},{immediate:true})
watch(()=>props.progress.runId,()=>{expanded.value=new Set(props.progress.currentJobId?[props.progress.currentJobId]:[])})
function toggle(id:string){const next=new Set(expanded.value);next.has(id)?next.delete(id):next.add(id);expanded.value=next}
</script>

<template>
<section class="draft-progress-panel" :class="progress.status" aria-label="草稿录入进度">
 <div class="dp-heading"><div><span class="dp-eyebrow">{{live?'本次任务':'最近一次任务'}} · {{progress.mode}}</span><h3>草稿录入进度</h3></div><span class="dp-badge" role="status"><LoaderCircle v-if="isRunning" class="dp-spin"/><CheckCircle2 v-else-if="progress.status==='completed'"/><TriangleAlert v-else/>{{statusLabels[progress.status]}}</span></div>
 <div class="dp-summary"><strong class="dp-percent">{{totals.percent}}<small>%</small></strong><div><span>合同 <b>{{totals.completedContracts}} / {{totals.contracts}}</b> 已完成</span><span v-if="totals.invoices">发票 <b>{{totals.completedInvoices}} / {{totals.invoices}}</b> 已保存或核对</span></div><span class="dp-elapsed"><Clock3/>任务耗时 {{elapsed}}</span></div>
 <div class="dp-track" role="progressbar" aria-label="录入总体进度" :aria-valuenow="totals.percent" aria-valuemin="0" aria-valuemax="100" :aria-valuetext="!totals.invoices?totals.percent+'%，已完成 '+totals.completedContracts+' 份合同':`${totals.percent}%，已完成 ${totals.completedContracts} 份合同，${totals.completedInvoices} 张发票`"><div :style="{width:totals.percent+'%'}"></div></div>
 <p v-if="!totals.invoices" class="dp-help">仅处理合同。进度按合同确认、返回列表累计，报告导出成功后达到 100%。</p>
 <p v-else class="dp-help">进度按合同确认、发票确认、返回列表三个实际完成节点累计，报告导出成功后达到 100%。</p>
 <div class="dp-current" aria-live="polite" aria-atomic="true">
  <div class="dp-current-head"><b>{{phaseLabels[progress.phase]}}</b><small>{{isRunning?'当前阶段已用时':'停留阶段耗时'}} {{phaseElapsed}}</small></div>
  <p v-if="active" class="dp-subject">合同 {{activeIndex}} / {{totals.contracts}} · {{active.contractId}} · {{active.name}}</p>
  <p v-if="invoiceIndex>=0" class="dp-invoice">当前合同的发票 {{invoiceIndex+1}} / {{active?.invoices.length}} · {{progress.currentInvoiceId}}</p>
  <p class="dp-message">{{progressMessage(progress)}}</p>
  <p v-if="progress.detail" class="dp-detail">{{progress.detail}}</p>
  <p v-if="progress.status==='pausing'" class="dp-warning">已请求暂停，当前平台操作返回后将在下一个检查点停止。请保持页面开启并等待。</p>
  <p v-if="isRunning&&clock-progress.updatedAt>30000" class="dp-wait">仍在等待当前操作返回，已等待 {{formatElapsed(clock-progress.updatedAt)}}。为避免重复写入，请等待结果或点击暂停。</p>
 </div>
 <ol class="dp-steps" aria-label="当前合同处理步骤"><li v-for="(step,i) in steps" :key="step.label" :class="step.state" :aria-current="step.state==='active'?'step':undefined"><span class="dp-step-icon"><CheckCircle2 v-if="step.state==='done'"/><LoaderCircle v-else-if="step.state==='active'" class="dp-spin"/><TriangleAlert v-else-if="step.state==='paused'"/><template v-else>{{i+1}}</template></span><span>{{step.label}}<small>{{step.state==='done'?'已完成':step.state==='active'?'进行中':step.state==='paused'?'停留于此':'待处理'}}</small></span></li></ol>
 <div v-if="stopped" class="dp-stop"><strong>请先核对当前平台现场</strong><p>已完成记录保留在下方。回到原申报列表，重新预检并连接后再开始，已有记录将先回读核对。</p><div class="dp-actions"><button @click="$emit('records')">查看任务记录</button><button @click="$emit('reconnect')">查看连接与预检</button></div></div>
 <div v-if="storageWarning" class="dp-warning" role="status">{{storageWarning}}</div>
 <div class="dp-queue-heading"><h4>合同处理队列</h4><span v-if="totals.invoices">点击合同展开查看发票</span></div>
 <div class="dp-queue"><article v-for="(job,index) in progress.jobs" :key="job.id" :class="job.status">
  <div v-if="!job.invoices.length" class="dp-job-button"><span class="dp-job-name"><b>{{index+1}}. {{job.name}}</b><small>{{job.contractId}} · {{job.id}}</small></span><span class="dp-item-status">{{itemLabels[job.status]}}</span></div>
  <button v-else type="button" class="dp-job-button" :aria-expanded="expanded.has(job.id)" :aria-controls="'dp-invoices-'+job.id" @click="toggle(job.id)"><ChevronRight :class="{expanded:expanded.has(job.id)}"/><span class="dp-job-name"><b>{{index+1}}. {{job.name}}</b><small>{{job.contractId}} · {{job.id}} · 发票 {{job.invoices.filter(v=>v.status==='completed').length}} / {{job.invoices.length}}</small></span><span class="dp-item-status">{{itemLabels[job.status]}}</span></button>
  <ul v-if="job.invoices.length&&expanded.has(job.id)" :id="'dp-invoices-'+job.id" class="dp-invoices"><li v-for="(invoice,i) in job.invoices" :key="invoice.id" :class="invoice.status"><span><CheckCircle2 v-if="invoice.status==='completed'"/><LoaderCircle v-else-if="invoice.status==='running'" class="dp-spin"/><Clock3 v-else/>发票 {{i+1}} · {{invoice.id}}<small v-if="invoice.numberTail"> · 票号尾号 {{invoice.numberTail}}</small></span><b>{{itemLabels[invoice.status]}}</b></li><li v-if="!job.invoices.length">本合同没有关联发票</li></ul>
 </article></div>
 <div class="dp-footer"><span>更新于 {{new Date(progress.updatedAt).toLocaleString('zh-CN',{hour12:false})}}</span><span>{{progress.report==='ready'?'录入报告已导出':progress.report==='failed'?'报告导出失败':progress.report==='writing'?'正在导出报告':'报告待生成'}}</span></div>
 <p v-if="progress.report==='failed'" class="dp-warning">{{progress.reportError||'报告未能导出，请在“任务记录”查看流水，不要重复录入。'}}</p>
 <button v-if="progress.status==='completed'" class="dp-record-button" @click="$emit('records')">查看本次任务流水</button>
</section>
</template>

<style scoped>
.draft-progress-panel{margin-top:24px;border:1px solid #b9dcd6;border-radius:10px;background:#fff;overflow:hidden;color:#153e4e;min-width:0}
.dp-heading,.dp-summary,.dp-footer,.dp-queue-heading,.dp-current-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.dp-heading{padding:20px 22px 0}.dp-eyebrow{font-size:12px;color:#5e7d88}.dp-heading h3{margin:5px 0 0;font-size:18px}.dp-badge{display:flex;align-items:center;gap:6px;border-radius:20px;padding:6px 10px;background:#e5f4ef;color:#007b70;font-size:12px}.dp-badge svg{width:15px;height:15px}
.dp-summary{padding:18px 22px 10px;justify-content:flex-start;gap:20px}.dp-percent{font-size:34px;line-height:1;font-variant-numeric:tabular-nums;color:#007b70}.dp-percent small{font-size:17px;margin-left:3px}.dp-summary>div{display:flex;gap:5px;flex-direction:column;font-size:13px}.dp-summary b{font-variant-numeric:tabular-nums}.dp-elapsed{display:flex;align-items:center;gap:5px;margin-left:auto;font-size:12px;color:#627d89}.dp-elapsed svg{width:15px;height:15px}
.dp-track{height:9px;margin:6px 22px;background:#e8efef;border-radius:8px;overflow:hidden}.dp-track>div{height:100%;background:#00897b;border-radius:8px;transition:width .3s ease}.dp-help{font-size:11px!important;color:#718591!important;margin:9px 22px 17px!important;line-height:1.6!important}
.dp-current{margin:0 22px;background:#edf7f5;border-left:3px solid #168b80;border-radius:5px;padding:15px 17px;overflow-wrap:anywhere}.dp-current-head b{font-size:14px}.dp-current-head small{font-size:11px;color:#587a82}.dp-current p{margin:7px 0 0;font-size:13px;line-height:1.7;color:#3e6470}.dp-current .dp-subject{font-weight:600;color:#173f4c}.dp-current .dp-invoice{color:#007b70}.dp-current .dp-detail{font-size:12px}.dp-wait{color:#8b5e19!important}
.dp-steps{list-style:none;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px 10px;padding:22px;margin:0}.dp-steps li{display:flex;align-items:flex-start;gap:8px;font-size:12px;color:#7d9099}.dp-step-icon{display:grid;place-items:center;flex-shrink:0;width:22px;height:22px;border:1px solid #dce5e7;border-radius:50%;font-size:11px}.dp-step-icon svg{width:16px;height:16px}.dp-steps li small{display:block;margin-top:4px;font-size:11px;font-weight:400}.dp-steps li.done{color:#00786d}.dp-steps li.active{color:#00786d;font-weight:600}.dp-steps li.done .dp-step-icon,.dp-steps li.active .dp-step-icon{background:#e3f4ef;border-color:#b2dacf}.dp-steps li.paused{color:#9b6618}
.dp-stop{margin:0 22px 18px;padding:14px;background:#fff7e9;border:1px solid #ead8b6;border-radius:6px;color:#7e5b20;font-size:13px}.dp-stop p{font-size:12px;color:inherit;margin:7px 0 10px}.dp-actions{display:flex;gap:8px;flex-wrap:wrap}.dp-actions button{font-size:12px;padding:7px 10px}
.dp-queue-heading{padding:0 22px 10px}.dp-queue-heading h4{margin:0;font-size:13px}.dp-queue-heading>span{font-size:11px;color:#718591}.dp-queue{border-top:1px solid #e4ecec}.dp-queue article+article{border-top:1px solid #e4ecec}.dp-job-button{width:100%;max-width:100%;border:0;border-radius:0;display:flex;text-align:left;background:#fff;padding:13px 22px;gap:10px;font-weight:400}.dp-job-button:hover{background:#f4f9f8}.dp-job-button>svg{width:16px;height:16px;flex:none;color:#77919a}.dp-job-button>svg.expanded{transform:rotate(90deg)}.dp-job-name{flex:1;min-width:0;overflow-wrap:anywhere}.dp-job-name b{font-size:13px;display:block;line-height:1.6}.dp-job-name small{font-size:11px;color:#66838e;display:block;margin-top:3px}.dp-item-status{flex:none;font-size:12px;color:#718591}.dp-queue article.completed .dp-item-status{color:#00786d}.dp-queue article.running{background:#f2faf7}.dp-queue article.running .dp-item-status{color:#00786d;font-weight:600}.dp-queue article.paused .dp-item-status,.dp-queue article.attention .dp-item-status{color:#986219}
.dp-invoices{padding:0 22px 13px 48px;list-style:none;margin:0}.dp-invoices li{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;padding:9px 0;color:#66818c}.dp-invoices li>span{display:flex;align-items:center;gap:6px;flex-wrap:wrap;overflow-wrap:anywhere}.dp-invoices li b{font-size:11px;font-weight:500;flex:none}.dp-invoices svg{width:14px;height:14px;flex:none}.dp-invoices li.completed{color:#00786d}.dp-invoices li small{font-size:11px}.dp-footer{padding:13px 22px;background:#f6f9f9;font-size:11px;color:#6d8490}.dp-warning{margin:12px 22px;padding:10px 12px;font-size:12px;color:#8c5c19;background:#fff7e9;border-radius:5px;overflow-wrap:anywhere}.dp-current .dp-warning{margin:10px 0 0}.dp-record-button{margin:12px 22px 18px;font-size:12px}
.attention .dp-badge,.paused .dp-badge,.interrupted .dp-badge,.pausing .dp-badge{color:#926020;background:#fff3dd}.attention .dp-track>div,.paused .dp-track>div,.interrupted .dp-track>div{background:#c48c31}
.dp-spin{animation:dp-rotate 1.2s linear infinite}@keyframes dp-rotate{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.dp-spin{animation:none}.dp-track>div{transition:none}}
@media(max-width:650px){.dp-heading,.dp-summary{padding-left:14px;padding-right:14px}.dp-track{margin-left:14px;margin-right:14px}.dp-help{margin-left:14px!important;margin-right:14px!important}.dp-current,.dp-stop{margin-left:14px;margin-right:14px}.dp-steps{grid-template-columns:repeat(2,minmax(0,1fr));padding:18px 14px}.dp-queue-heading{padding-left:14px;padding-right:14px}.dp-elapsed{margin-left:0;flex-basis:100%}.dp-job-button{padding-left:14px;padding-right:14px}.dp-invoices{padding-left:22px;padding-right:14px}.dp-current-head{align-items:flex-start}.dp-current-head small{flex-basis:100%}.dp-footer{padding-left:14px;padding-right:14px}}
</style>
