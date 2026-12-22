import {createServer} from 'vite'
import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
const qa='artifacts/note-length-qa'
const server=await createServer({server:{host:'127.0.0.1',port:0,open:false,hmr:false}})
let browser
try {
 await fs.mkdir(qa,{recursive:true})
 await server.listen()
 const executable=chromium.executablePath()
 browser=await chromium.launch({headless:true,executablePath:existsSync(executable)?executable:'C:/Program Files/Google/Chrome/Application/chrome.exe'})
 const page=await browser.newPage({viewport:{width:1440,height:1100}})
 const errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 await page.goto(server.resolvedUrls.local[0])
 await page.locator('.welcome').waitFor()
 await page.evaluate(async()=>{
  const {mountRecognitionQA}=await import('/tools/recognition-harness.ts')
  mountRecognitionQA()
  const record=window.recognitionQA.records.value[6]
  record.extracted.contract.head.note='合'.repeat(150)
  record.extracted.contract.items[0].note='物'.repeat(100)
 })
 await page.getByLabel('搜索识别结果',{exact:true}).fill('合同_007')
 await page.getByRole('button',{name:/展开识别详情/}).click()
 const editor=page.getByRole('region',{name:'合同人工复核',exact:true})
 const note=editor.getByLabel('备注',{exact:true})
 assert.equal(await note.getAttribute('maxlength'),'200')
 const generated=await note.inputValue()
 assert.equal(generated.length,200)
 assert(generated.endsWith('…'))
 assert.match(await editor.locator('.review-note-count').innerText(),/200 \/ 200/)
 assert.equal(await page.evaluate(()=>window.recognitionQA.records.value[6].extracted.contract.items[0].note.length),100)
 await editor.getByLabel('业绩类型',{exact:true}).selectOption({label:'南网业绩'})
 await editor.getByLabel('业主单位类别',{exact:true}).selectOption({label:'民营企业(私营企业)'})
 await editor.getByLabel('业主联系人',{exact:true}).fill('张三')
 await editor.getByLabel('业主联系电话',{exact:true}).fill('0752-12345678')
 await note.fill('备'.repeat(201))
 assert.equal((await note.inputValue()).length,200)
 await editor.getByRole('button',{name:'确认已复核',exact:true}).click()
 assert.match(await page.locator('.recognition-row').innerText(),/已复核/)
 // Simulate an existing historical draft containing an over-limit note.
 await page.evaluate(()=>{
  const record=window.recognitionQA.records.value[6]
  record.contractReview.values.note='备'.repeat(201)
  record.contractReview.confirmed=false
  record.contractReview.confirmedAt=''
  record.status='review'
  record.reason='备注超过 200 字符，请修改后重新确认已复核。'
 })
 await editor.getByRole('button',{name:'确认已复核',exact:true}).click()
 assert.equal(await note.getAttribute('aria-invalid'),'true')
 assert.match(await editor.locator('small.review-error').innerText(),/201.*200/)
 assert.equal(await page.evaluate(()=>window.recognitionQA.records.value[6].contractReview.confirmed),false)
 await editor.locator('.review-sheet-scroll').evaluate(element=>element.scrollLeft=element.scrollWidth)
 await page.locator('.recognition-scroll').evaluate(element=>element.scrollTop=element.scrollHeight)
 await page.locator('.qa-panel').screenshot({path:qa+'/note-over-limit.png'})
 await note.fill('备'.repeat(200))
 await editor.getByRole('button',{name:'确认已复核',exact:true}).click()
 assert.equal(await page.evaluate(()=>window.recognitionQA.records.value[6].contractReview.confirmed),true)
 await page.locator('.recognition-scroll').evaluate(element=>element.scrollTop=element.scrollHeight)
 await page.locator('.qa-panel').screenshot({path:qa+'/note-200-accepted.png'})
 assert.deepEqual(errors,[])
 const result={passed:true,generatedMergedLength:generated.length,generatedEndsWithEllipsis:generated.endsWith('…'),inputMaxLength:200,paste201LimitedTo:200,historical201Blocked:true,corrected200Accepted:true,originalExtractionPreserved:true,pageErrors:errors,platformWrites:0}
 await fs.writeFile(qa+'/browser-results.json',JSON.stringify(result,null,2))
 console.log(JSON.stringify(result,null,2))
} finally {
 await browser?.close()
 await server.close()
}
