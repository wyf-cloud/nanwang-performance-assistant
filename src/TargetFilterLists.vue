<script setup lang="ts">
import {nextTick,ref} from 'vue'
import {FileText,ReceiptText,Plus,Trash2} from 'lucide-vue-next'
import type {TargetFilters,InvoiceTargetField} from './target-filters'

const props=defineProps<{modelValue:TargetFilters;disabled?:boolean}>()
const emit=defineEmits<{'update:modelValue':[value:TargetFilters]}>()
const container=ref<HTMLElement>()
function updateContract(index:number,value:string){const contract=[...props.modelValue.contract];contract[index]=value;emit('update:modelValue',{...props.modelValue,contract})}
function updateInvoice(index:number,key:'field'|'value',value:string){const invoice=props.modelValue.invoice.map((item,i)=>i===index?{...item,[key]:key==='field'?value as InvoiceTargetField:value}:item);emit('update:modelValue',{...props.modelValue,invoice})}
async function add(kind:'contract'|'invoice'){
 const current=props.modelValue
 emit('update:modelValue',kind==='contract'?{...current,contract:[...current.contract,'']}:{...current,invoice:[...current.invoice,{field:'model',value:''}]})
 await nextTick()
 const inputs=container.value?.querySelectorAll<HTMLInputElement>(`[data-filter-kind="${kind}"] input`)
 inputs?.[inputs.length-1]?.focus()
}
function remove(kind:'contract'|'invoice',index:number){
 const current=props.modelValue
 emit('update:modelValue',kind==='contract'?{...current,contract:current.contract.filter((_,i)=>i!==index)}:{...current,invoice:current.invoice.filter((_,i)=>i!==index)})
}
</script>

<template>
 <div ref="container" class="target-lists">
  <section class="target-list" data-filter-kind="contract" aria-labelledby="contract-filter-title">
   <header><div><FileText aria-hidden="true"/><h3 id="contract-filter-title">合同筛选条件</h3><span class="condition-count">{{modelValue.contract.filter(x=>x.trim()).length}} 条</span></div><button type="button" :disabled="disabled" @click="add('contract')" aria-label="增加合同条件"><Plus/>增加条件</button></header>
   <p class="target-help">按产品型号筛选，支持系列（如 SCB）或完整规格。</p>
   <div class="target-table-scroll"><table class="target-table"><caption class="sr-only">合同产品型号筛选条件</caption><thead><tr><th scope="col">筛选字段</th><th scope="col">匹配内容</th><th scope="col"><span class="sr-only">操作</span></th></tr></thead><tbody>
    <tr v-for="(value,index) in modelValue.contract" :key="index"><td class="fixed-field">产品型号</td><td><input :value="value" :disabled="disabled" :aria-label="'合同条件 '+(index+1)+' 匹配内容'" placeholder="如 SCB、KYN28A-12" @input="updateContract(index,($event.target as HTMLInputElement).value)"></td><td class="condition-action"><button type="button" class="delete-condition" :disabled="disabled" :aria-label="'删除合同条件 '+(index+1)" title="删除条件" @click="remove('contract',index)"><Trash2/></button></td></tr>
    <tr v-if="!modelValue.contract.length"><td colspan="3" class="target-empty">尚未添加合同条件<span>点击“增加条件”添加需要识别的型号</span></td></tr>
   </tbody></table></div>
   <footer>同一列表中，命中任意一条条件即可保留。</footer>
  </section>
  <section class="target-list" data-filter-kind="invoice" aria-labelledby="invoice-filter-title">
   <header><div><ReceiptText aria-hidden="true"/><h3 id="invoice-filter-title">发票筛选条件</h3><span class="condition-count">{{modelValue.invoice.filter(x=>x.value.trim()).length}} 条</span></div><button type="button" :disabled="disabled" @click="add('invoice')" aria-label="增加发票条件"><Plus/>增加条件</button></header>
   <p class="target-help">每条条件可选择项目名称或规格型号，与合同独立设置。</p>
   <div class="target-table-scroll"><table class="target-table"><caption class="sr-only">发票项目名称或规格型号筛选条件</caption><thead><tr><th scope="col">筛选字段</th><th scope="col">匹配内容</th><th scope="col"><span class="sr-only">操作</span></th></tr></thead><tbody>
    <tr v-for="(condition,index) in modelValue.invoice" :key="index"><td><select :value="condition.field" :disabled="disabled" :aria-label="'发票条件 '+(index+1)+' 筛选字段'" @change="updateInvoice(index,'field',($event.target as HTMLSelectElement).value)"><option value="goods">项目名称</option><option value="model">规格型号</option></select></td><td><input :value="condition.value" :disabled="disabled" :aria-label="'发票条件 '+(index+1)+' 匹配内容'" :placeholder="condition.field==='goods'?'如 变压器、售电':'如 SCB、KYN28A-12'" @input="updateInvoice(index,'value',($event.target as HTMLInputElement).value)"></td><td class="condition-action"><button type="button" class="delete-condition" :disabled="disabled" :aria-label="'删除发票条件 '+(index+1)" title="删除条件" @click="remove('invoice',index)"><Trash2/></button></td></tr>
    <tr v-if="!modelValue.invoice.length"><td colspan="3" class="target-empty">尚未添加发票条件<span>点击“增加条件”，再选择识别字段与匹配内容</span></td></tr>
   </tbody></table></div>
   <footer>项目名称包含关键词即命中，规格型号支持系列匹配。</footer>
  </section>
 </div>
