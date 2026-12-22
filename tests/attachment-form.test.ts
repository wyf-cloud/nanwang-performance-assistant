import {afterAll,afterEach,beforeAll,beforeEach,describe,expect,it} from 'vitest'
import {chromium,type Browser,type BrowserContext,type Page} from 'playwright'
import {build} from 'esbuild'

const url='https://www.bidding.csg.cn:9090/gmp/ResourceSupportingMaterialsPrfEdit.html?reviewSupplierId=attachment-fixture'
const base=`<!doctype html><meta charset="utf-8"><h1>业绩库业绩统计表</h1><div class="field"><label>合同名称</label><input></div><main id="attachments"></main><button id="save">保存</button><button id="submit">提交</button>`
const file=(name='合同.pdf')=>({__nwFile:true,name,type:'application/pdf',base64:btoa('fixture attachment')})
const field=(label='销售合同附件',input='<input type="file" hidden multiple>')=>`<div class="fluid-row"><div><label><span>*</span>${label}：</label></div><div class="form-group"><div class="c5-upload"><span>附件上传</span><div class="picker">${input}</div><span class="files"></span></div></div></div>`
let browser:Browser,context:BrowserContext,page:Page,helper:string
beforeAll(async()=>{
 helper=(await build({entryPoints:['src/form.ts'],bundle:true,format:'iife',write:false,target:'chrome120'})).outputFiles[0]!.text
 browser=await chromium.launch({channel:'chrome',headless:true})
},30000)
afterAll(async()=>{await browser?.close()})
beforeEach(async()=>{
 context=await browser.newContext()
 await context.route('**/*',route=>route.fulfill({contentType:'text/html',body:base}))
 await context.addInitScript({content:helper});page=await context.newPage();await page.goto(url)
 await page.evaluate(()=>{
  (window as any).changeCount=0;(window as any).saveCount=0;(window as any).submitCount=0
  document.querySelector('#save')!.addEventListener('click',()=>{(window as any).saveCount++})
  document.querySelector('#submit')!.addEventListener('click',()=>{(window as any).submitCount++})
  document.addEventListener('change',event=>{
   const input=event.target as HTMLInputElement;if(input.type!=='file')return
   ;(window as any).changeCount++
   ;(window as any).received=Array.from(input.files||[],f=>({name:f.name,size:f.size,type:f.type}))
   const row=input.closest('.fluid-row,.field')!
   const names=Array.from(input.files||[],f=>f.name).join(' ')
   if((window as any).replaceAfterChange){const next=row.cloneNode(true) as HTMLElement;next.querySelector('.files')!.textContent=names;row.replaceWith(next)}
   else row.querySelector('.files')!.textContent=names
  })
 },15000)
})
afterEach(async()=>{
 expect(await page.evaluate(()=>[(window as any).saveCount,(window as any).submitCount])).toEqual([0,0])
 await context.close()
})
const render=(html:string)=>page.locator('#attachments').evaluate((e,html)=>{e.innerHTML=html},html)
const send=(op:string,data:unknown)=>page.evaluate(m=>(window as any).__nwDraftHandle(m),{scope:'nw-draft',id:'attachment-fixture',code:'',op,data})
const upload=(files=[file()])=>send('contract',{fields:{},files:{'销售合同附件':files}})
const read=(names=['合同.pdf'])=>send('readContract',{fields:{},names:{'销售合同附件':names}})

