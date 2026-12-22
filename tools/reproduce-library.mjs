// Isolated Vite page: only the picker/permission UI is simulated. The test browser owns
// the filesystem, directory handles, IndexedDB database, locks and module workers.
import {createServer} from 'vite'
import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'

const server=await createServer({server:{host:'127.0.0.1',port:0,open:false,hmr:false}})
const bin=chromium.executablePath()
let browser
try{
 await server.listen()
 browser=await chromium.launch({headless:true,executablePath:existsSync(bin)?bin:'C:/Program Files/Google/Chrome/Application/chrome.exe'})
 const page=await browser.newPage({viewport:{width:1340,height:820}})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(18000)
 await fs.mkdir('artifacts/contract-review-qa',{recursive:true});await fs.mkdir('artifacts/ai-settings-layout-qa',{recursive:true});await fs.mkdir('artifacts/library-qa',{recursive:true});await fs.mkdir('artifacts/attachment-list-qa',{recursive:true})
 await page.addInitScript(()=>{
  const query=FileSystemDirectoryHandle.prototype.queryPermission
  FileSystemDirectoryHandle.prototype.queryPermission=function(options){
   if(sessionStorage.promptFor===this.name)return Promise.resolve('prompt')
   return query.call(this,options)
  }
  window.pickers=[]
  window.showDirectoryPicker=async options=>{
   window.pickers.push({...options,active:navigator.userActivation.isActive})
   const mode=window.pickMode;window.pickMode=''
   const base=await navigator.storage.getDirectory()
   if(mode==='cancel')throw new DOMException('cancel','AbortError')
   if(mode==='deny')return {kind:'directory',name:'只读目录',requestPermission:async()=>'denied'}
   if(mode==='missing')throw new DOMException('A requested file or directory could not be found at the time an operation was processed.','NotFoundError')
   return mode?base.getDirectoryHandle(mode):base
  }
  // Another program creates a file with a conflicting directory name after the empty check.
  window.Worker=class extends Worker{
   postMessage(data,...args){
    if(data.kind==='init'&&data.root.name==='写入中断'){
     data.root.getFileHandle('02_录入结果',{create:true}).then(()=>super.postMessage(data,...args))
    }else super.postMessage(data,...args)
   }
  }
 })
 const btn=name=>page.getByRole('button',{name,exact:true})
 const start=btn('新建资料库'), banner=page.locator('.banner')
 const idle=()=>page.waitForSelector('.welcome button.primary:enabled')
 async function expectBanner(pattern){
  await idle()
  const text=await banner.innerText()
  assert.match(text,pattern)
  assert.doesNotMatch(text,/A requested file|NotFoundError/)
 }
 async function setMode(mode){await page.evaluate(value=>window.pickMode=value,mode)}
 async function confirmName(name){
  const input=page.locator('.el-message-box input')
  await input.fill(name)
  await btn('创建').click()
  await input.waitFor({state:'hidden'})
  await idle()
 }
 async function create(name){await start.click();await confirmName(name)}
 async function active(name){
  await idle()
  assert.equal((await page.locator('.status').innerText()).trim(),name||'未打开资料库')
  assert.equal(await page.evaluate(async()=>{const {db}=await import('/src/runner.ts');return (await db.read('root'))?.name||''}),name)
 }
 async function verifyLibrary(name){
  const result=await page.evaluate(async name=>{
   const {title,demo,dirs,projectDirs,invoiceDirs}=await import('/src/model.ts')
   const {dir,file,digest}=await import('/src/library.ts')
   const {load}=await import('/src/excel.ts')
   const parent=await navigator.storage.getDirectory(),lib=await parent.getDirectoryHandle(name)
   const folderPaths=["01_项目数据","04_备份","02_录入结果/数据预检","02_录入结果/录入报告","02_录入结果/失败记录","03_运行日志/数据校验日志","03_运行日志/平台录入日志","03_运行日志/系统异常日志",demo,...["XXX项目1","XXX项目2"].flatMap(project=>[...projectDirs.map(folder=>demo+"/"+project+"/"+folder),...["发票_01","发票_02"].flatMap(group=>invoiceDirs.map(folder=>demo+"/"+project+"/02_发票附件/"+group+"/"+folder))])]
   for(const p of folderPaths)await dir(lib,p)
   for(const name of dirs){let present=false;try{await lib.getDirectoryHandle(name);present=true}catch(e){if(e.name!=='NotFoundError')throw e}if(present)throw Error('新库不应创建根目录附件目录 '+name)}
   const hashes=[],books=[]
   for(const p of [title,demo+'/业绩申报总表示例.xlsx']){
    const bytes=new Uint8Array(await (await file(lib,p)).arrayBuffer()),wb=await load(bytes)
    hashes.push(digest(bytes))
    books.push([wb.worksheets.length,wb.getWorksheet('填写说明').getCell('B2').value,...[2,3,4,5].map(n=>wb.getWorksheet('基础字典').getCell('C'+n).value)])
   }
   let count=0
   async function walk(h){for await(const entry of h.values())if(entry.kind==='directory')await walk(entry);else count++}
   await walk(lib)
   return {hashes,books,count}
  },name)
  assert.equal(result.count,13)
  assert.deepEqual(result.books,['DATA','DEMO'].map(mark=>[5,'NW:1.8:'+mark,'南网业绩','其他国内业绩','境外业绩','国网业绩']))
  return result.hashes
 }
 await page.goto(server.resolvedUrls.local[0]);await active('')
 const first='南网2027年度业绩资料库'
 await create(first);await expectBanner(/已创建/);await active(first)
 const hashes=await verifyLibrary(first)
 await page.reload();await active(first)
 console.log('PASS 网页版首次新建、两份五表工作簿、附件/报告/日志、刷新自动恢复')
 await create(first);await expectBanner(/已有文件/);await active(first)
 assert.deepEqual(await verifyLibrary(first),hashes)
 await setMode('cancel');await start.click();await active(first);assert.equal(await banner.count(),0)
 await start.click();await btn('取消').click();await active(first);assert.equal(await banner.count(),0)
 await setMode('deny');await start.click();await expectBanner(/读写权限未授予/);await active(first)
 console.log('PASS 同名库未覆盖、取消选择和命名、权限拒绝')
 await create('写入中断');await expectBanner(/创建子目录.*02_录入结果.*新建尚未完成/);await active(first)
 assert.equal(await page.evaluate(async()=>{
  const base=await navigator.storage.getDirectory(),tmp=await base.getDirectoryHandle('写入中断')
  const {db}=await import('/src/runner.ts')
  return (await (await tmp.getFileHandle('南网业绩申报总表.xlsx')).getFile()).size>0 && (await db.settings.where('key').startsWith('handle:').count())===1
 }),true)
 await page.reload();await active(first)
 console.log('PASS 后台中断保留原库和已写文件，提示具体子目录')
 const missing=await page.evaluate(async name=>{
  const {db,selectLibrary}=await import('/src/runner.ts'),{defaults}=await import('/src/model.ts')
  const base=await navigator.storage.getDirectory(),old=await base.getDirectoryHandle(name)
  const {id}=await selectLibrary(old)
  await db.keep('config:'+id,{...defaults(),supplier:'原主体'})
  await db.keep('audits:'+id,[{id:'原预检'}])
  await base.removeEntry(name,{recursive:true})
  try{await old.entries().next()}catch(e){return {id,name:e.name,message:e.message}}
 },first)
 assert.equal(missing?.name,'NotFoundError');console.log('复现已删除目录：',missing.message)
 await page.reload();await expectBanner(/上次资料库目录已失效/);await active('')
 assert.equal(await page.getByText(/重新打开 南网/).count(),0)
 assert.deepEqual(await page.evaluate(async id=>{const {db}=await import('/src/runner.ts');return [(await db.read('config:'+id)).supplier,(await db.read('audits:'+id))[0].id]},missing.id),['原主体','原预检'])
 await page.screenshot({path:'artifacts/library-qa/stale.png'})
 await setMode('missing');await start.click();await btn('重新选择').click();await confirmName('新库')
 await expectBanner(/已创建/);await active('新库');await verifyLibrary('新库')
 const picks=await page.evaluate(()=>window.pickers)
 assert.equal(picks.length,2);assert.notEqual(picks[0].id,picks[1].id);assert(picks.every(p=>p.active))
 await page.screenshot({path:'artifacts/library-qa/created.png'})
 console.log('PASS 旧目录删除、配置及历史保留、选择器失效后重新选择并创建')
 await page.evaluate(async()=>{
  const base=await navigator.storage.getDirectory(),old=await base.getDirectoryHandle('原位置',{create:true})
  const {selectLibrary}=await import('/src/runner.ts');await selectLibrary(old)
  sessionStorage.promptFor=old.name
  await base.removeEntry(old.name)
 })
 await page.reload();await idle();await page.getByRole('button',{name:/重新打开 原位置/}).click()
 await btn('重新选择').waitFor();await setMode('新库');await btn('重新选择').click()
 await expectBanner(/已打开 新库/);await active('新库')
 assert.equal(await page.getByText(/重新打开 原位置/).count(),0)

 await page.locator('.el-message-box').waitFor({state:'hidden'})
 await page.waitForFunction(()=>!document.querySelector('.el-message'))
 const guide=page.locator('.directory-guide')
 assert.match(await guide.innerText(),/实际项目文件夹怎么建/)
 const steps=guide.locator('.directory-instructions > li')
 assert.equal(await steps.count(),5)
 for(const [i,n] of [...'一二三四五'].entries()){
  const step=steps.nth(i)
  assert.equal(await step.locator('h3 span').innerText(),`第${n}步`)
  assert(await step.locator('figure[aria-label]').isVisible())
  assert(await step.locator('figure svg.guide-symbol').count()>0)
 }
 assert.match(await steps.nth(0).innerText(),/Ctrl \+ C 复制整个/)
 assert.match(await steps.nth(1).innerText(),/Ctrl \+ V 粘贴.*F2/)
 assert.equal(await steps.nth(3).locator('.branch').count(),3)
 assert.match(await steps.nth(4).innerText(),/同步总表附件路径/)
 const diagramsFit=()=>steps.locator('figure').evaluateAll(items=>items.every(item=>item.scrollWidth<=item.clientWidth+1))
 assert.match(await guide.innerText(),/01_项目数据/)
 assert.match(await guide.innerText(),/粘贴到项目数据目录/)
 assert.match(await guide.innerText(),/正式资料放在实际项目文件夹中/)
 assert.match(await guide.innerText(),/01_合同附件\//)
 assert.equal(await btn('按表建目录').count(),0)
 await page.setViewportSize({width:1440,height:1100})
 assert(await diagramsFit())
 await guide.screenshot({path:'artifacts/library-qa/project-guide-desktop.png'})
 await page.setViewportSize({width:386,height:865})
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 assert(await diagramsFit())
 await guide.screenshot({path:'artifacts/library-qa/project-guide-mobile.png'})
 await page.evaluate(async()=>{
  const base=await navigator.storage.getDirectory(),lib=await base.getDirectoryHandle('新库')
  const {dirs,demo}=await import('/src/model.ts'),{dir,write}=await import('/src/library.ts')
  for(const name of dirs)await dir(lib,name,true)
  await write(lib,dirs[1]+'/保留发票.pdf','keep-original')
  await dir(lib,dirs[2]+'/HT0001',true)
  async function copy(from,to){for await(const [name,entry] of from.entries()){if(entry.kind==='directory')await copy(entry,await to.getDirectoryHandle(name,{create:true}));else{const out=await (await to.getFileHandle(name,{create:true})).createWritable();await out.write(await entry.getFile());await out.close()}}}
  await copy(await dir(lib,demo+'/XXX项目1'),await dir(lib,'01_项目数据/实际项目甲',true))
  await write(lib,'01_项目数据/实际项目甲/01_合同附件/HT0001/实际合同.pdf','%PDF-fixture')
  await write(lib,'01_项目数据/实际项目甲/02_发票附件/HT0001/实际发票.pdf','%PDF-fixture')
  await write(lib,'01_项目数据/实际项目甲/03_发票查验截图/HT0001/实际发票.png','image-fixture')
  await write(lib,'01_项目数据/实际项目甲/04_销售方名称变更证明/HT0001/名称证明.pdf','%PDF-proof')
 })
 await page.getByRole('button',{name:/^清理旧空目录/}).click()
 await expectBanner(/已清理 2 个旧空目录，保留 2 个有内容的目录/)
 await page.evaluate(async()=>{
  const base=await navigator.storage.getDirectory(),lib=await base.getDirectoryHandle('新库')
  for(const name of ['01_合同附件','04_销售方名称变更证明']){let exists=false;try{await lib.getDirectoryHandle(name);exists=true}catch(e){if(e.name!=='NotFoundError')throw e}if(exists)throw Error('空目录未清理 '+name)}
  const invoice=await (await (await lib.getDirectoryHandle('02_发票附件')).getFileHandle('保留发票.pdf')).getFile()
  if(await invoice.text()!=='keep-original')throw Error('已有发票被更改')
  await (await lib.getDirectoryHandle('03_发票查验截图')).getDirectoryHandle('HT0001')
 })
 await btn('扫描项目').click()
 await page.locator('.workspace-status').filter({hasText:'扫描完成，共发现 1 个项目、1 个发票文件和 1 个合同文件'}).waitFor()
 assert.match(await page.locator('.project-list').innerText(),/实际项目甲/)
 assert.doesNotMatch(await page.locator('.project-list').innerText(),/XXX项目/)
 assert.equal(await btn('写入发票路径').count(),0)
 assert.equal(await page.locator('.document-check input:checked').count(),0)
 await btn('同步总表附件路径').click()
 await page.locator('.workspace-status').filter({hasText:'已同步 4 个附件路径，更新 4 个单元格'}).waitFor()
 await page.setViewportSize({width:1440,height:1100})
 await page.waitForFunction(()=>!document.querySelector('.el-message'))
 await page.locator('.project-workspace').screenshot({path:'artifacts/attachment-list-qa/sync-desktop.png'})
 await page.setViewportSize({width:386,height:865})
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.locator('.project-workspace').screenshot({path:'artifacts/attachment-list-qa/sync-mobile.png'})
 await page.setViewportSize({width:1440,height:1100})
 await page.evaluate(async()=>{
  const lib=await (await navigator.storage.getDirectory()).getDirectoryHandle('新库')
  const {file,replace}=await import('/src/library.ts'),{load,output}=await import('/src/excel.ts'),{title,tabs}=await import('/src/model.ts')
  const w=await load(new Uint8Array(await (await file(lib,title)).arrayBuffer()))
  if(w.getWorksheet(tabs[1]).getCell('K2').text!=='01_项目数据/实际项目甲/02_发票附件/HT0001/实际发票.pdf')throw Error('网页写入路径缺少项目数据目录')
  if(w.getWorksheet(tabs[0]).getCell('L2').text!=='01_项目数据/实际项目甲/01_合同附件/HT0001/实际合同.pdf')throw Error('未同步合同路径')
  if(w.getWorksheet(tabs[1]).getCell('L2').text!=='01_项目数据/实际项目甲/03_发票查验截图/HT0001/实际发票.png')throw Error('未同步截图路径')
  if(w.getWorksheet(tabs[1]).getCell('M2').text!=='01_项目数据/实际项目甲/04_销售方名称变更证明/HT0001/名称证明.pdf')throw Error('未同步证明路径')
  w.getWorksheet(tabs[1]).getCell('K2').value='实际项目甲/02_发票附件/HT0001/实际发票.pdf'
  w.getWorksheet(tabs[0]).getCell('L2').value='实际项目甲/01_合同附件/HT0001/'
  await replace(lib,title,await output(w))
 })
 await btn('同步总表附件路径').click()
 await page.locator('.workspace-status').filter({hasText:'已同步 2 个附件路径，更新 2 个单元格'}).waitFor()
 await page.evaluate(async()=>{
  const lib=await (await navigator.storage.getDirectory()).getDirectoryHandle('新库')
  const {file,backupDir,dir}=await import('/src/library.ts'),{load}=await import('/src/excel.ts'),{title,tabs}=await import('/src/model.ts')
  const w=await load(new Uint8Array(await (await file(lib,title)).arrayBuffer()))
  if(w.getWorksheet(tabs[1]).getCell('K2').text!=='01_项目数据/实际项目甲/02_发票附件/HT0001/实际发票.pdf')throw Error('同步后发票路径不符')
  if(w.getWorksheet(tabs[0]).getCell('L2').text!=='01_项目数据/实际项目甲/01_合同附件/HT0001/')throw Error('同步后合同路径不符')
  let backed=false;for await(const [name] of (await dir(lib,backupDir)).entries())if(name.startsWith('附件路径同步前'))backed=true
  if(!backed)throw Error('同步未保存总表备份')
 })
 await btn('同步总表附件路径').click()
 await page.locator('.workspace-status').filter({hasText:'总表附件路径无需更新'}).waitFor()
 const options=await page.evaluate(async()=>{const c=(await import('/src/model.ts')).defaults();return {ownerType:c.owners[0],type:c.types[0],invoiceType:c.dictionaries.invoiceTypes[0]}})
 let ocrCalls=0,chatCalls=0
 await page.route('https://api.deepseek.com/**',async route=>{
  const request=route.request(),headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'}
  if(request.method()==='OPTIONS'){await route.fulfill({status:204,headers});return}
  if(request.url().endsWith('/models')){await route.fulfill({json:{data:[{id:'deepseek-flash'},{id:'deepseek-reasoner'}]},headers});return}
  if(request.url().endsWith('/v1/tools/ocr')){ocrCalls++;await route.fulfill({json:{pages:[{text:'Local fixture SCB13-800/10',finish_reason:'stop'}]},headers});return}
  if(!request.url().endsWith('/chat/completions'))throw Error('Unexpected AI endpoint '+request.url())
  chatCalls++;const contract=request.postDataJSON().messages[1].content.includes('文档种类：销售合同')
  const extracted=contract?{complete:true,contract:{head:{name:'实际项目甲采购合同',owner:'测试业主',ownerType:options.ownerType,signed:'2025-01-06',type:options.type,person:'经办人',phone:'010-12345678',note:''},items:[{model:'SCB13-800/10',qty:'1',unit:'台',totalYuan:'113',note:''}]}}:{complete:true,invoice:{head:{invoiceType:options.invoiceType,code:'123456789012',number:'00000000000000000001',date:'2025-02-01',net:'100',gross:'113',buyer:'测试业主',seller:'测试供应商'},items:[{goods:'设备',model:'SCB13-800/10',unit:'台',qty:'1',price:'100',net:'100',rate:'13%',tax:'13',gross:'113',tags:{}}]}}
  await route.fulfill({json:{choices:[{finish_reason:'stop',message:{content:JSON.stringify(extracted)}}]},headers})
 })
 await btn('全选发票').click()
 await btn('全选合同').click()
 await page.locator('.ai-settings input[type=password]').fill('local-fixture-key')
 await page.locator('.ai-settings textarea').fill('SCB13-800/10')
 const aiPanel=page.locator('.ai-settings')
 await btn('测试连接').click()
 await aiPanel.locator('.connection.connected').waitFor()
 assert.equal(await page.getByLabel('识别模型',{exact:true}).locator('option').count(),2)
 await btn('刷新模型列表').click()
 await aiPanel.locator('.connection.connected').waitFor()
 await page.getByLabel('目标型号',{exact:true}).fill('KYN28A-12、XGN2-12')
 await aiPanel.locator('h2').click()
 await page.waitForFunction(()=>!document.querySelector('.el-message'))
 const layoutResults=[]
 for(const width of [1920,1440,1024,768,386,320]){
  await page.setViewportSize({width,height:1100})
  await aiPanel.scrollIntoViewIfNeeded()
  const geometry=await aiPanel.evaluate(el=>{
   const rect=s=>{const r=el.querySelector(s).getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}}
   const grid=el.querySelector('.ai-grid').getBoundingClientRect(),inputs=[...el.querySelectorAll('.ai-grid input,.ai-grid select')]
   const contained=[...el.querySelectorAll('input,select,textarea,button,.connection')].every(x=>{const r=x.getBoundingClientRect(),p=el.getBoundingClientRect();return r.left>=p.left&&r.right<=p.right})
   return {width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,contained,model:rect('#ai-model'),key:rect('#ai-api-key'),target:rect('#ai-target-models'),grid:{width:grid.width},labels:inputs.every(x=>{const label=el.querySelector('label[for="'+x.id+'"]');return label.getBoundingClientRect().bottom<=x.getBoundingClientRect().top}),textareaFont:getComputedStyle(el.querySelector('textarea')).fontFamily}
  })
  assert(!geometry.overflow,'页面横向溢出 '+width);assert(geometry.contained,'控件超出面板 '+width)
  assert(geometry.labels,'标签应在控件上方 '+width)
  assert.equal(Math.round(geometry.model.height),42);assert.equal(Math.round(geometry.key.height),42)
  assert(geometry.target.height>=92);assert(Math.abs(geometry.target.width-geometry.grid.width)<2)
  if(width>=1024)assert(Math.abs(geometry.model.top-geometry.key.top)<2,'桌面控件应顶端对齐')
  if(width<=700)assert(geometry.key.top>geometry.model.bottom,'窄屏应为单列')
  layoutResults.push(geometry)
  if([1920,768,386].includes(width))await aiPanel.screenshot({path:'artifacts/ai-settings-layout-qa/ai-settings-'+width+'.png'})
 }
 await fs.writeFile('artifacts/ai-settings-layout-qa/layout-results.json',JSON.stringify(layoutResults,null,2))
 await page.getByLabel('目标型号',{exact:true}).fill('')
 assert(await btn('开始 AI 扫描').isDisabled())
 await page.getByLabel('目标型号',{exact:true}).fill('SCB13-800/10')
 assert(await btn('开始 AI 扫描').isEnabled())
 await page.getByLabel('DeepSeek API Key',{exact:true}).fill('')
 assert(await btn('测试连接').isDisabled());assert(await btn('刷新模型列表').isDisabled());assert(await btn('开始 AI 扫描').isDisabled())
 await page.getByLabel('DeepSeek API Key',{exact:true}).fill('local-fixture-key')
 await btn('测试连接').click();await aiPanel.locator('.connection.connected').waitFor()
 await page.setViewportSize({width:1440,height:1100})
 console.log('PASS AI 设置布局 6 种宽度、标签上置、42px 控件、全宽型号框、模型刷新与连接、必填状态及无横向溢出')

 await page.getByLabel('目标型号',{exact:true}).fill('SCB')
 await btn('开始 AI 扫描').click()
 await page.locator('.recognition-results .result-header').filter({hasText:'2 份可导入'}).waitFor()
 await page.getByLabel('目标型号',{exact:true}).fill('OTHER')
 await page.locator('.recognition-results .result-header').filter({hasText:'0 份可导入'}).waitFor()
 await page.getByLabel('目标型号',{exact:true}).fill('SCB')
 await page.locator('.recognition-results .result-header').filter({hasText:'2 份可导入'}).waitFor()
 assert(await btn('确认导入 0 份').isDisabled())
 await page.getByLabel('选择本页可导入记录',{exact:true}).check()
 await page.getByRole('button',{name:/展开识别详情/}).first().click()
 await page.waitForFunction(()=>!document.querySelector('.el-message'))
 for(const width of [1440,386]){
  await page.setViewportSize({width,height:1100})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.locator('.ai-settings').screenshot({path:'artifacts/contract-review-qa/actual-app-'+width+'.png'})
 }
 await page.setViewportSize({width:1440,height:1100})
 console.log('PASS SCB 系列识别、修改目标本地重筛、重新勾选、识别列表及两种宽度截图')
 await btn('确认导入 2 份').click()
 await page.locator('.workspace-status').filter({hasText:'写入 1 条物资明细'}).waitFor()
 await btn('确认导入 2 份').click()
 await page.locator('.workspace-status').filter({hasText:'写入 0 条物资明细'}).waitFor()
 assert.equal(ocrCalls,2);assert.equal(chatCalls,2)
 await page.evaluate(async()=>{
  const lib=await (await navigator.storage.getDirectory()).getDirectoryHandle('新库')
  const {file}=await import('/src/library.ts'),{load}=await import('/src/excel.ts'),{title,tabs,defaults,fields}=await import('/src/model.ts')
  const w=await load(new Uint8Array(await (await file(lib,title)).arrayBuffer())),defs=fields(defaults())
  const text=(s,k,row=2)=>w.getWorksheet(tabs[s]).getCell(row,defs[s].findIndex(f=>f.k===k)+1).text
  if(text(0,'name')!=='实际项目甲采购合同'||text(1,'number')!=='00000000000000000001'||text(2,'spec')!=='SCB13-800/10')throw Error('AI 字段写入不一致')
  if(!text(0,'contractFile').startsWith('01_项目数据/实际项目甲/')||!text(1,'invoiceFile').startsWith('01_项目数据/实际项目甲/'))throw Error('AI 导入项目路径不一致')
  if(text(2,'spec',3))throw Error('重复导入增加了物资明细')
 })
 // Exercise manual review through ProjectWorkspace and the real module worker.
 const contractReview=page.getByRole('region',{name:'合同人工复核',exact:true})
 await contractReview.getByLabel('业主联系人',{exact:true}).fill('复核联系人')
 await contractReview.getByLabel('业主联系电话',{exact:true}).fill('0752-12345678')
 await contractReview.getByLabel('合同名称',{exact:true}).fill('实际项目甲人工复核合同')
 assert(await btn('确认导入 1 份').isEnabled())
 await contractReview.getByRole('button',{name:'确认已复核',exact:true}).click()
 await page.locator('.recognition-row').filter({hasText:'已复核'}).waitFor()
 await btn('确认导入 2 份').click()
 await page.locator('.workspace-status').filter({hasText:'写入 0 条物资明细'}).waitFor()
 await page.evaluate(async()=>{
  const lib=await (await navigator.storage.getDirectory()).getDirectoryHandle('新库')
  const {file}=await import('/src/library.ts'),{load}=await import('/src/excel.ts'),{title,tabs}=await import('/src/model.ts')
  const w=await load(new Uint8Array(await (await file(lib,title)).arrayBuffer()))
  if(w.getWorksheet(tabs[0]).getCell('A2').text!=='实际项目甲采购合同')throw Error('已有人工或非空字段未被保留')
 })
 // Remove only this isolated test workbook's contract data, retaining its attachment link.
 await page.evaluate(async()=>{
  const lib=await (await navigator.storage.getDirectory()).getDirectoryHandle('新库')
  const {file,replace}=await import('/src/library.ts'),{load,output}=await import('/src/excel.ts'),{title,tabs}=await import('/src/model.ts')
  const w=await load(new Uint8Array(await (await file(lib,title)).arrayBuffer()))
  for(let col=1;col<=13;col++)if(col!==12)w.getWorksheet(tabs[0]).getCell(2,col).value=null
  await replace(lib,title,await output(w))
 })
 await btn('确认导入 2 份').click()
 await page.locator('.workspace-status').filter({hasText:'写入 0 条物资明细'}).waitFor()
 await page.evaluate(async()=>{
  const lib=await (await navigator.storage.getDirectory()).getDirectoryHandle('新库')
  const {file}=await import('/src/library.ts'),{load}=await import('/src/excel.ts'),{title,tabs}=await import('/src/model.ts')
  const w=await load(new Uint8Array(await (await file(lib,title)).arrayBuffer())),s=w.getWorksheet(tabs[0])
  if(s.getCell('A2').text!=='实际项目甲人工复核合同'||s.getCell('J2').text!=='复核联系人'||s.getCell('K2').text!=='0752-12345678'||s.getCell('E2').text!=='0.0113')throw Error('人工复核字段或万元金额写入错误')
 })
 await contractReview.getByLabel('合同名称',{exact:true}).fill('实际项目甲采购合同')
 await contractReview.getByRole('button',{name:'确认已复核',exact:true}).click()
 console.log('PASS 合同人工补充、确认已复核、自动勾选、worker 导入复读、万元金额及已有字段保护')

 await page.evaluate(async()=>{
  const lib=await (await navigator.storage.getDirectory()).getDirectoryHandle('新库')
  const {write,dir}=await import('/src/library.ts')
  for(const project of ['列表项目乙','列表项目丙']){
   const base='01_项目数据/'+project
   await dir(lib,base+'/01_合同附件',true)
   for(let i=1;i<=2;i++)await write(lib,base+'/01_合同附件/合同'+i+'.pdf','%PDF-list-fixture')
   for(let i=1;i<=24;i++)await write(lib,base+'/02_发票附件/发票_'+String(i).padStart(2,'0')+'/01_发票附件/'+(i===1?'很长的发票文件名称_供应商年度业绩证明_设备采购项目_完整附件_发票1.pdf':'发票'+i+'.pdf'),'%PDF-list-fixture')
   await write(lib,base+'/02_发票附件/发票_01/02_发票查验截图/查验截图.png','image-list-fixture')
   await write(lib,base+'/02_发票附件/发票_01/03_销售方名称变更证明/名称变更证明.pdf','%PDF-proof-fixture')
  }
 })
 await btn('扫描刷新项目').click()
 await page.waitForFunction(()=>document.querySelectorAll('.attachment-row').length===20)
 const rows=page.locator('.attachment-row'),list=page.locator('.attachment-list')
 assert.match(await page.locator('.attachment-list-info').innerText(),/60 个文件/)
 await page.getByRole('checkbox',{name:'选择本页合同和发票',exact:true}).check()
 const firstPageSelected=await page.locator('.document-check input:checked').count()
 assert(firstPageSelected>0)
 await page.locator('.attachment-table-scroll').evaluate(el=>el.scrollTop=el.scrollHeight)
 const sticky=await page.locator('.attachment-table-scroll').evaluate(el=>Math.abs(el.querySelector('th').getBoundingClientRect().top-el.getBoundingClientRect().top)<3)
 assert(sticky,'内部滚动时表头应固定')
 await page.getByRole('button',{name:'下一页附件',exact:true}).click()
 assert.equal(await page.locator('.attachment-table-scroll').evaluate(el=>el.scrollTop),0)
 await rows.locator('input').first().check()
 await page.getByRole('button',{name:'上一页附件',exact:true}).click()
 assert.equal(await page.locator('.document-check input:checked').count(),firstPageSelected)
 await page.getByLabel('筛选所属项目',{exact:true}).selectOption('01_项目数据/列表项目乙')
 assert.match(await page.locator('.attachment-list-info').innerText(),/28 个文件/)
 assert.equal(await page.locator('.attachment-page-number').innerText(),'1 / 2')
 await page.getByLabel('筛选附件类型',{exact:true}).selectOption('2')
 assert.equal(await rows.count(),1);assert.match(await rows.innerText(),/查验截图/)
 assert.equal(await rows.locator('input').count(),0)
 await page.getByLabel('筛选附件类型',{exact:true}).selectOption('')
 await page.getByRole('searchbox',{name:'搜索附件',exact:true}).fill('发票2.pdf')
 assert.equal(await rows.count(),1)
 await rows.getByRole('button').click()
 assert.match(await page.locator('.attachment-path-row code').innerText(),/列表项目乙\/02_发票附件\/发票_02\/01_发票附件\/发票2.pdf/)
 await page.getByRole('searchbox',{name:'搜索附件',exact:true}).fill('没有任何匹配附件')
 assert.equal(await rows.count(),0)
 await btn('清除筛选').click();assert.equal(await rows.count(),20)
 await page.getByLabel('每页条数',{exact:true}).selectOption('50');assert.equal(await rows.count(),50)
 await page.getByRole('button',{name:'下一页附件',exact:true}).click();assert.equal(await rows.count(),10)
 await page.getByLabel('每页条数',{exact:true}).selectOption('100');assert.equal(await rows.count(),60)
 await page.getByLabel('每页条数',{exact:true}).selectOption('20');assert.equal(await rows.count(),20)
 await btn('清除选择').click()
 await page.waitForFunction(()=>!document.querySelector('.el-message'))
 await page.setViewportSize({width:1440,height:1100})
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.locator('.project-workspace').screenshot({path:'artifacts/attachment-list-qa/list-desktop.png'})
 await page.setViewportSize({width:386,height:865})
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 assert(await list.evaluate(el=>el.scrollWidth<=el.clientWidth))
 await page.locator('.project-workspace').screenshot({path:'artifacts/attachment-list-qa/list-mobile.png'})
 await page.getByRole('searchbox',{name:'搜索附件',exact:true}).fill('很长的发票文件名称')
 assert.equal(await rows.count(),2)
 await rows.first().getByRole('button').click()
 assert.match(await page.locator('.attachment-path-row code').innerText(),/很长的发票文件名称/)
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 console.log('PASS 附件列表 60 文件、四类附件、搜索、项目与类型筛选、20/50/100 分页、跨页勾选、固定表头、展开路径与桌面窄屏')

 assert.deepEqual(errors,[])
 console.log('PASS 本地模拟 AI 接口，网页识别预览、合同与发票及明细导入、完整路径及重复导入')
 console.log('PASS 网页唯一同步按钮无需勾选写入四类附件路径、旧路径修复、备份及重复同步，桌面及窄屏通过')
 console.log('PASS 需重新授权的失效入口转到有效资料库；无页面异常')
 console.log('PASS 新库省去根目录四类附件、目录图例桌面与窄屏、旧空目录清理及样例复制后扫描')
}catch(error){for(const p of browser?.contexts().flatMap(c=>c.pages())||[]){console.error('FAILURE UI',await p.locator('.workspace-status, .workspace-error, .banner.err').allTextContents());await p.screenshot({path:'artifacts/library-qa/failure.png',fullPage:true})}throw error}finally{await browser?.close();await server.close()}
