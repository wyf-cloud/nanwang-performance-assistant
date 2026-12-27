import {it,expect} from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {init,dir,write,replace,bookBytes,file,syncProjectPaths} from '../src/library'
import {load,output} from '../src/excel'
import {defaults,fields,tabs,title,projectDataDir} from '../src/model'
import {local} from '../tools/local'

const c=defaults(),defs=fields(c),col=(kind:number,key:string)=>defs[kind].findIndex(f=>f.k===key)+1
const val=(w:Awaited<ReturnType<typeof load>>,kind:number,row:number,key:string)=>w.getWorksheet(tabs[kind])!.getCell(row,col(kind,key))
async function temp(run:(p:string,root:ReturnType<typeof local>)=>Promise<void>){const p=await fs.mkdtemp(path.join(os.tmpdir(),'nw-all-paths-'));try{const root=local(p);await init(root,c);await run(p,root)}finally{await fs.rm(p,{recursive:true,force:true})}}
async function put(root:ReturnType<typeof local>,p:string){await dir(root,p.slice(0,p.lastIndexOf('/')),true);await write(root,p,'%PDF-test-'+p);return p}
async function project(root:ReturnType<typeof local>,name='项目甲',invoice='01',options={contract:true,screen:true,proof:true}){
 const p=projectDataDir+'/'+name,b=p+'/02_发票附件/发票_'+invoice
 await dir(root,p+'/01_合同附件',true);await dir(root,p+'/02_发票附件',true)
 const contract=p+'/01_合同附件/采购合同.pdf',file=b+'/01_发票附件/人专_245320000000149106'+invoice+'_业主.pdf',screen=b+'/02_发票查验截图/微信截图.png',proof=b+'/03_销售方名称变更证明/名称证明.pdf'
 if(options.contract)await put(root,contract);await put(root,file);if(options.screen)await put(root,screen);if(options.proof)await put(root,proof)
 return {contract,invoice:file,screen,proof,b}
}

it('空白总表一键写入四类附件，生成合同和发票记录，备份原件且重复同步不写文件',async()=>temp(async(_p,root)=>{
 const paths=await project(root),before=await bookBytes(root),result=await syncProjectPaths(root,c)
 expect(result).toMatchObject({updated:4,updatedPaths:4,addedContracts:1,addedInvoices:1,counts:{contractFile:1,invoiceFile:1,screenFile:1,proofFile:1},warnings:[]})
 expect(Buffer.from(await (await file(root,result.backup)).arrayBuffer())).toEqual(Buffer.from(before))
 const w=await load(await bookBytes(root));for(const [kind,key,p] of [[0,'contractFile',paths.contract],[1,'invoiceFile',paths.invoice],[1,'screenFile',paths.screen],[1,'proofFile',paths.proof]] as const)expect(val(w,kind,2,key).text).toBe(p)
 const first=await bookBytes(root);expect(await syncProjectPaths(root,c)).toMatchObject({updated:0,updatedPaths:0,addedContracts:0,addedInvoices:0,backup:'',warnings:[]});expect(await bookBytes(root)).toEqual(first)
}))

it('同一项目的多份合同附件合并写入合同信息同一单元格',async()=>temp(async(_p,root)=>{
 const paths=await project(root),extra=await put(root,paths.contract.replace('采购合同','补充合同'))
 const result=await syncProjectPaths(root,c)
 expect(result.addedContracts).toBe(1)
 const w=await load(await bookBytes(root)),value=val(w,0,2,'contractFile').text
  expect(value.split(';').sort()).toEqual([paths.contract,extra].sort())
  expect(val(w,0,3,'contractFile').text).toBe('')
}))

