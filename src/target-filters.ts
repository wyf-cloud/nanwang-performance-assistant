import type {InvoiceItem} from './ai'
import {matchesModel,normalizeModel} from './model-match'

export type InvoiceTargetField='goods'|'model'
export type InvoiceTargetCondition={field:InvoiceTargetField;value:string}
export type TargetFilters={contract:string[];invoice:InvoiceTargetCondition[]}

export const parseTargetList=(value:string)=>[...new Set(value.split(/[\n\r,，;；、]+/).map(x=>x.trim()).filter(Boolean))]
export const emptyTargetFilters=():TargetFilters=>({contract:[],invoice:[]})

export function normalizeTargetFilters(input:TargetFilters|string[]|string|undefined|null):TargetFilters{
 if(Array.isArray(input)){
  const values=[...new Set(input.map(String).map(x=>x.trim()).filter(Boolean))]
  return {contract:values,invoice:values.map(value=>({field:'model' as const,value}))}
 }
 if(input&&typeof input==='object'){
  const value=input as Partial<TargetFilters>
  const contract=[...new Set((value.contract||[]).map(String).map(x=>x.trim()).filter(Boolean))]
  const invoice:InvoiceTargetCondition[]=(value.invoice||[]).map(item=>({field:item.field==='goods'?'goods' as const:'model' as const,value:String(item.value||'').trim()})).filter(item=>item.value)
  return {contract,invoice}
 }
 const values=parseTargetList(String(input||''))
 return {contract:values,invoice:values.map(value=>({field:'model' as const,value}))}
}

export function matchesInvoiceTarget(item:Pick<InvoiceItem,'goods'|'model'>,conditions:InvoiceTargetCondition[]){
 return conditions.some(condition=>{
  const value=condition.value.trim()
  return !!value&&(condition.field==='goods'?normalizeModel(item.goods).includes(normalizeModel(value)):matchesModel(item.model,[value]))
 })
}
export function hasTargetForKind(filters:TargetFilters,kind:'contract'|'invoice'){return kind==='contract'?filters.contract.length>0:filters.invoice.length>0}
export function invoiceTargetKey(input:TargetFilters|string[]){
 const invoice=normalizeTargetFilters(input).invoice
 return JSON.stringify([...new Set(invoice.map(item=>JSON.stringify([item.field,normalizeModel(item.value)])))].sort())
}
