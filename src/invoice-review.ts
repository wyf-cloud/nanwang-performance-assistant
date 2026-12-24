import Decimal from 'decimal.js'
import {matchesInvoiceTarget,normalizeTargetFilters,invoiceTargetKey,type TargetFilters} from './target-filters'
import type {Recognition,InvoiceItem} from './ai'

export type InvoiceReview={confirmed:boolean;targets:string;confirmedAt:string}

const requiredHeadFields:[keyof NonNullable<NonNullable<Recognition['extracted']>['invoice']>['head'],string][]=[
 ['number','发票号码'],['date','开票日期'],['net','发票不含税金额'],['gross','发票含税金额'],['buyer','购买方名称'],['seller','销售方名称']
]
const numericFields:[keyof InvoiceItem,string][]=[['qty','数量'],['price','不含税单价'],['net','不含税金额'],['tax','税额'],['gross','含税金额']]
const isNumber=(value:string)=>/^-?(?:\d+\.?\d*|\.\d+)$/.test(value.trim().replaceAll(',',''))
export function invoiceGrossValue(item:InvoiceItem):string{
 const gross=String(item.gross||'').trim(),net=String(item.net||'').trim(),tax=String(item.tax||'').trim()
 if(gross)return gross
 if(net&&tax&&isNumber(net)&&isNumber(tax))return new Decimal(net.replaceAll(',','')).plus(tax.replaceAll(',','')).toDecimalPlaces(6).toString()
 return ''
}
function withDerivedGross(record:Recognition):Recognition{
 const invoice=record.extracted?.invoice
 if(!invoice)return record
 const items=invoice.items.map(item=>({...item,gross:invoiceGrossValue(item)||item.gross}))
 return {...record,extracted:{...record.extracted!,invoice:{...invoice,items}}}
}

export function invoiceReviewErrors(record:Pick<Recognition,'kind'|'extracted'|'qualityIssues'>,targetInput:TargetFilters|string[]):string[]{
 const targets=normalizeTargetFilters(targetInput).invoice
 if(record.kind!=='invoice')return ['当前资料为合同']
 const invoice=record.extracted?.invoice
 if(!invoice)return ['未读取到发票字段']
 const errors:string[]=[]
 if(record.qualityIssues?.length)errors.push(...record.qualityIssues)
 if(!record.extracted?.complete)errors.push('AI 尚未确认全部发票明细均已完整提取')
 for(const [key,label] of requiredHeadFields)if(!String(invoice.head[key]||'').trim())errors.push(`${label}缺失`)
 if(!invoice.items.length)errors.push('未读取到发票产品明细')
 const matches=invoice.items.filter(item=>matchesInvoiceTarget(item,targets))
 if(!matches.length)errors.push('发票中没有命中当前发票筛选条件的明细')
 const matchedIndexes=new Set(matches.map(item=>invoice.items.indexOf(item)))
 for(const [index,item] of invoice.items.entries()){
  if(!matchedIndexes.has(index))continue
  const model=item.model.trim()||'未识别型号'
  for(const [key,label] of numericFields){const value=key==='gross'?invoiceGrossValue(item):String(item[key]||'');if(!value.trim()||!isNumber(value))errors.push(`发票明细第 ${index+1} 行（${model}）${label}需为数字，当前值为“${String(item[key]||'空白')}”`)}
  for(const [key,label] of [['goods','货物名称'],['model','产品型号'],['unit','单位'],['rate','税率']] as const)if(!String(item[key]||'').trim())errors.push(`发票明细第 ${index+1} 行（${model}）${label}缺失`)
 }
 return [...new Set(errors)]
}

export function confirmInvoiceReview(record:Recognition,targetInput:TargetFilters|string[]):Recognition{
 if(record.kind!=='invoice')throw Error('当前资料为合同')
 const filters=normalizeTargetFilters(targetInput),normalized=withDerivedGross(record),errors=invoiceReviewErrors(normalized,filters)
 if(errors.length)throw Error(errors.join('。'))
 const items=normalized.extracted!.invoice!.items,matched=items.filter(item=>matchesInvoiceTarget(item,filters.invoice))
 return {...normalized,status:'ready',reason:'发票已人工复核，可勾选后确认导入。导入时仅保留命中发票筛选条件的明细。',matchedCount:matched.length,totalCount:items.length,matchedModels:[...new Set(matched.map(item=>item.model))],invoiceReview:{confirmed:true,targets:invoiceTargetKey(filters),confirmedAt:new Date().toISOString()}}
}

export function classifyInvoiceReview(record:Recognition,targetInput:TargetFilters|string[]):Recognition{
 const review=record.invoiceReview
 if(!review)return record
 const filters=normalizeTargetFilters(targetInput),reviewTargets=filters.invoice
 const errors=invoiceReviewErrors(record,filters),targetChanged=review.targets!==invoiceTargetKey(filters),items=record.extracted?.invoice?.items||[],matched=items.filter(item=>matchesInvoiceTarget(item,reviewTargets)),valid=review.confirmed===true&&!!review.confirmedAt&&Number.isFinite(Date.parse(review.confirmedAt))&&!targetChanged&&!errors.length
 return {...record,status:valid?'ready':'review',reason:valid?'发票已人工复核，可勾选后确认导入。导入时仅保留命中发票筛选条件的明细。':targetChanged?'发票筛选条件已变更，请重新核对发票并确认复核。':errors.length?`发票待复核，还有 ${errors.length} 项需要补充或修正。`:'发票待人工复核，请展开详情对照原件后确认。',matchedCount:matched.length,totalCount:items.length,matchedModels:[...new Set(matched.map(item=>item.model))],invoiceReview:valid?review:{...review,confirmed:false,confirmedAt:''}}
}
