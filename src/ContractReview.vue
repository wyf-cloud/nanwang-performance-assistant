<script setup lang="ts">
import {computed,ref,nextTick} from 'vue'
import {NOTE_MAX_LENGTH} from './note-limit'
import {Check,FileCheck2} from 'lucide-vue-next'
import type {Recognition} from './ai'
import {fields,unitOptions,categoryNames,type Config,type Data,type Field} from './model'
import {contractReviewValues,contractReviewErrors,editContractReview,confirmContractReview} from './contract-review'
const props=defineProps<{record:Recognition;config:Config;targets:string[];disabled:boolean}>()
const emit=defineEmits<{change:[record:Recognition]}>()
const attempted=ref(false),editor=ref<HTMLElement>()
const columns=computed(()=>fields(props.config)[0])
const values=computed(()=>contractReviewValues(props.record,props.config,props.targets))
const errors=computed(()=>contractReviewErrors(values.value,props.config,props.targets,props.record.document.path))
const missingFields=computed(()=>columns.value.filter(f=>errors.value[f.k]))
const confirmed=computed(()=>props.record.contractReview?.confirmed===true)
function options(f:Field){return f.k==='unit'?unitOptions(props.config,values.value.cat||categoryNames(props.config)[0]||''):f.choices||[]}
function change(key:string,value:string){emit('change',editContractReview(props.record,props.config,props.targets,key,value))}
async function confirm(){
 attempted.value=true
 if(Object.keys(errors.value).length){await nextTick();editor.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();return}
 emit('change',confirmContractReview(props.record,props.config,props.targets))
}
</script>
<template>
 <section class="contract-review" ref="editor" aria-label="合同人工复核">
  <div class="review-heading"><div><h4><FileCheck2/>合同信息复核 <span v-if="confirmed" class="review-done"><Check/>已复核</span><span v-else class="review-pending">待复核</span></h4><p>按总表“合同信息”工作表列顺序复核，金额以万元填写。{{missingFields.length?`当前有 ${missingFields.length} 项待补充或修正`:'必填项已齐全，请对照原件核实后确认'}}。</p></div><button class="primary review-confirm" :disabled="disabled||confirmed" @click="confirm"><Check/>{{confirmed?'已确认复核':'确认已复核'}}</button></div>
  <p class="review-notice">浅红边框和“待补充”表示尚未识别完整，可直接在下方输入或选择。请核对合同原件及全部产品明细，必填项通过后点击“确认已复核”，再勾选导入。本页草稿在刷新或重新扫描后清空。</p>
  <p v-if="missingFields.length" class="review-missing-list" role="status"><strong>待补充或修正字段</strong><span v-for="f in missingFields" :key="f.k">{{f.n}}</span></p>
  <p v-if="record.qualityIssues?.length||record.extracted?.complete===false" class="review-risk">原始识别有完整性提示，请核实遗漏的型号、数量和金额。人工确认后仍保留原始识别提示与明细供核对。</p>
  <p class="review-scroll-help">左右滚动可查看全部 {{columns.length}} 列，也可按 Tab 依次填写。</p>
  <div class="review-sheet-scroll" role="region" aria-label="合同信息复核表格" tabindex="0">
   <table class="review-sheet"><colgroup><col v-for="f in columns" :key="f.k" :style="{width:({name:240,model:210,owner:290,contractFile:370,note:280} as Record<string,number>)[f.k]+'px'}"></colgroup>
    <thead><tr><th v-for="f in columns" :key="f.k" scope="col">{{f.required?'*':''}}{{f.n}}</th></tr></thead>
    <tbody><tr><td v-for="f in columns" :key="f.k">
     <select v-if="f.choices||f.k==='unit'" :value="values[f.k]" :aria-label="f.n" :aria-invalid="!!errors[f.k]" :class="{'needs-review':!!errors[f.k]}" :disabled="disabled" @change="change(f.k,($event.target as HTMLSelectElement).value)"><option value="">{{f.required?'请选择或补充'+f.n:'未填写'}}</option><option v-if="values[f.k]&&!options(f).includes(values[f.k])" :value="values[f.k]">{{values[f.k]}}（请核对字典）</option><option v-for="o in options(f)" :key="o" :value="o">{{o}}</option></select>
     <textarea v-else-if="['name','model','owner','note','contractFile'].includes(f.k)" :value="values[f.k]" :aria-label="f.n" :aria-invalid="!!errors[f.k]" :class="{'needs-review':!!errors[f.k]}" :placeholder="f.required&&!values[f.k]?'待补充：'+f.n:''" :readonly="f.k==='contractFile'" :disabled="disabled" :maxlength="f.k==='note'?NOTE_MAX_LENGTH:undefined" rows="2" :title="f.k==='contractFile'?'自动关联当前合同原件':f.help" @input="change(f.k,($event.target as HTMLTextAreaElement).value)"></textarea>
     <input v-else :value="values[f.k]" :type="f.k==='signed'?'date':'text'" :inputmode="['qty','total'].includes(f.k)?'decimal':f.k==='phone'?'tel':'text'" :aria-label="f.n" :aria-invalid="!!errors[f.k]" :class="{'needs-review':!!errors[f.k]}" :placeholder="f.required&&!values[f.k]?'待补充：'+f.n:''" :disabled="disabled" :title="f.help" @input="change(f.k,($event.target as HTMLInputElement).value)">
     <small v-if="f.k==='note'" class="review-note-count">{{(values[f.k]||'').length}} / {{NOTE_MAX_LENGTH}} 字符。AI 生成超限时以省略号收尾。</small>
     <small v-if="attempted&&errors[f.k]" class="review-error">{{errors[f.k]}}</small>
    </td></tr></tbody>
   </table>
  </div>
  <p v-if="attempted&&Object.keys(errors).length" role="alert" class="review-error review-error-summary">请补充或修正 {{Object.keys(errors).length}} 个字段后确认复核。{{Object.values(errors).join('。')}}</p>
  <p v-if="confirmed" class="review-success" role="status">合同已复核，已加入可导入记录。点击上方“确认导入”后写入总表。</p>
 </section>
