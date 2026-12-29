import Decimal from 'decimal.js'
import {generatedContractNote,noteLengthError} from './note-limit'
import {categoryNames,dateOK,fields,now,unitOptions,type Config,type Data} from './model'
import {matchesModel} from './model-match'
import type {Recognition} from './ai'

export type ContractReview={values:Data;confirmed:boolean;targets:string;confirmedAt:string}
type ReviewSource=Pick<Recognition,'kind'|'extracted'|'contractReview'>&{document:{path:string}}
export const reviewTargetKey=(targets:string[])=>JSON.stringify([...new Set(targets.map(s=>s.trim().normalize('NFKC').toUpperCase()).filter(Boolean))].sort())
export const reviewModels=(value:string)=>value.split(/[\r\n,，;；、]+/).map(s=>s.trim()).filter(Boolean)
function sumKnown(values:string[],scale=1){
 if(!values.length||values.some(s=>!s.trim()||!/^\d+(?:\.\d+)?$/.test(s.trim().replaceAll(',',''))))return ''
 const sum=values.reduce((n,s)=>n.plus(s.replaceAll(',','')),new Decimal(0)).div(scale)
 return sum.gt(0)?sum.toDecimalPlaces(scale===10000?6:12).toString():''
}
export function contractReviewValues(r:ReviewSource,c:Config,targets:string[]):Data{
 if(r.contractReview)return {...r.contractReview.values}
 const contract=r.extracted?.contract,head=contract?.head,items=(contract?.items||[]).filter(x=>matchesModel(x.model,targets))
 const units=[...new Set(items.map(x=>x.unit.trim()))]
 const source:Data={...head,model:[...new Set(items.map(x=>x.model.trim()).filter(Boolean))].join('、'),qty:sumKnown(items.map(x=>x.qty)),unit:units.length===1?units[0]:'',total:sumKnown(items.map(x=>x.totalYuan),10000),contractFile:r.document.path,note:generatedContractNote([head?.note,...items.map(x=>x.note)])}
 return Object.fromEntries(fields(c)[0].map(f=>[f.k,source[f.k]||'']))
}
export function contractReviewErrors(values:Data,c:Config,targets:string[],path:string):Data{
 const errors:Data={},category=values.cat||categoryNames(c)[0]||''
 for(const f of fields(c)[0]){
  if(f.k==='note'){const error=noteLengthError(values[f.k]||'');if(error){errors[f.k]=error;continue}}
  const v=typeof values[f.k]==='string'?values[f.k].trim():''
  if(f.required&&!v){errors[f.k]='请补充'+f.n;continue}
  if(!v)continue
  if(v.length>2000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)){errors[f.k]=f.n+'含无效字符或超过 2000 字，请删除特殊控制字符并缩短内容';continue}
  if(f.choices&&!f.choices.includes(v))errors[f.k]='请从总表字典选择'+f.n
  if(f.k==='unit'&&!unitOptions(c,category).includes(v))errors[f.k]='请选择所选品类对应的计量单位'
  if(f.k==='signed'&&(!dateOK(v)||v<'1900-01-01'||v>now().slice(0,10)))errors[f.k]='请填写有效的合同日期，格式为 YYYY-MM-DD'
  if(f.k==='person'&&(!/[\p{L}]/u.test(v)||!/^[\p{L}·• .'-]{1,80}$/u.test(v)))errors[f.k]='请填写有效的联系人姓名'
  if(f.k==='phone'&&!/^(?:(?:\+?86[- ]?)?1[3-9]\d{9}|(?:0\d{2,3}[- ]?)?\d{7,8}(?:-\d{1,6})?)$/.test(v))errors[f.k]='请填写手机号或区号-座机号，可附分机'
  if(f.k==='qty'||f.k==='total'){
   if(!/^\d+(?:\.\d+)?$/.test(v))errors[f.k]=f.n+'应填写正数'
   else{const n=new Decimal(v);if(n.lte(0)||n.sd()>15||n.dp()>(f.k==='total'?6:12))errors[f.k]=f.k==='total'?'金额以万元填写，最多六位小数':'数量应为正数，最多十二位小数';if(f.k==='qty'&&c.categories[category]?.integer&&!n.isInteger())errors[f.k]='所选品类的销售数量应为正整数'}
  }
 }
 const models=reviewModels(values.model||'')
 if(!targets.length||!models.length||models.some(model=>!matchesModel(model,targets)))errors.model='产品型号应全部命中当前目标型号，请同时核对数量和金额'
 if(values.contractFile!==path)errors.contractFile='销售合同附件应与当前原件路径一致'
 return errors
}
export function confirmedContractValues(r:ReviewSource,c:Config,targets:string[]):Data|undefined{
 const review=r.contractReview
 if(r.kind!=='contract'||!review)return undefined
 if(review.confirmed!==true||!review.confirmedAt||!Number.isFinite(Date.parse(review.confirmedAt)))throw Error('合同尚未确认已复核')
 if(review.targets!==reviewTargetKey(targets))throw Error('目标型号已变更，请重新确认合同复核')
 const errors=contractReviewErrors(review.values,c,targets,r.document.path)
 if(Object.keys(errors).length)throw Error(Object.values(errors).join('。'))
 return Object.fromEntries(fields(c)[0].map(f=>[f.k,(review.values[f.k]||'').trim()]))
}
export function editContractReview(r:Recognition,c:Config,targets:string[],key:string,value:string):Recognition{
 const values=contractReviewValues(r,c,targets);values[key]=value
 return {...r,status:'review',reason:'合同信息已修改，请对照原件核对后确认已复核。',contractReview:{values,confirmed:false,targets:reviewTargetKey(targets),confirmedAt:''}}
}
export function confirmContractReview(r:Recognition,c:Config,targets:string[]):Recognition{
 if(r.kind!=='contract')throw Error('当前资料为发票')
 const values=contractReviewValues(r,c,targets),errors=contractReviewErrors(values,c,targets,r.document.path)
 if(Object.keys(errors).length)throw Error(Object.values(errors).join('。'))
 const normalized=Object.fromEntries(fields(c)[0].map(f=>[f.k,(values[f.k]||'').trim()]))
 return {...r,status:'ready',reason:'合同信息已人工复核，可勾选后确认导入。',matchedModels:reviewModels(normalized.model),contractReview:{values:normalized,confirmed:true,targets:reviewTargetKey(targets),confirmedAt:new Date().toISOString()}}
}
