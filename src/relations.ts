import type Excel from 'exceljs'
import {addError,guide,tabs,dirs,invoiceDirs,fields,type Result,type Row,type Config} from './model'
import {Decimal} from 'decimal.js'

const normalizedPath=(path:string)=>{let value=path.trim().replaceAll('\\','/');while(value.startsWith('./'))value=value.slice(2);return value.split('/').filter(Boolean)}
function projectRef(path:string,category:number){
 const parts=normalizedPath(path),at=parts.lastIndexOf(dirs[category]),ht=parts[at+1]||''
 if(at<0||!/^HT[0-9]{4,16}$/i.test(ht))return ''
 return (parts.slice(0,at).join('/')||'@root')+'/'+ht.toUpperCase()
}
function projectScope(path:string,category:number){const parts=normalizedPath(path),at=parts.lastIndexOf(dirs[category]);return at>=0?parts.slice(0,at).join('/').toLocaleLowerCase('en-US'):null}
function contractFolder(path:string){const parts=normalizedPath(path);return parts.find(p=>/^HT[0-9]{4,16}$/i.test(p))?.toUpperCase()||''}
function invoiceId(path:string){const parts=normalizedPath(path),name=parts.at(-1)||'',stem=name.includes('.')?name.slice(0,name.lastIndexOf('.')):name;return /^FP[0-9]{6,16}$/i.test(stem)?stem.toUpperCase():''}
export function normalizeRows(w:Excel.Workbook,c:Config,o:Result){
 const [contracts,applications,invoices,details,links]=o.rows,selector=w.getWorksheet(guide)?.getCell('B3')
 const defaultCat=selector?.text||''
 const key=(prefix:string,row:Row,width:number)=>prefix+String(row.r-1).padStart(width,'0'),invoiceFields=fields(c)[1]
 const bad=(row:Row,field:string,why:string,fix:string)=>{
  const index=row.s===3?0:invoiceFields.findIndex(f=>f.k===field),col=String.fromCharCode(65+index)
  addError(o,why,fix,'E6002',row.s===3?tabs[2]:tabs[1],col+row.r)
  Object.assign(o.issues.at(-1)!,{r:row.r,col:col.charCodeAt(0)-64,field:row.s===3?'货物或应税劳务、服务名称':invoiceFields[index].n})
 }
 const folder=(v:string)=>{const value=v.trim().replaceAll('\\','/'),parts=value.split('/').filter(Boolean);return (value.endsWith('/')?parts:parts.slice(0,-1)).join('/')}
 for(const h of contracts){
  const ref=projectRef(h.d.contractFile,0)
  h.d.ht=ref?key('HT',h,4):contractFolder(h.d.contractFile)||key('HT',h,4)
  h.d.cat=h.d.cat||defaultCat;applications.push({...h,s:1,d:{...h.d,yj:'YJ'+h.d.ht.slice(2)}})
 }
 const seen=new Set<string>();let offset=0,partitionOK=true
 for(const v of invoices){
  const d=v.d,ref=projectRef(d.invoiceFile,1);d.fp=ref?key('FP',v,6):invoiceId(d.invoiceFile)||key('FP',v,6)
  if(seen.has(d.number))bad(v,'number','发票号码重复','请核对重复的票号');seen.add(d.number)
  d.tax=d.gross.trim()!==''&&d.net.trim()!==''&&Number.isFinite(Number(d.gross))&&Number.isFinite(Number(d.net))?new Decimal(d.gross).minus(d.net).toFixed():''
  if(!/^[1-9][0-9]{0,3}$/.test(d.lines)||Number(d.lines)>5000){partitionOK=false;bad(v,'lines','发票明细条数缺失或格式错误','填写本张发票实际明细条数，按发票顺序连续排列明细');continue}
  if(!partitionOK)continue
  const count=Number(d.lines),group=details.slice(offset,offset+count);offset+=count
  if(group.length!==count)bad(v,'lines','发票明细条数超过剩余明细行数','核对条数及明细排列顺序')
  const paths=d.invoiceFile.split(/[;；]/).map(folder),folders=new Set(paths.filter(Boolean)),contractRef=projectRef(d.invoiceFile,1)
  const candidates=contracts.filter(h=>{const other=projectRef(h.d.contractFile,0);return contractRef&&other?contractRef===other:!contractRef&&!other&&h.d.contractFile.split(/[;；]/).some(p=>folders.has(folder(p)))})
  const byBuyer=contracts.filter(h=>h.d.owner===d.buyer),hasScopedPath=Boolean(contractRef)||contracts.some(h=>Boolean(projectRef(h.d.contractFile,0)))
  const invoiceProject=projectScope(d.invoiceFile,1),projectContracts=invoiceProject!==null?contracts.filter(h=>projectScope(h.d.contractFile,0)===invoiceProject):[]
  const projectBuyers=projectContracts.filter(h=>h.d.owner===d.buyer)
  const matches=contractRef?candidates:invoiceProject!==null?(projectBuyers.length?projectBuyers:projectContracts.length===1?projectContracts:[]):hasScopedPath?[]:candidates.length?candidates:byBuyer
  const h=matches.length===1?matches[0]:matches.length===0&&contracts.length===1&&!hasScopedPath&&invoiceProject===null?contracts[0]:null
  if(!h)bad(v,'invoiceFile','发票对应的合同不明确','核对项目及购买方与合同业主的对应关系。同项目多份合同对应同一购买方时，请核实归属。旧版资料可沿用同名 HT 子目录');else d.ht=h.d.ht
  for(const m of group){m.d.mx=key('MX',m,6);m.d.fp=d.fp;if(h)links.push({...m,s:4,d:{...m.d,yj:'YJ'+h.d.ht.slice(2)}})}
 }
 if(partitionOK&&offset<details.length)bad(details[offset],'A','明细总行数大于发票填写的条数合计','核对每张发票的明细条数和排列顺序')
}
export const fileKeys=['contractFile','invoiceFile','screenFile','proofFile']
export function matchingFiles(paths:string[],i:number,d:Record<string,string>){
 const base=dirs[i],spec=d[fileKeys[i]],refs=spec?spec.split(/[;；]/).map(v=>v.trim().replaceAll('\\','/')):[i===0?d.ht+'/':i===3?d.ht+'/'+d.fp+'/':d.ht+'/'+d.fp+'.*']
 const files=new Set<string>(),missing:string[]=[],canonical=(s:string)=>normalizedPath(s).join('/').toLocaleLowerCase('en-US')
 for(const ref of refs){
  const parts=normalizedPath(ref),hasCategory=parts.some(p=>p.toLocaleLowerCase('en-US')===base.toLocaleLowerCase('en-US'))||(i>1&&parts.includes(dirs[1])&&parts.includes(invoiceDirs[i-1])),trailingSlash=ref.trim().endsWith('/'),glob=ref.endsWith('.*')
  const relative=(hasCategory?parts:[base,...parts]).join('/'),target=canonical(relative)
  const found=parts.length?paths.filter(p=>{
   const path=canonical(p)
   if(trailingSlash){const prefix=target+'/',tail=path.startsWith(prefix)?path.slice(prefix.length):'';return Boolean(tail)&&!tail.includes('/')}
   if(glob)return path.slice(0,path.lastIndexOf('.'))===target.slice(0,-2)
   return path===target
  }):[]
  if(!found.length)missing.push(ref);for(const p of found)files.add(p)
 }
 return {files:[...files],missing}
}
