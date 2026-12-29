import {defaults, dirs, fields, invoiceDirs, tabs, type Data, type Issue, type Result, type Row} from './model'
import {createFileMatcher, fileKeys} from './relations'
import {noteLengthError} from './note-limit'
import {platformGroups} from './platform-invoices'
import {Decimal} from 'decimal.js'

type Files = Record<string,string[]>
type LinkedInvoice = {platform?:boolean,v:Data, files:Files, related:Data[]}
type LinkedContract = {h:Data, j:Data, files:Files, tag:Map<string,Data>, invoices:LinkedInvoice[]}

// Optional category/tag columns are appended after these fixed fields.
const columns=fields(defaults())

// For an empty cell show the actual per-invoice directory if known, not a made-up filename.
function missingPath(d:Data,i:number,missing:string[]){
 if(d[fileKeys[i]]?.trim())return missing.join('；')||'未填写'
 const invoice=(d.invoiceFile||'').split(/[;；]/)[0].trim().replaceAll('\\','/')
 const at=invoice.lastIndexOf('/'+invoiceDirs[0]+'/')
 if(i>1&&at>=0)return invoice.slice(0,at)+'/'+invoiceDirs[i-1]+'/'
 if(i>0&&!d.ht)return '未填写（请核对'+dirs[i]+'）'
 return missing.join('；')||'未填写'
}

function group(rows:Row[],key:string){
 const result=new Map<string,Row[]>()
 for(const row of rows){
  const value=row.d[key]
  if(!value)continue
  const list=result.get(value)
  if(list)list.push(row);else result.set(value,[row])
 }
 return result
}

function finiteDecimal(value:string){
 try{return new Decimal(value).isFinite()}catch{return false}
}

export function linkError(issue:Issue){
 const {yj,name,number,path}=issue.context
 return [yj,name&&'合同「'+name+'」',number&&'发票号码 '+number,issue.sheet+' '+issue.cell,
  issue.why,path&&'路径：'+path,issue.fix].filter(Boolean).join(' · ')
}