describe('合同附件字段定位与上传回读',()=>{
 it('支持必填星号、中文冒号、分栏标签和深层隐藏文件控件，逐个传递文件',async()=>{
  await render(field()+field('发票附件'))
  expect(await upload([file(),file('合同附件.pdf')])).toBe(true)
  expect(await page.evaluate(()=>(window as any).received)).toEqual([
   {name:'合同.pdf',size:18,type:'application/pdf'},{name:'合同附件.pdf',size:18,type:'application/pdf'}
  ])
  expect(await page.locator('input[type=file]').nth(1).evaluate((e:HTMLInputElement)=>e.files!.length)).toBe(0)
 })
 it('兼容原有字段容器和 Windows 附件路径回读',async()=>{
  await render('<div class="field"><label>销售合同附件</label><input type="file" hidden multiple><span class="files"></span></div>')
  await upload();expect(await read(['C:\\合同目录\\合同.pdf'])).toBe(true)
 })
 it('等待异步渲染的整个附件字段',async()=>{
  await page.evaluate(html=>{setTimeout(()=>{document.querySelector('#attachments')!.innerHTML=html},220)},field())
  expect(await upload()).toBe(true)
 })
 it('等待上传组件稍后创建文件 input',async()=>{
  await render(field('销售合同附件',''))
  await page.evaluate(()=>{setTimeout(()=>{document.querySelector('.picker')!.innerHTML='<input type="file" hidden multiple>'},220)})
  expect(await upload()).toBe(true)
 })
 it('上传事件替换整个字段后仍能重新定位并核对文件名',async()=>{
  await render(field());await page.evaluate(()=>{(window as any).replaceAfterChange=true})
  expect(await upload()).toBe(true);expect(await read()).toBe(true)
  expect(await page.evaluate(()=>(window as any).changeCount)).toBe(1)
 })
 it('已上传字段回读支持没有文件 input 的展示状态',async()=>{
  await render(field('销售合同附件','').replace('<span class="files"></span>','<span class="files">合同.pdf</span>'))
  expect(await read()).toBe(true)
 })
 it('同名附件字段出现两份时停止并报告候选数',async()=>{
  await render(field()+field())
  await expect(upload()).rejects.toThrow('销售合同附件 匹配到 2 项')
  expect(await page.evaluate(()=>(window as any).changeCount)).toBe(0)
 })
 it('同一附件区域存在两个文件 input 时保持唯一性校验',async()=>{
  await render(field('销售合同附件','<input type="file" hidden multiple><input type="file" hidden multiple>'))
  await expect(upload()).rejects.toThrow('销售合同附件 匹配到 2 项')
  expect(await page.evaluate(()=>(window as any).changeCount)).toBe(0)
 })
 it('单文件控件拒绝一次分配多个文件',async()=>{
  await render(field('销售合同附件','<input type="file" hidden>'))
  await expect(upload([file(),file('第二份.pdf')])).rejects.toThrow('仅支持单个文件')
  expect(await page.evaluate(()=>(window as any).changeCount)).toBe(0)
 })
 it('已有附件时暂停，保留页面文件',async()=>{
  await render(field().replace('<span class="files"></span>','<span class="files"><span class="el-upload-list__item">旧合同.pdf</span></span>'))
  await expect(upload()).rejects.toThrow('当前控件已有附件')
  expect(await page.locator('.files').innerText()).toBe('旧合同.pdf')
  expect(await page.evaluate(()=>(window as any).changeCount)).toBe(0)
 })
 it('禁用的文件控件不会接收文件',async()=>{
  await render(field('销售合同附件','<input type="file" disabled hidden multiple>'))
  await expect(upload()).rejects.toThrow('控件不可编辑')
  expect(await page.evaluate(()=>(window as any).changeCount)).toBe(0)
 })
 it('目标字段缺失上传控件时，不借用相邻字段或越过弹窗边界',async()=>{
  const completed=(label:string)=>field(label,'').replace('<span class="files"></span>','<span class="files">合同.pdf</span>')
  await render('<section><div class="fluid-row"><label>销售合同附件：</label></div>'+completed('发票附件')+'<div role="dialog">'+completed('销售合同附件')+'</div></section>')
  await page.clock.install()
  await page.evaluate(()=>{
   (window as any).pendingResult=(window as any).__nwDraftHandle({scope:'nw-draft',id:'attachment-fixture',code:'',op:'readContract',data:{fields:{},names:{'销售合同附件':['合同.pdf']}}})
    .then(()=>({success:true}),(error:Error)=>({error:error.message}))
  })
  await page.clock.fastForward(11000)
  const result=await page.evaluate(()=>(window as any).pendingResult)
  expect(result.error).toContain('销售合同附件 控件尚未加载或页面正在重绘')
  expect(await page.evaluate(()=>(window as any).changeCount)).toBe(0)
 })
})


