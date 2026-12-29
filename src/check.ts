import {Decimal as D} from 'decimal.js'
import {guide,categoryNames,sheetFor,mask,type Config,type Result,type Row,type Field} from './model'
import {readRows} from './excel'
import {resolveInvoiceType} from './invoice-type'
import {normalizeContractName} from './contract-name'
import type Excel from 'exceljs'

D.set({precision:40})
const pos=/^(?:0|[1-9]\d*)(?:\.\d+)?$/
const dec=(s:string)=>pos.test(s)&&s.length<=30?new D(s):null
const zero=new D(0)
const textTypes=new Set(['文字','文本','型号','单位','姓名','电话','号码','附件','字典','标签'])
const numericTypes=new Set(['金额','税额','数量','单价'])

function address(i:number):string{return i>26?address(Math.floor((i-1)/26))+address((i-1)%26+1):String.fromCharCode(i+64)}
function typeFix(field:Field,expected:string){
 if(field.t==='自动')return '请从同一版本的空白模板恢复这一列的公式，不要直接填写计算结果。'
 if(field.t==='号码')return '请先把单元格设为“文本”，再按原件重新输入完整号码，保留开头的 0。'
 if(field.t==='日期')return '请按年-月-日重新填写，例如 2025-03-01，不要带时分秒。'
 if(field.t==='税率')return '请按票面填写税率，例如 13% 或 0.13。'
 if(expected==='数值'||numericTypes.has(field.t))return '请只输入数字和小数点，去掉单位、空格和千位分隔符；如数字存为文本，请使用“转换为数字”。'
 return '请将单元格设为“文本”，用“选择性粘贴 → 值”填入原文，不要粘贴公式或图片。'
}

function decimalValue(value:string){try{return new D(value)}catch{return null}}
function decimalPlaces(field:Field,row:Row,c:Config,selectedCategory:string){
 if(field.k==='price')return 4
 if(field.k==='total')return 6
 if(field.t==='金额'||field.t==='税额'||field.t==='税率')return 2
 if(field.t==='数量'){
  const category=row.d.cat||selectedCategory||categoryNames(c)[0]||''
  return c.categories[category]?.integer===true?0:12
 }
 return null
}

