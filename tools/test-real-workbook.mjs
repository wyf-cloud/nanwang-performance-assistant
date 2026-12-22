import {audit} from '../src/library.ts'
import {defaults} from '../src/model.ts'
import {summary,totals} from '../src/excel.ts'
import {local} from './local.ts'
const rootPath='C:/Users/wyfhw/Desktop/新建文件夹 (4)/南网2027年度业绩资料库'
const c=defaults()
const result=await audit(local(rootPath),c,msg=>console.log('[progress]',msg))
console.log(JSON.stringify({pass:result.pass,book:result.book,id:result.id,hash:result.hash,rows:result.rows.map(x=>x.length),attachments:result.attachments.length,totals:totals(result),summary:summary(result),issues:result.issues.slice(0,50)},null,2))