const frameUrl=new URL('/web/top/atm/attachment/SimpleAttachmentList.html',url).href
const longName='销售合同_变压器采购项目_完整文件名称_20261218.pdf'
const frameField=(src=frameUrl)=>field('销售合同附件','').replace('<div class="c5-upload"><span>附件上传</span><div class="picker"></div><span class="files"></span></div>',
 '<span uitype="atmSep"><iframe id="frame_content_0" src="'+src+'"></iframe></span>')
const frameBody='<!doctype html><meta charset="utf-8"><span id="picker" class="webuploader-container"><div class="webuploader-pick">附件上传</div><input type="file" multiple hidden></span><div class="wu-container"></div>'
async function renderFrame(){
 await context.route('**/SimpleAttachmentList.html',route=>route.fulfill({contentType:'text/html',body:frameBody}))
 await render(frameField())
 await page.frameLocator('#frame_content_0').locator('input[type=file]').waitFor({state:'attached'})
 await page.frameLocator('#frame_content_0').locator('body').evaluate(body=>{
  const win=body.ownerDocument.defaultView as any
  win.received=[]
  body.addEventListener('change',async event=>{
   const input=event.target as HTMLInputElement;if(input.type!=='file')return
   win.received=await Promise.all(Array.from(input.files||[],async f=>({name:f.name,text:await f.text(),native:f instanceof win.File})))
   const container=body.querySelector('.wu-container')!
   const failThisUpload=win.failOnce===true&&!win.failedOnce
   if(failThisUpload)win.failedOnce=true
   container.replaceChildren(...Array.from(input.files||[],f=>{
    const item=body.ownerDocument.createElement('div');item.className='file-list'
    const name=body.ownerDocument.createElement('span');name.className='name-text';name.title=f.name;name.textContent=f.name.slice(0,8)+'...'
    const status=body.ownerDocument.createElement('span');status.className='file-operate';item.append(name,status)
    if(failThisUpload&&(!win.failName||win.failName===f.name)){
     const retry=body.ownerDocument.createElement('button');retry.className='upload-retry';retry.textContent='重试'
     const error=body.ownerDocument.createElement('i');error.className='upload-error';error.title='500-当前系统内存使用率过高';error.textContent='上传失败'
     status.append(retry,error)
     retry.addEventListener('click',()=>{win.retryCount=(win.retryCount||0)+1;if(!win.failAlways){error.remove();retry.remove()}})
    }
    return item
   }))
  })
 })
}
async function frameItems(name=longName,status='<span class="file-operate"></span>'){
 await page.frameLocator('#frame_content_0').locator('.wu-container').evaluate((e,{name,status})=>{
  e.innerHTML='<div class="file-list"><span class="name-text"></span>'+status+'</div>'
  const label=e.querySelector('.name-text')!;label.setAttribute('title',name);label.textContent=name.slice(0,8)+'...'
 },{name,status})
}
describe('平台 atmSep iframe 附件组件',()=>{
 it('在同源 iframe 中分配文件并校验完整文件名和原始内容',async()=>{
  await renderFrame();expect(await upload([file(longName),file('补充协议.pdf')])).toBe(true)
  expect(await read([longName,'补充协议.pdf'])).toBe(true)
  expect(await page.frameLocator('#frame_content_0').locator('body').evaluate(e=>(e.ownerDocument.defaultView as any).received)).toEqual([
   {name:longName,text:'fixture attachment',native:true},{name:'补充协议.pdf',text:'fixture attachment',native:true}
  ])
 })
   it('单个附件首次失败时点击平台重试并继续完成上传',async()=>{
   await renderFrame();await page.frameLocator('#frame_content_0').locator('body').evaluate((body,name)=>{const win=body.ownerDocument.defaultView as any;win.failOnce=true;win.failName=name},longName)
   expect(await upload([file(longName),file('补充协议.pdf')])).toBe(true)
   expect(await page.frameLocator('#frame_content_0').locator('body').evaluate(body=>(body.ownerDocument.defaultView as any).retryCount)).toBe(1)
   expect(await page.frameLocator('#frame_content_0').locator('.upload-error').count()).toBe(0)
   expect(await page.frameLocator('#frame_content_0').locator('.file-list').count()).toBe(2)
  })
  it('连续平台错误最多自动重试三次并保留失败状态',async()=>{
   await renderFrame();await page.frameLocator('#frame_content_0').locator('body').evaluate(body=>{const win=body.ownerDocument.defaultView as any;win.failOnce=true;win.failAlways=true})
   await expect(upload([file(longName)])).rejects.toThrow('已自动重试 3 次')
   expect(await page.frameLocator('#frame_content_0').locator('body').evaluate(body=>(body.ownerDocument.defaultView as any).retryCount)).toBe(3)
   expect(await page.frameLocator('#frame_content_0').locator('.upload-error').count()).toBe(1)
  })
it('队列中显示文件名时持续等待平台完成状态',async()=>{
  await renderFrame();await frameItems(longName,'<i class="upload-waiting">等待上传</i>')
  await page.evaluate(()=>{
   (window as any).pendingResult=(window as any).__nwDraftHandle({scope:'nw-draft',id:'attachment-fixture',code:'',op:'readContract',data:{fields:{},names:{'销售合同附件':['销售合同_变压器采购项目_完整文件名称_20261218.pdf']}}}).then(()=>{(window as any).readFinished=true;return true})
  })
  await page.waitForTimeout(150)
  expect(await page.evaluate(()=>(window as any).readFinished)).toBeUndefined()
  await frameItems();expect(await page.evaluate(()=>(window as any).pendingResult)).toBe(true)
 })
 it('忽略隐藏错误状态并报告平台可见的上传错误原因',async()=>{
  await renderFrame();await frameItems(longName,'<span class="file-operate"></span><i class="upload-error" style="display:none">上传失败</i>')
  expect(await read([longName])).toBe(true)
  await frameItems(longName,'<i class="upload-error" title="文件超过大小限制">上传失败</i>')
  await expect(read([longName])).rejects.toThrow('文件超过大小限制')
 })
   it('明确的文件限制错误不进入自动重试',async()=>{
  await renderFrame();await frameItems(longName,'<button class="upload-retry">重试</button><i class="upload-error" title="文件超过大小限制">上传失败</i>')
  await expect(read([longName])).rejects.toThrow('文件超过大小限制')
  expect(await page.frameLocator('#frame_content_0').locator('.upload-retry').count()).toBe(1)
 })
it('保留 iframe 中已有附件并阻止重复分配',async()=>{
  await renderFrame();await frameItems()
  await expect(upload([file(longName)])).rejects.toThrow('当前控件已有附件')
  expect(await page.frameLocator('#frame_content_0').locator('input').evaluate((e:HTMLInputElement)=>e.files!.length)).toBe(0)
 })
 it('相似文件名不通过完整文件名回读校验',async()=>{
  await renderFrame();await frameItems(longName+'.备份')
  await page.clock.install()
  await page.evaluate(name=>{
   (window as any).pendingResult=(window as any).__nwDraftHandle({scope:'nw-draft',id:'attachment-fixture',code:'',op:'readContract',data:{fields:{},names:{'销售合同附件':[name]}}}).then(()=>({success:true}),(error:Error)=>({error:error.message}))
  },longName)
  await page.clock.fastForward(3500)
  expect((await page.evaluate(()=>(window as any).pendingResult)).error).toContain('上传或回读未完成')
 })
 it('附件 iframe 替换后按最新组件继续回读',async()=>{
  await renderFrame();await page.evaluate(()=>document.querySelector('#frame_content_0')!.remove())
  await page.locator('[uitype=atmSep]').evaluate((e,src)=>{const frame=document.createElement('iframe');frame.id='frame_content_0';frame.src=src;e.append(frame)},frameUrl)
  await page.frameLocator('#frame_content_0').locator('input').waitFor({state:'attached'})
  await frameItems();expect(await read([longName])).toBe(true)
 })
 it('跨来源 iframe 显示明确错误并保持页面数据',async()=>{
  await render(frameField('https://different-origin.invalid/upload'))
  await expect(upload()).rejects.toThrow('附件框架与申报页来源不一致')
  expect(await page.evaluate(()=>(window as any).changeCount)).toBe(0)
 })
})