// The same normalized rows and attachment snapshot must be used at both gates.
export function resolveDraftLinks(o:Result){
 const [contracts,applications,invoices,details,links]=o.rows
 const heads=new Map(contracts.map(row=>[row.d.ht,row]))
 const sizes=new Map(o.attachments.map(a=>[a.path,a.size]))
 const match=createFileMatcher(o.attachments.map(a=>a.path))
 const issues:Issue[]=[],batch:LinkedContract[]=[]

 function problem(row:Row,sheet:number,key:string,context:Data,why:string,fix:string,code='E6002'){
  const col=columns[sheet].findIndex(f=>f.k===key)+1
  issues.push({level:'ERROR',code,sheet:tabs[sheet],cell:String.fromCharCode(64+col)+row.r,
   r:row.r,col,field:columns[sheet][col-1].n,raw:'',actual:'',expected:'',why,fix,context})
 }
 function attachments(row:Row,context:Data,groups:number[]){
  const result:Files={}
  for(const i of groups){
   const sheet=i===0?0:1,key=fileKeys[i],label=columns[sheet].find(f=>f.k===key)!.n
   const {files,missing}=match(i,row.d)
   result[label]=files
   if(i===3&&files.length&&!missing.length){
    const bad=files.find(path=>!sizes.get(path)||sizes.get(path)!>100*1024*1024||!/[.](pdf|png|jpe?g)$/i.test(path))
    const names=files.map(path=>path.split('/').pop()!.toLowerCase())
    if(bad)problem(row,sheet,key,{...context,path:bad},label+'为空、过大或格式不支持','请使用不超过 100 MB 的 PDF、PNG 或 JPG 文件。','E5002')
    else if(files.length>10||new Set(names).size!==files.length)
     problem(row,sheet,key,{...context,path:row.d[key]},label+'数量超过限制或文件名重复','每张发票最多上传 10 份证明，请确保同一张发票的文件名互不重复。','E5002')
   }
   if(files.length&&!missing.length)continue
   const blank=!row.d[key]?.trim(),path=missingPath(row.d,i,missing)
   problem(row,sheet,key,{...context,path},blank?label+'路径为空，未匹配到文件':'未找到'+label,
    '请核对文件名和相对路径，补齐文件后在资料工作台同步总表附件路径，再重新预检。','E5001')
  }
  return result
 }
 // Report all queue conversion problems on their original cells, not as a connection error.
 if(!contracts.length)issues.push({level:'ERROR',code:'E6002',sheet:tabs[0],cell:'',r:0,col:0,
  field:'合同名称',raw:'',actual:'',expected:'',why:'总表中没有可录入的合同',fix:o.contractOnly?'请填写合同信息和销售合同附件路径，再开始整表预检。':'先填写合同、发票和物资明细，再开始整表预检。',context:{}})
 for(const row of contracts){
  const {ht,name,note,total}=row.d,context={ht,name,yj:'YJ'+ht.slice(2)}
  const error=noteLengthError(note||'')
  if(error)problem(row,0,'note',context,error,'缩短合同备注后重新预检。','E1012')
  if(!finiteDecimal(total)&&!o.issues.some(x=>x.sheet===tabs[0]&&x.cell==='E'+row.r))
   problem(row,0,'total',context,'合同金额为空或不是有效数值','请按万元填写合同金额。','E2002')
 }
 // A contract-only snapshot never links invoice rows, even if an old invoice sheet exists.
 if(o.contractOnly){
  for(const {d:j} of applications){
   const head=heads.get(j.ht)!,h=head.d
   const files=attachments(head,{ht:h.ht,yj:j.yj,name:h.name||'未填写合同名称'},[0])
   batch.push({h,j,files,tag:new Map(),invoices:[]})
  }
  return {issues,batch}
 }
 const byContract=group(invoices,'ht'),byInvoice=group(details,'fp'),byJob=group(links,'yj')
 for(const row of details){
  const rate=row.d.rate||''
  if(/^\d/.test(rate)&&!rate.endsWith('%')&&!finiteDecimal(rate))
   problem(row,2,'rate',{number:row.d.invoiceNumber,mx:row.d.mx},'税率无法转换为录入值','请填写数值或百分比，例如 0.13 或 13%。','E2002')
  if(row.d.fp)continue
  problem(row,2,'invoiceNumber',{number:row.d.invoiceNumber,mx:row.d.mx},
   row.d.invoiceNumber?'明细票号未唯一匹配发票信息':'明细未填写发票号码',
   '核对发票物资明细 A 列和发票信息 C 列，保留前导零，每个号码只对应一张发票。')
 }
 const invoiceFiles=new Map<Row,Files>()
 for(const row of invoices){
  const v=row.d,h=heads.get(v.ht)?.d
  const context:Data={number:v.number||'未填写',fp:v.fp}
  if(h)Object.assign(context,{ht:h.ht,name:h.name||'未填写合同名称',yj:'YJ'+h.ht.slice(2)})
  const source={...context,path:v.invoiceFile||'未填写'}
  if(!h)problem(row,1,'invoiceFile',source,'发票未能唯一关联合同',
    '核对合同和发票的项目路径、购买方与业主名称；旧版资料请核对 HT 目录。')
  if(!byInvoice.has(v.fp))problem(row,1,'number',source,
    v.number?'发票没有匹配的物资明细':'发票号码为空，无法关联明细',
    '核对发票信息 C 列与发票物资明细 A 列，保留前导零，确保至少有一条对应明细。')
  invoiceFiles.set(row,attachments(row,context,v.proofFile?.trim()?[1,2,3]:[1,2]))
 }
 const groups=o.platform?platformGroups(contracts,o.attachments,row=>match(0,row.d).files,
  (row,path,why,fix)=>problem(row,0,'contractFile',{ht:row.d.ht,name:row.d.name,yj:'YJ'+row.d.ht.slice(2),path},why,fix,'E5001')):undefined
 let sequence=0
 for(const {d:j} of applications){
  const head=heads.get(j.ht)!
  const h=head.d,context={ht:h.ht,yj:j.yj,name:h.name||'未填写合同名称'}
  const files=attachments(head,context,[0])
  const tag=new Map((byJob.get(j.yj)||[]).map(t=>[t.d.mx,t.d]))
  const linked:LinkedInvoice[]=[],rows=byContract.get(h.ht)||[]
  if(o.platform){
   for(const group of groups?.get(head)||[]){
    const invoiceType=o.platform.typesByPath?.[group.invoice[0]]||o.platform.invoiceType
    const v={fp:'FP'+String(++sequence).padStart(6,'0'),invoiceType}
    linked.push({platform:true,v,related:[],files:{'发票附件':group.invoice,'查验结果截图':group.screen,...(group.proof.length?{'销售方名称不一致证明材料':group.proof}:{})}})
   }
   batch.push({h,j,files,tag,invoices:linked})
   continue
  }
  for(const row of rows){
   const v=row.d,info={...context,fp:v.fp,number:v.number||'未填写'}
   const detail=byInvoice.get(v.fp)||[],related=detail.filter(m=>tag.has(m.d.mx)).map(m=>m.d)
   if(!related.length)continue
   if(detail.length!==related.length)problem(row,1,'number',info,'发票含多个品类明细','请核实平台的票面与明细分配规则。')
   linked.push({v,files:invoiceFiles.get(row)!,related})
  }
  if(!rows.length||(!linked.length&&rows.some(r=>byInvoice.has(r.d.fp)))){
   problem(head,0,'name',{...context,path:h.contractFile||'未填写'},'合同没有关联到可录入的发票',
    '核对发票信息、项目目录和合同归属，并确认该合同的发票已关联物资明细。')
  }
  batch.push({h,j,files,tag,invoices:linked})
 }
 return {issues,batch}
}
