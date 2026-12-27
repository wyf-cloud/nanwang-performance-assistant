import {it,expect} from 'vitest'
import {template,output,load} from '../src/excel'
import {sampleConfig,blank,tabs,units} from '../src/model'
import {validate} from '../src/check'
import {buildJobs,execute,type Port} from '../src/jobs'
import {digest} from '../src/library'
it('1000张发票、3000条明细；单个末尾错误阻断其他品类',async()=>{
 const c=sampleConfig(),w=await template(c);c.supplier='天辰电气有限公司';const [h,v,m]=tabs.map(n=>w.getWorksheet(n)!);
 const row=(s:typeof h,i:number,a:any[])=>{s.getRow(i).values=a}
 for(let i=1;i<=100;i++){const id=String(i).padStart(4,'0');row(h,i+1,['销售合同'+i,'型号1',30,'面',0.339,'南网业绩',c.owners[0],'电力公司','2025-01-15','王飞','13800000000','HT'+id+'/','',Object.keys(units)[63+i%2]])}
 for(let i=1;i<=1000;i++){const id=Math.ceil(i/10),number=String(i).padStart(20,'0');row(v,i+1,['数电发票(不含发票代码)','',number,'2025-02-10',{formula:'IF(D'+(i+1)+'="","",IF(ISNUMBER(D'+(i+1)+'),YEAR(D'+(i+1)+'),LEFT(D'+(i+1)+',4)))'},300,339,'电力公司',c.supplier,'HT'+String(id).padStart(4,'0')+'/'+i+'.pdf',i+'.png']);for(let l=0;l<3;l++){const ix=(i-1)*3+l+1;row(m,ix+1,[number,'开关柜','型号1','面',1,100,100,'13%',13,113,'10kV'])}}
 const bytes=await output(w),start=performance.now(),book=await load(bytes),o=blank();validate(book,c,o);console.log('实测千票、三千明细：工作簿解析及逻辑检查',Math.round(performance.now()-start),'ms');expect(o.issues.slice(0,2)).toEqual([]);expect(o.rows[3]).toHaveLength(3000)
 book.getWorksheet(tabs[2])!.getCell('D3001').value=123;const bad=blank();validate(book,c,bad);expect(bad.issues.some(x=>x.cell==='D3001')).toBe(true);expect(()=>buildJobs(bad,Object.keys(units)[63])).toThrow(/预检/)
},30000)
