import {recognitionTiming} from './recognition-timing'
import {explainFailure} from './error-guide'
import {prepareDraftJobs} from './jobs'
import type Excel from 'exceljs'
import {matchingFiles,fileKeys} from './relations'
import {sha256} from '@noble/hashes/sha2.js'
import {bytesToHex} from '@noble/hashes/utils.js'
import {PDFDocument} from 'pdf-lib'
import {dirs,guide,dict,now,ruleVersion,version,tabs,addError,blank,title,stamp,mask,idOK,demo,projectDataDir,normalizeConfig,fields,projectDirs,invoiceDirs,invoiceFolder,sampleAttachmentPath,type Row,type Result,type Config,type Attachment} from './model'
import {template,output,load,readRows,verifyHeader,report,log,annotated,updatePreflightAnnotations,type PreflightCellMark,migrated,grid} from './excel'
import {validate} from './check'
import {storageError} from './directories'
import {scanProjects} from './project'
import {refreshWorkbookProjectPaths} from './project-paths'
import {synchronizeWorkbookAttachments} from './attachment-sync'
export type Root=FileSystemDirectoryHandle
export const logs='03_运行日志',reports='02_录入结果',checkDir=logs+'/数据校验日志',reportDir=reports+'/数据预检',backupDir='04_备份'
export const digest=(s:string|Uint8Array)=>bytesToHex(sha256(typeof s==='string'?new TextEncoder().encode(s):s))
export async function hash(file:Blob){const h=sha256.create();for(let i=0;i<file.size;i+=4194304)h.update(new Uint8Array(await file.slice(i,i+4194304).arrayBuffer()));return bytesToHex(h.digest())}
export async function dir(root:Root,path:string,create=false){
 const base=root.name
 try{for(const name of path.split('/').filter(Boolean))root=await root.getDirectoryHandle(name,{create});return root}
 catch(e){if(!create)throw e;throw storageError(e,'创建子目录',base+'/'+path)}
}
function split(path:string){const a=path.split('/'),name=a.pop()!;return {path:a.join('/'),name}}
export async function file(root:Root,p:string){const a=split(p);return (await (await dir(root,a.path)).getFileHandle(a.name)).getFile()}
export async function write(root:Root,p:string,data:string|Uint8Array){try{const a=split(p),parent=await dir(root,a.path,true);try{await parent.getFileHandle(a.name);throw Error(p+' 已存在，为保护原件已停止，请使用新目录')}catch(e:any){if(e.name!=='NotFoundError')throw e}
 const h=await parent.getFileHandle(a.name,{create:true}),out=await h.createWritable();try{await out.write(data as FileSystemWriteChunkType);await out.close()}catch(e){await out.abort().catch(()=>{});throw e}
 }catch(e){throw storageError(e,'写入文件',root.name+'/'+p)}
}
export async function replace(root:Root,p:string,data:string|Uint8Array){try{const a=split(p),parent=await dir(root,a.path),h=await parent.getFileHandle(a.name),out=await h.createWritable();try{await out.write(data as FileSystemWriteChunkType);await out.close()}catch(e){await out.abort().catch(()=>{});throw e}}catch(e){throw storageError(e,'更新文件',root.name+'/'+p)}}
async function buildTemplate(c:Config,sample=false){
 try{return await output(await template(c,sample))}
 catch(e){throw storageError(e,sample?'生成填写样例':'生成正式总表')}
}
async function sampleStructure(root:Root,c:Config,first:boolean){
 for(const project of ['XXX项目1','XXX项目2']){
  const base=demo+'/'+project+'/'
  await dir(root,base+projectDirs[0],true)
  for(const n of project==='XXX项目1'?[1,2,3]:[1,2])for(const folder of invoiceDirs)await dir(root,base+projectDirs[1]+'/'+invoiceFolder(n)+'/'+folder,true)
 }
 if(first)await write(root,demo+'/业绩申报总表示例.xlsx',await buildTemplate(c,true))
 const rule=demo+'/附件命名规则.txt'
 try{await file(root,rule)}catch(e:any){if(e.name!=='NotFoundError')throw e;await write(root,rule,'\uFEFF项目附件整理规则（样例仅演示目录与命名，不含真实票据）\r\n\r\n一、“附件命名规则.txt”和“业绩申报总表示例.xlsx”与各项目文件夹并列。每个项目内建立 01_合同附件、02_发票附件。\r\n二、合同文件直接放在 01_合同附件 下，省去 HT0001、HT0002 子文件夹，多个合同保留各自文件名。\r\n三、每张发票在 02_发票附件 下分别建立 发票_01、发票_02 等目录。每个发票目录内包含 01_发票附件、02_发票查验截图、03_销售方名称变更证明，分别放入该票原件、查验截图及按需提供的证明。按样例票数预建分组，可复制增加。\r\n四、复制样例项目文件夹到资料库根目录的 01_项目数据 内并重命名后，再放入真实附件。所有实际项目放在 01_项目数据 内，样例目录与 01_项目数据 在根目录并列。根目录的南网业绩申报总表.xlsx 统一记录所有项目，业绩申报总表示例.xlsx 只供参考。\r\n五、总表填写相对于资料库根目录的完整附件路径，多个文件用分号隔开。扫描按项目区分附件，发票优先按同项目内的购买方与合同业主匹配。对应多份合同时提示核对。旧版 HT 子目录资料仍可读取。点击“同步总表附件路径”可一键写入合同、发票、查验截图和更名证明路径，写入前生成备份。\r\n六、AI 识别会按设定型号筛选。混合型号发票进入复核，识别后请核对原件。')}
 // Plain-text placeholders are ignored by scans. The second project remains empty for copying.
 const placeholders:[number,number,string][]=[[0,1,'合同样例'],[0,2,'合同样例'],[1,1,'发票样例'],[1,2,'发票样例'],[1,3,'发票样例'],[2,1,'查验截图样例'],[2,2,'查验截图样例'],[2,3,'查验截图样例'],[3,1,'更名证明样例']]
 for(const [category,n,label] of placeholders){
  const path=demo+'/'+sampleAttachmentPath(category,n).slice((projectDataDir+'/').length)+'.txt'
  try{await file(root,path)}catch(e:any){if(e.name!=='NotFoundError')throw e;await write(root,path,'\uFEFF'+label+'。正式使用时请将真实文件放入此处，保留原始文件名。\r\n所属项目为 XXX项目1。说明文本不会作为票据读取。')}
 }
}
export async function init(root:Root,c:Config){
 await write(root,title,await buildTemplate(c))
 for(const p of [projectDataDir,reportDir,reports+'/录入报告',reports+'/失败记录',checkDir,logs+'/平台录入日志',logs+'/系统异常日志',backupDir])await dir(root,p,true)
 await write(root,'资料填写说明.txt','\uFEFF南网业绩助手 V1.9\r\n新建或打开资料库后即可填写总表。请从“00_填写样例（仅供参考）”中复制 XXX项目1 文件夹，粘贴到资料库根目录的 01_项目数据 内并改为实际项目名称。每个实际项目内建立 01_合同附件、02_发票附件。合同文件直接放在 01_合同附件 下；每张发票在 02_发票附件 下建立 发票_01、发票_02 等目录，各自包含 01_发票附件、02_发票查验截图、03_销售方名称变更证明。正式资料放在实际项目内，样例目录会被扫描跳过。新资料库根目录只保留总表、说明、样例、01_项目数据 和 02—04 输出目录。点击“同步总表附件路径”可一键写入全部项目的合同、发票、查验截图和更名证明路径，无需勾选，写入前自动备份。勾选仅用于 AI 识别，识别导入前请复核。合同金额用万元，发票金额用元。物资明细每行填写对应发票号码，程序按发票号码关联，明细可以不按发票顺序填写，可按申报范围只录入部分物资。\r\n每次修改后保存并关闭工作簿，再执行整表预检。整表预检检查单元格数据类型、重复记录、字典选项值、合同与发票明细关联及附件路径，下拉规则本身不参与预检。样例不可上传。\r\n所有合同与发票仅保存草稿，请人工审核后自行盖章和提交。')
 await sampleStructure(root,c,true)
}
// Remove only empty legacy category directories at the library root. A non-recursive
// removeEntry also protects a file added between the emptiness check and deletion.
export async function cleanupLegacyDirectories(root:Root){
 const result={removed:[] as string[],retained:[] as string[],errors:[] as string[]}
 for(const name of dirs){
  try{
   const folder=await root.getDirectoryHandle(name)
   let empty=true;for await(const _entry of folder.entries()){empty=false;break}
   if(!empty){result.retained.push(name);continue}
   await root.removeEntry(name)
   result.removed.push(name)
  }catch(e:any){if(e.name!=='NotFoundError')result.errors.push(name+'（'+(e.message||String(e))+'）')}
 }
 return result
}
export async function example(root:Root,c:Config,first=false){await sampleStructure(root,c,first);if(first)return demo+'/业绩申报总表示例.xlsx';const name='业绩申报总表示例_'+stamp()+'.xlsx',book=await template(c,true);await write(root,demo+'/'+name,await output(book));return demo+'/'+name}export async function bookBytes(root:Root){return new Uint8Array(await (await file(root,title)).arrayBuffer())}
export async function prepare(root:Root,c:Config,kind:string){const w=await load(await bookBytes(root));let name=''; if(kind==='upgrade'){name=`迁移副本_${stamp()}.xlsx`;await write(root,name,await output(await migrated(w,c)));return name}
 const o=blank();readRows(w,c,o);if(o.issues.length)throw Error(o.issues[0].why);const hs=o.rows[0].map(r=>r.d.ht);if(!hs.length||hs.some(h=>!idOK(h,0))||new Set(hs).size!==hs.length)throw Error('请先填写合同，并核对附件路径是否重复')
 const paths=hs.flatMap(h=>dirs.slice(0,3).map(p=>p+'/'+h));for(const {d} of o.rows[2])if(d.proofFile&&hs.includes(d.ht)&&idOK(d.fp,2))paths.push(`${dirs[3]}/${d.ht}/${d.fp}`)
 let created=0;for(const p of paths){try{await dir(root,p)}catch(e:any){if(e.name!=='NotFoundError')throw e;await dir(root,p,true);created++}}return `共 ${paths.length} 个目录，新建 ${created} 个，其余已保留`
}
export async function index(root:Root,contractOnly=false){const files=new Map<string,File>()
 async function walk(h:Root,p:string,depth:number){for await(const [n,item] of h.entries()){
 if(/^(\.|~\$|desktop\.ini$|thumbs\.db$)/i.test(n)||/\.txt$/i.test(n))continue
 if(item.kind==='directory'){if(depth>3)throw Error('附件目录过深：'+p);await walk(item,p+n+'/',depth+1)}else files.set(p+n,await item.getFile())}}
 for(const p of contractOnly?[dirs[0]]:dirs){try{await walk(await dir(root,p),p+'/',0)}catch(e:any){if(e.name!=='NotFoundError')throw e}}
 const projects=await scanProjects(root,{contractOnly});for(const item of projects.files)files.set(item.path,item.file)
 return files}
