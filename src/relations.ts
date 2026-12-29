import type Excel from 'exceljs'
import {addError,guide,tabs,dirs,invoiceDirs,fields,type Result,type Row,type Config} from './model'
import {Decimal} from 'decimal.js'

const normalizedPath=(path:string)=>{let value=path.trim().replaceAll('\\','/');while(value.startsWith('./'))value=value.slice(2);return value.split('/').filter(Boolean)}
function projectRef(path:string,category:number){
 for(const ref of path.split(/[;；]/)){
  const parts=normalizedPath(ref),at=parts.lastIndexOf(dirs[category]),ht=parts[at+1]||''
  if(at>=0&&/^HT[0-9]{4,16}$/i.test(ht))return (parts.slice(0,at).join('/')||'@root')+'/'+ht.toUpperCase()
 }
 return ''
}
// Only normalize the join key. Keep the original legacy HT/FP identifiers for uploads.
function associationRef(path:string,category:number){
 const scoped=projectRef(path,category)
 if(scoped)return scoped
 const first=normalizedPath(path.split(/[;；]/)[0])[0]||''
 return /^HT[0-9]{4,16}$/i.test(first)?'@root/'+first.toUpperCase():''
}
function projectScope(path:string,category:number){for(const ref of path.split(/[;；]/)){const parts=normalizedPath(ref),at=parts.lastIndexOf(dirs[category]);if(at>=0)return parts.slice(0,at).join('/').toLocaleLowerCase('en-US')}return null}
function contractFolder(path:string){const parts=normalizedPath(path);return parts.find(p=>/^HT[0-9]{4,16}$/i.test(p))?.toUpperCase()||''}
function invoiceId(path:string){const parts=normalizedPath(path),name=parts.at(-1)||'',stem=name.includes('.')?name.slice(0,name.lastIndexOf('.')):name;return /^FP[0-9]{6,16}$/i.test(stem)?stem.toUpperCase():''}
export function normalizeRows(w:Excel.Workbook,c:Config,o:Result,reportProblems=true){
 const [contracts,applications,invoices,details,links]=o.rows,selector=w.getWorksheet(guide)?.getCell('B3')
 const defaultCat=selector?.text||''
 const key=(prefix:string,row:Row,width:number)=>prefix+String(row.r-1).padStart(width,'0'),invoiceFields=fields(c)[1],detailFields=fields(c)[2]
 const bad=(row:Row,field:string,why:string,fix:string)=>{
  if(!reportProblems)return
  const defs=row.s===3?detailFields:invoiceFields,index=Math.max(0,defs.findIndex(f=>f.k===field))
  addError(o,why,fix,'E6002',row.s===3?tabs[2]:tabs[1],String.fromCharCode(65+index)+row.r)
  Object.assign(o.issues.at(-1)!,{r:row.r,col:index+1,field:defs[index].n})
 }
 const folder=(v:string)=>{const value=v.trim().replaceAll('\\','/'),parts=value.split('/').filter(Boolean);return (value.endsWith('/')?parts:parts.slice(0,-1)).join('/')}
 for(const h of contracts){
  const ref=projectRef(h.d.contractFile,0)
  h.d.ht=ref?key('HT',h,4):contractFolder(h.d.contractFile)||key('HT',h,4)
  h.d.cat=h.d.cat||defaultCat;applications.push({...h,s:1,d:{...h.d,yj:'YJ'+h.d.ht.slice(2)}})
 }
 const invoiceByNumber=new Map<string,Row[]>(),seen=new Set<string>()
 for(const v of invoices){
  const d=v.d,ref=projectRef(d.invoiceFile,1);d.fp=ref?key('FP',v,6):invoiceId(d.invoiceFile)||key('FP',v,6)
  if(seen.has(d.number))bad(v,'number','发票号码重复','请核对重复的票号');seen.add(d.number)
  d.tax=d.gross.trim()!==''&&d.net.trim()!==''&&Number.isFinite(Number(d.gross))&&Number.isFinite(Number(d.net))?new Decimal(d.gross).minus(d.net).toFixed():''
  const number=d.number.trim();if(number)invoiceByNumber.set(number,[...(invoiceByNumber.get(number)||[]),v])
 }
 const linked=new Map<Row,Row[]>()
 for(const detail of details){
  const number=detail.d.invoiceNumber.trim(),matches=invoiceByNumber.get(number)||[]
  if(matches.length!==1){bad(detail,'invoiceNumber',matches.length?'发票号码对应多条发票记录，无法唯一关联明细':'发票号码未匹配发票信息表','核对发票号码，并保证每条明细填写唯一对应的发票号码');continue}
  const invoice=matches[0],d=invoice.d
  detail.d.mx=key('MX',detail,6);detail.d.fp=d.fp
  linked.set(invoice,[...(linked.get(invoice)||[]),detail])
 }
 const contractRefs=new Map(contracts.map(h=>[h,associationRef(h.d.contractFile,0)]))
 // Bare HT folders from older templates still allow buyer matching for a blank invoice path.
 const hasScopedContract=contracts.some(h=>Boolean(projectRef(h.d.contractFile,0)))
 for(const v of invoices){
  const d=v.d,group=linked.get(v)||[]
  if(!group.length)bad(v,'number','该发票没有关联的物资明细','在发票物资明细表中填写与本行完全一致的发票号码')
  const paths=d.invoiceFile.split(/[;；]/).map(folder),folders=new Set(paths.filter(Boolean)),contractRef=associationRef(d.invoiceFile,1)
  const candidates=contracts.filter(h=>{const other=contractRefs.get(h);return contractRef&&other?contractRef===other:!contractRef&&!other&&h.d.contractFile.split(/[;；]/).some(p=>folders.has(folder(p)))})
  const byBuyer=contracts.filter(h=>h.d.owner===d.buyer),hasScopedPath=Boolean(contractRef)||hasScopedContract
  const invoiceProject=projectScope(d.invoiceFile,1),projectContracts=invoiceProject!==null?contracts.filter(h=>projectScope(h.d.contractFile,0)===invoiceProject):[]
  const projectBuyers=projectContracts.filter(h=>h.d.owner===d.buyer)
  const matches=contractRef?candidates:invoiceProject!==null?(projectBuyers.length?projectBuyers:projectContracts.length===1?projectContracts:[]):hasScopedPath?[]:candidates.length?candidates:byBuyer
  const h=matches.length===1?matches[0]:matches.length===0&&contracts.length===1&&!hasScopedPath&&invoiceProject===null?contracts[0]:null
  if(!h)bad(v,'invoiceFile','发票对应的合同不明确','核对项目及购买方与合同业主的对应关系。同项目多份合同对应同一购买方时，请核实归属。旧版资料可沿用同名 HT 子目录');else d.ht=h.d.ht
  for(const m of group)if(h)links.push({...m,s:4,d:{...m.d,yj:'YJ'+h.d.ht.slice(2)}})
 }
}
export const fileKeys=['contractFile','invoiceFile','screenFile','proofFile']

