import {afterAll,afterEach,beforeAll,beforeEach,describe,expect,it} from 'vitest'
import {chromium,type Browser,type BrowserContext,type Page} from 'playwright'
import {build} from 'esbuild'

// All pages and nested frames are served in memory. These tests send no platform requests.
const origin='https://www.bidding.csg.cn:9090'
const url=origin+'/gmp/ResourceSupportingMaterialsPrfEdit.html?reviewSupplierId=invoice-fields'
const invoiceUrl=origin+'/gmp/invoicePrfInfoAdd.html'
const detailUrl=origin+'/gmp/resoInfoDirRelTagList.html'
const fields={
 '发票号码':'00000000000000000001','开票日期':'2025-01-02','开票年份':'2025',
 '开具金额（不含税/元）':'200','开具金额（含税/元）':'226',
 '购买方名称':'测试购买方','销售方名称':'测试销售方'
}
const pairs=[['开票日期','开票年份'],['开具金额（不含税/元）','开具金额（含税/元）'],['购买方名称','销售方名称']]
const input=(name:string,hint=true)=>`<input data-field="${name}" ${hint&&name==='开票日期'?'placeholder="请选择日期"':''} ${hint&&name==='开票年份'?'placeholder="请选择年度"':''}>`
const row=(names:string[],hint=true)=>`<div class="form-row">${names.map(name=>`<div><label><span>*</span>${name}：</label></div><div class="form-group">${input(name,hint)}</div>`).join('')}</div>`
const layout=(hint=true)=>`<div class="field"><label>发票号码</label>${input('发票号码',false)}</div>${pairs.map(p=>row(p,hint)).join('')}`
let browser:Browser,context:BrowserContext,page:Page,helper:string
let invoiceHtml='',iframeMode=false,expectedConfirm=0,invoiceExtraScript=''
beforeAll(async()=>{
 helper=(await build({entryPoints:['src/form.ts'],bundle:true,format:'iife',write:false,target:'chrome120'})).outputFiles[0]!.text
 browser=await chromium.launch({channel:'chrome',headless:true})
},30000)
afterAll(async()=>{await browser?.close()})
beforeEach(async()=>{
 invoiceHtml=layout();iframeMode=false;expectedConfirm=0;invoiceExtraScript=''
 context=await browser.newContext()
 await context.route('**/*',route=>{
  const requestUrl=route.request().url()
  if(requestUrl===invoiceUrl)return route.fulfill({contentType:'text/html',body:invoiceDocument(invoiceHtml)})
  if(requestUrl===detailUrl)return route.fulfill({contentType:'text/html',body:detailDocument()})
  if(requestUrl===url)return route.fulfill({contentType:'text/html',body:`<!doctype html><meta charset="utf-8"><h1>业绩库业绩统计表</h1><button id="save">保存</button><button id="submit">提交</button><table><thead><tr><th>发票号码</th><th>操作</th></tr></thead><tbody></tbody></table><button id="add">新增</button>`})
  return route.abort()
 })
 await context.addInitScript({content:helper})
 page=await context.newPage();await page.goto(url)
 await page.addScriptTag({content:behavior})
 await page.evaluate(()=>{
  Object.assign(window,{saveCount:0,submitCount:0,confirmCount:0,detailValues:[]})
  document.querySelector('#save')!.addEventListener('click',()=>{(window as any).saveCount++})
  document.querySelector('#submit')!.addEventListener('click',()=>{(window as any).submitCount++})
 })
})
afterEach(async()=>{
 expect(await page.evaluate(()=>[(window as any).saveCount,(window as any).submitCount,(window as any).confirmCount])).toEqual([0,0,expectedConfirm])
 await context.close()
})
const detailKeys=['货物或应税劳务、服务名称','规格型号','单位','数量','单价（不含税）','金额（不含税）','税率（%）','税额','金额（含税）']
const behavior=`document.addEventListener('click',event=>{
 const id=event.target.id;
 if(id==='edit-invoice'){
  if(location.pathname.endsWith('/invoicePrfInfoAdd.html')){
   const frame=document.createElement('iframe');frame.src='/gmp/resoInfoDirRelTagList.html';const box=document.createElement('div');box.className='c5-dialog';const close=document.createElement('a');close.className='dialog-win-close';close.textContent='×';close.onclick=()=>box.remove();box.append(frame,close);document.body.append(box);
  }else{
   const dialog=document.createElement('div');dialog.setAttribute('role','dialog');dialog.innerHTML=${JSON.stringify(detailMarkup())};document.body.append(dialog);
  }
 }
 if(id==='save-detail'){
  const root=event.target.closest('[data-detail-root]')||event.target.parentElement;
  window.top.detailValues=Array.from(root.querySelectorAll('tbody td[data-key]'),cell=>[cell.dataset.key,cell.querySelector('input')?.value||'']);
  if(window!==parent)window.frameElement.remove();
  else root.parentElement.remove();
 }
 const cell=event.target.closest('td[data-key]');
 if(cell&&!cell.querySelector('input')){const editor=document.createElement('input');editor.value=cell.textContent||'';cell.textContent='';cell.append(editor)}
 if(id==='confirm-invoice')window.top.confirmCount++;
 if(id==='cancel-invoice'){if(window!==parent)window.frameElement.remove();else event.target.parentElement.remove()}
});`
function detailMarkup(){return `<section data-detail-root><h2>发票物资明细</h2><button id="add-row">添加</button><table><thead><tr>${detailKeys.map(key=>`<th>${key}</th>`).join('')}</tr></thead><tbody><tr>${detailKeys.map(key=>`<td data-key="${key}"></td>`).join('')}</tr></tbody></table><button id="save-detail">保存</button></section>`}
function detailDocument(){return `<!doctype html><meta charset="utf-8">${detailMarkup()}<script>${behavior}</script>`}
function invoiceDocument(html:string){return `<!doctype html><meta charset="utf-8"><h2>发票类型</h2>${html}<button id="edit-invoice">编辑</button><button id="confirm-invoice">确定</button><button id="cancel-invoice">取消</button><script>${behavior}</script><script>${invoiceExtraScript}</script>`}
async function prepare(html=layout(),frame=false){
 invoiceHtml=html;iframeMode=frame
 await page.evaluate(({html,frame,invoiceUrl})=>{
  document.querySelector('#add')!.addEventListener('click',()=>{
   const el=document.createElement(frame?'iframe':'div')
   if(frame)(el as HTMLIFrameElement).src=invoiceUrl
   else{el.setAttribute('role','dialog');el.innerHTML=html}
   document.body.append(el)
  })
 },{html:invoiceDocument(html),frame:iframeMode,invoiceUrl})

}
async function send(values:Record<string,string>=fields,lines:Record<string,string>[]=[],contractUnit?:string){return page.evaluate(async ({fields,lines,contractUnit})=>{
 const data={fields,lines,contractUnit,choices:contractUnit?{detail:{单位:['台','面']}}:undefined,files:{}}
 try{return {data:await (window as any).__nwDraftHandle({scope:'nw-draft',id:'invoice-fields',code:'',op:'invoice',data})}}
 catch(error:any){return {failure:{message:error.message,detail:error.fieldDiagnostic,cell:error.uiDiagnostic?.cell}}}
},{fields:values,lines,contractUnit})}
async function controls(){return page.evaluate(()=>{
 const doc=document.querySelector('iframe')?.contentDocument||document
 return Object.fromEntries(Array.from(doc.querySelectorAll<HTMLInputElement>('[data-field]'),e=>[e.dataset.field!,e.value]))
})}

