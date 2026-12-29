import cats from './categories.json'
import {z} from 'zod'
import {NOTE_MAX_LENGTH} from './note-limit'
import type {Job} from './jobs'
export const units:Record<string,string>=cats
export const version='1.8', ruleVersion='1.9.5', title='南网业绩申报总表.xlsx', demo='00_填写样例（仅供参考）'
export const projectDataDir='01_项目数据'
export const dirs=['01_合同附件','02_发票附件','03_发票查验截图','04_销售方名称变更证明']
export const projectDirs=dirs.slice(0,2)
export const invoiceDirs=['01_发票附件','02_发票查验截图','03_销售方名称变更证明']
export const invoiceFolder=(index:number)=>'发票_'+String(index).padStart(2,'0')
export function sampleAttachmentPath(category:number,index:number){
 const base=projectDataDir+'/XXX项目1/'
 return category===0?base+dirs[0]+'/'+String(index).padStart(2,'0')+'_销售合同.pdf':base+dirs[1]+'/'+invoiceFolder(index)+'/'+invoiceDirs[category-1]+'/'+(category===3?'01_名称变更证明.pdf':'FP'+String(index).padStart(6,'0')+(category===2?'.png':'.pdf'))
}
export const guide='填写说明', dict='基础字典', tabs=['合同信息','发票信息','发票物资明细']
// Jobs still use the normalized contract / application / invoice / line / attributes model.
export const sheetFor=[tabs[0],tabs[0],tabs[1],tabs[2],tabs[2]]
export const performanceTypes=['南网业绩','其他国内业绩','境外业绩','国网业绩']
// 原有央企类别保留，新增选项按用户提供的原文与顺序。
export const guideOwner='国有企业（央企）'
export const platformUnits=['台','个','%','只','套','吨','千米','组','根','Mavr','面','问隔','间隔']
export const platformOwners=[guideOwner,'国有企业(地方国企)','民营企业(私营企业)','港澳台企业','中外合资企业','外资企业','其他企业','事业单位','机关','社会团体','医疗机构','其他单位']
// 指引“单张发票识别”的弹窗文字；当期页面如有变化，以侧栏核对为准。
export const guideInvoiceTypes=['纸质发票/电子发票(含发票代码)','数电发票(不含发票代码)']
export function initialDictionaries(){
 const [paper,digital]=guideInvoiceTypes
 return {
  invoiceTypes:[...guideInvoiceTypes],invoiceCodePresence:{[paper]:'必填',[digital]:'不适用'} as Record<string,'必填'|'不适用'|'可选'>,
  invoiceNumberLengths:{[paper]:[8],[digital]:[20]} as Record<string,number[]>,invoiceCodeLengths:[10,12],
  // 本地整理字段，与已核实的平台枚举分开。
  contractForms:['普通合同','订单合同','采购单'],proofRequired:['是','否'],proofRequiredValue:'是',proofNotRequiredValue:'否',
  invoiceStates:['正常','已作废','已红冲'],acceptedInvoiceState:'正常'
 }
}
export const tagNames=['电压等级','产品型号','结构型式','额定电流','容量','截面面积']
const list=z.array(z.string().trim().min(1).max(80).refine(s=>!/[\x00-\x1f\x7f\u200b\ufeff]/.test(s)&&!['__proto__','constructor','prototype'].includes(s),'选项含无效字符或保留名称')).max(250).refine(a=>new Set(a).size===a.length,'选项中有重复项')
const tagDef=z.object({name:z.string().trim().min(1).max(35),required:z.boolean(),type:z.enum(['文字','正数','选项']),options:list}).refine(x=>x.type!=='选项'||x.options.length>0,'标签选项不能为空')
const numberLengths=z.array(z.number().int().min(1).max(40)).max(40).refine(a=>new Set(a).size===a.length,'号码位数重复')
const dictionariesSchema=z.object({contractForms:list.default([]),invoiceTypes:list.default([]),invoiceCodePresence:z.record(z.string(),z.enum(['必填','不适用','可选'])).default({}),invoiceNumberLengths:z.record(z.string(),numberLengths).default({}),invoiceCodeLengths:numberLengths.default([]),proofRequired:list.default([]),proofRequiredValue:z.string().trim().default(''),proofNotRequiredValue:z.string().trim().default(''),invoiceStates:list.default([]),acceptedInvoiceState:z.string().trim().default('')}).default(initialDictionaries)
export const schema=z.object({configVersion:z.literal(2).default(2),dropdownRevision:z.number().int().min(0).max(1).default(0),supplier:z.string().trim(),batch:z.string().trim().min(1),start:z.string(),end:z.string(),types:list.default(performanceTypes),owners:list,categoryChoices:list.optional(),categories:z.record(z.string(),z.object({integer:z.boolean(),unitChoices:list.optional(),detailUnits:list.optional(),tags:z.array(tagDef).max(24)})),dictionaries:dictionariesSchema}).superRefine((x,ctx)=>{
 const fail=(message:string)=>ctx.addIssue({code:'custom',message})
 if(x.types.includes('示例销售')||x.owners.includes('示例业主类别'))fail('示例占位项不是平台选项，请重新读取下拉列表')
 for(const name of x.categoryChoices||[])if(!Object.hasOwn(units,name))fail('当前批次计划表未收录该品类：'+name)
 const mappings:[string[],string[],string][]=[[[x.dictionaries.proofRequiredValue],x.dictionaries.proofRequired,'需名称变更证明'],[[x.dictionaries.proofNotRequiredValue],x.dictionaries.proofRequired,'无需名称变更证明'],[[x.dictionaries.acceptedInvoiceState],x.dictionaries.invoiceStates,'有效发票状态']]
 for(const [values,choices,label] of mappings)for(const value of values)if(value&&!choices.includes(value))fail(label+'映射不在对应平台选项内：'+value)
 for(const type of [...Object.keys(x.dictionaries.invoiceCodePresence),...Object.keys(x.dictionaries.invoiceNumberLengths)])if(!x.dictionaries.invoiceTypes.includes(type))fail('发票规则引用了未配置的发票类型：'+type)
  if(x.dictionaries.proofRequiredValue&&x.dictionaries.proofRequiredValue===x.dictionaries.proofNotRequiredValue)fail('名称变更证明的“需要”和“不需要”映射不能相同')
 if(!dateOK(x.end)||x.start&&(!dateOK(x.start)||x.start>x.end))fail('请检查统计日期范围')
 for(const [k,v] of Object.entries(x.categories)){
  if(!Object.hasOwn(units,k))fail('未知品类：'+k)
  if(new Set(v.tags.map(t=>t.name)).size!==v.tags.length||v.tags.some(t=>['发票号码','合同名称','明细ID','业绩ID','货物或应税劳务、服务名称','规格型号','单位','数量','单价（不含税）','金额（不含税）','税率（%）','税额','金额（含税）','constructor','__proto__','prototype'].includes(t.name)))fail('标签名称重复或保留')
 }
})
export type Config=z.infer<typeof schema>
export function defaults():Config{return {configVersion:2,dropdownRevision:1,batch:'2027年度第一批',supplier:'',start:'',end:'2026-12-31',types:[...performanceTypes],owners:[...platformOwners],categories:{},dictionaries:initialDictionaries()}}
export function normalizeConfig(input:unknown):Config{
 if(input==null)return defaults()
 if(typeof input!=='object'||Array.isArray(input))throw Error('资料库规则格式错误')
 const raw=input as Partial<Config>,legacy=raw.configVersion==null||Number(raw.configVersion)===1
 if(!legacy&&raw.configVersion!==2)throw Error('配置版本不兼容，请先升级助手')
 const prior=raw.dictionaries as (Config['dictionaries'] & {invoiceTypesWithoutCode?:string[]})|undefined
 const types=raw.types?.filter(v=>v.trim()!=='示例销售'),owners=raw.owners?.filter(v=>v.trim()!=='示例业主类别')
 const restoreTypes=!types?.length&&(legacy||!!raw.types?.length)
 const c=schema.parse({...raw,configVersion:2,types:restoreTypes?[...performanceTypes]:types,owners:raw.owners?.length&&!owners?.length?[...platformOwners]:owners??(legacy?[]:undefined)})
 if(prior&&Array.isArray(prior.invoiceTypesWithoutCode)){
  for(const t of c.dictionaries.invoiceTypes)if(!c.dictionaries.invoiceCodePresence[t]&&prior.invoiceTypesWithoutCode.includes(t))c.dictionaries.invoiceCodePresence[t]='不适用'
 }
 if(c.dropdownRevision<1){
  c.owners=[...new Set([...c.owners,...platformOwners])]
  for(const profile of Object.values(c.categories))if(profile.unitChoices?.length)profile.unitChoices=[...new Set([...profile.unitChoices,...platformUnits])]
  c.dropdownRevision=1
 }
 return c
}
export function categoryNames(c:Config){
 if(c.categoryChoices?.length)return c.categoryChoices
 const plan=Object.keys(units)
 return Object.keys(c.categories).length?plan.filter(k=>Object.hasOwn(c.categories,k)):plan
}
export function unitOptions(c:Config,name:string){return c.categories[name]?.unitChoices?.length?c.categories[name].unitChoices!:[...platformUnits]}
export function dropdownConfigProblems(c:Config){
 const d=c.dictionaries,p:string[]=[]
 if(!c.types.length)p.push('业绩类型选项')
 if(!c.owners.length)p.push('业主单位类别选项')
 if(!d.invoiceTypes.length)p.push('发票类型选项')
 for(const type of d.invoiceTypes){
  if(!d.invoiceCodePresence[type])p.push(type+'的发票代码规则')
  if(!d.invoiceNumberLengths[type]?.length)p.push(type+'的发票号码位数')
  if(d.invoiceCodePresence[type]!=='不适用'&&!d.invoiceCodeLengths.length)p.push('发票代码位数')
 }
 for(const [category,definition] of Object.entries(c.categories))for(const tag of definition.tags)if(tag.type==='选项'&&!tag.options.length)p.push(category+' / '+tag.name+' 标签选项')
 return [...new Set(p)]
}
export function dateOK(s:string){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s}
export function now(){return new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'})}
export function stamp(){return now().replace(/\D/g,'')+'_'+crypto.randomUUID().slice(0,8)}
export const prefixes=['HT','YJ','FP','MX'], lengths=[4,4,6,6]
export function idOK(s:string,i:number){return new RegExp('^'+prefixes[i]+'\\d{'+lengths[i]+',16}$').test(s)}
export type Field={k:string,n:string,t:string,required:boolean,choices?:string[],listKey?:string,help:string}
function f(k:string,n:string,t='文字',required=true,choices?:string[],help='',listKey?:string):Field{return {k,n,t,required,choices,listKey,help:help||((required?'必填':'选填')+' · '+t)}}
export function fields(c:Config){
 const choice=(k:string,n:string,choices:string[],listKey=k)=>{
  if(k==='ownerType'&&!choices.length)return f(k,n,'字典',true,[guideOwner],'请从基础字典中的业主单位类别列表选择。',listKey)
  const local=['kind','proof','state'].includes(k)
  return f(k,n,'字典',true,choices,!choices.length?'请更新助手并重新生成或迁移总表':local?'本地整理字段，平台有同名选项时按平台原文选择':'请从下拉列表选取，保留原文及标点',listKey)
 }
 const money=(k:string,n:string)=>f(k,n,'金额',true,undefined,'以元为单位，最多两位小数，不填单位')
 const attachment=(k:string,n:string,required=true)=>f(k,n,'附件',required,undefined,'填写对应目录中的文件名，多个文件用分号隔开。')
 const tags=[...new Set(Object.values(c.categories).flatMap(p=>p.tags.map(t=>t.name)))]
 return [
 [f('name','合同名称'),f('model','产品型号','型号'),f('qty','销售数量','数量'),f('unit','计量单位','单位',true,undefined,'从所选品类对应的单位中选择'),f('total','合同金额（万元）','金额',true,undefined,'单位为万元，最多六位小数。例：33900 元填 3.39'),choice('type','业绩类型',c.types,'业绩类型'),choice('ownerType','业主单位类别',c.owners,'业主单位类别'),f('owner','业主单位名称'),f('signed','合同签订日期','日期'),f('person','业主联系人','姓名'),f('phone','业主联系电话','电话'),attachment('contractFile','销售合同附件'),f('note','备注','文本',false,undefined,'最多 '+NOTE_MAX_LENGTH+' 字符，包含汉字、英文、数字、空格和标点'),
 ...(Object.keys(c.categories).length>1?[f('cat','申报品类','字典',false,categoryNames(c),'仅跨品类时指定；留空使用填写说明中的品类')]:[])],
 [choice('invoiceType','发票类型',c.dictionaries.invoiceTypes,'发票类型'),f('code','发票代码','号码',false,undefined,'纸质发票/含代码电子发票必填，10位或12位数字文本，保留前导零。数电发票留空。'),f('number','发票号码','号码',true,undefined,'按文本填写，保留前导零。'),f('date','开票日期','日期'),f('year','开票年份','自动',true,undefined,'根据开票日期计算'),money('net','开具金额（不含税/元）'),money('gross','开具金额（含税/元）'),f('buyer','购买方名称'),f('seller','销售方名称'),attachment('invoiceFile','发票附件'),attachment('screenFile','查验结果截图'),attachment('proofFile','销售方名称不一致证明材料',false)],
 [f('invoiceNumber','发票号码','号码',true,undefined,'填写发票信息表中的发票号码，按号码关联明细，明细行可任意顺序填写。'),f('goods','货物或应税劳务、服务名称'),f('spec','规格型号','型号'),f('unit','单位','单位'),f('qty','数量','数量'),f('price','单价（不含税）','单价',true,undefined,'单价必须大于0，最多保留4位小数'),money('net','金额（不含税）'),f('rate','税率（%）','税率',true,undefined,'输入13%或0.13，免税、零税率、不征税用对应文字'),f('tax','税额','税额'),money('gross','金额（含税）'),...tags.map(n=>f('tag:'+n,n,'标签',false,undefined,'按平台要求填写此项'))]
 ]
}
export type Data=Record<string,string>
export type Row={s:number,r:number,d:Data,types:Data,needsProof?:boolean}
export type Issue={level:'ERROR'|'REVIEW'|'WARNING',code:string,sheet:string,cell:string,r:number,col:number,field:string,raw:string,actual:string,expected:string,why:string,fix:string,context:Data}
export type Attachment={path:string,size:number,hash:string}
export type PlatformInput={invoiceType:string,timing?:import('./recognition-timing').RecognitionTiming,typesByPath?:Record<string,string>}
export type Result={contractOnly?:true,platform?:PlatformInput,id:string,time:string,hash:string,config:string,pass:boolean,rows:Row[][],attachments:Attachment[],issues:Issue[],book:string,preparedJobs?:Job[]}
export const blank=(book=title):Result=>({id:'CHECK-'+stamp(),time:now(),pass:false,hash:'',config:'',rows:[[],[],[],[],[]],attachments:[],issues:[],book})
export function mask(k:string,v:string){return ['phone','person','check','number','code'].includes(k)&&v?'***'+(['phone','number','code'].includes(k)&&v.length>5?v.slice(-4):''):v.replace(/\d{11,}/g,x=>'***'+x.slice(-4))}
export function addError(out:Result,why:string,fix:string,code='E1000',sheet='工作簿',cell='',level:Issue['level']='ERROR'){
 out.issues.push({level,code,why,fix,sheet,cell,r:0,col:0,field:'',raw:'',actual:'',expected:'',context:{}})
}
export const sampleConfig=():Config=>({...defaults(),start:'2024-01-01',supplier:'示例电气有限公司',categories:Object.fromEntries(Object.keys(units).slice(63,65).map(k=>[k,{integer:true,tags:[{name:'电压等级',type:'选项',required:true,options:['10kV']}]}]))})
export function sampleRows(c:Config=sampleConfig(),showBoth=false){
 const cats=categoryNames(c),chosen=Object.keys(units).slice(63,65),d=c.dictionaries
 const cat=(i:number)=>!c.categoryChoices?.length&&cats.includes(chosen[i])?chosen[i]:cats[i]||cats[0]
 const unit=(i:number)=>{const options=unitOptions(c,cat(i));return options.includes(units[cat(i)])?units[cat(i)]:options[0]}
 const number=(i:number,t:string)=>String(i).padStart(d.invoiceNumberLengths[t]?.[0]||20,'0')
 const invoiceType=(i:number)=>{const paper=d.invoiceTypes.find(type=>d.invoiceCodePresence[type]===(i===2?'必填':'不适用'));return paper||d.invoiceTypes[1]||d.invoiceTypes[0]}
 const invoiceNumber=(i:number)=>number(i,invoiceType(i))
 const name=(i:number)=>'示例项目'+i+'采购合同'
 return [
 [1,2].map(i=>[name(i),i===1?'KYN28A-12':'XGN2-12',i===1?3:1,unit(i-1),i===1?3.39:1.13,c.types[0],c.owners[0]||guideOwner,'示例电力有限公司','2025-01-06','示例联系人','010-00000000',`HT000${i}/`,'仅供参考',...(Object.keys(c.categories).length>1?[cat(i-1)]:[])]),
  [1,2,3].map(i=>{const t=(showBoth&&d.invoiceTypes.find(type=>d.invoiceCodePresence[type]===(i===2?'必填':'不适用')))||invoiceType(i),path=`HT000${i===3?2:1}/FP00000${i}`;return [t,d.invoiceCodePresence[t]==='必填'?String(i).padStart(d.invoiceCodeLengths[0]||10,'0'):'',number(i,t),'2025-03-0'+i,null,i===1?20000:10000,i===1?22600:11300,'示例电力有限公司','示例电气有限公司',path+'.pdf',path+'.png','']}),
  [1,1,2,3].map(i=>{const h=i===3?2:1,profile=c.categories[cat(h-1)];return [invoiceNumber(i),'高压开关柜',h===2?'XGN2-12':'KYN28A-12',profile?.detailUnits?.[0]||unit(h-1),1,10000,10000,0.13,1300,11300,...fields(c)[2].filter(f=>f.k.startsWith('tag:')).map(f=>{const t=profile?.tags.find(t=>t.name===f.n);return t?.type==='选项'?t.options[0]:t?.type==='正数'?'1':t?'示例参数':''})]})]
}
