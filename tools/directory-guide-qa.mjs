import {createServer} from 'vite'
import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'

const out='artifacts/directory-steps-qa'
await fs.mkdir(out,{recursive:true})
const server=await createServer({server:{host:'127.0.0.1',port:0,open:false,hmr:false}})
const widths=[1920,1440,1280,1171,1024,768,590,430,386,360,320,285]
let browser
const results=[]
try{
 await server.listen()
 const executablePath=existsSync(chromium.executablePath())?chromium.executablePath():'C:/Program Files/Google/Chrome/Application/chrome.exe'
 browser=await chromium.launch({executablePath})
 const page=await browser.newPage({viewport:{width:1920,height:1050}})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto(server.resolvedUrls.local[0])
 const guide=page.locator('.directory-guide'),list=guide.locator('.directory-instructions'),steps=list.locator(':scope > li')
 await guide.waitFor({timeout:12000})
 await page.evaluate(()=>document.fonts.ready)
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
 const captions=await list.locator('h3').allTextContents()
 for(const width of widths){
  await page.setViewportSize({width,height:1050})
  const result=await list.evaluate(el=>({
   width:innerWidth,
   overflowingElements:[el,...el.querySelectorAll('li,figure,.branch,.item,h3,p')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>({tag:e.tagName,className:e.className,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth})),
   pageOverflows:document.documentElement.scrollWidth>innerWidth
  }))
  assert.deepEqual(result.overflowingElements,[],`Content overflow at ${width}px`)
  assert.equal(result.pageOverflows,false,`Page overflow at ${width}px`)
  results.push(result)
  if([1920,1440,1171,386,320].includes(width))await guide.screenshot({path:`${out}/guide-${width}.png`})
  if([1920,386,320].includes(width))await list.screenshot({path:`${out}/steps-${width}.png`})
  console.log(`PASS ${width}px — five illustrated steps, no content or page overflow`)
 }
 assert.deepEqual(errors,[])
 await fs.writeFile(`${out}/results.json`,JSON.stringify({captions,results,pageErrors:errors},null,2))
}finally{
 await browser?.close()
 await server.close()
}