describe('南网平台识别填充',()=>{
 const digital='数电发票(不含发票代码)',paper='纸质发票/电子发票(含发票代码)'
 async function begin(fail=false,missingModel=true,timing?:{intervalSeconds:number,retryCount:number}){
  invoiceExtraScript=`
   window.top.events=[]
   window.top.recognitionClicks=[]
   const events=window.top.events
   document.addEventListener('change',e=>{
    if(e.target.type==='radio')events.push('类型')
    else if(e.target.type==='file'){
     events.push(e.target.files[0].name)
     e.target.parentElement.append(e.target.files[0].name)
    }
   })
   document.querySelector('#recognize').onclick=()=>{
    window.top.recognitionClicks.push(window.top.Date.now())
    events.push('识别')
    if(${fail})return
    const values=${JSON.stringify(fields)}
    document.querySelectorAll('[data-field]').forEach(e=>e.value=values[e.dataset.field])
    const message=document.createElement('div');message.className='el-message';message.textContent='识别成功';document.body.append(message)
   }
   document.querySelector('#confirm-invoice').onclick=()=>{
    events.push('确定')
    if(${missingModel}){
     const message=document.createElement('div');message.className='el-message';message.textContent='发票物资明细-规格型号不能为空，请先补充!';document.body.append(message)
    }else{
     parent.document.querySelector('tbody').innerHTML='<tr><td>${fields.发票号码}</td><td>编辑</td></tr>'
     setTimeout(()=>window.frameElement.remove(),10)
    }
   }`
  await prepare(`<div class="field"><label>发票类型</label><div><label><input name="t" type="radio" checked>${paper}</label><label><input name="t" type="radio">${digital}</label></div></div>
   ${layout()}<div><label>发票附件</label><input type="file"></div>
   <button id="recognize">识别填充</button><div><label>查验结果截图</label><input type="file"></div>`,true)
  return page.evaluate(({digital,paper,timing})=>(window as any).__nwDraftHandle({op:'beginRecognition',id:'invoice-fields',data:{
   timing,invoiceType:digital,choices:{invoice:{发票类型:[paper,digital]}},numberLengths:[20],codeLengths:[10,12],needsCode:false,
   files:{发票附件:[new File(['test'],'原件.pdf')],查验结果截图:[new File(['test'],'截图.png')]}
  }}),{digital,paper,timing})
 }
 const call=(op:string,token:string)=>page.evaluate(({op,token,number})=>(window as any).__nwDraftHandle({op,id:'invoice-fields',data:{token,number,code:''}}),{op,token,number:fields.发票号码})
 it('确定时缺少规格型号，不再重试，立即取消并恢复发票列表',async()=>{
  const token=await begin()
  expect(await call('recognizeInvoice',token)).toMatchObject({status:'ready',number:fields.发票号码})
  expectedConfirm=1
  expect(await call('confirmRecognized',token)).toBe('missing-model')
  await expect(call('recognizeInvoice',token)).rejects.toThrow('缺少规格型号')
  expect(await call('cancelRecognition',token)).toBe(true)
  expect(await page.locator('iframe').count()).toBe(0)
  expect(await page.evaluate(()=>(window as any).events)).toEqual(['类型','原件.pdf','截图.png','识别','确定'])
 })
 it('识别成功立即确认并回读列表，不重复上传或识别',async()=>{
  const token=await begin(false,false)
  expect(await call('recognizeInvoice',token)).toMatchObject({status:'ready',number:fields.发票号码})
  expectedConfirm=1
  expect(await call('confirmRecognized',token)).toBe('saved')
  expect(await page.evaluate(()=>(window as any).events)).toEqual(['类型','原件.pdf','截图.png','识别','确定'])
 })
 async function pauseRecognitionClock(){
  const now=Date.now()
  await page.clock.install({time:new Date(now)})
  await page.clock.pauseAt(new Date(now+1000))
 }
 const clicks=()=>page.evaluate(()=>(window as any).recognitionClicks as number[])
 it.each([
  {seconds:40,count:3},{seconds:2,count:0},{seconds:5,count:11},{seconds:10,count:9,legacy:true}
 ])('每次等 $seconds 秒，重试 $count 次，确认按单张发票的设置计时',async({seconds,count,legacy})=>{
  const token=await begin(true,true,legacy?undefined:{intervalSeconds:seconds,retryCount:count})
  await pauseRecognitionClock()
  const start=await page.evaluate(()=>Date.now())
  for(let i=0;i<=count;i++){
   const ms=seconds*1000
   let done=false
   const pending=call('recognizeInvoice',token).then(result=>{done=true;return result})
   await expect.poll(clicks).toHaveLength(i+1)
   await page.clock.fastForward(ms-1)
   expect(done).toBe(false)
   await page.clock.fastForward(1)
   expect(await pending).toEqual({status:'timeout'})
  }
  expect((await clicks()).map(t=>t-start)).toEqual(Array.from({length:count+1},(_,i)=>i*seconds*1000))
  expect(await page.evaluate(()=>Date.now())-start).toBe((count+1)*seconds*1000)
  await expect(call('recognizeInvoice',token)).rejects.toThrow('次数上限')
  expect(await clicks()).toHaveLength(count+1)
  await page.clock.resume()
  expect(await call('cancelRecognition',token)).toBe(true)
  await expect(call('recognizeInvoice',token)).rejects.toThrow('窗口已切换')
 },30000)
 it('首次等待期间提前填好时立即返回，不重复点击',async()=>{
  const token=await begin(true,true,{intervalSeconds:40,retryCount:3})
  await pauseRecognitionClock()
  const pending=call('recognizeInvoice',token)
  await expect.poll(clicks).toHaveLength(1)
  await page.clock.fastForward(7000)
  await page.evaluate(fields=>{
   const doc=document.querySelector('iframe')!.contentDocument!
   for(const input of doc.querySelectorAll<HTMLInputElement>('[data-field]'))input.value=fields[input.dataset.field! as keyof typeof fields]
   doc.body.append('识别成功')
  },fields)
  await page.clock.fastForward(200)
  expect(await pending).toMatchObject({status:'ready',number:fields.发票号码})
  expect(await clicks()).toHaveLength(1)
  await page.clock.resume()
 })
})

