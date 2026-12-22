import {units,unitOptions,type Config} from './model'
import {platformChoiceText} from './platform-choice'

export const commonChoices = ['业绩类型','业主单位类别','发票类型','合同形式','需名称变更证明','发票状态'] as const
export const perCategoryChoice=(name:string)=>name==='计量单位'||name==='明细单位'||name.startsWith('标签：')
export type Common = typeof commonChoices[number]
export type ReadResult = {options:Record<string,string[]>,warnings:string[],page:string,category?:string}
export function getChoices(c:Config,name:string,cat:string):string[]{
 const d=c.dictionaries
 switch(name){
  case '业绩类型':return c.types
  case '业主单位类别':return c.owners
  case '发票类型':return d.invoiceTypes
  case '合同形式':return d.contractForms
  case '需名称变更证明':return d.proofRequired
  case '发票状态':return d.invoiceStates
  case '申报品类':return c.categoryChoices||[]
  case '明细单位':return c.categories[cat]?.detailUnits||[]
  case '计量单位':return unitOptions(c,cat)
  default:return name.startsWith('标签：')?c.categories[cat]?.tags.find(t=>t.name===name.slice(3))?.options||[]:[]
 }
}
export function changeChoices(c:Config,name:string,cat:string,values:string[]){
 const d=c.dictionaries
 if(values.some(x=>['__proto__','constructor','prototype'].includes(x)))throw Error('选项含保留名称')
 switch(name){
  case '业绩类型':c.types=values;break
  case '业主单位类别':c.owners=values;break
  case '合同形式':d.contractForms=values;break
  case '发票类型':{
   // Rules belong to exact labels, never to the ordinal number of the radio.
   d.invoiceTypes=values
   for(const map of [d.invoiceCodePresence,d.invoiceNumberLengths])for(const key of Object.keys(map))if(!values.includes(key))delete map[key]
   break
  }
  case '需名称变更证明':
   d.proofRequired=values
   if(!values.includes(d.proofRequiredValue))d.proofRequiredValue=''
   if(!values.includes(d.proofNotRequiredValue))d.proofNotRequiredValue=''
   break
  case '发票状态':d.invoiceStates=values;if(!values.includes(d.acceptedInvoiceState))d.acceptedInvoiceState='';break
  case '申报品类':{
   const unknown=values.find(k=>!Object.hasOwn(units,k))
   if(unknown)throw Error('当前批次计划表未收录该品类：'+unknown)
   c.categoryChoices=values;break
  }
  case '明细单位':
  case '计量单位':{
   const profile=c.categories[cat];if(!profile)throw Error('请先启用品类')
   if(name==='明细单位')profile.detailUnits=values
   else profile.unitChoices=values
   break
  }
  default:{
   const profile=c.categories[cat],label=name.slice(3)
   if(!profile||!name.startsWith('标签：')||!label)throw Error('请先启用对应的品类并核对字段：'+name)
   const tag=profile.tags.find(t=>t.name===label)
   if(tag){tag.type='选项';tag.options=values}
   else profile.tags.push({name:label,type:'选项',options:values,required:false})
  }
 }
}
export function mergeChoices(c:Config,cat:string,read:ReadResult){
 const next:Config=structuredClone(c)
 for(const [name,values] of Object.entries(read.options)){
  const clean=values.map(platformChoiceText)
  if(!clean.length||clean.some(v=>!v||v.length>80)||new Set(clean).size!==clean.length)throw Error(name+'：平台选项为空、重复或不完整')
  changeChoices(next,name,cat,clean)
 }
 return next
}
export function mappedChoices(c:Config,cat:string){
 const profile=c.categories[cat]
 const detail:Record<string,string[]>=Object.fromEntries((profile?.tags||[]).filter(t=>t.type==='选项').map(t=>[t.name,t.options]))
 if(profile?.detailUnits?.length)detail['单位']=profile.detailUnits
 return {
  contract:{'业绩类型':c.types,'业主单位类别':c.owners,...(Object.hasOwn(units,cat)?{'计量单位':unitOptions(c,cat)}:{}),'合同形式':c.dictionaries.contractForms},
  invoice:{'发票类型':c.dictionaries.invoiceTypes,'需名称变更证明':c.dictionaries.proofRequired,'发票状态':c.dictionaries.invoiceStates},
  detail,
  lengths:[...new Set(Object.values(c.dictionaries.invoiceNumberLengths).flat())]
 }
}