</template>
<style scoped>
.contract-review{min-width:0;margin:4px 0 18px}.review-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap}.review-heading h4{display:flex;align-items:center;gap:8px;font-size:14px;margin:0 0 7px}.review-heading svg{width:17px;height:17px}.review-heading p,.review-notice,.review-risk,.review-scroll-help{margin:0 0 10px;font-size:12px;line-height:1.7;color:var(--muted)}.review-confirm{flex:none;min-height:36px;display:flex;align-items:center;gap:6px}.review-done,.review-pending{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:400;border-radius:4px;padding:3px 7px}.review-done{color:#156a4b;background:#def1e8}.review-pending{color:#98601c;background:#fff1dc}.review-notice{margin-top:10px}.review-missing-list{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0 0 12px;font-size:12px;line-height:1.6;color:#87551b}.review-missing-list strong{font-weight:600}.review-missing-list span{padding:2px 7px;border:1px solid #e9c995;border-radius:4px;background:#fff8eb}.review-risk{color:#98601c;background:#fff4e4;border-left:3px solid #d8a453;padding:8px 12px}.review-scroll-help{margin-bottom:6px}.review-sheet-scroll{overflow-x:auto;max-width:100%;border:1px solid var(--line);border-radius:6px;background:white}.review-sheet{width:max-content;min-width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;font-size:12px}.review-sheet col{width:180px}.review-sheet th,.review-sheet td{min-width:160px;padding:10px;text-align:left!important;vertical-align:top;border-right:1px solid var(--line);border-bottom:0}.review-sheet th{background:#edf2f5;color:#415f70;font-weight:600;white-space:nowrap;height:40px}.review-sheet input,.review-sheet select,.review-sheet textarea{box-sizing:border-box;width:100%;min-width:0;height:38px;margin:0;padding:8px;border:1px solid #b6c8d1;border-radius:5px;background:white;color:var(--text);font:inherit}.review-sheet textarea{height:66px;resize:vertical;line-height:1.6}.review-sheet textarea[readonly]{background:#f3f6f7;color:var(--muted)}.review-sheet [aria-invalid=true],.review-sheet .needs-review{border-color:#cf8a38;background:#fff9ef;outline-color:#cf8a38}.review-sheet [aria-invalid=true]::placeholder{color:#a36a23}.review-note-count{display:block;margin-top:5px;font-size:11px;line-height:1.6;color:var(--muted)}.review-error{display:block;color:#a73c35;font-size:12px;line-height:1.6;margin-top:6px}.review-error-summary{margin:10px 0 0;max-width:760px}.review-success{color:#156a4b;font-size:12px;line-height:1.7;margin-bottom:0}
</style>