describe('发票分栏字段定位与回读',()=>{
 it('页面品类编码变化不阻断当前申请的草稿操作',async()=>{
  await page.evaluate(()=>{const u=new URL(location.href);u.searchParams.set('materialCategoryCod','CHANGED');history.replaceState({},'',u)})
  await prepare();expect(await send()).toEqual({data:true});expect(await controls()).toEqual(fields)
 })
 it('品类编码相同时申请标识变化仍停止操作',async()=>{
  await page.evaluate(()=>{const u=new URL(location.href);u.searchParams.set('reviewSupplierId','OTHER');history.replaceState({},'',u)})
  await prepare();expect(await send()).toMatchObject({failure:{message:'当前页面申请标识与连接的申请不一致，请重新连接当前申报页'}})
 })
 it.each([true,false])('同一行两组标签和控件，日期提示存在 %s 时只填写各自字段',async hint=>{
  await prepare(layout(hint));expect(await send()).toEqual({data:true});expect(await controls()).toEqual(fields)
 })
 it('兼容表格四列布局',async()=>{
  const html=`<div class="field"><label>发票号码</label>${input('发票号码')}</div><table>${pairs.map(names=>`<tr>${names.map(name=>`<td><span>*${name}：</span></td><td>${input(name)}</td>`).join('')}</tr>`).join('')}</table>`
  await prepare(html);expect(await send()).toEqual({data:true});expect(await controls()).toEqual(fields)
 })
 it('日期和年份在共享容器里时按明确的日期及年度提示区分',async()=>{
  await prepare(`<div class="field"><label>发票号码</label>${input('发票号码')}</div><div class="form-group"><label>开票日期</label><label>开票年份</label><section>${input('开票日期')}${input('开票年份')}</section></div>`)
  const expected=Object.fromEntries(Object.entries(fields).slice(0,3))
  expect(await send(expected)).toEqual({data:true});expect(await controls()).toEqual(expected)
 })
 it('通过 label for 精确找到非相邻控件',async()=>{
  await prepare(`<label for="invoice-number">发票号码</label><label for="invoice-date">开票日期</label><label for="invoice-year">开票年份</label><section><input id="invoice-year" data-field="开票年份"><input id="invoice-number" data-field="发票号码"><input id="invoice-date" data-field="开票日期"></section>`)
  const expected=Object.fromEntries(Object.entries(fields).slice(0,3))
  expect(await send(expected)).toEqual({data:true});expect(await controls()).toEqual(expected)
 })
 it('隐藏、aria-hidden 与 inert 的副本不参与匹配',async()=>{
  const hidden=()=>`<div class="field"><label>开票日期</label><input data-copy="date"></div>`
  await prepare(layout()+`<div hidden>${hidden()}</div><div aria-hidden="true">${hidden()}</div><div inert>${hidden()}</div><div style="display:none">${hidden()}</div>`)
  expect(await send()).toEqual({data:true});expect(await controls()).toEqual(fields)
  expect(await page.locator('[data-copy]').evaluateAll(elements=>elements.map(e=>(e as HTMLInputElement).value))).toEqual(['','','',''])
 })
 it('缺少日期控件时停在该字段，并保持相邻年份为空',async()=>{
  await prepare(layout().replace(input('开票日期'),''))
  const result=await send()
  expect(result.failure?.message).toMatch(/开票日期 匹配到 0 项/)
  expect(result.failure?.detail).toMatchObject({field:'开票日期',stage:'match',candidateCount:0})
  expect((await controls())['开票年份']).toBe('')
 })
 it('真实重复的日期控件仍报告歧义，保留结构诊断且不填入任意一项',async()=>{
  await prepare(layout()+`<div class="field"><label>开票日期</label>${input('duplicate-date')}</div>`)
  const result=await send()
  expect(result.failure?.message).toMatch(/开票日期 匹配到 2 项/)
  expect(result.failure?.detail).toMatchObject({field:'开票日期',stage:'match',labelCount:2,candidateCount:2})
  const values=await controls();expect(values['开票日期']).toBe('');expect(values['duplicate-date']).toBe('');expect(values['开票年份']).toBe('')
  expect(JSON.stringify(result.failure?.detail)).not.toContain(fields['发票号码'])
 })
 it('日期控件紧邻两个无提示输入时保持歧义，不默认取第一个',async()=>{
  await prepare(layout(false).replace(input('开票日期',false),input('开票日期',false)+input('duplicate-date',false)))
  const result=await send();expect(result.failure?.message).toMatch(/开票日期 匹配到 2 项/)
 })
 it('只读日期值一致时通过，不一致时保留原值并报告字段',async()=>{
  await prepare(layout().replace(input('开票日期'),'<input data-field="开票日期" readonly value="2024-12-31">'))
  const result=await send();expect(result.failure?.message).toMatch(/开票日期 为只读控件/)
  expect(result.failure?.detail).toMatchObject({field:'开票日期',stage:'write',candidateCount:1})
  expect((await controls())['开票日期']).toBe('2024-12-31')
 })
 it.each([false,true])('发票物资明细先激活空表格单元格再录入并回读，iframe %s',async frame=>{
  await prepare(layout(),frame)
  const line=Object.fromEntries(detailKeys.map((key,i)=>[key,String(i+1)]))
  line['货物或应税劳务、服务名称']='测试物料';line['规格型号']='MODEL-1';line['单位']='台';line['税率（%）']='13'
  expect(await send(fields,[line])).toEqual({data:true})
  const captured=await page.evaluate(()=>((window as any).detailValues as [string,string][]))
  expect(Object.fromEntries(captured)).toEqual(line)
 })
 it('已有的相同只读日期值不会阻止后续字段填写',async()=>{
  await prepare(layout().replace(input('开票日期'),`<input data-field="开票日期" readonly value="${fields['开票日期']}">`))
  expect(await send()).toEqual({data:true});expect(await controls()).toEqual(fields)
 })
 it('iframe 发票表单、嵌套明细及所属窗口原生事件均可工作',async()=>{
  await prepare(layout(),true);expect(await send()).toEqual({data:true});expect(await controls()).toEqual(fields)
  expect(await page.locator('iframe').count()).toBe(1)
  expect(await page.locator('iframe').contentFrame().locator('iframe').count()).toBe(0)
 },20000)
})


const coreFields=['合同名称','产品型号','销售数量','计量单位','合同金额（万元）','业绩类型','业主单位类别']
async function prepareReadyPage(extra=''){
 await page.evaluate(({names,extra})=>{
  const form=document.createElement('main')
  form.className='el-loading-parent--relative'
  form.innerHTML=names.map(name=>`<div class="field"><label>${name}</label><input></div>`).join('')+extra
  document.body.prepend(form)
 },{names:coreFields,extra})
}
async function pageInfo(){return page.evaluate(()=>(window as any).__nwDraftHandle({op:'info',data:{}}))}

describe('进入发票新增前的合同页就绪判断',()=>{
 it('持久保留的 loading 容器类不阻止已完成加载的表单点击发票新增',async()=>{
  await prepareReadyPage();await prepare()
  expect(await pageInfo()).toMatchObject({editable:true,ready:true})
  expect(await send()).toEqual({data:true})
  expect(await controls()).toEqual(fields)
 })
 it('真实合同页的 fluid-row 标签列与输入列独立时可就绪并新增发票',async()=>{
  await page.evaluate(names=>{
   const form=document.createElement('main')
   form.innerHTML=names.map(name=>`<div class="fluid-row"><div><label><span>*</span>${name}：</label></div><div class="form-group"><input></div></div>`).join('')
   document.body.prepend(form)
  },coreFields)
  await prepare()
  expect(await pageInfo()).toMatchObject({ready:true,readiness:{missingFields:[],ambiguousFields:[]}})
  expect(await send()).toEqual({data:true})
 })
 it.each([false,true])('可单独打开空发票窗口检查字段，再取消退出且不保存，iframe %s',async frame=>{
  await prepareReadyPage();await prepare(layout(),frame)
  const command=(op:string)=>page.evaluate(op=>(window as any).__nwDraftHandle({id:'invoice-fields',code:'',op,data:{}}),op)
  expect(await command('openInvoice')).toBe(true)
  expect(await controls()).toEqual(Object.fromEntries(Object.keys(fields).map(name=>[name,''])))
  const diagnostic=await command('inspectInvoice')
  expect(diagnostic.fields.every((f:any)=>!['发票代码'].includes(f.field)?f.candidateCount===1:true)).toBe(true)
  expect(await command('cancelInvoice')).toBe(true)
  expect(await page.getByRole('dialog').count()).toBe(0)
  expect(await page.locator('iframe').count()).toBe(0)
 })
 it('合同分栏的原生下拉与单选组可以定位并回读',async()=>{
  await page.evaluate(()=>{
   const form=document.createElement('main')
   form.innerHTML='<div class="fluid-row"><div><label>计量单位</label></div><div class="form-group"><select><option selected>台</option></select></div><div><label>业绩类型</label></div><div class="form-group"><label><input type="radio" name="performance" checked>销售</label></div></div>'
   document.body.prepend(form)
  })
  expect(await page.evaluate(()=>(window as any).__nwDraftHandle({id:'invoice-fields',code:'',op:'readContract',data:{fields:{计量单位:'台',业绩类型:'销售'},names:{}}}))).toBe(true)
 })
 it.each(['<div class="el-loading-mask">加载中</div>','<div aria-busy="true"></div>'])('真实加载遮罩仍阻止就绪 %s',async extra=>{
  await prepareReadyPage(extra)
  expect(await pageInfo()).toMatchObject({ready:false})
 })
 it('存在独立加载文字时继续等待，说明文字提到加载中时正常就绪',async()=>{
  await prepareReadyPage('<p id="loading-text">加载中...</p>')
  expect(await pageInfo()).toMatchObject({ready:false,readiness:{loadingText:true}})
  await page.locator('#loading-text').evaluate(e=>{e.textContent='加载中时请稍候'})
  expect(await pageInfo()).toMatchObject({ready:true,readiness:{loadingText:false}})
 })
 it('隐藏的加载遮罩不阻止就绪',async()=>{
  await prepareReadyPage('<div class="el-loading-mask" style="display:none">加载中</div>')
  expect(await pageInfo()).toMatchObject({ready:true})
 })
 it('缺失核心字段时报告字段名并继续等待',async()=>{
  await prepareReadyPage()
  await page.getByText('产品型号',{exact:true}).evaluate(e=>e.parentElement!.remove())
  expect(await pageInfo()).toMatchObject({ready:false,readiness:{missingFields:['产品型号']}})
 })
 it('重复核心字段时报告歧义并继续等待',async()=>{
  await prepareReadyPage('<div class="field"><label>产品型号</label><input></div>')
  expect(await pageInfo()).toMatchObject({ready:false,readiness:{ambiguousFields:['产品型号']}})
 })
})

