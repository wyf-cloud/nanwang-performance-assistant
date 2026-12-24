import Excel from 'exceljs'
import {generatedContractNote} from './note-limit'
import Decimal from 'decimal.js'
import {categoryNames,fields,guide,tabs,title,type Config} from './model'
import type {Root} from './library'
import {bookBytes,ensureOfficialWorkbook,commitWorkbook,digest,replace} from './library'
import {load,output} from './excel'
import type {Recognition,ContractItem,InvoiceItem} from './ai'
import {hasTargetForKind,invoiceTargetKey,matchesInvoiceTarget,normalizeTargetFilters,type TargetFilters} from './target-filters'
import {matchesModel} from './model-match'
import {confirmedContractValues} from './contract-review'
import {invoiceGrossValue,invoiceReviewErrors} from './invoice-review'
import {isImportableRecognition} from './recognition-list'
import {scanProjects,type ProjectDocument} from './project'
import {refreshWorkbookProjectPaths} from './project-paths'
import {synchronizeWorkbookAttachments} from './attachment-sync'
import {resolveInvoiceType} from './invoice-type'
import {normalizeContractName,uniqueContractName,type ContractNamePosition} from './contract-name'

const pathKey=(s:string)=>s.trim().replaceAll('\\','/').split('/').filter(Boolean).join('/').toLocaleLowerCase('en-US')
const numeric=(raw:string,label:string)=>{
 const value=raw.trim().replaceAll(',','')
 if(!value||!/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(value))throw Error(`${label} 不是可核验的数字：${raw||'空白'}`)
 const d=new Decimal(value);if(!d.isFinite())throw Error(`${label} 不是有效数字`);return d
}
function scope(d:ImportDocument){return d.contractFolder?`${d.projectPath}/${d.contractFolder}`.replace(/^\//,'').toLocaleLowerCase('en-US'):pathKey(d.path)}
function scopeFromPath(path:string){const parts=pathKey(path).split('/'),at=parts.lastIndexOf('01_合同附件');if(at>=0&&parts[at+1])return /^ht[0-9]{4,16}$/i.test(parts[at+1])?[...parts.slice(0,at),parts[at+1]].join('/'):parts.join('/');const index=parts.findIndex(x=>/^ht[0-9]{4,16}$/i.test(x));return index>=0?parts.slice(0,index+1).join('/'):''}
function cellText(sheet:Excel.Worksheet,row:number,col:number){return String(sheet.getCell(row,col).text||'').trim()}
function rowBlank(sheet:Excel.Worksheet,row:number,defs:ReturnType<typeof fields>[number]){return defs.every((f,i)=>f.t==='自动'||!cellText(sheet,row,i+1))}
function assign(sheet:Excel.Worksheet,row:number,defs:ReturnType<typeof fields>[number],key:string,value:unknown,text=false){
 const index=defs.findIndex(f=>f.k===key);if(index<0||value===undefined||value===null||value==='')return false
 const cell=sheet.getCell(row,index+1);if(String(cell.text||'').trim())return false
 cell.value=text?String(value):value as Excel.CellValue;return true
}
function findCell(defs:ReturnType<typeof fields>[number],key:string){const i=defs.findIndex(f=>f.k===key);if(i<0)throw Error(`当前模板缺少“${key}”字段`);return i+1}
function optionalDecimal(raw:string){
 const value=String(raw||'').trim().replaceAll(',','')
 if(!value||!/^[+]?(?:\d+\.?\d*|\.\d+)$/.test(value))return undefined
 const result=new Decimal(value);return result.isFinite()?result:undefined
}
function importContractItems(record:ImportRecognition,targets:Set<string>){
 const items=record.extracted?.contract?.items||[]
 return items.filter(item=>matchesModel(item.model,targets)||!item.model.trim())
}
function reviewedContractItem(values:Record<string,unknown>):ContractItem{
 return {model:String(values.model||''),qty:String(values.qty||''),unit:String(values.unit||''),totalYuan:optionalDecimal(String(values.total||''))?.times(10000).toString()||'',note:String(values.note||'')}
}
function aggregateContract(items:ContractItem[],targets:Set<string>){
 const selected=items.filter(item=>matchesModel(item.model,targets)||!item.model.trim())
 const units=[...new Set(selected.map(item=>item.unit.trim()).filter(Boolean))]
 const models=[...new Set(selected.map(item=>item.model.trim()).filter(Boolean))]
 const quantities=selected.map(item=>optionalDecimal(item.qty)).filter((value):value is Decimal=>!!value)
 const amounts=selected.map(item=>optionalDecimal(item.totalYuan)).filter((value):value is Decimal=>!!value)
 const qty=quantities.length===selected.length&&quantities.length?quantities.reduce((sum,value)=>sum.plus(value),new Decimal(0)).toString():''
 const total=amounts.length===selected.length&&amounts.length?amounts.reduce((sum,value)=>sum.plus(value),new Decimal(0)).div(10000).toDecimalPlaces(6,Decimal.ROUND_HALF_UP).toString():''
 return {model:models.join('、'),qty,unit:units.length===1?units[0]||'':'',total,notes:[...new Set(selected.map(x=>x.note.trim()).filter(Boolean))].join('；')}
}
function contractPath(documents:ImportDocument[]){return [...new Map(documents.map(d=>[pathKey(d.path),d.path])).values()].join(';')}
function joinHead<T extends Record<string,string>>(items:T[],key:keyof T){
 const values=[...new Set(items.map(x=>String(x[key]||'').trim()).filter(Boolean))]
 if(values.length>1)throw Error(`同一合同识别到冲突的“${String(key)}”字段`)
 return values[0]||''
}
type ContractHeader={name:string;owner:string;ownerType:string;signed:string;type:string;person:string;phone:string;note:string}
type ContractNameChange={from:string;to:string}
export type ContractNameOptions={autoRenameDuplicates?:boolean;duplicateNamePosition?:ContractNamePosition;expectedNameChanges?:ContractNameChange[]}
function contractHeader(bundle:ContractBundle,c:Config,targets:string[]):ContractHeader{
 const source=bundle.recognitions.map(x=>{
  if(x.contractReview?.confirmed)return confirmedContractValues(x,c,targets)||{}
  return x.contractReview?.values||x.extracted?.contract?.head||{}
 })
 return {name:joinHead(source,'name'),owner:joinHead(source,'owner'),ownerType:joinHead(source,'ownerType'),signed:joinHead(source,'signed'),type:joinHead(source,'type'),person:joinHead(source,'person'),phone:joinHead(source,'phone'),note:joinHead(source,'note')}
}
function planContractNames(sheet:Excel.Worksheet,defs:ReturnType<typeof fields>[number],bundles:ContractBundle[],headers:ContractHeader[],options:ContractNameOptions){
 const fileCol=findCell(defs,'contractFile'),nameCol=findCell(defs,'name'),reservedRows=new Set<number>(),usedNames=new Set<string>(),rows:number[]=[],names:string[]=[],renamedContracts:ContractNameChange[]=[]
 const automatic=options.autoRenameDuplicates!==false,position=options.duplicateNamePosition==='prefix'?'prefix':'suffix'
 for(let row=2;row<=5001;row++){const key=normalizeContractName(cellText(sheet,row,nameCol));if(key)usedNames.add(key)}
 for(let index=0;index<bundles.length;index++){
  const bundle=bundles[index]!,header=headers[index]!,candidateRows:number[]=[]
  for(let row=2;row<=5001;row++){const value=cellText(sheet,row,fileCol);if(!value)continue;if(value.split(/[;；]/).map(pathKey).some(path=>scopeFromPath(path)===bundle.scope))candidateRows.push(row)}
  if(candidateRows.length>1)throw Error(`合同文件夹 ${bundle.scope} 在总表中对应多条合同记录，请先人工确认`)
  const row=candidateRows[0]||firstEmpty(sheet,defs,reservedRows)
  if(reservedRows.has(row))throw Error(`多份识别合同映射到同一总表行：${row}`)
  reservedRows.add(row);rows.push(row)
  const existingName=candidateRows.length?cellText(sheet,row,nameCol):''
  let name=existingName||header.name.trim()
  if(!existingName&&name){
   const key=normalizeContractName(name)
   if(usedNames.has(key)){
    if(!automatic)throw Error(`合同名称重复“${name}”，请开启 AI 自动编号或调整合同名称`)
    const result=uniqueContractName(name,usedNames,position);name=result.name
    renamedContracts.push({from:header.name,to:name})
   }else usedNames.add(key)
  }
  names.push(name)
 }
 return {rows,names,renamedContracts}
}
function assertExpectedNameChanges(expected:ContractNameChange[]|undefined,actual:ContractNameChange[]){
 if(expected&&JSON.stringify(expected)!==JSON.stringify(actual))throw Error('预览后合同名称或总表内容发生变化，请重新核对名称预览再导入')
}
export async function previewAIContractNames(root:Root,c:Config,records:ImportRecognition[],targetInput:string|TargetFilters,options:ContractNameOptions={}){
 const filters=normalizeTargetFilters(targetInput),targets=filters.contract
 const selectedContracts=records.filter(r=>r.kind==='contract'&&isImportableRecognition(r))
 if(selectedContracts.length&&!targets.length)throw Error('请至少添加一条合同筛选条件')
 const bundles=contractBundles(selectedContracts,new Set(targets),c)
 const {w}=await ensureOfficialWorkbook(root,c),scan=await scanProjects(root);await refreshWorkbookProjectPaths(root,c,w,scan)
 const defs=fields(c)[0],sheet=w.getWorksheet(tabs[0]);if(!sheet)throw Error('正式总表缺少合同信息工作表')
 const headers=bundles.map(bundle=>contractHeader(bundle,c,targets))
 return {renamedContracts:planContractNames(sheet,defs,bundles,headers,options).renamedContracts}
}
type ImportDocument=Omit<ProjectDocument,'file'>
type ImportRecognition=Omit<Recognition,'document'>&{document:ImportDocument}
type ContractBundle={scope:string;documents:ImportDocument[];recognitions:ImportRecognition[];items:ContractItem[]}
function contractBundles(records:ImportRecognition[],targets:Set<string>,c:Config){
 const groups=new Map<string,ContractBundle>()
 for(const r of records.filter(x=>x.kind==='contract'&&isImportableRecognition(x))){
  const reviewed=r.contractReview?.confirmed?confirmedContractValues(r,c,[...targets]):undefined
  const draft=r.contractReview?.values
  const sourceItems=reviewed? [reviewedContractItem(reviewed)]:draft?[reviewedContractItem(draft)]:importContractItems(r,targets)
  const key=scope(r.document),g=groups.get(key)||{scope:key,documents:[],recognitions:[],items:[]}
  g.documents.push(r.document);g.recognitions.push(r);g.items.push(...sourceItems);groups.set(key,g)
 }
 return [...groups.values()].map(g=>{
  const identity=new Set<string>(),deduped:ContractItem[]=[]
  for(const item of g.items){const key=[item.model,item.qty,item.unit,item.totalYuan].map(v=>String(v).trim()).join('|');if(!identity.has(key)){identity.add(key);deduped.push(item)}}
  return {...g,items:deduped}
 })
}
function invoiceAmounts(item:InvoiceItem){
 numeric(item.qty,'发票明细数量');numeric(item.price,'发票明细不含税单价');numeric(item.net,'发票明细不含税金额');numeric(item.tax,'发票明细税额');numeric(item.gross,'发票明细含税金额')
 if(!item.goods.trim()||!item.model.trim()||!item.unit.trim()||!item.rate.trim())throw Error('发票命中明细缺少货物名称、型号、单位或税率')
}
function detailValues(item:InvoiceItem,defs:ReturnType<typeof fields>[number]){
 const decimalNumber=(raw:string,scale?:number)=>{const value=optionalDecimal(raw);return value?(scale===undefined?value.toNumber():value.toDecimalPlaces(scale,Decimal.ROUND_HALF_UP).toNumber()):undefined}
 const gross=item.gross.trim()||invoiceGrossValue(item)
 const values:Record<string,unknown>={goods:item.goods.trim()||undefined,spec:item.model.trim()||undefined,unit:item.unit.trim()||undefined,qty:decimalNumber(item.qty),price:decimalNumber(item.price,4),net:decimalNumber(item.net),rate:item.rate.trim()||undefined,tax:decimalNumber(item.tax),gross:decimalNumber(gross)}
 for(const f of defs)if(f.k.startsWith('tag:'))values[f.k]=item.tags[f.n]||''
 return values
}
function applyObject(sheet:Excel.Worksheet,row:number,defs:ReturnType<typeof fields>[number],values:Record<string,unknown>,identifiers:string[]=[]){
 for(const [key,value] of Object.entries(values)){
  const i=defs.findIndex(f=>f.k===key);if(i<0||value===undefined||value===null||value==='')continue
  const cell=sheet.getCell(row,i+1);if(String(cell.text||'').trim())continue
  if(identifiers.includes(key))cell.numFmt='@'
  cell.value=value as Excel.CellValue
 }
}
function firstEmpty(sheet:Excel.Worksheet,defs:ReturnType<typeof fields>[number],reserved:ReadonlySet<number>=new Set()){for(let r=2;r<=5001;r++)if(!reserved.has(r)&&rowBlank(sheet,r,defs))return r;throw Error('工作表已超过 5000 行录入范围')}
function verifyRows(expected:Excel.Worksheet,actual:Excel.Worksheet,rows:number[],defs:ReturnType<typeof fields>[number],label:string){
 for(const row of new Set(rows))for(let i=0;i<defs.length;i++){
  if(defs[i].t==='自动')continue
  if(expected.getCell(row,i+1).text!==actual.getCell(row,i+1).text)throw Error(`${label}第 ${row} 行“${defs[i].n}”复读不一致`)
 }
}
function invoiceValues(r:ImportRecognition,matched:InvoiceItem[],defs:ReturnType<typeof fields>[number],category:string){
 const head=r.extracted!.invoice!.head
 const decimalNumber=(raw:string)=>optionalDecimal(raw)?.toNumber()
 const values:Record<string,unknown>={invoiceType:head.invoiceType.trim()||undefined,code:head.code.trim()||undefined,number:head.number.trim()||undefined,date:head.date.trim()||undefined,net:decimalNumber(head.net),gross:decimalNumber(head.gross),buyer:head.buyer.trim()||undefined,seller:head.seller.trim()||undefined,lines:matched.length||undefined,invoiceFile:r.document.path}
 if(category)values.cat=category
 return values
}
/** Import selected recognition records. Existing nonblank cells and invoice/detail order are retained. Missing recognized values stay blank. */
function invoiceItemsForImport(record:ImportRecognition,filters:TargetFilters){
 const rows=record.extracted?.invoice?.items||[]
 const confirmed=record.invoiceReview?.confirmed===true
 return rows.filter(item=>matchesInvoiceTarget(item,filters.invoice)||(!confirmed&&(!item.model.trim()||!item.goods.trim())))
}
export async function applyAIRecognitions(root:Root,c:Config,records:ImportRecognition[],targetInput:string|TargetFilters,options:ContractNameOptions={}){
 const filters=normalizeTargetFilters(targetInput),targets=filters.contract
 const targetSet=new Set(targets),selected=records.filter(isImportableRecognition)
 if(!selected.length)throw Error('没有可写入的识别结果')
 for(const r of selected){
  if(!hasTargetForKind(filters,r.kind))throw Error(r.kind==='contract'?'请至少添加一条合同筛选条件':'请至少添加一条发票筛选条件')
  const reviewed=r.kind==='contract'&&r.contractReview?.confirmed===true||r.kind==='invoice'&&r.invoiceReview?.confirmed===true
  if(r.kind==='contract'&&r.contractReview){if(r.contractReview.confirmed)confirmedContractValues(r,c,targets);else if(r.status==='ready')throw Error('合同尚未确认已复核')}
  if(r.kind==='invoice'&&r.invoiceReview?.confirmed){const errors=invoiceReviewErrors(r,filters);if(r.invoiceReview.targets!==invoiceTargetKey(filters))throw Error('发票筛选条件已变更，请重新确认发票复核');if(errors.length)throw Error(`发票复核信息无效：${errors.join('。')}`)}
  if(r.status==='ready'&&!reviewed){
   if(r.qualityIssues?.length)throw Error('识别结果存在完整性风险：'+r.document.name)
   if(!r.extracted?.complete)throw Error(`识别结果标记为不完整：${r.document.name}`)
  }
  if(!r.extracted||!(r.kind==='contract'?r.extracted.contract:r.extracted.invoice))throw Error(`未读取到${r.kind==='contract'?'合同':'发票'}识别字段：${r.document.name}`)
  if(r.status==='ready'&&!reviewed){
   const rows=r.kind==='contract'?r.extracted.contract?.items||[]:r.extracted.invoice?.items||[]
   const matches=r.kind==='contract'?rows.filter(x=>matchesModel(x.model,targetSet)):(r.extracted.invoice?.items||[]).filter(x=>matchesInvoiceTarget(x,filters.invoice))
   if(!matches.length)throw Error(`重新筛选后未找到命中条件的明细：${r.document.name}`)
   if(r.kind==='invoice'&&matches.length!==rows.length)throw Error(`发票含未命中筛选条件的明细，暂不整票导入：${r.document.name}`)
  }
 }
 const contracts=contractBundles(selected,targetSet,c)
 const invoices=selected.filter(r=>r.kind==='invoice')
 const {bytes:original,w}=await ensureOfficialWorkbook(root,c)
 const scan=await scanProjects(root),pathUpdates=await refreshWorkbookProjectPaths(root,c,w,scan)
 const allDefs=fields(c),contractDefs=allDefs[0],invoiceDefs=allDefs[1],detailDefs=allDefs[2]
 const contractSheet=w.getWorksheet(tabs[0])!,invoiceSheet=w.getWorksheet(tabs[1])!,detailSheet=w.getWorksheet(tabs[2])!
 const currentCategory=categoryNames(c).includes(w.getWorksheet(guide)?.getCell('B3').text||'')?w.getWorksheet(guide)!.getCell('B3').text:''
 let contractsAdded=0,contractsMerged=0,invoicesAdded=0,invoicesMerged=0,detailsAdded=0
 const headers=contracts.map(bundle=>contractHeader(bundle,c,targets)),namePlan=planContractNames(contractSheet,contractDefs,contracts,headers,options)
 assertExpectedNameChanges(options.expectedNameChanges,namePlan.renamedContracts)
 const contractRows:number[]=namePlan.rows
 for(let index=0;index<contracts.length;index++){
  const bundle=contracts[index]!,head=headers[index]!,row=namePlan.rows[index]!
  const aggregate=aggregateContract(bundle.items,targetSet)
  const values:Record<string,unknown>={...head,name:namePlan.names[index],...aggregate,note:generatedContractNote([head.note,aggregate.notes]),contractFile:contractPath(bundle.documents)}
  if(contractDefs.some(f=>f.k==='cat')){const categories=bundle.recognitions.map(x=>x.contractReview?.confirmed?confirmedContractValues(x,c,targets)||{}:x.contractReview?.values||{});values.cat=joinHead(categories,'cat')||currentCategory}
  const wasEmpty=rowBlank(contractSheet,row,contractDefs)
  applyObject(contractSheet,row,contractDefs,values)
  if(wasEmpty)contractsAdded++;else contractsMerged++
 }
 const pathColumn=findCell(invoiceDefs,'invoiceFile'),numberColumn=findCell(invoiceDefs,'number'),linesColumn=findCell(invoiceDefs,'lines')
 const aiByRow=new Map<number,{recognition:ImportRecognition;items:InvoiceItem[];values:Record<string,unknown>}>()
 for(const r of invoices){
  const matches=invoiceItemsForImport(r,filters)
  const values=invoiceValues(r,matches,invoiceDefs,currentCategory)
  values.invoiceType=resolveInvoiceType(String(values.invoiceType||''),String(values.code||''),c)||values.invoiceType
  const targetPath=pathKey(r.document.path),matchedRows:number[]=[]
  for(let row=2;row<=5001;row++)if(cellText(invoiceSheet,row,pathColumn).split(/[;；]/).some(p=>pathKey(p)===targetPath))matchedRows.push(row)
  if(matchedRows.length>1)throw Error(`发票路径在总表中重复：${r.document.path}`)
  let row=matchedRows[0]
  if(!row){
   const invoiceNo=String(values.number||'')
   const duplicates:number[]=[]
   for(let n=2;n<=5001;n++)if(cellText(invoiceSheet,n,numberColumn)===invoiceNo&&cellText(invoiceSheet,n,pathColumn))duplicates.push(n)
   if([...aiByRow.values()].some(item=>String(item.values.number||'')===invoiceNo))throw Error(`本次识别的发票号码重复，请核对：${invoiceNo}`)
   if(duplicates.length)throw Error(`发票号码已关联其他路径，请核对重复发票：${invoiceNo}`)
   row=firstEmpty(invoiceSheet,invoiceDefs,new Set(aiByRow.keys()))
  }
  const existing=aiByRow.get(row);if(existing)throw Error(`多份识别文件映射到同一发票行：${r.document.path}`)
  aiByRow.set(row,{recognition:r,items:matches,values})
 }
 const activeRows:number[]=[]
 for(let row=2;row<=5001;row++)if(!rowBlank(invoiceSheet,row,invoiceDefs)||aiByRow.has(row))activeRows.push(row)
 const existingDetailRows:any[][]=[];for(let row=2;row<=detailSheet.actualRowCount;row++)if(!rowBlank(detailSheet,row,detailDefs))existingDetailRows.push(detailDefs.map((_,i)=>detailSheet.getCell(row,i+1).value as any))
 let cursor=0;const groups=new Map<number,any[]>()
 for(const row of activeRows){
  const ai=aiByRow.get(row),wasEmpty=ai?rowBlank(invoiceSheet,row,invoiceDefs):false,lineText=String(invoiceSheet.getCell(row,linesColumn).text||'').trim(),oldCount=lineText?Number(lineText):0
  if(!Number.isInteger(oldCount)||oldCount<0)throw Error(`发票明细条数格式异常，发票行 ${row}`)
  const group=existingDetailRows.slice(cursor,cursor+oldCount);if(group.length!==oldCount)throw Error(`现有发票明细分组与行数不一致，请先预检总表（发票行 ${row}）`);cursor+=oldCount
  if(ai&&oldCount&&oldCount!==ai.items.length)throw Error(`发票已有 ${oldCount} 条物资明细，AI 识别为 ${ai.items.length} 条，已保留原表未写入`)
  if(ai){
   applyObject(invoiceSheet,row,invoiceDefs,ai.values,['code','number'])
   if(!String(invoiceSheet.getCell(row,linesColumn).text||'').trim()&&ai.items.length)invoiceSheet.getCell(row,linesColumn).value=ai.items.length
   const mapped=ai.items.map(item=>detailValues(item,detailDefs))
   if(group.length){for(let i=0;i<group.length;i++)for(let j=0;j<detailDefs.length;j++)if((group[i][j]==null||String(group[i][j]).trim()==='')&&mapped[i][detailDefs[j].k]!==undefined&&mapped[i][detailDefs[j].k]!=='')group[i][j]=mapped[i][detailDefs[j].k]}
   else{group.push(...mapped.map(values=>detailDefs.map(f=>values[f.k]??null)));detailsAdded+=mapped.length}
   if(group.length===mapped.length&&group.length>0){for(let i=0;i<group.length;i++)for(let j=0;j<detailDefs.length;j++){const current=group[i][j];if(current==null||String(current).trim()==='')group[i][j]=mapped[i][detailDefs[j].k]??null}}
   if(wasEmpty)invoicesAdded++;else invoicesMerged++
  }
  groups.set(row,group)
 }
 if(cursor!==existingDetailRows.length)throw Error('总表末尾存在未分配的物资明细行，请先整表预检并核对分组')
 const mergedDetails=activeRows.flatMap(row=>groups.get(row)||[])
 if(mergedDetails.length>5000)throw Error('发票物资明细超过 5000 行模板范围')
 for(let i=0;i<mergedDetails.length;i++)for(let j=0;j<detailDefs.length;j++)detailSheet.getCell(i+2,j+1).value=mergedDetails[i][j]??null
 for(let i=mergedDetails.length+2;i<=detailSheet.actualRowCount;i++)for(let j=1;j<=detailDefs.length;j++)if(detailSheet.getCell(i,j).value!=null)detailSheet.getCell(i,j).value=null
 await synchronizeWorkbookAttachments(root,c,w,scan,{existingOnly:true})
 const backup=await commitWorkbook(root,original,w,'AI识别导入前'),committed=await bookBytes(root),committedDigest=digest(committed)
 try{
  const saved=await load(committed),savedContract=saved.getWorksheet(tabs[0]),savedInvoice=saved.getWorksheet(tabs[1]),savedDetails=saved.getWorksheet(tabs[2])
  if(!savedContract||!savedInvoice||!savedDetails)throw Error('复读文件缺少合同、发票或物资明细工作表')
  verifyRows(contractSheet,savedContract,contractRows,contractDefs,'合同信息')
  verifyRows(invoiceSheet,savedInvoice,activeRows,invoiceDefs,'发票信息')
  verifyRows(detailSheet,savedDetails,Array.from({length:Math.max(existingDetailRows.length,mergedDetails.length)},(_,i)=>i+2),detailDefs,'发票物资明细')
 }catch(e:any){
  let recovery='未自动恢复'
  try{
   if(digest(await bookBytes(root))===committedDigest){await replace(root,title,original);if(digest(await bookBytes(root))!==digest(original))throw Error('恢复后的总表复读不一致');recovery='已自动恢复原总表'}
   else recovery='发现总表已有后续改动，保留当前文件'
  }catch(restoreError:any){recovery='自动恢复失败：'+(restoreError?.message||String(restoreError))}
  throw Error(`AI 导入后字段复读验证失败，${recovery}。备份：${backup}。原因：${e?.message||String(e)}`)
 }
 return {contractsAdded,contractsMerged,invoicesAdded,invoicesMerged,detailsAdded,renamedContracts:namePlan.renamedContracts,...pathUpdates,backup}
}