</template>

<style scoped>
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.target-lists{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:16px}
.target-list{min-width:0;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:#fff}
.target-list header{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 14px 0}
.target-list header>div{display:flex;align-items:center;gap:7px;min-width:0;flex-wrap:wrap}
.target-list header>div>svg{height:17px;width:17px;color:var(--accent);flex:none}
.target-list h3{font-size:14px;line-height:1.5;margin:0;color:var(--ink)}
.condition-count{font-size:11px;color:var(--muted);white-space:nowrap}
.target-list header button{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;min-height:32px;padding:5px 9px;font-size:12px;border-color:#c9ddd9;color:var(--accent)}
.target-list header button svg{height:14px;width:14px}
.target-help{font-size:12px;line-height:1.7;color:var(--muted);margin:8px 14px 12px}
.target-table-scroll{max-height:270px;overflow:auto;border-top:1px solid var(--line)}
.target-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:13px}
.target-table th{position:sticky;top:0;background:#f5f8f9;color:var(--muted);font-size:11px;font-weight:500;text-align:left;padding:8px 10px;z-index:1}
.target-table th:first-child{width:110px}
.target-table th:last-child{width:40px}
.target-table td{padding:8px 10px;border-top:1px solid #edf2f3;vertical-align:middle}
.target-table input,.target-table select{width:100%;min-width:0;height:36px;margin:0;box-sizing:border-box;padding:6px 8px;font:inherit;border:1px solid #c8d7db;border-radius:5px;background:#fff;color:var(--ink)}
.target-table input::placeholder{color:#81949d;font-size:12px}
.target-table input:focus-visible,.target-table select:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.target-table .fixed-field{color:var(--muted)}
.target-table td.condition-action{padding:8px 5px}
.target-table .delete-condition{display:flex;align-items:center;justify-content:center;min-height:32px;width:30px;padding:6px;border:0;color:#7e929a;background:transparent}
.delete-condition svg{height:15px;width:15px}
.target-table .delete-condition:hover:enabled{background:#fff0ed;color:#b94332}
.target-table .target-empty{text-align:center;height:104px;padding:14px;color:var(--muted);font-size:13px}
.target-empty span{display:block;margin-top:6px;font-size:11px;color:#879aa3;line-height:1.6}
.target-list footer{padding:9px 14px;border-top:1px solid var(--line);background:#fbfcfc;font-size:11px;line-height:1.7;color:var(--muted)}
.target-list button:disabled,.target-list input:disabled,.target-list select:disabled{opacity:.6;cursor:not-allowed}
@media(max-width:1100px){.target-lists{grid-template-columns:minmax(0,1fr)}}
@media(max-width:500px){.target-table th:first-child{width:95px}.target-table th:last-child{width:32px}.target-table th,.target-table td{padding:8px 6px}.target-list header{padding:12px 10px 0}.target-list header>div>svg{display:none}.target-help{margin-inline:10px}}
</style>
