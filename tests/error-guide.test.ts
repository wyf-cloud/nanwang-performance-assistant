import {describe,expect,it} from 'vitest'
import {guidedMessage,explainFailure,type Area} from '../src/error-guide'
import {StorageError} from '../src/directories'
import {draftFailure,DraftPauseError} from '../src/draft-progress'
import {execute,type Job,type Port} from '../src/jobs'

describe('面向用户的错误指引',()=>{
 const cases:[Area,string,string,string][]=[
  ['account','Invalid login credentials','邮箱或密码','重置'],
  ['admin','permission denied','管理员权限','重新登录'],
  ['account','设备绑定校验失败','设备绑定','已绑定的电脑'],
  ['preflight',"Can't find end of central directory",'工作簿','04_备份'],
  ['library','showDirectoryPicker is not a function','浏览器','Chrome'],
  ['scan','附件目录过深：项目甲/附件/','项目甲','多余层级'],
  ['migration','旧表存在未匹配发票的明细','旧表','发票号码'],
  ['sync','正式总表在编辑期间发生变化','正式总表','保存并关闭'],
  ['import','发票路径在总表中重复：项目甲/票.pdf','票.pdf','J 列'],
  ['model','读取模型列表失败（HTTP 401）：invalid key','密钥','测试连接'],
  ['ai','OCR 识别失败（HTTP 402）','余额不足','额度'],
  ['ai','字段提取失败（HTTP 429）','频繁','减少每批'],
  ['ai','Unexpected JSON response','内容不完整','手工填写'],
  ['connection','当前合同业绩汇总列表未处于可编辑状态','可编辑','新增'],
  ['draft','开票日期 匹配到 0 项，需核对页面','开票日期','手工编辑'],
  ['draft','发票附件上传失败','发票附件','不要重复上传'],
  ['draft','合同金额 回读不一致，已暂停','合同金额','仅核对'],
  ['report','Failed to write report','报告','任务记录']
 ]
 it.each(cases)('%s：%s',(area,message,reason,next)=>{
  const tip=guidedMessage(Error(message),area)
  expect(tip).toContain(reason)
  expect(tip.split('下一步：')).toHaveLength(2)
  expect(tip.split('下一步：')[1]).toContain(next)
 })
 it('保留目录位置和后台日志编号，不展示密钥或原始异常',()=>{
  const file='项目甲/销售合同.pdf'
  const storage=new StorageError(new DOMException('Permission denied','NotAllowedError'),'读取附件',file)
  expect(explainFailure(storage,'library')).toMatchObject({reason:expect.stringContaining(file),action:expect.stringContaining('读写')})
  const tip=guidedMessage('单元格未进入编辑状态 [日志 D-123] Bearer private-value sk-test-key password=secret','draft')
  expect(tip).toContain('[日志 D-123]')
  expect(tip).not.toMatch(/private-value|test-key|secret/)
  expect(guidedMessage('opaque internal SDK exception','account')).not.toContain('SDK')
  expect(guidedMessage('OCR 识别失败（HTTP 500）：<html>服务器错误</html>','ai')).not.toContain('html')
 })
 it('用户暂停和保存失败分别指引，不鼓励重复写入',()=>{
  expect(draftFailure(new DraftPauseError(),'save-contract')).toContain('已暂停')
  for(const phase of ['save-contract','save-invoice','save-draft','return-list'] as const){
   const detail=draftFailure(new Error('本机连接器响应超时，请检查运行状态后刷新页面列表。'),phase)
   expect(detail).toContain('是否已经保存')
   expect(detail).toContain('不要再次新增或保存')
  }
 })
 it('发票保存未确认：进度与流水提示一致，保留原始异常，不重试',async()=>{
  const job:Job={ht:'HT0001',yj:'YJ0001',category:'测试',name:'测试合同',fields:{},files:{},
   invoices:[{id:'FP000001',number:'12345678001234567890',code:'',fields:{},lines:[],files:{}}]}
  let progress='',record='',attempts=0
  const fault=Error('页面未回应，请先核对保存结果')
  const port:Port={
   guard(){},async navigate(){},async files(){return {}},
   async call(op){if(op==='confirmInvoice'){attempts++;throw fault}return op==='lookup'},
   progress(update){if(update.outcome==='attention')progress=update.detail||''},
   async record(_job,_item,state,detail){if(state==='暂停待核实')record=detail||''}
  }
  await expect(execute(port,[job])).rejects.toBe(fault)
  expect(attempts).toBe(1)
  expect(progress).toBe(record)
  expect(record).toMatch(/YJ0001.*测试合同.*FP000001.*尾号 7890.*页面未回应/)
  expect(record).toContain('不要再次新增或保存')
  expect(record).not.toContain(job.invoices[0].number)
 })
})
