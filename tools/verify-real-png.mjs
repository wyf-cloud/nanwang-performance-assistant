import fs from 'node:fs/promises'
import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
const root='C:/Users/wyfhw/Desktop/新建文件夹 (4)/南网2027年度业绩资料库'
const files=['01_项目数据/XXX项目1/02_发票附件/发票_01/02_发票查验截图/微信图片_20250314191310.png','01_项目数据/大理项目/02_发票附件/发票_01/02_发票查验截图/微信图片_20250314200222.png','01_项目数据/昆明项目/02_发票附件/发票_01/02_发票查验截图/微信图片_20250314190549.png']
const browserPath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)||chromium.executablePath()
const browser=await chromium.launch({headless:true,executablePath:browserPath})
try{
 const page=await browser.newPage()
 const out=[]
 for(const rel of files){const bytes=await fs.readFile(root+'/'+rel);const r=await page.evaluate(async ({bytes,rel})=>{const f=new File([new Uint8Array(bytes)],rel);try{const im=await createImageBitmap(f);const result={ok:true,width:im.width,height:im.height};im.close();return result}catch(e){return {ok:false,error:String(e)}}},{bytes:[...bytes],rel});out.push({rel,...r})}
 console.log(JSON.stringify({browserPath,out},null,2))
}finally{await browser.close()}
