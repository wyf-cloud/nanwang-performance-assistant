import {defaultTiming,timingSummary} from './recognition-timing'
import {normalizeRows} from './relations'
import {NOTE_MAX_LENGTH} from './note-limit'
import Excel from 'exceljs'
import {guide,guideOwner,dict,fields,version,ruleVersion,tabs,units,idOK,lengths,prefixes,mask,addError,sampleRows,categoryNames,unitOptions,normalizeConfig,dropdownConfigProblems,title,projectDataDir,dirs,sampleAttachmentPath,type Result,type Config,type Field,type Row,type Issue} from './model'
const navy='153B53',teal='006F66',orange='9D551E',pale='E0EFF7',white='FFFFFF'
const fill=(color:string):Excel.Fill=>({type:'pattern',pattern:'solid',fgColor:{argb:'FF'+color}})
function label(c:Excel.Cell,color=navy,fg=white,bold=true,size=11){c.fill=fill(color);c.font={name:'微软雅黑',size,bold,color:{argb:'FF'+fg}};c.alignment={vertical:'middle',wrapText:true,indent:1}}
export function grid(w:Excel.Workbook,name:string,headers:string[],color=navy){
 const s=w.addWorksheet(name,{properties:{tabColor:{argb:'FF'+color},defaultRowHeight:23},views:[{state:'frozen',xSplit:1,ySplit:1,showGridLines:false}]});s.addRow(headers);s.getRow(1).height=36
 headers.forEach((h,i)=>{const col=s.getColumn(i+1);col.width=Math.max(18,h.length*2+6);label(s.getCell(1,i+1),color)})
 s.autoFilter={from:{row:1,column:1},to:{row:1,column:headers.length}};return s
}
export function output(w:Excel.Workbook){return w.xlsx.writeBuffer().then(x=>new Uint8Array(x))}
export async function load(buf:Uint8Array){const w=new Excel.Workbook();await w.xlsx.load(buf as any);return w}
function auto(_key:string,r:number){return `IF(D${r}="","",IF(ISNUMBER(D${r}),YEAR(D${r}),LEFT(D${r},4)))`}
function columnName(n:number){let out='';while(n){n--;out=String.fromCharCode(65+n%26)+out;n=Math.floor(n/26)}return out}
// Both the workbook and preflight use this ordered dictionary. Never concatenate
// choices into an Excel list literal: labels can contain commas and exceed 255 chars.
export function dictionary(c:Config,fs=fields(c)){
 const cats=categoryNames(c),preferred=cats.map(cat=>{const a=unitOptions(c,cat);return a.includes(units[cat])?units[cat]:a.length===1?a[0]:''})
 const headers:string[]=[],columns:string[][]=[],formula=new Map<string,string>(),mixed=new Set<string>()
 function add(name:string,values:string[]){headers.push(name);columns.push(values);return columnName(headers.length)}
 const range=(l:string,start:number,length:number)=>`'基础字典'!$${l}$${start}:$${l}$${start+length-1}`
 for(const f of [{k:"cat",listKey:"申报品类",choices:cats},...fs[0],...fs[1]])if(f.listKey&&f.choices){
  const col=add(f.listKey,f.choices)
  if(f.choices.length)formula.set(f.k,`INDIRECT("${range(col,2,f.choices.length)}")`)
  if(f.k==='cat')add('计量单位',preferred)
 }
 const multi=fs[0].some(f=>f.k==='cat')
 const selected=`INDIRECT("'填写说明'!$B$3")`
 const contractCat=multi?`IF($N2="",${selected},$N2)`:selected
 // Detail rows carry no contract fields. Multi-category candidate lists are
 // combined here, then preflight checks each row against its actual category.
 const detailCat=selected
 function perCategory(key:string,name:string,groups:string[][],lookup:string){
  if(!groups.some(a=>a.length))return
  if(multi&&key!=='unit'){groups=groups.map(()=>[...new Set(groups.flat())])}
  const values:string[]=[],l=add(name,values),seen=new Map<string,string>()
  const refs=groups.map(a=>{if(!a.length)return '';const signature=JSON.stringify(a);if(!seen.has(signature)){seen.set(signature,range(l,values.length+2,a.length));values.push(...a)}return seen.get(signature)!})
  if(refs.every(x=>x===refs[0]))formula.set(key,`INDIRECT("${refs[0]}")`)
  else {
   const refCol=add(name+' · 引用',refs)
   formula.set(key,`INDIRECT(VLOOKUP(${lookup},INDIRECT("'基础字典'!$A$2:$${refCol}$${cats.length+1}"),${headers.length},FALSE))`)
  }
 }
 perCategory('unit','计量单位选项',cats.map(cat=>unitOptions(c,cat)),contractCat)
 const detailGroups=cats.map(cat=>c.categories[cat]?.detailUnits||[])
 if(detailGroups.some(a=>!a.length))mixed.add('detailUnit')
 perCategory('detailUnit','发票明细单位',detailGroups,detailCat)
 for(const f of fs[2].filter(f=>f.k.startsWith('tag:'))){
  const defs=cats.map(cat=>c.categories[cat]?.tags.find(t=>t.name===f.n))
  if(defs.some(t=>t&&t.type!=='选项'))mixed.add(f.k)
  perCategory(f.k,'标签选项：'+f.n,defs.map(t=>t?.type==='选项'?t.options:[]),detailCat)
 }
 const codeType=add('发票代码规则 · 类型',c.dictionaries.invoiceTypes)
 const codeRule=add('发票代码规则 · 要求',c.dictionaries.invoiceTypes.map(t=>c.dictionaries.invoiceCodePresence[t]||''))
 const codeLength=add('发票代码规则 · 位数',c.dictionaries.invoiceCodeLengths.map(String))
 return {headers,columns,formula,mixed,cats,preferred,codeType,codeRule,codeLength}
}
export async function template(config:Config,isSample=false){
 const c=normalizeConfig(config),fs=fields(c),lists=dictionary(c,fs),w=new Excel.Workbook();w.creator='南网业绩助手';w.subject=isSample?'DEMO':'正式';w.calcProperties.fullCalcOnLoad=true
 const ruleCount=Math.max(1,c.dictionaries.invoiceTypes.length),lengthCount=Math.max(1,c.dictionaries.invoiceCodeLengths.length)
 w.definedNames.add(`'基础字典'!$${lists.codeType}$2:$${lists.codeRule}$${ruleCount+1}`,'NW_InvoiceCodeRules')
 w.definedNames.add(`'基础字典'!$${lists.codeLength}$2:$${lists.codeLength}$${lengthCount+1}`,'NW_InvoiceCodeLengths')
 const codeValidation='IFERROR(IF(VLOOKUP($A2,NW_InvoiceCodeRules,2,0)="不适用",B2="",IF(B2="",VLOOKUP($A2,NW_InvoiceCodeRules,2,0)<>"必填",AND(ISTEXT(B2),TEXT(--B2,REPT("0",LEN(B2)))=B2,ISNUMBER(MATCH(LEN(B2),NW_InvoiceCodeLengths,0))))),FALSE)'
 const intro=w.addWorksheet(guide,{views:[{showGridLines:false}]});intro.getColumn(1).width=24;intro.getColumn(2).width=102
 const defaultCat=lists.cats.length===1?lists.cats[0]:isSample?(!c.categoryChoices?.length&&lists.cats.includes(Object.keys(units)[63])?Object.keys(units)[63]:lists.cats[0]):''
 const instructions=[['南网业绩助手',isSample?'填写样例  /  仅供参考，不可导入':'供应商业绩申报总表  /  '+c.batch],['模板标记',`NW:${version}:${isSample?'DEMO':'DATA'}`],['申报品类 ↓',defaultCat],
 ['01   合同信息','先在上方选择品类。每份合同一行，金额填万元，销售数量不带单位。'+(fs[0].length>13?'跨品类时可展开 N 列单独选择。':'')],
 ['02   发票信息','纸质票及含代码电子票填 B 列代码，数电票留空。C 列填号码，代码和号码均用文本。每票一行，金额填元。'],
 ['03   发票物资明细','每条明细一行，填写对应的发票号码，程序按发票号码关联发票，明细行可以不按发票顺序填写。发票按项目及购买方关联合同，对应多份合同时需核对归属。税率示例：13%。'],
 ['04   附件','项目统一放在 01_项目数据/项目名称/ 下，合同直接放在 01_合同附件；02_发票附件 下按 发票_01、发票_02 分组，每组包含发票、查验截图、更名证明三个目录。填写相对于资料库根目录的路径，多个文件用分号隔开。'],
 ['05   检查','黄色为必填，蓝色为自动计算，日期格式为 YYYY-MM-DD。保存并关闭工作簿后在助手中预检。'],
 ['下拉选项','下拉选项已内置，可直接选择，也可复制粘贴覆盖。整表预检按字典值匹配，不按下拉规则本身拦截。旧版资料库沿用已保存的选项；需要更新模板时使用资料工作台的迁移模板，并核对副本。']]
 instructions.forEach((a,i)=>{const r=intro.addRow(a);r.height=i===0?52:i===4||i===5?60:42;label(r.getCell(1),i===0?navy:i===10?'FFF2CA':i===11?pale:'E2F2F0',i===0?white:navy);label(r.getCell(2),i===0?navy:i%2?'F1F6F8':white,i===0?white:navy,i===0,i===0?16:11)})
 const selector=intro.getCell('B3');selector.fill=fill('FFF2CA');selector.protection={locked:false};selector.dataValidation={type:'list',formulae:[lists.formula.get('cat')!],showErrorMessage:false,error:'请从列表选择申报品类'}
 const ex=sampleRows(c,true)
 if(isSample)for(const [sheetIndex,key,category] of [[0,'contractFile',0],[1,'invoiceFile',1],[1,'screenFile',2],[1,'proofFile',3]] as const){const col=fs[sheetIndex].findIndex(f=>f.k===key);for(const row of ex[sheetIndex])if(col>=0&&row[col])row[col]=sampleAttachmentPath(category,ex[sheetIndex].indexOf(row)+1)}
 if(isSample){const owner=fs[0].findIndex(f=>f.k==='owner'),buyer=fs[1].findIndex(f=>f.k==='buyer');ex[0][1][owner]='示例电力乙有限公司';ex[1][2][buyer]='示例电力乙有限公司'}
 const {headers:dictionaryHeaders,columns:dictionaryColumns}=lists
 for(let i=0;i<fs.length;i++){
 const s=grid(w,tabs[i],fs[i].map(f=>(f.required?'*':'')+f.n),i===0?navy:i===1?teal:orange)
 if(isSample)ex[i].forEach(a=>s.addRow(a.map((v,j)=>v===''?null:fs[i][j].t==='日期'?new Date(String(v)):v)));s.properties.outlineLevelCol=1;s.views=[{state:'frozen',xSplit:2,ySplit:1,showGridLines:true}]
 fs[i].forEach((f,j)=>{
 const col=s.getColumn(j+1),hd=s.getCell(1,j+1);hd.note=f.help;if(f.k==='cat'){col.outlineLevel=1;col.hidden=true;s.autoFilter={from:{row:1,column:1},to:{row:1,column:j}}}
 if(f.required)hd.font={...hd.font,color:{argb:'FFFFE9A6'}}
 col.width=Math.max(col.width!,['owner','seller','buyer','name','cat','invoiceType','goods'].includes(f.k)?40:f.k==='number'?30:f.t==='附件'?31:f.k==='contract'?40:18)
 if(f.choices?.length)col.width=Math.max(col.width!,Math.min(64,Math.max(...f.choices.map(v=>v.length))*2+6))
 const numeric=['金额','税额','数量','单价','税率','条数'].includes(f.t)
 const numFmt=f.k==='total'||f.t==='金额'||f.t==='税额'?'#,##0.############':f.t==='税率'?'0.00%':f.t==='日期'?'yyyy-mm-dd':numeric||f.t==='自动'?'General':'@'
 const letter=col.letter,ref=letter+'2';const dv:any={allowBlank:!f.required,showErrorMessage:true,errorTitle:'格式不符',error:f.help,showInputMessage:true,promptTitle:f.n.slice(0,30),prompt:f.help}
 const key=listKey(i,f),source=lists.formula.get(key)
 if(source&&source.length>255)throw Error(f.n+' 的下拉公式过长，请检查品类及标签配置')
 if(source)Object.assign(dv,{type:'list',formulae:[source],errorStyle:'warning',showErrorMessage:false})
 else if(f.t==='字典')Object.assign(dv,{type:'custom',formulae:[`${ref}=""`],errorStyle:'stop',error:'请更新助手，再生成空白总表或迁移模板'})
 else if(f.k==='note')Object.assign(dv,{type:'textLength',operator:'lessThanOrEqual',formulae:[NOTE_MAX_LENGTH],errorStyle:'stop',error:'备注最多 '+NOTE_MAX_LENGTH+' 字符，请缩短后填写'})
 else if(f.t==='税率')Object.assign(dv,{type:'custom',formulae:[`OR(AND(ISNUMBER(${ref}),${ref}>=0,${ref}<=1,${ref}=ROUND(${ref},2)),${ref}="免税",${ref}="零税率",${ref}="不征税")`],errorStyle:'stop',error:'税率数值最多保留2位小数，或填写免税、零税率、不征税'})
 else if(f.t==='条数')Object.assign(dv,{type:'whole',operator:'between',formulae:[1,5000]})
 else if(numeric){
  const integerCategories=lists.cats.filter(cat=>c.categories[cat]?.integer===true)
  const categoryRef=i===0&&fs[0].some(x=>x.k==='cat')?`IF($N2="",'填写说明'!$B$3,$N2)`:`'填写说明'!$B$3`
  const integerQty= f.t==='数量' && integerCategories.length>0
    ? `IF(OR(${integerCategories.map(cat=>`${categoryRef}="${cat.replaceAll('"','""')}"`).join(',')}),0,12)`
    : '12'
  const precision=f.k==='price'?4:f.k==='total'?6:f.t==='数量'?integerQty:f.t==='金额'||f.t==='税额'?2:null
  const checks=[`ISNUMBER(${ref})`,`${ref}${f.t==='税额'?'>=':'>'}0`]
  if(precision!==null)checks.push(`${ref}=ROUND(${ref},${precision})`)
  Object.assign(dv,{type:'custom',formulae:[`AND(${checks.join(',')})`],errorStyle:'stop',error:precision===null?f.help:f.t==='数量'?'数量按品类要求填写整数或最多12位小数':f.n+'最多保留'+precision+'位小数'})
 }
 else if(f.t==='日期')Object.assign(dv,{type:'date',operator:'between',formulae:[new Date('1900-01-01'),new Date('2099-12-31')]})
 else if(f.k==='code')Object.assign(dv,{type:'custom',allowBlank:false,formulae:[codeValidation]})
 else if(['号码','电话','编号'].includes(f.t))Object.assign(dv,{type:'custom',formulae:[`ISTEXT(${ref})`]})
 if(dv.type)(s as any).dataValidations.add(`${ref}:${letter}5001`,dv)
 if(i===1&&f.k==='code')s.addConditionalFormatting({ref:`${ref}:${letter}5001`,rules:[{type:'expression',priority:100,formulae:['AND($A2<>"",IFERROR(VLOOKUP($A2,NW_InvoiceCodeRules,2,FALSE)="必填",FALSE))'],style:{fill:fill('FFF7DA')}},{type:'expression',priority:101,formulae:['IFERROR(VLOOKUP($A2,NW_InvoiceCodeRules,2,FALSE)="不适用",FALSE)'],style:{fill:fill('EDF0F2')}}]})
 if(i===1&&f.k==='number')s.addConditionalFormatting({ref:`${ref}:${letter}5001`,rules:[{type:'expression',priority:j+1,formulae:[`AND(${ref}<>"",SUMPRODUCT(--($${letter}$2:$${letter}$5001=${ref}))>1)`],style:{fill:fill('FFCBC9')}}]})
 // A column style also covers pasted rows after the formatted preview area.
 const head = {...hd.style}; col.fill=fill(f.t==='自动'?pale:f.required?'FFF7DA':white);hd.style=head
 for(let r=2;r<=(isSample?ex[i].length+1:f.t==='自动'?1001:101);r++){
 const x=s.getCell(r,j+1);x.numFmt=numFmt;x.fill=fill(f.t==='自动'?pale:f.required?'FFF7DA':white);x.protection={locked:f.t==='自动'}
 if(f.t==='自动'){const result=isSample?2025:undefined;x.value={formula:auto(f.k,r),result}}
 }
 const h={...hd.style};col.numFmt=numFmt;col.protection={locked:f.t==='自动'};hd.style=h
 })
 }
 const d=grid(w,dict,dictionaryHeaders,'627786')
 const count=Math.max(...dictionaryColumns.map(a=>a.length))
 for(let i=0;i<count;i++){
  // An explicit empty default avoids Excel turning a blank VLOOKUP result into 0.
  d.addRow(dictionaryColumns.map((a,index)=>dictionaryHeaders[index]==='发票代码规则 · 位数'&&a[i]?Number(a[i]):index===1&&i<a.length?a[i]:a[i]||null))
 }
 d.getColumn(1).width=57;d.getColumn(2).width=24;dictionaryHeaders.forEach((name,index)=>{const col=d.getColumn(index+1);if(name.endsWith(' · 引用'))col.hidden=true;else col.width=Math.max(col.width!,Math.min(62,Math.max(...dictionaryColumns[index].map(x=>x.length),name.length)*2+6))})
 for(const sh of [d,intro])await sh.protect('nw',{spinCount:10,selectLockedCells:true})
 return w
}
function listKey(i:number,f:Field){return i===2&&f.k==='unit'?'detailUnit':f.k}
// ExcelJS stores whole ranges at creation and individual addresses on import.
// A correct dictionary alone does not prove that a dropdown still points to it.
function verifyLists(s:Excel.Worksheet,ff:Field[],i:number,lists:ReturnType<typeof dictionary>,out:Result,reportProblems=true){
 const model=(s as any).dataValidations.model as Record<string,Excel.DataValidation>
 ff.forEach((field,j)=>{
  const key=listKey(i,field),want=lists.formula.get(key)
  if(!want)return
  const col=columnName(j+1),range=model[`${col}2:${col}5001`]
  for(let row=2;row<=5001;row++){
   const cell=col+row,rule=Object.hasOwn(model,cell)?model[cell]:range
   if(rule?.type==='list'&&String(rule.formulae?.[0]??'').replace(/^=/,'')===want)continue
   addError(out,'下拉列表缺失或引用不符：'+field.n,'请生成空白总表或迁移模板，核对副本，勿用粘贴覆盖下拉规则','E7013',s.name,cell)
   Object.assign(out.issues.at(-1)!,{field:field.n,r:row,col:j+1,expected:'引用基础字典的下拉列表'})
   break
  }
 })
}
export function verifyHeader(w:Excel.Workbook,config:Config,out:Result,reportProblems=true){
 const marker=w.getWorksheet(guide)?.getCell('B2').text
 const all=[guide,...tabs,dict]
 if(reportProblems&&(marker!==`NW:${version}:DATA`||w.subject==='DEMO'))addError(out,'样例、标记缺失或模板版本不匹配','使用程序新建的正式模板；旧版请另存迁移副本')
 for(const name of all)if(reportProblems&&!w.getWorksheet(name))addError(out,'缺少工作表：'+name,'从标准模板恢复工作表')
 for(const sh of w.worksheets)if(reportProblems&&!all.includes(sh.name))addError(out,'出现非标准工作表：'+sh.name,'将非申报数据移至其他工作簿')
 const fs=fields(config),d=w.getWorksheet(dict),expected=dictionary(config,fs)
 if(reportProblems&&d&&marker===`NW:${version}:DATA`){
  expected.headers.forEach((name,index)=>{
   const want=[name,...expected.columns[index]],col=d.getColumn(index+1)
   let mismatch=want.findIndex((v,i)=>{const x=d.getCell(i+1,index+1);return x.text!==v||!!x.formula})
   if(mismatch<0)col.eachCell((x,r)=>{if(r>want.length&&x.text&&mismatch<0)mismatch=r-1})
   if(mismatch>=0){const cell=d.getCell(mismatch+1,index+1);addError(out,'总表字典与资料库内置规则不一致：'+name,'请迁移旧表或生成新总表，核对后重新预检','E7012',dict,cell.address);Object.assign(out.issues.at(-1)!,{field:name,r:mismatch+1,col:index+1,raw:mask('',cell.text),expected:want[mismatch]||'空白'})}
  })
  if(d.getRow(1).actualCellCount>expected.headers.length)addError(out,'总表存在过期字典列','按当前规则迁移总表','E7012',dict)
 }
 fs.forEach((ff,i)=>{if((out.contractOnly||out.platform)&&i>0)return;const sh=w.getWorksheet(tabs[i]);if(!sh)return
  if(reportProblems&&marker===`NW:${version}:DATA`)verifyLists(sh,ff,i,expected,out,true)
  if(reportProblems&&sh.state!=='visible')addError(out,'业务表已隐藏','取消隐藏并核对所有数据','E1011',sh.name)
  if(reportProblems&&sh.model.merges?.length)addError(out,'存在合并单元格','取消合并并逐行补齐数据','E1002',sh.name,sh.model.merges[0])
  ff.forEach((f,j)=>{const x=sh.getCell(1,j+1);if(reportProblems&&x.text!==(f.required?'*':'')+f.n)addError(out,'表头错误：'+x.text,'该列应为 '+f.n+'，请恢复模板','E1001',sh.name,x.address)})
  if(reportProblems&&(sh.actualColumnCount>ff.length||sh.columnCount>ff.length&&sh.getRow(1).cellCount>ff.length))addError(out,'存在额外列','请核对模板版本和基础字典','E1001',sh.name)
 })
 return fs
}
const numericFieldTypes=new Set(['金额','税额','数量','单价','税率'])
function numericTextCell(value:string,numFmt:string|undefined){
 if(!value||value.trim()!==value||numFmt==='@')return false
 const format=(numFmt||'General').replace(/"(?:""|[^"])*"/g,'').replace(/\\./g,'').replace(/\[[^\]]*\]/g,'')
 if(/[ymdhs]/i.test(format))return false
 return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)
}
export function readRows(w:Excel.Workbook,config:Config,out:Result,options:{typeOnly?:boolean}={}){
 const typeOnly=options.typeOnly===true,fs=verifyHeader(w,config,out,!typeOnly)
 fs.forEach((ff,i)=>{
  if((out.contractOnly||out.platform)&&i>0)return
  const s=w.getWorksheet(tabs[i]);if(!s)return
  s.eachRow((r,n)=>{
   if(n===1)return
   const row:Row={s:i,r:n,d:{},types:{}};let used=false
   ff.forEach((f,j)=>{
    const x=r.getCell(j+1),v=x.value;let value='',type='空白'
    if(x.type===Excel.ValueType.Formula){
     const result=x.result
     if(f.t==='自动'&&x.formula===auto(f.k,n)&&!(result&&typeof result==='object'&&'error' in result)){type='自动';value=result==null?'':String(result)}
     else if(numericFieldTypes.has(f.t)&&typeof result==='number'&&Number.isFinite(result)){type='数值';value=String(result)}
     else if(numericFieldTypes.has(f.t)&&typeof result==='string'&&numericTextCell(result,x.numFmt)){type='数值';value=result}
     else if(f.t==='税率'&&typeof result==='string'&&/^\d+(?:\.\d+)?%$/.test(result)){type='文本';value=result}
     else{type='公式错误或非预期公式';value='[公式]'}
    }else if(v instanceof Date){
     type='日期';value=Number.isFinite(v.valueOf())&&v.valueOf()%86400000===0?v.toISOString().slice(0,10):'无效日期或含时间'
    }else if(x.type===Excel.ValueType.Number&&typeof v==='number'&&Number.isFinite(v)){
     type='数值';value=String(v)
    }else if(typeof v==='string'){
     value=v;type=numericFieldTypes.has(f.t)&&numericTextCell(v,x.numFmt)?'数值':'文本'
    }else if(v!=null){
     type='非法类型';value=x.text||'[异常值]'
    }
    if(type!=='自动'&&(value!==''||type==='非法类型'))used=true
    row.d[f.k]=value;row.types[f.k]=type
   })
   if(r.cellCount>ff.length)r.eachCell((x,j)=>{if(!typeOnly&&j>ff.length&&x.value!=null)addError(out,'未知列中含数据','请将数据移至对应字段','E1003',s.name,x.address)})
   if(used){
    row.s=[0,2,3][i];out.rows[row.s].push(row)
    if(!typeOnly&&r.hidden){addError(out,'存在隐藏或被筛选的数据行','取消隐藏并清除筛选后核对本行','E1011',s.name,'A'+n);Object.assign(out.issues.at(-1)!,{r:n,col:1,field:ff[0].n,context:Object.fromEntries(['ht','yj','fp','mx'].filter(k=>row.d[k]).map(k=>[k,row.d[k]]))})}
   }
  })
 })
 normalizeRows(w,config,out,!typeOnly)
 return [fs[0],fs[0],fs[1],fs[2],fs[2]]
}
export {migrated} from './migrate'
export function issueValues(x:Issue,redact=false){
 const d=x.context
 const number=redact?mask('number',d.number||''):d.number
 const path=redact?mask('path',d.path||'').replace(/\d{8,}/g,n=>'***'+n.slice(-4)):d.path
 return [x.level,x.code,x.sheet,x.r||'',x.col||'',x.cell,x.field,d.ht,redact?mask('name',d.name||''):d.name,d.yj,d.fp,d.mx,d.cat,x.raw,x.actual,x.expected,x.why,x.fix,number,path]
}
export const columns=['级别','代码','工作表','行','列','单元格','字段','合同ID','合同名称','业绩ID','发票ID','明细ID','品类','原值','实际类型','预期','问题','修改建议','发票号码','关联路径']
export function totals(o:Result){return ['ERROR','REVIEW','WARNING'].map(l=>o.issues.filter(x=>x.level===l).length)}
export function summary(o:Result){const [a,b,d]=totals(o);return [['校验时间',o.time],['任务编号',o.id],['文件名称',o.book],['模板 / 规则版本',version+' / '+ruleVersion],['校验模式',o.contractOnly?'只录入合同信息 · 仅检查合同信息和合同附件，不检查发票工作表及附件':o.platform?'南网平台识别 · 仅检查合同及附件，跳过两张发票表':'整份总表 · 数据类型、重复、字典及合同、发票、明细和附件关联'],...(o.contractOnly?[[tabs[0],o.rows[0].length]]:o.platform?[[tabs[0],o.rows[0].length],['发票类型',[...new Set(o.preparedJobs?.flatMap(j=>j.invoices.map(v=>v.fields['发票类型']))||[o.platform.invoiceType])].join('、')],['识别填充',timingSummary(o.platform.timing??defaultTiming)],['待识别发票',o.preparedJobs?.reduce((n,j)=>n+j.invoices.length,0)??'清单未生成']]:tabs.map((n,i)=>[n,o.rows[[0,2,3][i]].length])),['附件数',o.attachments.length],['错误',a],['待核实',b],['警告',d],['校验结果',o.pass?'本地通过，仍需平台核对':'未通过，整表禁止录入']]}
export function log(o:Result){return '\uFEFF南网业绩助手  /  数据校验日志\r\n'+summary(o).map(a=>a.join('：')).join('\r\n')+'\r\n'+o.issues.map(x=>'\r\n'+issueValues(x,true).map((v,i)=>v==null||v===''?'':columns[i]+'：'+String(v).replace(/[\r\n\t]/g,' ')).filter(Boolean).join('\r\n')).join('\r\n')+'\r\n'}
export function report(o:Result){const w=new Excel.Workbook(),s=grid(w,'检查结果汇总',['检查项目','结果']);s.getColumn(1).width=25;s.getColumn(2).width=64;summary(o).forEach(a=>{const r=s.addRow(a);label(r.getCell(1),pale,navy)})
 const sheets=['字段错误明细','业务逻辑错误','附件检查结果','待核实及警告'].map(n=>{const sh=grid(w,n,columns);[9,13,14,16,17,18].forEach(i=>sh.getColumn(i).width=i>15?50:30);sh.getColumn(19).width=26;sh.getColumn(20).width=75;return sh})
 o.issues.forEach(x=>{const sh=sheets[x.level!=='ERROR'?3:x.code.startsWith('E5')?2:/^E[467]/.test(x.code)?1:0];const r=sh.addRow(issueValues(x));r.height=x.context.path?Math.min(400,Math.max(80,Math.ceil(x.context.path.length/34)*20)):45;r.eachCell(v=>label(v,x.level==='ERROR'?'FFF0EE':x.level==='REVIEW'?'FFE6CF':'FFFADE',navy,false))});return output(w)}
