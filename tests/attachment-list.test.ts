import {describe,it,expect} from 'vitest'
import {filterAttachmentDocuments,selectAttachmentDocument,selectAttachmentPage} from '../src/attachment-list'
import type {ProjectDocument} from '../src/project'
function doc(name:string,directory:0|1|2|3=1,project='项目甲'):ProjectDocument{return {project,projectPath:'01_项目数据/'+project,contractFolder:'',directory,path:`01_项目数据/${project}/附件/${name}`,name,size:1024,file:{} as File}}
const data=[doc('发票10.pdf'),doc('截图.png',2),doc('合同.pdf',0),doc('发票2.pdf'),doc('证明.pdf',3),doc('发票2.pdf',1,'项目乙')]
describe('附件列表',()=>{
 it('展示四类附件且同项目按类型和文件名自然排序',()=>{const r=filterAttachmentDocuments(data,'').filter(x=>x.project==='项目甲');expect(r.map(x=>x.name)).toEqual(['合同.pdf','发票2.pdf','发票10.pdf','截图.png','证明.pdf'])})
 it('筛选不修改扫描原数组',()=>{const copy=[...data];filterAttachmentDocuments(data,'');expect(data).toEqual(copy)})
 it('按项目区分同名文件',()=>{const r=filterAttachmentDocuments(data,'','01_项目数据/项目乙');expect(r).toHaveLength(1);expect(r[0].project).toBe('项目乙')})
 it('按类别筛选',()=>{expect(filterAttachmentDocuments(data,'','*',2).map(x=>x.name)).toEqual(['截图.png'])})
 it('支持大小写无关搜索',()=>{expect(filterAttachmentDocuments([doc('Invoice.PDF')],'invoice pdf')).toHaveLength(1)})
 it('支持多个中文关键词且同时匹配',()=>{expect(filterAttachmentDocuments(data,'项目甲 发票2').map(x=>x.project)).toEqual(['项目甲'])})
 it('支持完整相对路径搜索',()=>{expect(filterAttachmentDocuments(data,'01_项目数据/项目乙/附件')).toHaveLength(1)})
 it('支持类型名称搜索',()=>{expect(filterAttachmentDocuments(data,'更名证明').map(x=>x.directory)).toEqual([3])})
 it('空格搜索等于全部文件',()=>{expect(filterAttachmentDocuments(data,'  \t ')).toHaveLength(data.length)})
 it('无匹配返回空列表',()=>{expect(filterAttachmentDocuments(data,'不存在')).toEqual([])})
 it('同时应用搜索项目和类型筛选',()=>{expect(filterAttachmentDocuments(data,'pdf','01_项目数据/项目甲',1)).toHaveLength(2)})
 it('同一项目的合同可以批量多选',()=>{const contracts=[doc('合同A.pdf',0),doc('合同B.pdf',0)];expect(selectAttachmentPage([],contracts,true,contracts)).toEqual(contracts.map(x=>x.path));expect(selectAttachmentDocument([contracts[0].path],contracts[1],true,contracts)).toEqual(contracts.map(x=>x.path))})
 it('批量选择仅处理合同与发票',()=>{expect(selectAttachmentPage([],data,true)).toEqual(data.filter(x=>x.directory<2).map(x=>x.path))})
 it('跨页选择保留且不混淆同名文件',()=>{const prior=[data[5].path];expect(selectAttachmentPage(prior,[data[3]],true)).toEqual([data[5].path,data[3].path]);expect(prior).toEqual([data[5].path])})
 it('取消本页保留其他页勾选',()=>{expect(selectAttachmentPage([data[3].path,data[5].path],[data[3]],false)).toEqual([data[5].path])})
 it('重复批量勾选不会增加重复路径',()=>{const first=selectAttachmentPage([],data,true);expect(selectAttachmentPage(first,data,true)).toEqual(first)})
})
