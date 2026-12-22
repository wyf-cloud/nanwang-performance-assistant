import type Excel from 'exceljs'
import { Decimal } from 'decimal.js'
import {guide,dict,tabs,fields,categoryNames,unitOptions,units,version,type Config} from './model'
import {template} from './excel'

type Values=Record<string,Excel.CellValue>
// Only migrate input cells. Rebuild formulas, styles and validation from the new
// schema; refuse ambiguous mappings instead of silently dropping old values.
function records(w:Excel.Workbook,name:string,automatic:string[]=[]){
 const sheet=w.getWorksheet(name);if(!sheet)throw Error('缺少工作表：'+name)
 const keys=new Map<number,string>(),seen=new Set<string>(),rows:Values[]=[]
 sheet.getRow(1).eachCell((x,i)=>{const n=x.text.replace(/^\*/,'');if(seen.has(n)||!n)throw Error('重复或空白表头：'+n);keys.set(i,n);seen.add(n)})
 sheet.eachRow((r,i)=>{if(i===1)return;const data:Values=Object.create(null)
  r.eachCell((x,j)=>{const k=keys.get(j);if(x.value==null||x.value==='')return
   if(!k)throw Error(name+' '+x.address+' 没有表头')
   if(x.formula&&automatic.includes(k))return
   if(typeof x.value==='object'&&!(x.value instanceof Date))throw Error(name+' '+x.address+' 请先核对并粘贴为值')
   data[k]=x.value
  })
  if(Object.keys(data).length){if(r.hidden)throw Error(name+' 存在隐藏资料，请先核对');rows.push(data)}
 });return rows
}
export async function migrated(w:Excel.Workbook,c:Config){
 const marker=w.getWorksheet(guide)?.getCell('B2').text||''
 if(!/^NW:1\.[0-8]:DATA$/.test(marker)||w.subject==='DEMO')throw Error('只接受含兼容标记的正式工作簿')
 const target=await template(c),fs=fields(c),cats=categoryNames(c),selector=target.getWorksheet(guide)!.getCell('B3')
 function write(i:number,rows:Values[]){
  const s=target.getWorksheet(tabs[i])!
  rows.forEach((data,n)=>{for(const [name,v] of Object.entries(data)){
   if(v==null||v==='')continue
   const col=fs[i].findIndex(f=>f.n===name)
   if(col<0){if(i===0&&name==='申报品类'&&v===selector.value)continue;throw Error(`请核对 ${tabs[i]} 未匹配的字段：${name}，原表已保留`)}
   if(fs[i][col].t!=='自动')s.getCell(n+2,col+1).value=v
  }})
 }
 if(marker===`NW:${version}:DATA`||marker==='NW:1.7:DATA'){
  const selected=w.getWorksheet(guide)!.getCell('B3').text
  if(selected){if(!cats.includes(selected))throw Error('当前配置没有原表品类：'+selected);selector.value=selected}
  tabs.forEach((name,i)=>write(i,records(w,name,i===1?['开票年份']:[])))
  return target
 }
 if(marker==='NW:1.6:DATA'){
  const selected=w.getWorksheet(guide)!.getCell('B3').text
  if(selected){if(!cats.includes(selected))throw Error('当前配置没有原表品类：'+selected);selector.value=selected}
  const hs=records(w,tabs[0]),vs=records(w,tabs[1],['开票年份','发票物资明细']),ms=records(w,tabs[2])
  const seen=new Set<string>(),ordered:Values[]=[]
  const folder=(v:Excel.CellValue|undefined)=>String(v||'').trim().replaceAll('\\','/').split('/').slice(0,-1).join('/')
  for(const v of vs){
   const number=String(v.发票号码||'')
   if(!number||seen.has(number))throw Error('旧表发票号码缺失或重复，原表已保留')
   seen.add(number)
   const group=ms.filter(m=>String(m.发票号码)===number),names=new Set(group.map(m=>String(m.合同名称||'')).filter(Boolean))
   if(names.size>1)throw Error('同张发票对应多份合同，原表已保留')
   if(names.size){
    const matching=hs.filter(h=>String(h.合同名称)===Array.from(names)[0])
    if(matching.length!==1)throw Error('明细合同名称未唯一匹配，原表已保留')
    const pathMatches=hs.filter(h=>String(h.销售合同附件||'').split(/[;；]/).some(p=>folder(p)&&String(v.发票附件||'').split(/[;；]/).some(q=>folder(p)===folder(q))))
    const byBuyer=hs.filter(h=>h.业主单位名称===v.购买方名称)
    const resolved=pathMatches.length?pathMatches:byBuyer.length?byBuyer:hs.length===1?hs:[]
    if(resolved.length!==1||resolved[0]!==matching[0])throw Error('旧表合同归属需要通过发票附件子目录区分，原表已保留')
   }
   v.发票物资明细=group.length||null
   ordered.push(...group.map(({发票号码,合同名称,...rest})=>rest))
  }
  if(ms.some(m=>!seen.has(String(m.发票号码))))throw Error('旧表存在未匹配发票的明细，原表已保留')
  write(0,hs);write(1,vs);write(2,ordered)
  return target
 }
 const hs=records(w,tabs[0]),js=records(w,'品类业绩',['计量单位']),vs=records(w,tabs[1],['开票年份']),ms=records(w,tabs[2]),ts=records(w,'品类明细及标签')
 const unique=(rows:Values[],key:string)=>{const map=new Map<Excel.CellValue,Values>();for(const row of rows){if(!row[key]||map.has(row[key]))throw Error(`旧表${key}缺失或有多条关联，请先核对后迁移，原表已保留`);map.set(row[key],row)}return map}
 const contracts=unique(hs,'合同ID'),applications=unique(js,'合同ID'),bills=unique(vs,'发票ID'),items=unique(ms,'明细ID'),tags=unique(ts,'明细ID')
 for(const id of applications.keys())if(!contracts.has(id))throw Error('旧表存在孤立业绩：'+id)
 for(const id of tags.keys())if(!items.has(id))throw Error('旧表存在孤立明细标签：'+id)
 const categories=new Set(js.map(j=>String(j.申报品类)))
 if(categories.size===1)selector.value=String(js[0].申报品类)
 const omit=(data:Values,keys:string[])=>Object.fromEntries(Object.entries(data).filter(([k])=>!keys.includes(k)))
 const legacyNotes:(string|number)[][]=[]
 write(0,hs.map((h,i)=>{
  const id=h.合同ID,j=applications.get(id),cat=String(j?.申报品类||''),total=h['合同金额（元）']
  if(cat&&!cats.includes(cat))throw Error('请先启用原表品类：'+cat)
  if(total!=null&&!/^\d+(\.\d{1,2})?$/.test(String(total)))throw Error('核对旧合同金额：'+id)
  const unit=cat?units[cat]:''
  legacyNotes.push([0,i+2,JSON.stringify(omit(h,Object.keys(h).filter(k=>['合同ID','合同编号','合同形式'].indexOf(k)<0)))])
  return {...omit(h,['合同ID','合同编号','合同形式','合同金额（元）']),...omit(j||{},['业绩ID','合同ID']),计量单位:j?.计量单位||unit,'合同金额（万元）':total==null?null:new Decimal(String(total)).div(10000).toNumber(),销售合同附件:id?id+'/':''}
 }))
 write(1,vs.map((v,i)=>{
  if(!contracts.has(v.合同ID))throw Error('发票缺少合同：'+v.发票ID)
  const stem=`${v.合同ID}/${v.发票ID}`,extra=['发票ID','合同ID','税额（元）','校验码','需名称变更证明','发票状态','开票年份']
  if(v.发票状态&&v.发票状态!==c.dictionaries.acceptedInvoiceState)throw Error('请先核对旧表发票状态：'+v.发票ID)
  legacyNotes.push([1,i+2,JSON.stringify(Object.fromEntries(extra.map(k=>[k,v[k]])))])
  return {...omit(v,extra),发票物资明细:ms.filter(m=>m.发票ID===v.发票ID).length||null,发票附件:stem+'.*',查验结果截图:stem+'.*',销售方名称不一致证明材料:v.需名称变更证明===c.dictionaries.proofRequiredValue?stem+'/':''}
 }))
 write(2,vs.flatMap(v=>ms.filter(m=>m.发票ID===v.发票ID)).map(m=>{
  const v=bills.get(m.发票ID),t=tags.get(m.明细ID)
  if(!v||!v.发票号码||t&&t.业绩ID!==applications.get(v.合同ID)?.业绩ID)throw Error('旧表明细归属不明确：'+m.明细ID)
  return {...omit(m,['明细ID','发票ID']),...omit(t||{},['业绩ID','明细ID'])}
 }))
 if(ms.some(m=>!bills.has(m.发票ID)))throw Error('旧表存在未匹配发票的明细，原表已保留')
 for(const [i,row,note] of legacyNotes)target.getWorksheet(tabs[+i])!.getCell(+row,1).note='旧表存档：'+note
 return target
}