export type PreflightCellMark={sheet:string,cell:string,originalFont:unknown,originalNote:unknown,appliedNote:string}
function cloneValue<T>(value:T):T{return value==null?value:JSON.parse(JSON.stringify(value)) as T}
function noteText(note:unknown):string{
 if(typeof note==='string')return note
 if(note&&typeof note==='object'&&'texts' in note&&Array.isArray((note as {texts:unknown[]}).texts))return (note as {texts:Array<{text?:string}>}).texts.map(item=>item.text||'').join('')
 return note==null?'':JSON.stringify(note)
}
function restoreColor(cell:Excel.Cell,originalFont:unknown){
 const current=cloneValue(cell.font||{}) as Record<string,unknown>
 const original=originalFont&&typeof originalFont==='object'?originalFont as Record<string,unknown>:{}
 if(Object.prototype.hasOwnProperty.call(original,'color'))current.color=cloneValue(original.color)
 else delete current.color
 cell.style={...cloneValue(cell.style),font:current as unknown as Excel.Font}
}
function removeNote(cell:Excel.Cell){
 delete (cell as unknown as {_comment?:unknown})._comment
 const value=(cell as unknown as {_value?:{model?:Record<string,unknown>}})._value
 if(value?.model)delete value.model.comment
}
export async function updatePreflightAnnotations(buf:Uint8Array,issues:Issue[],previous:PreflightCellMark[]=[],contractsOnly=false){
 const w=await load(buf),marks:PreflightCellMark[]=[]
 let changed=false
 for(const mark of previous){
  if(contractsOnly&&mark.sheet!==tabs[0]){marks.push(mark);continue}
  changed=true
  const sheet=w.getWorksheet(mark.sheet);if(!sheet||!/^([A-Z]+)\d+$/.test(mark.cell))continue
  const cell=sheet.getCell(mark.cell)
  if(cell.font?.color?.argb?.toUpperCase()==='FFFF0000')restoreColor(cell,mark.originalFont)
  if(noteText(cell.note)===mark.appliedNote){
   if(mark.originalNote==null)removeNote(cell)
   else cell.note=cloneValue(mark.originalNote) as Excel.Comment|string
  }
 }
 // Clear stale marks from older builds or spreadsheet editors that kept the red font
 // while dropping the local mark-state entry or cell note.
 for(const name of contractsOnly?[tabs[0]]:tabs){
  const sheet=w.getWorksheet(name);if(!sheet)continue
  // Both ExcelJS getters scan the sheet. Clearing notes/styles leaves these counts unchanged.
  const rowCount=sheet.actualRowCount,columnCount=sheet.actualColumnCount
  for(let row=2;row<=rowCount;row++)for(let col=1;col<=columnCount;col++){
   const cell=sheet.getCell(row,col)
   if(cell.font?.color?.argb?.toUpperCase()==='FFFF0000'){
    cell.style={...cloneValue(cell.style),font:{...cloneValue(cell.font||{}),color:{argb:'FF000000'}}}
    changed=true
   }
   if(noteText(cell.note).startsWith('数据预检错误')){
    removeNote(cell)
    changed=true
   }
  }
 }
 const grouped=new Map<string,{sheet:string,cell:string,issues:Issue[]}>()
 for(const issue of issues){
  if(contractsOnly&&issue.sheet!==tabs[0])continue
  if(issue.level!=='ERROR'||!/^([A-Z]+)\d+$/.test(issue.cell)||!w.getWorksheet(issue.sheet))continue
  const key=issue.sheet+'!'+issue.cell,entry=grouped.get(key)||{sheet:issue.sheet,cell:issue.cell,issues:[]}
  entry.issues.push(issue);grouped.set(key,entry)
 }
 for(const entry of grouped.values()){
  const cell=w.getWorksheet(entry.sheet)!.getCell(entry.cell),originalFont=cloneValue(cell.font||{}),originalNote=cloneValue(cell.note)
  const reasons=[...new Set(entry.issues.map(x=>`${x.code} ${x.field}：${x.why}${x.context.name?'；合同：'+x.context.name:''}${x.context.number?'；发票号码：'+x.context.number:''}${x.context.path?'；路径：'+x.context.path:''}${x.expected?`（要求：${x.expected}）`:''}${x.fix?`。处理建议：${x.fix}`:''}`))]
  const appliedNote='数据预检错误\n'+reasons.join('\n')
  cell.style={...cloneValue(cell.style),font:{...cloneValue(cell.font||{}),color:{argb:'FFFF0000'}}}
  cell.note=appliedNote
  marks.push({sheet:entry.sheet,cell:entry.cell,originalFont,originalNote,appliedNote})
  changed=true
 }
 return {bytes:changed?await output(w):buf,marks,changed}
}
export async function annotated(buf:Uint8Array,issues:Issue[],contractsOnly=false){return (await updatePreflightAnnotations(buf,issues,[],contractsOnly)).bytes}