// C5 has a fixed header copy, an initially empty body, and one editable row at a time.
const c5Fields=['itemName','itemSpecs','itemUnit','itemCount','itemCountUnit','itemPrice','itemAmount','itemTaxRate','itemTaxAmount','itemTotalAmount']
const c5Labels=[...detailKeys.slice(0,4),'数量',...detailKeys.slice(4)]
const material={'货物或应税劳务、服务名称':'*设备* 开关柜','规格型号':'KYN (A): 01','单位':'台','数量':'2','单价（不含税）':'100','金额（不含税）':'200','税率（%）':'13','税额':'26','金额（含税）':'226'}
function c5Page(saved?:string[],secondField='itemCountUnit'){
 const head=`<thead><tr><th></th><th>序号</th>${c5Labels.map((name,i)=>`<th data-field="${i===4?secondField:c5Fields[i]}">*${name}</th>`).join('')}</tr></thead>`
 return `<!doctype html><meta charset="utf-8"><button id="append">添加</button><table>${head}</table><table class="c5-table-md">${head}<tbody>${saved?`<tr><td></td><td>1</td>${saved.map(v=>`<td>${v}</td>`).join('')}</tr>`:'<tr><td colspan="12">暂无数据</td></tr>'}</tbody></table><button id="finish">保存</button>
 <script>
 const body=document.querySelector('tbody'), keys=${JSON.stringify(c5Fields)};
 const unpack=row=>Array.from(row.cells).slice(2).map(td=>td.querySelector('input')?.value??td.innerText);
 document.querySelector('#append').onclick=()=>{
  body.querySelector('[colspan]')?.parentElement.remove();
  for(const input of body.querySelectorAll('input'))input.closest('td').textContent=input.value;
  const row=body.insertRow();row.insertCell();row.insertCell().innerText=body.rows.length;
  for(const key of keys)row.insertCell().innerHTML='<div class="cell table-empty"></div>';
  row.onclick=()=>setTimeout(()=>{
   const edit=row.cloneNode(true);
   keys.forEach((key,i)=>edit.cells[i+2].innerHTML='<div data-field="'+key+'"><div class="c5-input"><input type="text"></div></div>');
   row.replaceWith(edit);
  },40);
 };
 document.querySelector('#finish').onclick=()=>{window.top.detailValues=Array.from(body.rows,unpack);window.frameElement.remove()};
 </script>`
}
async function c5Setup(html:string){
 await context.route(detailUrl,r=>r.fulfill({contentType:'text/html',body:html}))
 await prepare(layout(),true)
}
// Skip just the idle tail of a stuck window. The page's own click, close,
// iframe mounting and save events still run on real browser timers.
function stuckWindow(html:string,afterClick:string,failures=4,skipAfter=550){
 return html.replace('<script>',`<script>
  const host=window.top,open=host.opens=(host.opens||0)+1;
  const box=window.frameElement.closest('.c5-dialog');
  const close=box.querySelector('.dialog-win-close');
  close.addEventListener('click',()=>{host.closes=(host.closes||0)+1},true);
  document.querySelector('#append').addEventListener('click',()=>{host.adds=(host.adds||0)+1});
  if(open<=${failures})document.addEventListener('click',function first(ev){
    if(!ev.target.closest('tbody td'))return;
    document.removeEventListener('click',first,true);
    ${afterClick}
    setTimeout(()=>{const now=host.Date.now;host.Date.now=()=>now()+20100},${skipAfter});
  },true);
 `)
}
describe('新增发票只重开空的明细子窗口',()=>{
 const disappeared="body.innerHTML='<tr><td colspan=12>暂无数据</td></tr>';"
 const counts=()=>page.evaluate(()=>{const w=window as any;return [w.opens,w.closes||0,w.adds,w.detailSaveCount||0]})
 it.each([1,3])('目标行消失，第 %i 次重开恢复，发票保持且只保存一次',async failures=>{
  await c5Setup(stuckWindow(persistentDetail(),disappeared,failures))
  expect(await send(fields,[material],'台')).toEqual({data:true})
  expect(await counts()).toEqual([failures+1,failures+1,failures+1,1])
  expect(await controls()).toMatchObject(fields)
  expect(await page.locator('iframe').count()).toBe(1)
  expect(await page.evaluate(()=>(window as any).detailValues)).toEqual([c5Labels.map(k=>material[k as keyof typeof material])])
 })
 it('首次加三次重开仍无行则停在第四个窗口，不重开外层、不点保存',async()=>{
  await c5Setup(stuckWindow(persistentDetail(),disappeared))
  const {failure}=await send(fields,[material],'台')
  expect(failure?.cell).toMatchObject({reason:'row',reopens:3})
  expect(failure?.message).toContain('重新打开 3 次')
  expect(await counts()).toEqual([4,3,4,0])
  expect(await controls()).toMatchObject(fields)
  expect(await page.frame({url:detailUrl})!.locator('td[colspan]').innerText()).toBe('暂无数据')
 })
 it('空白行仍在但未挂载编辑框也可以重开',async()=>{
  await c5Setup(stuckWindow(persistentDetail(),'body.rows[0].onclick=null;',1))
  expect(await send(fields,[material],'台')).toEqual({data:true})
  expect(await counts()).toEqual([2,2,2,1])
 })
 it('有其他明细值时不关闭，不丢弃已有内容',async()=>{
  await c5Setup(stuckWindow(persistentDetail(),"body.rows[0].onclick=null;body.rows[0].cells[3].textContent='保留';"))
  expect((await send(fields,[material],'台')).failure?.message).toContain('停止自动重开')
  expect(await counts()).toEqual([1,0,1,0])
 })
 it('外层票号发生变化后停止，不去点另一张票的编辑按钮',async()=>{
  await c5Setup(stuckWindow(persistentDetail(),disappeared+`parent.document.querySelector('[data-field="发票号码"]').value='changed';`))
  expect((await send(fields,[material],'台')).failure?.message).toContain('发票号码已变化')
  expect(await counts()).toEqual([1,0,1,0])
 })
 it('已填首格后第二格失效，保留已有录入，不重开',async()=>{
  const html=persistentDetail().replace('row.replaceWith(edit);',"edit.cells[3].innerHTML='';row.replaceWith(edit);")
  await c5Setup(stuckWindow(html,''))
  expect((await send(fields,[material],'台')).failure?.message).toContain('规格型号 单元格未进入编辑状态')
  expect(await counts()).toEqual([1,0,1,0])
  expect(await page.frame({url:detailUrl})!.locator('tbody input').first().inputValue()).toBe(material['货物或应税劳务、服务名称'])
 })
 it('重开后平台返回已存在的行，停止添加和覆盖',async()=>{
  const html=stuckWindow(persistentDetail(),disappeared,1).replace('const unpack=row=>',`if(open===2){
   body.innerHTML='<tr><td></td><td>1</td><td>原有数据</td>'+'<td></td>'.repeat(9)+'</tr>';
  } const unpack=row=>`)
  await c5Setup(html)
  expect((await send(fields,[material],'台')).failure?.message).toContain('重开后发现已有明细内容')
  expect(await counts()).toEqual([2,1,1,0])
 })
})
async function prepareDetailCheck(){
 await c5Setup(persistentDetail())
 await page.locator('#add').click()
 const invoice=page.locator('iframe').contentFrame()
 await invoice.locator('#edit-invoice').click()
 const frame=invoice.locator('iframe').contentFrame()
 await frame.locator('#append').click()
 const run=()=>page.evaluate(()=>(window as any).__nwDraftHandle({id:'invoice-fields',op:'checkDetailEditor',data:{}}))
 return {frame,run}
}
describe('现场检查明细首格',()=>{
 it('复用激活过程，未填值、不保存，不重复激活已就绪的空控件',async()=>{
  const {frame,run}=await prepareDetailCheck()
  expect(await run()).toMatchObject({attempts:1,waitMs:expect.any(Number)})
  expect(await run()).toMatchObject({attempts:0})
  expect(await frame.locator('tbody tr').count()).toBe(1)
  expect(await frame.locator('tbody input').evaluateAll(es=>es.map(e=>(e as HTMLInputElement).value))).toEqual(c5Labels.map(()=>''))
  expect(await page.evaluate(()=>(window as any).detailSaveCount)).toBeUndefined()
 })
 it('缺失窗口、空表、多行均拒绝操作',async()=>{
  await expect(page.evaluate(()=>(window as any).__nwDraftHandle({id:'invoice-fields',op:'checkDetailEditor'}))).rejects.toThrow('请先打开')
  const {frame,run}=await prepareDetailCheck()
  await frame.locator('#append').click()
  await expect(run()).rejects.toThrow('唯一一行')
  await frame.locator('tbody').evaluate(e=>e.replaceChildren())
  await expect(run()).rejects.toThrow('唯一一行')
  expect(await frame.locator('tbody tr').count()).toBe(0)
 })
 it('已有文本或其他控件正在编辑时不切换焦点、不覆盖原值',async()=>{
  const {frame,run}=await prepareDetailCheck()
  const first=frame.locator('tbody td').nth(2)
  await first.evaluate(e=>e.textContent='empty')
  await expect(run()).rejects.toThrow('已有内容')
  expect(await first.textContent()).toBe('empty')
  await first.evaluate(e=>e.innerHTML='<span class="table-empty">empty</span>')
  await run()
  const other=frame.locator('tbody input').nth(1)
  await other.fill('保留原值')
  await expect(run()).rejects.toThrow('其他控件正在编辑')
  expect(await other.inputValue()).toBe('保留原值')
  expect(await other.evaluate(e=>e.ownerDocument.activeElement===e)).toBe(true)
  expect(await page.evaluate(()=>(window as any).detailSaveCount)).toBeUndefined()
 })
 it('未关联申请、首格内有按钮或激活期间地址变化时停止，不触发按钮或保存',async()=>{
  const {frame,run}=await prepareDetailCheck()
  await expect(page.evaluate(()=>(window as any).__nwDraftHandle({op:'checkDetailEditor'}))).rejects.toThrow('申请标识')
  const first=frame.locator('tbody td').nth(2)
  await first.evaluate(e=>e.innerHTML='<button class="table-empty" onclick="top.buttonTriggered=true"></button>')
  await expect(run()).rejects.toThrow('其他操作控件')
  expect(await page.evaluate(()=>(window as any).buttonTriggered)).toBeUndefined()
  await first.evaluate(e=>{
   e.replaceChildren()
   e.closest('tr')!.onclick=()=>{const top=e.ownerDocument.defaultView!.top!;top.history.replaceState({},'',top.location.href+'&changed=1')}
  })
  await expect(run()).rejects.toThrow('发票窗口已变化')
  expect(await page.evaluate(()=>(window as any).detailSaveCount)).toBeUndefined()
 })
})
describe('发票物资明细 C5 行编辑',()=>{
 it('空行点击后异步替换整行，连续两行的十个值都正确，且关闭明细',async()=>{
  await c5Setup(c5Page())
  const lines=[material,{...material,'规格型号':'另一型号','数量':'3'}]
  expect(await send(fields,lines,'台')).toEqual({data:true})
  expect(await page.evaluate(()=>(window as any).detailValues)).toEqual(lines.map(line=>c5Labels.map(k=>line[k as keyof typeof material])))
  expect(page.frames().some(f=>f.url()===detailUrl)).toBe(false)
 })
 it('平台延迟加载已保存明细行时等待后完成回读，不新增行',async()=>{
  const saved=c5Labels.map(k=>material[k as keyof typeof material])
  const html=c5Page().replace('</script>',`setTimeout(()=>{body.querySelector('[colspan]')?.parentElement.remove();const row=body.insertRow();row.insertCell();row.insertCell().innerText='1';for(const value of ${JSON.stringify(saved)})row.insertCell().innerText=value},450);</script>`)
  await c5Setup(html)
  await page.evaluate(number=>{const row=document.querySelector('tbody')!.insertRow();row.insertCell().innerText=number;const edit=document.createElement('button');edit.innerText='编辑';edit.onclick=()=>document.querySelector<HTMLButtonElement>('#add')!.click();row.insertCell().append(edit)},fields['发票号码'])
  const result=await page.evaluate(async({number,line})=>{try{return await (window as any).__nwDraftHandle({op:'verifyInvoice',id:'invoice-fields',data:{contractUnit:'台',invoice:{number,code:'',fields:{},files:{},lines:[line]}}})}catch(e:any){return e.message}},{number:fields['发票号码'],line:material})
  expect(result).toBe(true)
  expect(await page.evaluate(()=>(window as any).detailValues)).toEqual([])
  expect(await page.locator('iframe').count()).toBe(0)
 })
 it('单元格自身不接收点击时，改点可见编辑热区后继续填写',async()=>{
  const html=c5Page().replace("row.onclick=()=>setTimeout(()=>{", "row.querySelector('.table-empty').onclick=()=>setTimeout(()=>{")
  await c5Setup(html)
  expect(await send(fields,[material],'台')).toEqual({data:true})
  expect(await page.evaluate(()=>(window as any).detailValues)).toEqual([c5Labels.map(k=>material[k as keyof typeof material])])
 })
 it('平台单击无效、双击首列后进入编辑态时继续填写',async()=>{
  const html=c5Page().replace("row.onclick=()=>setTimeout(()=>{", "row.ondblclick=()=>setTimeout(()=>{")
  await c5Setup(html)
  expect(await send(fields,[material],'台')).toEqual({data:true})
  expect(await page.evaluate(()=>(window as any).detailValues)).toEqual([c5Labels.map(k=>material[k as keyof typeof material])])
 })
  it('C5 requires a full double-click sequence and mounts the first editor outside its cell',async()=>{
   let html=c5Page()
   html=html.replace("row.onclick=()=>setTimeout(()=>{", "row.onclick=event=>{window.clickTrace??=[];window.clickTrace.push({detail:event.detail,time:performance.now()});window.top.clickTrace=window.clickTrace};row.ondblclick=()=>{const recent=window.clickTrace||[],first=recent.at(-2),second=recent.at(-1);if(!first||!second||first.detail!==1||second.detail!==2||second.time-first.time>500)return;setTimeout(()=>{")
   html=html.replace('},40);\n };\n document.querySelector', '},40);};\n };\n document.querySelector')
   html=html.replace('row.replaceWith(edit);',`row.replaceWith(edit);edit.cells[2].innerHTML='';
   const cell=edit.cells[2],rect=cell.getBoundingClientRect(),external=document.createElement('input');
   external.type='text';external.style.cssText='position:fixed;left:'+rect.left+'px;top:'+rect.top+'px;width:'+rect.width+'px;height:'+rect.height+'px;z-index:9999;box-sizing:border-box;background:white';document.body.append(external);external.focus();
   external.addEventListener('change',()=>{cell.textContent=external.value;setTimeout(()=>external.remove(),0)});`)
   const pageErrors:string[]=[]
   page.on('pageerror',error=>pageErrors.push(error.message))
   await c5Setup(html)
   expect(await send(fields,[material],'台')).toEqual({data:true})
   expect(pageErrors).toEqual([])
   expect(await page.evaluate(()=>(window as any).detailValues)).toEqual([c5Labels.map(k=>material[k as keyof typeof material])])
   expect(await page.evaluate(()=>(window as any).clickTrace.map((x:any)=>x.detail))).toEqual([1,2])
   expect(await page.evaluate(()=>(window as any).clickTrace[1].time-(window as any).clickTrace[0].time)).toBeLessThan(500)
  })
 it('拒绝覆盖大范围且焦点错误的编辑器，避免写入无关控件',async()=>{
  let html=c5Page()
  html=html.replace("row.onclick=()=>setTimeout(()=>{", "row.onclick=event=>{window.clickTrace??=[];window.clickTrace.push({detail:event.detail,time:performance.now()});window.top.clickTrace=window.clickTrace};row.ondblclick=()=>{const recent=window.clickTrace||[],first=recent.at(-2),second=recent.at(-1);if(!first||!second||first.detail!==1||second.detail!==2||second.time-first.time>500)return;setTimeout(()=>{")
  html=html.replace('},40);\n };\n document.querySelector', '},40);};\n };\n document.querySelector')
  html=html.replace('row.replaceWith(edit);',`row.replaceWith(edit);edit.cells[2].innerHTML='';
   const cell=edit.cells[2],external=document.createElement('input');
   external.type='text';external.style.cssText='position:fixed;left:0;top:0;width:1200px;height:900px;z-index:9999;box-sizing:border-box;background:white';document.body.append(external);external.focus();`)
  await c5Setup(stuckWindow(html,''))
  const result=await send(fields,[material],'台')
  expect(result.failure?.message).toContain('货物或应税劳务、服务名称 单元格未进入编辑状态')
 })
 it('外置下拉控件不会被当成文本框写入',async()=>{
  let html=c5Page()
  html=html.replace("row.onclick=()=>setTimeout(()=>{", "row.onclick=event=>{window.clickTrace??=[];window.clickTrace.push({detail:event.detail,time:performance.now()});window.top.clickTrace=window.clickTrace};row.ondblclick=()=>{const recent=window.clickTrace||[],first=recent.at(-2),second=recent.at(-1);if(!first||!second||first.detail!==1||second.detail!==2||second.time-first.time>500)return;setTimeout(()=>{")
  html=html.replace('},40);\n };\n document.querySelector', '},40);};\n };\n document.querySelector')
  html=html.replace('row.replaceWith(edit);',`row.replaceWith(edit);edit.cells[2].innerHTML='';
   const cell=edit.cells[2],rect=cell.getBoundingClientRect(),external=document.createElement('select');
   external.innerHTML='<option>默认值</option><option>被错误填入</option>';external.style.cssText='position:fixed;left:'+rect.left+'px;top:'+rect.top+'px;width:'+rect.width+'px;height:'+rect.height+'px;z-index:9999';document.body.append(external);external.focus();`)
  await c5Setup(stuckWindow(html,''))
  const result=await send(fields,[material],'台')
  expect(result.failure?.message).toContain('货物或应税劳务、服务名称 单元格未进入编辑状态')
  expect(await page.frame({url:detailUrl})!.locator('select').inputValue()).toBe('默认值')
 })
 it('服务名称单元格异步进入 contenteditable 编辑态后继续填写',async()=>{
  const oldMarkup=`edit.cells[i+2].innerHTML='<div data-field="'+key+'"><div class="c5-input"><input type="text"></div></div>'`
  const newMarkup=`edit.cells[i+2].innerHTML=key==='itemName'?'<div data-field="'+key+'"><div contenteditable="true"></div></div>':'<div data-field="'+key+'"><div class="c5-input"><input type="text"></div></div>'`
  await c5Setup(c5Page().replace(oldMarkup,newMarkup))
  expect(await send(fields,[material],'台')).toEqual({data:true})
  expect(await page.evaluate(()=>(window as any).detailValues)).toEqual([c5Labels.map(k=>material[k as keyof typeof material])])
 })
 it('单击后的编辑器延迟超过短观察窗口时仍等待真实状态',async()=>{
  const html=c5Page().replace('},40);', '},260);')
  await c5Setup(html)
  expect(await send(fields,[material],'台')).toEqual({data:true})
  expect(await page.evaluate(()=>(window as any).detailValues)).toEqual([c5Labels.map(k=>material[k as keyof typeof material])])
 })
 it('空白 td 的激活事件 6 秒后才生效，按坐标重试但只添加和保存一次',async()=>{
  const html=persistentDetail()
   .replace("body.querySelector('[colspan]')", "top.adds=(top.adds||0)+1;body.querySelector('[colspan]')")
   .replace("row.insertCell().innerHTML='<div class=\"cell table-empty\"></div>'","row.insertCell()")
   .replace('row.onclick=()=>setTimeout(()=>{',`const start=performance.now();
    row.onclick=e=>{
     const cell=row.cells[2],r=cell.getBoundingClientRect();
     if(e.target!==cell||e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom)return;
     top.clicks=(top.clicks||0)+1;
     if(performance.now()-start<6000||e.detail!==1)return;
     top.readyClicks=(top.readyClicks||0)+1;
     setTimeout(()=>{`)
   .replace('},40);','},40);};')
  await c5Setup(html)
  expect(await send(fields,[material],'台')).toEqual({data:true})
  const state=await page.evaluate(()=>{const w=window as any;return [w.adds,w.readyClicks,w.detailSaveCount,w.clicks]})
  expect(state.slice(0,3)).toEqual([1,1,1]);expect(state[3]).toBeGreaterThan(1)
  expect(await page.evaluate(()=>(window as any).detailValues)).toEqual([c5Labels.map(k=>material[k as keyof typeof material])])
 })
 it('添加、激活和保存按遮罩就绪，禁用态解除前不输入，单击成功不再双击',async()=>{
  const html=persistentDetail()
   .replace('const body=document',`function busy(){
     document.body.setAttribute('aria-busy','true');
     setTimeout(()=>document.body.removeAttribute('aria-busy'),480)
    }
    busy();top.actions=[];
    document.addEventListener('click',e=>top.actions.push(document.body.hasAttribute('aria-busy')?'blocked':e.target.id||'cell'),true);
    const body=document`)
   .replace('row.onclick=()=>setTimeout(()=>{','busy();row.onclick=()=>setTimeout(()=>{')
   .replace('row.replaceWith(edit);',`row.replaceWith(edit);
    const input=edit.querySelector('input');input.disabled=true;
    setTimeout(()=>input.disabled=false,480);
    edit.querySelector('td:last-child input').onchange=busy;`)
  await c5Setup(html)
  expect(await send(fields,[material],'台')).toEqual({data:true})
  expect(await page.evaluate(()=>(window as any).actions)).toEqual(['append','cell','finish'])
  expect(await page.evaluate(()=>(window as any).detailValues)).toEqual([c5Labels.map(k=>material[k as keyof typeof material])])
 })
 it('单击后整行消失再重绘，重新定位行和嵌套热区，不再添加',async()=>{
  const html=persistentDetail().replace('row.onclick=()=>setTimeout(()=>{',`
    top.adds=(top.adds||0)+1;
    row.onclick=()=>{
     row.remove();
     setTimeout(()=>{
      row.onclick=null;
      row.cells[2].innerHTML='<div><span class="table-empty">可编辑</span></div>';
      row.querySelector('.table-empty').onclick=activate;
      body.append(row)
     },450)
    };
    const activate=()=>setTimeout(()=>{`)
  await c5Setup(html)
  expect(await send(fields,[material],'台')).toEqual({data:true})
  expect(await page.evaluate(()=>[(window as any).adds,(window as any).detailSaveCount])).toEqual([1,1])
 })
 it('重绘后控件字段与表头不符时立即停止，不把错列当作等待超时',async()=>{
  const html=persistentDetail().replace('row.replaceWith(edit);',"edit.cells[2].firstChild.dataset.field='itemSpecs';row.replaceWith(edit);")
  await c5Setup(html)
  const result=await send(fields,[material],'台')
  expect(result.failure?.message).toContain('明细列与输入框不一致')
  expect(await page.frame({url:detailUrl})!.locator('tbody input').first().inputValue()).toBe('')
  expect(await page.evaluate(()=>(window as any).detailSaveCount)).toBeUndefined()
 })
 it('编辑器未出现时报告单元格名称与等待状态',async()=>{
  const html=c5Page().replace("row.onclick=()=>setTimeout(()=>{", "row.onclick=()=>setTimeout(()=>{return;")
  await c5Setup(stuckWindow(html,'',4,4100))
  const result=await send(fields,[material],'台')
  expect(result.failure?.message).toContain('货物或应税劳务、服务名称 单元格未进入编辑状态')
  expect(result.failure?.cell?.reason).toBe('editor')
  expect(result.failure?.cell?.attempts).toBeGreaterThan(2)
  expect(result.failure?.cell?.waitMs).toBeGreaterThanOrEqual(20000)
  expect(await page.frame({url:detailUrl})!.locator('tbody tr').count()).toBe(1)
  expect(await page.evaluate(()=>(window as any).detailValues)).toEqual([])
 })
 it.each([['面','itemCountUnit','单位换算'],['台','unknown','匹配到 2 项']])('单位或列有歧义时在新增前暂停 %s %s',async(unit,key,reason)=>{
  await c5Setup(c5Page(undefined,key))
  expect((await send(fields,[material],unit)).failure?.message).toContain(reason)
  expect(await page.frame({url:detailUrl})!.locator('tbody td[colspan]').count()).toBe(1)
  expect(await page.evaluate(()=>(window as any).detailValues)).toEqual([])
 })
 it.each([true,false])('回读保留货物名称的标点和空格，并核对第二列数量，值正确 %s',async valid=>{
  const saved=c5Labels.map(k=>material[k as keyof typeof material]);saved[4]=valid?'2.0000':'3'
  await c5Setup(c5Page(saved))
  await page.evaluate(number=>{
   const row=document.querySelector('tbody')!.insertRow();row.insertCell().innerText=number
   const edit=document.createElement('button');edit.innerText='编辑';edit.onclick=()=>document.querySelector<HTMLButtonElement>('#add')!.click();row.insertCell().append(edit)
  },fields['发票号码'])
  const result=await page.evaluate(async({number,line})=>{
   try{return await (window as any).__nwDraftHandle({op:'verifyInvoice',id:'invoice-fields',data:{contractUnit:'台',invoice:{number,code:'',fields:{},files:{},lines:[line]}}})}catch(e:any){return e.message}
  },{number:fields['发票号码'],line:material})
  expect(result).toEqual(valid?true:'数量 回读不一致，已暂停')
  expect(await page.evaluate(()=>(window as any).detailValues)).toEqual([])
  if(valid)expect(await page.locator('iframe').count()).toBe(0)
 })
})

