import {describe,it,expect} from 'vitest'
import {draftEntryStatus,type DraftEntryInput} from '../src/draft-entry'
const ready=():DraftEntryInput=>({browserReady:true,root:true,passed:true,ready:true,connected:true,jobs:[{yj:'YJ001'}],mode:'录入选中的合同',selected:'YJ001',busy:'',running:false})
describe('草稿录入条件与阻断说明',()=>{
 it('本地预检通过但专用浏览器未连接时说明浏览器与连接步骤',()=>{
  const s=draftEntryStatus({...ready(),browserReady:false,connected:false,jobs:[],selected:''})
  expect(s.allowed).toBe(false)
  expect(s.reasons).toEqual([expect.stringContaining('南网专用浏览器'),expect.stringContaining('连接申报页')])
 })
 it('侧栏预检通过且未连接时只提示连接',()=>{
  expect(draftEntryStatus({...ready(),connected:false,jobs:[],selected:''})).toEqual({allowed:false,reasons:[expect.stringContaining('连接申报页')]})
 })
 it('空待录入队列提示检查预检合同与发票关联',()=>{
  const s=draftEntryStatus({...ready(),jobs:[],selected:''})
  expect(s.allowed).toBe(false);expect(s.reasons).toEqual([expect.stringContaining('本批次没有可录入合同')])
 })
 it('缺少资料库或预检时给出对应步骤',()=>{
  expect(draftEntryStatus({...ready(),root:false,passed:false}).reasons).toContain('在当前窗口打开本次录入使用的资料库。')
  expect(draftEntryStatus({...ready(),passed:false}).reasons).toContain('在当前窗口完成数据预检，并处理全部拦截项。')
 })
 it('全部条件满足时启用试录',()=>expect(draftEntryStatus(ready())).toEqual({allowed:true,reasons:[]}))
 it('空选择与失效选择仍被拦截，批量和核对不依赖单份选择',()=>{
  for(const selected of ['','OTHER'])expect(draftEntryStatus({...ready(),selected}).allowed).toBe(false)
  for(const mode of ['录入所有合同','仅核对'])expect(draftEntryStatus({...ready(),mode,selected:''}).allowed).toBe(true)
 })
 it('执行中、处理中、中断待重检时均有说明',()=>{
  expect(draftEntryStatus({...ready(),running:true,busy:'核对'}).reasons).toEqual([expect.stringContaining('当前任务正在执行')])
  expect(draftEntryStatus({...ready(),busy:'识别当前页面'}).reasons).toEqual([expect.stringContaining('正在识别当前页面')])
  expect(draftEntryStatus({...ready(),ready:false}).reasons).toEqual([expect.stringContaining('录入曾中断')])
 })
})
