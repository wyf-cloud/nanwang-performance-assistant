import {createServer} from 'vite'
import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
const qa='artifacts/contract-review-qa',server=await createServer({server:{host:'127.0.0.1',port:0,open:false,hmr:false}})
let browser
try{
 await fs.mkdir(qa,{recursive:true});await server.listen();const bin=chromium.executablePath();browser=await chromium.launch({headless:true,executablePath:existsSync(bin)?bin:'C:/Program Files/Google/Chrome/Application/chrome.exe'})
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(server.resolvedUrls.local[0]);await page.locator('.welcome').waitFor()
 const result=await page.evaluate(async()=>{const {mountRecognitionQA}=await import('/tools/recognition-harness.ts');return mountRecognitionQA()})
 assert.equal(result.count,65);assert.equal(await page.locator('.recognition-row').count(),20)
 await page.getByLabel('搜索识别结果',{exact:true}).fill('合同_001')
 const autoCompleteContract=page.locator('.recognition-row')
 assert.match(await autoCompleteContract.innerText(),/待复核/)
 assert(await autoCompleteContract.getByRole('checkbox').isDisabled())
 await page.getByRole('button',{name:/展开识别详情/}).click()
 const autoCompleteEditor=page.getByRole('region',{name:'合同人工复核',exact:true})
 assert.match(await autoCompleteEditor.innerText(),/待补充或修正/)
 assert(await autoCompleteEditor.locator('[aria-invalid="true"]').count()>0)
 assert(await autoCompleteEditor.locator('input[placeholder^="待补充："],textarea[placeholder^="待补充："]').count()>0)
 await page.getByLabel('搜索识别结果',{exact:true}).fill('')
 await page.getByLabel('搜索识别结果',{exact:true}).fill('发票_002')
 const failedRow=page.locator('.recognition-row')
 assert.match(await failedRow.innerText(),/识别失败/)
 await page.getByRole('button',{name:/展开识别详情/}).click()
 await page.getByRole('button',{name:'重新识别此文件',exact:true}).click()
 assert.equal(await page.evaluate(()=>window.recognitionQA.retries.value.length),1)
 assert.match(await page.locator('.recognition-detail').innerText(),/重新识别此文件/)
 await page.getByLabel('搜索识别结果',{exact:true}).fill('')
 await page.getByLabel('选择本页可导入记录',{exact:true}).check();const first=await page.evaluate(()=>window.recognitionQA.selected.value.length);assert(first>0&&first<20)
 await page.getByRole('button',{name:'下一页',exact:true}).click();await page.getByLabel('选择本页可导入记录',{exact:true}).check();assert(await page.evaluate(()=>window.recognitionQA.selected.value.length)>first)
 await page.getByRole('button',{name:'上一页',exact:true}).click();assert(await page.getByLabel('选择本页可导入记录',{exact:true}).isChecked())
 await page.getByLabel('筛选识别状态').selectOption('review');assert(await page.locator('.recognition-row').count()>0);assert.equal(await page.locator('.recognition-row input:enabled').count(),0)
 await page.getByLabel('搜索识别结果').fill('SCB');assert(await page.locator('.recognition-row').count()>0)
 await page.getByLabel('搜索识别结果').fill('不存在');assert.equal(await page.locator('.recognition-row').count(),0);assert(await page.locator('.result-empty').isVisible())
 await page.getByLabel('搜索识别结果').fill('');await page.getByLabel('筛选识别状态').selectOption('no-match');await page.getByRole('button',{name:/展开识别详情/}).first().click();assert.match(await page.locator('.recognition-detail').first().innerText(),/OTHER-100/)
 await page.getByLabel('筛选识别状态').selectOption('');await page.getByLabel('筛选识别类型').selectOption('invoice');await page.getByLabel('搜索识别结果').fill('24532000000000000004');assert.equal(await page.locator('.recognition-row').count(),1)
 await page.getByLabel('搜索识别结果').fill('');await page.getByLabel('筛选识别类型').selectOption('');await page.getByLabel('识别结果每页条数').selectOption('50');assert.equal(await page.locator('.recognition-row').count(),50);await page.getByLabel('识别结果每页条数').selectOption('100');assert.equal(await page.locator('.recognition-row').count(),65);await page.getByLabel('识别结果每页条数').selectOption('20')
 await page.getByRole('button',{name:/展开识别详情/}).first().click();await page.getByRole('button',{name:/确认导入/}).click();assert.equal(await page.evaluate(()=>window.recognitionQA.imports.value),1)
 const layouts=[]
 for(const width of [1920,1440,1024,768,386,320]){
  await page.setViewportSize({width,height:1000});await page.locator('.recognition-results').scrollIntoViewIfNeeded()
  const layout=await page.evaluate(()=>{const scroll=document.querySelector('.recognition-scroll'),r=scroll.getBoundingClientRect(),head=document.querySelector('.recognition-table>thead');scroll.scrollTop=200;return {width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,scrollWidth:scroll.scrollWidth,clientWidth:scroll.clientWidth,internalScroll:scroll.scrollHeight>scroll.clientHeight,sticky:getComputedStyle(head).position==='sticky',bounds:r.width}})
  assert(!layout.overflow,'page overflow '+width);assert(layout.internalScroll);assert(layout.sticky);layouts.push(layout)
  await page.locator('.recognition-scroll').evaluate(el=>{el.scrollTop=0;el.scrollLeft=0})
  if([1440,386].includes(width))await page.locator('.qa-panel').screenshot({path:qa+'/recognition-list-'+width+'.png'})
 }
 await page.evaluate(()=>window.recognitionQA.refilter(['OTHER']));assert.equal(await page.getByRole('button',{name:'确认导入 0 份',exact:true}).isDisabled(),true);assert.equal(await page.locator('.recognition-row').count(),20)
 assert.deepEqual(errors,[]);await fs.writeFile(qa+'/list-layout-results.json',JSON.stringify({records:65,layouts,errors,passed:true},null,2));console.log('PASS 识别列表 65 文件，搜索、状态与类型筛选、分页、跨页勾选、全部明细展开、导入事件及六种宽度')
}finally{await browser?.close();await server.close()}