// The production C5 detail Save button commits rows without closing its shell.
function persistentDetail(mode:'commit'|'success'|'failure'|'silent'|'delayed'|'loading'='commit'){
 const save=`document.querySelector('#finish').onclick=()=>{
  window.top.detailSaveCount=(window.top.detailSaveCount||0)+1;
  window.top.closeTrace=['detail-save'];
  const shell=window.frameElement.closest('.c5-dialog');
  shell.querySelector('.dialog-win-close').onclick=()=>{window.top.closeTrace.push('detail-close');shell.remove()};
  const commit=()=>{window.top.detailValues=Array.from(body.rows,unpack);for(const input of body.querySelectorAll('input'))input.closest('td').textContent=input.value;};
  const notice=(role,text)=>{const el=document.createElement('div');el.setAttribute('role',role);el.textContent=text;document.body.append(el);};
  const mode=${JSON.stringify(mode)};
  if(mode==='commit')commit();
  if(mode==='delayed')setTimeout(commit,450);
  if(mode==='loading'){commit();const mask=document.createElement('div');mask.className='el-loading-mask';mask.textContent='加载中';document.body.append(mask);setTimeout(()=>{window.top.loadingFinished=true;mask.remove()},550)}
  if(mode==='success')notice('status','保存成功');
  if(mode==='failure')notice('alert','保存失败，请完善税率');
 };`
 return c5Page().replace("document.querySelector('#finish').onclick=()=>{window.top.detailValues=Array.from(body.rows,unpack);window.frameElement.remove()};",save)
}
describe('物资明细保存后关闭并衔接附件',()=>{
 it.each(['commit','success','delayed','loading'] as const)('保存后窗口保留，收到 %s 结果后仅关闭明细',async mode=>{
  await c5Setup(persistentDetail(mode))
  expect(await send(fields,[material],'台')).toEqual({data:true})
  expect(await page.evaluate(()=>({saves:(window as any).detailSaveCount,trace:(window as any).closeTrace}))).toEqual({saves:1,trace:['detail-save','detail-close']})
  expect(page.frames().some(f=>f.url()===detailUrl)).toBe(false)
  expect(page.frames().some(f=>f.url()===invoiceUrl)).toBe(true)
  if(mode==='loading')expect(await page.evaluate(()=>(window as any).loadingFinished)).toBe(true)
 })
 it('同页面明细弹窗保存后保留，点击它自己的关闭按钮并保留发票弹窗',async()=>{
  await prepare(layout())
  await page.evaluate(()=>{
   document.addEventListener('click',event=>{
    if((event.target as HTMLElement).id!=='save-detail')return
    // Override the fixture's auto-close handler before it handles the click.
    event.stopImmediatePropagation()
    const modal=(event.target as HTMLElement).closest('[role=dialog]')!
    const inputs=modal.querySelectorAll<HTMLInputElement>('tbody input')
    for(const input of inputs)input.parentElement!.textContent=input.value
    ;(window as any).inlineSaved=true
   },true)
   document.addEventListener('click',event=>{
    if((event.target as HTMLElement).id!=='edit-invoice')return
    setTimeout(()=>{
     const modals=document.querySelectorAll('[role=dialog]'),modal=modals[modals.length-1]
     const close=document.createElement('button');close.setAttribute('aria-label','关闭');close.textContent='×';close.onclick=()=>{(window as any).inlineClosed=true;modal.remove()};modal.append(close)
    },0)
   })
  })
  expect(await send(fields,[material])).toEqual({data:true})
  expect(await page.evaluate(()=>[(window as any).inlineSaved,(window as any).inlineClosed])).toEqual([true,true])
  expect(await page.locator('[role=dialog]').count()).toBe(1)
 })
 it('保存失败保留明细和发票窗口，且不继续上传',async()=>{
  await c5Setup(persistentDetail('failure'))
  expect((await send(fields,[material],'台')).failure?.message).toContain('保存失败，请完善税率')
  expect(page.frames().some(f=>f.url()===detailUrl)).toBe(true)
  expect(await page.evaluate(()=>(window as any).closeTrace)).toEqual(['detail-save'])
  expect(await page.evaluate(()=>(window as any).detailSaveCount)).toBe(1)
 })
 it('没有保存结果时保留窗口，旧成功提示不计入本次保存',async()=>{
  const html=persistentDetail('silent').replace('<button id="finish">','<div role="status">保存成功</div><button id="finish">')
  await c5Setup(html)
  expect((await send(fields,[material],'台')).failure?.message).toContain('保存尚未确认')
  expect(page.frames().some(f=>f.url()===detailUrl)).toBe(true)
  expect(await page.evaluate(()=>(window as any).closeTrace)).toEqual(['detail-save'])
  expect(await page.evaluate(()=>(window as any).detailSaveCount)).toBe(1)
 },15000)
 it('关闭明细后上传发票、查验截图及证明，再确定保存发票',async()=>{
  const names=['发票附件','查验结果截图','销售方名称不一致证明材料']
  const files=Object.fromEntries(names.map(name=>[name,[{__nwFile:true,name:name+'.pdf',type:'application/pdf',base64:'VEVTVA=='}]]))
  await context.route(detailUrl,r=>r.fulfill({contentType:'text/html',body:persistentDetail()}))
  await prepare(layout()+names.map(name=>'<div class="field"><label>'+name+'</label><input type="file" hidden><span class="files"></span></div>').join(''),true)
  invoiceExtraScript=`
   document.addEventListener('change',event=>{
    const input=event.target;
    if(input.type!=='file')return;
    if(Array.from(document.querySelectorAll('iframe')).some(f=>f.src.includes('resoInfoDirRelTagList')))throw Error('明细仍打开');
    const field=input.closest('.field'),name=field.querySelector('label').textContent;
    field.querySelector('.files').textContent=Array.from(input.files||[],f=>f.name).join(' ');
    window.top.closeTrace.push('upload:'+name);
   });
   document.addEventListener('click',event=>{
    if(event.target.id==='confirm-invoice'){
     window.top.closeTrace.push('invoice-confirm');
     window.frameElement.remove();
    }
   });`
  const result=await page.evaluate(async({fields,material,files})=>{
   const uploads=Object.fromEntries(Object.entries(files).map(([name,items])=>[name,items.map(item=>new File(['TEST'],item.name,{type:item.type}))]))
   return (window as any).__nwDraftHandle({op:'invoice',id:'invoice-fields',data:{fields,lines:[material],contractUnit:'台',files:uploads}})
  },{fields,material,files})
  expect(result).toBe(true)
  expect(await page.evaluate(()=>(window as any).closeTrace)).toEqual(['detail-save','detail-close',...names.map(n=>'upload:'+n)])
  expect(await page.evaluate(()=>(window as any).confirmCount)).toBe(0)
  expectedConfirm=1
  expect(await page.evaluate(()=>(window as any).__nwDraftHandle({op:'confirmInvoice',id:'invoice-fields',data:{}}))).toBe(true)
  expect(await page.evaluate(()=>(window as any).closeTrace)).toEqual(['detail-save','detail-close',...names.map(n=>'upload:'+n),'invoice-confirm'])
  expect(page.frames().some(f=>f.url()===invoiceUrl)).toBe(false)
 },20000)
})