function canonicalPath(path:string){let value=path.trim().replaceAll('\\','/');while(value.startsWith('./'))value=value.slice(2);return value.split('/').filter(Boolean).join('/').toLocaleLowerCase('en-US')}
export async function ensureOfficialWorkbook(root:Root,c:Config){
 const bytes=await bookBytes(root),w=await load(bytes),marker=w.getWorksheet(guide)?.getCell('B2').text
 if(marker!=='NW:'+version+':DATA')throw Error('所选资料库中的总表不是正式申报表，样例文件不会被扫描写入')
 const probe=blank();verifyHeader(w,c,probe);if(probe.issues.length)throw Error('正式总表表头或工作表结构不符合当前模板：'+probe.issues[0].why+' '+probe.issues[0].cell)
 return {bytes,w}
}
const activeWorkbookWrites=new WeakSet<object>()
export async function commitWorkbook(root:Root,original:Uint8Array,w:Excel.Workbook,label:string){
 if(activeWorkbookWrites.has(root as object))throw Error('正式总表已有另一项写入任务正在执行，请稍后重试')
 activeWorkbookWrites.add(root as object)
 try{
 const before=digest(original),bytes=await output(w)
 if(digest(await bookBytes(root))!==before)throw Error('正式总表在编辑期间发生变化，请关闭工作簿并重新执行')
 const backup=backupDir+'/'+label+'_'+stamp()+'.xlsx';await write(root,backup,original)
 if(digest(await bookBytes(root))!==before)throw Error('备份完成前后发现总表变化，已停止写入，原文件保留')
 try{await replace(root,title,bytes);const check=await bookBytes(root);if(digest(check)!==digest(bytes))throw Error('写入后复读校验不一致')}
 catch(e){try{const live=digest(await bookBytes(root));if(live!==digest(bytes)&&live!==before)throw Error('发现工作簿已有第三方修改，为保护新内容已停止自动回滚');if(live===digest(bytes)){await replace(root,title,original);if(digest(await bookBytes(root))!==before)throw Error('回滚复读校验不一致')}}catch(restore){throw Error('写入未通过验证，且自动恢复总表时出现问题。备份：'+backup+'。错误：'+String(restore),{cause:e})}throw e}
 return backup
 }finally{activeWorkbookWrites.delete(root as object)}
}
export async function syncProjectPaths(root:Root,c:Config){
 const {bytes,w}=await ensureOfficialWorkbook(root,c),result=await synchronizeWorkbookAttachments(root,c,w,await scanProjects(root))
 const backup=result.updated?await commitWorkbook(root,bytes,w,'附件路径同步前'):''
 return {...result,backup}
}
export async function applyInvoicePaths(root:Root,c:Config,invoices:import('./project').ProjectDocument[]){
 const unique=[...new Map(invoices.map(x=>[canonicalPath(x.path),x])).values()]
 if(!unique.length)throw Error('所选项目中没有可扫描的 PDF、JPG 或 PNG 发票文件')
 const {bytes:original,w}=await ensureOfficialWorkbook(root,c),sheet=w.getWorksheet(tabs[1])!,defs=fields(c)[1],pathIndex=defs.findIndex(f=>f.k==='invoiceFile'),numberIndex=defs.findIndex(f=>f.k==='number')
 if(pathIndex<0||numberIndex<0)throw Error('当前总表缺少发票路径或发票号码字段')
 const live:typeof unique=[]
 for(const candidate of unique){const path=candidate.path.replaceAll('\\','/');if(path.startsWith('/')||path.split('/').some(part=>part==='..')||path.includes(':'))throw Error('扫描结果中含有无效相对路径：'+candidate.path);const current=await file(root,path);if(current.size!==candidate.size)throw Error('扫描后文件已变化，请重新扫描：'+path);live.push(candidate)}
 const refreshed=await refreshWorkbookProjectPaths(root,c,w,await scanProjects(root))
 const known=new Set<string>();sheet.eachRow((row,n)=>{if(n>1)for(const value of row.getCell(pathIndex+1).text.split(/[;；]/))if(value.trim())known.add(canonicalPath(value))})
 const fresh=live.filter(x=>!known.has(canonicalPath(x.path)));if(!fresh.length){const backup=refreshed.updated?await commitWorkbook(root,original,w,'扫描路径更新前'):'';return {added:0,linked:0,existing:live.length,...refreshed,backup}}
 const byInvoiceNumber=new Map<string,number[]>(),rowsWithData:number[]=[]
 sheet.eachRow((row,n)=>{if(n<2)return;const invoiceNo=row.getCell(numberIndex+1).text.trim(),path=row.getCell(pathIndex+1).text.trim();if(path||!invoiceNo)return;rowsWithData.push(n);const key=invoiceNo.toLocaleUpperCase('en-US');byInvoiceNumber.set(key,[...(byInvoiceNumber.get(key)||[]),n])})
 const linked=new Set<number>(),remaining:typeof fresh=[]
 for(const candidate of fresh){const filename=candidate.name.includes('.')?candidate.name.slice(0,candidate.name.lastIndexOf('.')):candidate.name,keys=[filename.toLocaleUpperCase('en-US'),filename.replace(/^FP/i,'').toLocaleUpperCase('en-US')],matches=[...new Set(keys.flatMap(k=>byInvoiceNumber.get(k)||[]))].filter(n=>!linked.has(n));if(matches.length===1){sheet.getCell(matches[0],pathIndex+1).value=candidate.path;linked.add(matches[0])}else remaining.push(candidate)}
 const empty=(row:number)=>defs.every((f,index)=>f.t==='自动'||!String(sheet.getCell(row,index+1).text||'').trim())
 let next=2,added=0
 for(const candidate of remaining){while(next<=5001&&!empty(next))next++;if(next>5001)throw Error('发票信息已超过 5000 行模板范围，请先整理现有数据');sheet.getCell(next,pathIndex+1).value=candidate.path;const yearIndex=defs.findIndex(f=>f.k==='year');if(yearIndex>=0&&!sheet.getCell(next,yearIndex+1).value)sheet.getCell(next,yearIndex+1).value={formula:`IF(D${next}="","",IF(ISNUMBER(D${next}),YEAR(D${next}),LEFT(D${next},4)))`};next++;added++}
 const backup=await commitWorkbook(root,original,w,'扫描写入前')
 return {added,linked:linked.size,existing:live.length-fresh.length,...refreshed,backup}
}export async function checkFile(f:File){const ext=f.name.split('.').pop()!.toLowerCase(),sig=new Uint8Array(await f.slice(0,10).arrayBuffer()),s=String.fromCharCode(...sig)
 if(ext==='pdf'&&s.startsWith('%PDF-')){const pdf=await PDFDocument.load(await f.arrayBuffer(),{throwOnInvalidObject:true,updateMetadata:false});if(pdf.getPageCount()>0)return}
 if((ext==='png'&&s.startsWith('\x89PNG\r\n\x1a\n'))||(['jpeg','jpg'].includes(ext)&&s.startsWith('\xff\xd8\xff'))){const im=await createImageBitmap(f);im.close();return}throw Error('格式、文件内容或扩展名不匹配')}