it('复现已有发票路径且合同和截图为空的情况，只补缺失路径，忽略说明占位文件',async()=>temp(async(_p,root)=>{
 const paths=await project(root,'项目甲','01',{contract:true,screen:true,proof:false});await put(root,paths.b+'/03_销售方名称变更证明/名称证明.pdf.txt')
 const w=await load(await bookBytes(root));val(w,1,2,'invoiceFile').value=paths.invoice;val(w,1,2,'seller').value='人工销售方';await replace(root,title,await output(w))
 expect(await syncProjectPaths(root,c)).toMatchObject({updated:2,addedContracts:1,addedInvoices:0,counts:{contractFile:1,invoiceFile:0,screenFile:1,proofFile:0},warnings:[]})
 const after=await load(await bookBytes(root));expect(val(after,1,2,'seller').text).toBe('人工销售方');expect(val(after,1,3,'invoiceFile').text).toBe('');expect(val(after,1,2,'proofFile').text).toBe('')
}))

it('发票号码嵌在原始长文件名时关联已有业务行，合同按唯一名称补写，保留所有业务单元格',async()=>temp(async(_p,root)=>{
 const paths=await project(root);const w=await load(await bookBytes(root))
 val(w,0,7,'name').value='采购合同';val(w,0,7,'total').value=128.19;val(w,0,7,'phone').value='010-12345678'
 val(w,1,9,'number').value='24532000000014910601';val(w,1,9,'gross').value=110.37;w.getWorksheet(tabs[2])!.getCell('A2').value='保留物资明细'
 await replace(root,title,await output(w))
 expect(await syncProjectPaths(root,c)).toMatchObject({addedContracts:0,addedInvoices:0,linkedContracts:1,linkedInvoices:1})
 const after=await load(await bookBytes(root));expect(val(after,0,7,'contractFile').text).toBe(paths.contract);expect(val(after,1,9,'invoiceFile').text).toBe(paths.invoice)
 expect(val(after,0,7,'total').value).toBe(128.19);expect(val(after,1,9,'gross').value).toBe(110.37);expect(after.getWorksheet(tabs[2])!.getCell('A2').text).toBe('保留物资明细')
}))

it('两张发票的随机截图名称按各自目录关联，两个项目的同名合同分开登记',async()=>temp(async(_p,root)=>{
 const a=await project(root),b=await project(root,'项目甲','02',{contract:false,screen:true,proof:true}),d=await project(root,'项目乙')
 expect(await syncProjectPaths(root,c)).toMatchObject({addedContracts:2,addedInvoices:3,updated:11,warnings:[]})
 const w=await load(await bookBytes(root));for(const p of [a,b,d]){const rows=[2,3,4].filter(r=>val(w,1,r,'invoiceFile').text===p.invoice);expect(rows).toHaveLength(1);expect(val(w,1,rows[0],'screenFile').text).toBe(p.screen);expect(val(w,1,rows[0],'proofFile').text).toBe(p.proof)}
}))

it('逐票目录内多页发票和多份证明用分号写到同一行，合同附件合并到同一行',async()=>temp(async(_p,root)=>{
 const paths=await project(root),page=await put(root,paths.b+'/01_发票附件/第二页.pdf'),proof=await put(root,paths.b+'/03_销售方名称变更证明/补充证明.pdf');await put(root,paths.contract.replace('采购合同','补充合同'))
 expect(await syncProjectPaths(root,c)).toMatchObject({addedContracts:1,addedInvoices:1,updated:4,updatedPaths:7,warnings:[]})
 const w=await load(await bookBytes(root));expect(val(w,1,2,'invoiceFile').text.split(';').sort()).toEqual([paths.invoice,page].sort());expect(val(w,1,2,'proofFile').text.split(';').sort()).toEqual([paths.proof,proof].sort())
 expect(await syncProjectPaths(root,c)).toMatchObject({updated:0,backup:''})
}))