// Preflight and queue construction both resolve the entire batch. Index each path only once.
export function createFileMatcher(paths:string[]){
 const canonical=(s:string)=>normalizedPath(s).join('/').toLocaleLowerCase('en-US')
 const exact=new Map<string,string[]>(),folders=new Map<string,string[]>(),stems=new Map<string,string[]>()
 function add(index:Map<string,string[]>,key:string,path:string){
  const list=index.get(key)
  if(list)list.push(path);else index.set(key,[path])
 }
 for(const path of paths){
  const key=canonical(path),slash=key.lastIndexOf('/'),dot=key.lastIndexOf('.')
  add(exact,key,path)
  if(slash>=0)add(folders,key.slice(0,slash),path)
  if(dot>slash)add(stems,key.slice(0,dot),path)
 }
 return (i:number,d:Record<string,string>)=>{
  const base=dirs[i],spec=d[fileKeys[i]]?.trim()
  const refs=spec?spec.split(/[;；]/).map(v=>v.trim().replaceAll('\\','/')).filter(Boolean)
   :[i===0?d.ht+'/':i===3?d.ht+'/'+d.fp+'/':d.ht+'/'+d.fp+'.*']
  const files=new Set<string>(),missing:string[]=[]
  for(const ref of refs){
   const parts=normalizedPath(ref),hasCategory=parts.some(p=>p.toLocaleLowerCase('en-US')===base.toLocaleLowerCase('en-US'))||(i>1&&parts.includes(dirs[1])&&parts.includes(invoiceDirs[i-1]))
   const relative=(hasCategory?parts:[base,...parts]).join('/'),target=canonical(relative)
   const found=!parts.length?undefined:ref.endsWith('/')?folders.get(target):ref.endsWith('.*')?stems.get(target.slice(0,-2)):exact.get(target)
   if(!found?.length)missing.push(relative+(ref.endsWith('/')?'/':''))
   else for(const path of found)files.add(path)
  }
  return {files:[...files],missing}
 }
}
export function matchingFiles(paths:string[],i:number,d:Record<string,string>){
 return createFileMatcher(paths)(i,d)
}