export function validate(w:Excel.Workbook,c:Config,o:Result){
 const fs=readRows(w,c,o,{typeOnly:true})
 const contracts=o.rows[0],invoices=o.rows[2],all=[...o.rows.flat()]
 const contractById=new Map(contracts.map(r=>[r.d.ht,r.d]))
 const invoiceById=new Map(invoices.map(r=>[r.d.fp,r.d]))
 function context(r:Row){
  const invoice=r.s===2?r.d:invoiceById.get(r.d.fp),ht=r.d.ht||invoice?.ht||'',contract=contractById.get(ht)
  const d:Record<string,string>={...r.d,ht,name:contract?.name||r.d.name,yj:r.d.yj||(ht?'YJ'+ht.slice(2):'')}
  const result=Object.fromEntries(['ht','yj','fp','mx','cat','name'].filter(k=>d[k]).map(k=>[k,mask(k,d[k])]))
  const number=invoice?.number||r.d.invoiceNumber
  if(number&&/^\d+$/.test(number))result.number=number
  return result
 }
 const selectedCategory=String(w.getWorksheet(guide)?.getCell('B3').value||'')
 function err(r:Row,k:string,why:string,fix:string,code='E6001',expected=''){
  const index=Math.max(0,fs[r.s].findIndex(f=>f.k===k)),field=fs[r.s][index]
  o.issues.push({level:'ERROR',code,why,fix,sheet:sheetFor[r.s],cell:address(index+1)+r.r,r:r.r,col:index+1,field:field.n,raw:mask(k,r.d[k]||'').slice(0,400),actual:r.types[k]||'空白',expected:expected||field.t,context:context(r)})
 }
 const unique=new Map<string,Row>()
 function remember(r:Row,k:string,key:string,desc:string){
  const old=unique.get(key)
  if(old)err(r,k,desc+'重复，与第 '+old.r+' 行冲突',k==='number'
   ?'请对照原票核实两行号码。同一张发票只在“发票信息”保留一行，多条商品明细请填在“发票物资明细”。'
   :k==='contractFile'||k==='invoiceFile'?'请核对两行附件路径和文件名，确保编号对应正确的原件，再同步总表附件路径。':'请对照两行的合同、发票及品类，修正重复的编号或关联关系。')
  else unique.set(key,r)
 }
 const names=new Map<string,Row[]>()
 for(const r of contracts){const key=normalizeContractName(r.d.name);if(key)names.set(key,[...(names.get(key)||[]),r])}
 for(const rows of names.values())if(rows.length>1)for(const r of rows){
  const conflicts=rows.filter(other=>other!==r).map(other=>other.r).join('、')
  err(r,'name','合同名称重复，与第 '+conflicts+' 行冲突','请核实合同原件并修正名称。AI 导入可按设置自动添加序号','E6008')
 }
 for(const r of all){
  if(r.s===0)remember(r,'contractFile','ht:'+r.d.ht,'合同附件编号')
  if(r.s===1)remember(r,'cat','cat:'+r.d.ht+r.d.cat,'同一合同同一品类')
  if(r.s===2){
   remember(r,'invoiceFile','fp:'+r.d.fp,'发票附件编号')
   if(r.d.number.trim())remember(r,'number','iv:'+r.d.number.trim(),'发票号码')
  }
  if(r.s===3)remember(r,'mx','detail:'+r.d.fp+':'+r.r,'明细记录')
  if(r.s===4)remember(r,'mx','tag:'+r.d.cat+':'+r.d.mx,'品类内的明细关联')
 }
 for(const r of invoices){
  if(r.types.invoiceType==='文本'){const type=resolveInvoiceType(r.d.invoiceType,r.d.code,c);if(type)r.d.invoiceType=type}
  if(r.d.date&&(!r.d.year||r.types.year==='自动'))r.d.year=r.d.date.slice(0,4)
 }
 for(const rowIndex of [0,2,3])for(const r of o.rows[rowIndex]){
  const fields=fs[r.s]||[]
  for(const f of fields){
   const value=r.d[f.k]||'',actual=r.types[f.k]||'空白'
   if(!value.trim())continue
   let expected=''
   if(actual==='非法类型'||actual.startsWith('公式'))expected=f.t
   else if(f.t==='自动'){
    if(actual!=='自动'&&actual!=='空白')expected='自动公式'
   }else if(f.t==='日期'){
    if(!['文本','日期'].includes(actual))expected='文本或日期'
   }else if(f.t==='税率'){
    if(!['文本','数值'].includes(actual))expected='文本或数值'
   }else if(textTypes.has(f.t)){
    if(actual!=='文本')expected='文本'
   }else if(numericTypes.has(f.t)){
    if(actual!=='数值')expected='数值'
   }
   if(expected){
    const index=fields.findIndex(x=>x.k===f.k)
    const why=actual.startsWith('公式')||actual==='非法类型'
     ?'单元格包含异常对象或公式'
     :'单元格数据类型与字段要求不一致'
    const fix=typeFix(f,expected)
    o.issues.push({level:'ERROR',code:'E1010',why,fix,sheet:sheetFor[r.s],cell:address(index+1)+r.r,r:r.r,col:index+1,field:f.n,raw:mask(f.k,value).slice(0,400),actual,expected,context:context(r)})
   }
   if(f.t==='字典'&&actual==='文本'&&!f.choices?.includes(value)){
    const index=fields.findIndex(x=>x.k===f.k)
    o.issues.push({level:'ERROR',code:'E7002',why:f.n+'“'+value+'”未匹配总表中的可选项',fix:'请核对'+f.n+'与下方预期选项，并从总表下拉列表选择',sheet:sheetFor[r.s],cell:address(index+1)+r.r,r:r.r,col:index+1,field:f.n,raw:mask(f.k,value).slice(0,400),actual,expected:f.choices?.length?f.choices.join('、').slice(0,500):'字典缺项',context:context(r)})
   }
   if(actual==='数值'&&(numericTypes.has(f.t)||f.t==='税率')){
    const n=decimalValue(value),precision=decimalPlaces(f,r,c,selectedCategory)
    if(f.t==='条数'&&n&&(!n.isInteger()||n.lt(1)||n.gt(5000)))err(r,f.k,'明细条数应为 1 至 5000 的正整数','填写本张发票实际明细条数','E2001','正整数')
    else if(n&&precision!==null&&n.dp()>precision){
     const why=f.n+'实际值 '+value+' 含 '+n.dp()+' 位小数，超过最多 '+precision+' 位。单元格数字格式只影响显示效果，不会改变底层数值。'
     const fix='请修正底层数值，使其最多保留'+precision+'位小数；仅设置显示格式不会改变数值精度'
     err(r,f.k,why,fix,f.t==='数量'?'E2001':'E2002',precision+'位小数')
    }
   }
   if(f.t==='税率'&&actual==='文本'&&/^\d+(?:\.\d+)?%$/.test(value)){
    const n=decimalValue(value.slice(0,-1)),precision=decimalPlaces(f,r,c,selectedCategory)
    if(n&&precision!==null&&n.dp()>precision){
     const why=f.n+'实际值 '+value+' 含 '+n.dp()+' 位小数，超过最多 '+precision+' 位。单元格数字格式只影响显示效果，不会改变底层数值。'
     const fix='请修正底层数值，使其最多保留'+precision+'位小数；仅设置显示格式不会改变数值精度'
     err(r,f.k,why,fix,'E2002',precision+'位小数')
    }
   }
   if(f.t==='号码'&&actual==='文本'){
    const rules=c.dictionaries
    const allowed=f.k==='code'?rules.invoiceCodeLengths:f.k==='number'&&rules.invoiceTypes.includes(r.d.invoiceType)?rules.invoiceNumberLengths[r.d.invoiceType]||[]:[]
    if(!/^\d+$/.test(value))err(r,f.k,f.n+'含有非数字字符','按纯数字文本填写，不含空格、小数点或科学计数法','E3001','纯数字文本')
    else if(allowed.length&&!allowed.includes(value.length))err(r,f.k,f.n+'为 '+value.length+' 位，与当前类型要求的 '+allowed.join('或')+' 位不一致','核对原票号码和发票类型，按文本填写完整号码','E3001',allowed.join('或')+'位数字文本')
   }
  }
 }
}

export function taxRate(v:string){if(['零税率','免税','不征税'].includes(v))return zero;return v.endsWith('%')?dec(v.slice(0,-1))?.div(100)??null:dec(v)}