it('同一项目的两条业务行发票号码相同则提示归属歧义，保持原行且不追加重复发票',async()=>temp(async(_p,root)=>{
 await project(root);const w=await load(await bookBytes(root));for(const r of [2,3])val(w,1,r,'number').value='24532000000014910601';await replace(root,title,await output(w))
 const result=await syncProjectPaths(root,c);expect(result.addedInvoices).toBe(0);expect(result.warnings.join(' ')).toContain('多条记录')
 const after=await load(await bookBytes(root));for(const r of [2,3,4])expect(val(after,1,r,'invoiceFile').text).toBe('')
}))

it('同名合同跨项目归属存在歧义时不按文件顺序猜测，明确列出文件',async()=>temp(async(_p,root)=>{
 await project(root);await project(root,'项目乙');const w=await load(await bookBytes(root));val(w,0,2,'name').value='采购合同';await replace(root,title,await output(w))
 const result=await syncProjectPaths(root,c);expect(result.addedContracts).toBe(0);expect(result.warnings.join(' ')).toContain('合同归属')
 const after=await load(await bookBytes(root));expect(val(after,0,2,'contractFile').text).toBe('');expect(val(after,0,3,'contractFile').text).toBe('')
}))

it('保留人工指定的有效截图关联，在同一行附加逐票目录内其他截图',async()=>temp(async(_p,root)=>{
 const paths=await project(root);const manual=await put(root,'人工资料/指定截图.png'),w=await load(await bookBytes(root));val(w,1,2,'invoiceFile').value=paths.invoice;val(w,1,2,'screenFile').value=manual;await replace(root,title,await output(w))
 await syncProjectPaths(root,c);const after=await load(await bookBytes(root));expect(val(after,1,2,'screenFile').text).toBe(manual+';'+paths.screen)
 expect(await syncProjectPaths(root,c)).toMatchObject({updated:0,backup:''})
}))

it('旧 HT 目录按发票文件名分别关联截图，合同附件多文件仍属于同一合同',async()=>temp(async(_p,root)=>{
 const base=projectDataDir+'/旧项目',contract=await put(root,base+'/01_合同附件/HT0001/首页.pdf');await put(root,base+'/01_合同附件/HT0001/末页.pdf')
 for(const n of ['000001','000002']){await put(root,base+'/02_发票附件/HT0001/FP'+n+'.pdf');await put(root,base+'/03_发票查验截图/HT0001/FP'+n+'.png')}
 await put(root,base+'/04_销售方名称变更证明/HT0001/未标注票号.pdf')
 const result=await syncProjectPaths(root,c);expect(result).toMatchObject({addedContracts:1,addedInvoices:2,counts:{contractFile:1,invoiceFile:2,screenFile:2,proofFile:0}});expect(result.warnings.join(' ')).toContain('未标注票号.pdf')
 const w=await load(await bookBytes(root));expect(val(w,0,2,'contractFile').text).toContain(contract);for(const r of [2,3])expect(val(w,1,r,'screenFile').text.replace('/03_发票查验截图/','/02_发票附件/').replace('.png','.pdf')).toBe(val(w,1,r,'invoiceFile').text)
}))

it('原样例和输出目录的附件均跳过，缺少截图提示，证明按需提供',async()=>temp(async(_p,root)=>{
 const paths=await project(root,'项目甲','01',{contract:true,screen:false,proof:false});await put(root,'04_备份/备份项目/01_合同附件/备份合同.pdf');await put(root,'04_备份/备份项目/02_发票附件/发票.pdf')
 const result=await syncProjectPaths(root,c);expect(result).toMatchObject({scanned:2,addedContracts:1,addedInvoices:1});expect(result.warnings).toEqual([paths.invoice+' 尚未找到对应的查验截图'])
}))

it('总表已填写截图路径时通过同组截图补写发票，避免新增重复行',async()=>temp(async(_p,root)=>{
 const paths=await project(root),w=await load(await bookBytes(root));val(w,1,5,'screenFile').value=paths.screen;val(w,1,5,'buyer').value='人工购买方';await replace(root,title,await output(w))
 expect(await syncProjectPaths(root,c)).toMatchObject({addedInvoices:0,linkedInvoices:1});const after=await load(await bookBytes(root));expect(val(after,1,5,'invoiceFile').text).toBe(paths.invoice);expect(val(after,1,5,'buyer').text).toBe('人工购买方')
}))