export async function inspect(o:Result,files:Map<string,File>,onProgress=(s:string)=>{},validateFiles=true,c?:Config){
 if(!validateFiles){
  for(const [path,f] of files){o.attachments.push({path,size:f.size,hash:await hash(f)});if(o.attachments.length%20===0)onProgress(`记录附件 ${o.attachments.length} / ${files.size}`)}
  o.attachments.sort((a,b)=>a.path.localeCompare(b.path));return
 }
 const used=new Set<string>(),seen=new Map<string,string>(),paths=[...files.keys()]
 async function group(row:Row,i:number){const {d}=row,pattern=dirs[i]+'/'+(d[fileKeys[i]]||'请填写文件名'),col=c?fields(c)[row.s===0?0:1].findIndex(f=>f.k===fileKeys[i])+1:[11,10,11,12][i]
 if(!d[fileKeys[i]]&&o.issues.some(issue=>issue.sheet===tabs[row.s===0?0:1]&&issue.cell===String.fromCharCode(64+col)+row.r&&issue.code==='E3010'))return
 const {files:ls,missing}=matchingFiles(paths,i,d)
 const problem=(why:string,detail:string,code='E5001',review=false)=>{addError(o,why,detail,code,tabs[row.s===0?0:1],String.fromCharCode(64+col)+row.r,review?'REVIEW':'ERROR');Object.assign(o.issues.at(-1)!,{field:dirs[i].slice(3),r:row.r,col,expected:pattern,actual:`${ls.length} 个文件`,context:{ht:d.ht,fp:d.fp||'',name:mask('name',d.name||'')}})}
 if(missing.length||ls.length===0||ls.length>[10,10,1,10][i])problem('附件数量不符：'+pattern,`需要 1${i!==2?' 至 10':''} 个文件，检查目录及命名`)
 for(const path of ls){if(used.has(path)){if(i!==3)problem('附件已被其他记录使用',path,'E5004');continue;}used.add(path);const f=files.get(path)!,mb=[30,5,10,100][i];if(!f.size||f.size>mb*1048576){problem('附件为空或超过 '+mb+' MB',path,'E5002');continue}
 try{await checkFile(f)}catch{problem('文件损坏、加密或不是支持的 PDF / JPG / PNG',path,'E5003');continue}
 const sum=await hash(f);if(i!==3){const prev=seen.get(sum);if(prev)problem('与其他附件内容完全相同：'+prev,path,'E5004');else seen.set(sum,path)}o.attachments.push({path,size:f.size,hash:sum});if(used.size%20===0)onProgress(`核验附件 ${used.size} / ${files.size}`)
 }}
 for(const r of o.rows[0])if(idOK(r.d.ht,0))await group(r,0)
 for(const r of o.rows[2])if(idOK(r.d.ht,0)&&idOK(r.d.fp,2)){await group(r,1);await group(r,2);if(r.d.proofFile?.trim())await group(r,3)}
 for(const p of files.keys())if(!used.has(p))addError(o,'附件已存在但尚未关联总表：'+p,'在资料工作台点击“同步总表附件路径”，再核对项目和发票归属；无关文件移出正式目录','E5005','附件目录')
 o.attachments.sort((a,b)=>a.path.localeCompare(b.path))}