describe('已有发票补传销售方证明',()=>{
 it.each(['empty','present','conflict','readonly'])('%s 仅在空栏且允许写入时补传，并回读',async mode=>{
  const label='销售方名称不一致证明材料',number=fields['发票号码']
  await context.route(detailUrl,r=>r.fulfill({contentType:'text/html',body:c5Page(c5Labels.map(k=>material[k as keyof typeof material]))}))
  const widget=(key:string,name:string)=>'<div class="field"><label>'+key+'</label><input type="file" hidden><span class="files">'+name+'</span></div>'
  await prepare(layout()+widget('发票附件','原件.pdf')+widget('查验结果截图','查验.png')+widget(label,''),true)
  invoiceExtraScript=`
   document.querySelector('[data-field="发票号码"]').value=window.top.testNumber
   const proof=document.querySelectorAll('.files')[2]
   setTimeout(()=>proof.textContent=window.top.proof,400)
   document.addEventListener('change',e=>{
    if(e.target.type!=='file')return
    window.top.uploads.push(e.target.closest('.field').querySelector('label').innerText)
    proof.innerText=e.target.files[0].name
   })
   document.getElementById('confirm-invoice').onclick=()=>{window.top.proof=proof.innerText;setTimeout(()=>window.frameElement.remove(),10)}
  `
  expectedConfirm=mode==='empty'?1:0
  const result=await page.evaluate(async({number,label,mode,line})=>{
   const host=window as any
   Object.assign(host,{testNumber:number,uploads:[],proof:mode==='present'?'说明.pdf':mode==='conflict'?'旧说明.pdf':''})
   const row=document.querySelector('tbody')!.insertRow();row.insertCell().innerText=number
   const edit=document.createElement('button');edit.innerText='修改';edit.onclick=()=>document.querySelector<HTMLButtonElement>('#add')!.click();row.insertCell().append(edit)
   const invoice={number,code:'',fields:{'发票号码':number},files:{'发票附件':['原件.pdf'],'查验结果截图':['查验.png'],[label]:['目录/说明.pdf']},lines:[line]}
   const files={[label]:[{__nwFile:true,name:'说明.pdf',type:'application/pdf',base64:'VEVTVA=='}]}
   const call=(op:string)=>host.__nwDraftHandle({op,id:'invoice-fields',data:{contractUnit:'台',invoice,files}})
   try{
    const state=await call(mode==='readonly'?'verifyInvoice':'completeInvoiceProof')
    if(state==='uploaded')await call('verifyInvoice')
    return {state,uploads:host.uploads}
   }catch(e:any){return {state:e.message,uploads:host.uploads}}
  },{number,label,mode,line:material})
  expect(result.uploads).toEqual(mode==='empty'?[label]:[])
  expect(result.state).toContain(({empty:'uploaded',present:'present',conflict:'已有其他',readonly:'缺少销售方'} as Record<string,string>)[mode])
 },20000)
})