it('变更目录层级后根据唯一旧文件名修复附件路径，保留号码及业务信息',async()=>temp(async(_p,root)=>{
 const paths=await project(root),w=await load(await bookBytes(root));val(w,0,2,'contractFile').value=projectDataDir+'/项目甲/01_合同附件/HT0001/采购合同.pdf';val(w,1,2,'invoiceFile').value=projectDataDir+'/项目甲/02_发票附件/HT0001/'+paths.invoice.split('/').at(-1);val(w,1,2,'number').value='24532000000014910601';await replace(root,title,await output(w))
 expect(await syncProjectPaths(root,c)).toMatchObject({addedContracts:0,addedInvoices:0,linkedContracts:1,linkedInvoices:1,warnings:[]});const after=await load(await bookBytes(root));expect(val(after,0,2,'contractFile').text).toBe(paths.contract);expect(val(after,1,2,'invoiceFile').text).toBe(paths.invoice)
}))

it('空项目不创建空白记录也不写备份，总表字节保持一致',async()=>temp(async(_p,root)=>{
 const before=await bookBytes(root);expect(await syncProjectPaths(root,c)).toMatchObject({updated:0,scanned:0,addedContracts:0,addedInvoices:0,backup:'',warnings:[]});expect(await bookBytes(root)).toEqual(before)
}))

it('合同平铺目录内多份附件已明确写在同一行时保留原关联，保持重复同步幂等',async()=>temp(async(_p,root)=>{
 const paths=await project(root),extra=await put(root,paths.contract.replace('采购合同','补充附件')),w=await load(await bookBytes(root));val(w,0,2,'contractFile').value=paths.contract+'；'+extra;val(w,0,2,'name').value='人工合并合同';await replace(root,title,await output(w))
 const first=await syncProjectPaths(root,c);expect(first).toMatchObject({addedContracts:0,warnings:[]});const after=await load(await bookBytes(root));expect(val(after,0,2,'contractFile').text).toBe(paths.contract+'；'+extra);expect(val(after,0,3,'contractFile').text).toBe('')
 expect(await syncProjectPaths(root,c)).toMatchObject({updated:0,backup:'',warnings:[]})
}))


it('同组多张查验截图保留完整路径并提示整表预检数量要求，重复同步保持提示',async()=>temp(async(_p,root)=>{
 const paths=await project(root);await put(root,paths.screen.replace('微信截图','另一张截图'))
 const first=await syncProjectPaths(root,c);expect(first.warnings.join(' ')).toContain('每张发票对应 1 张截图')
 const again=await syncProjectPaths(root,c);expect(again).toMatchObject({updated:0,backup:''});expect(again.warnings.join(' ')).toContain('每张发票对应 1 张截图')
}))


it('existingOnly 仅给现有记录补关联截图，不为未导入资料追加行',async()=>temp(async(_p,root)=>{
 const a=await project(root,'项目甲','01',{contract:true,screen:true,proof:false});await project(root,'项目乙')
 const w=await load(await bookBytes(root));val(w,1,2,'invoiceFile').value=a.invoice
 const {synchronizeWorkbookAttachments}=await import('../src/attachment-sync'),{scanProjects}=await import('../src/project')
 const result=await synchronizeWorkbookAttachments(root,c,w,await scanProjects(root),{existingOnly:true})
 expect(result).toMatchObject({addedContracts:0,addedInvoices:0,counts:{contractFile:0,invoiceFile:0,screenFile:1,proofFile:0}})
 expect(val(w,1,2,'screenFile').text).toBe(a.screen);expect(val(w,1,3,'invoiceFile').text).toBe('');expect(val(w,0,2,'contractFile').text).toBe('')
}))