export const configKey=(c:Config)=>digest(ruleVersion+JSON.stringify(normalizeConfig(c)))
const preflightMarkState=checkDir+'/.preflight-cell-marks.json'
async function readPreflightMarks(root:Root):Promise<PreflightCellMark[]>{
 try{const text=await (await file(root,preflightMarkState)).text(),value=JSON.parse(text);if(!Array.isArray(value))throw Error('预检标注状态文件格式无效');return value}
 catch(e:any){if(e.name==='NotFoundError')return [];throw e}
}
async function savePreflightMarks(root:Root,marks:PreflightCellMark[]){
 const data=JSON.stringify(marks)
 try{await file(root,preflightMarkState);await replace(root,preflightMarkState,data)}
 catch(e:any){if(e.name!=='NotFoundError')throw e;await write(root,preflightMarkState,data)}
}
export async function audit(root:Root,c:Config,onProgress=(s:string)=>{},selection?:Result['platform']|'contract-only'){
 const o=blank()
 const contractOnly=selection==='contract-only',platform=contractOnly?undefined:selection
 if(contractOnly)o.contractOnly=true
 try{
  if(platform)o.platform={...platform,timing:recognitionTiming(platform.timing)}
  c=normalizeConfig(c);o.config=configKey(c);onProgress('读取总表并检查数据类型、重复记录和字典选项值')
  const original=await bookBytes(root),previous=await readPreflightMarks(root)
  if(platform&&[platform.invoiceType,...Object.values(platform.typesByPath||{})].some(type=>!c.dictionaries.invoiceTypes.includes(type)))throw Error('请在资料工作台选择当前资料库支持的发票类型，再重新预检。')
  validate(await load(original),c,o)
  onProgress(contractOnly?'记录合同附件指纹':'记录附件指纹');await inspect(o,await index(root,contractOnly),onProgress,false)
  onProgress(contractOnly?'核对合同信息和合同附件，生成仅合同录入清单':platform?'核对合同和每张发票的附件、查验结果截图':'核对合同、发票、物资明细及附件路径，生成录入清单')
  prepareDraftJobs(o)
  const marked=await updatePreflightAnnotations(original,o.issues,previous,contractOnly||!!platform)
  if(marked.changed){
   const markedBook=await load(marked.bytes)
   await commitWorkbook(root,original,markedBook,'整表预检标注前')
   try{await savePreflightMarks(root,marked.marks)}
   catch(e){
    try{if(digest(await bookBytes(root))===digest(marked.bytes))await replace(root,title,original)}catch{}
    throw e
   }
   o.hash=digest(await bookBytes(root))
  }else o.hash=digest(original)
 }catch(e){const {reason,action}=explainFailure(e,'preflight');addError(o,reason,action,'E9001')}
 o.pass=!o.issues.some(x=>x.level!=='WARNING');return o
}
export async function recheck(root:Root,c:Config,o:Result){if(!o.pass||o.config!==configKey(c)||digest(await bookBytes(root))!==o.hash)throw Error('总表或规则已变化，请重新执行整表检查');const files=await index(root,o.contractOnly);for(const a of o.attachments){const f=files.get(a.path);if(!f||f.size!==a.size||await hash(f)!==a.hash)throw Error('附件已改变或找不到：'+a.path)}}
export async function saveAudit(root:Root,o:Result){try{await write(root,reportDir+'/'+o.id+'.xlsx',await report(o));await write(root,checkDir+'/'+o.id+'.log',log(o))}catch(e:any){o.pass=false;const {reason,action}=explainFailure(e,'preflight');addError(o,'检查报告或日志未能保存：'+reason,action+' 请检查 02_录入结果 和 03_运行日志 的写入权限。','E9002');try{await write(root,logs+'/系统异常日志/'+o.id+'.log',log(o))}catch{/** UI keeps local fallback */}}}
export async function mark(root:Root,o:Result){const b=await bookBytes(root);if(digest(b)!==o.hash)throw Error('工作簿已变化，请先重新检查');await write(root,reportDir+'/标注副本_'+stamp()+'.xlsx',await annotated(b,o.issues,!!o.platform||!!o.contractOnly))}



