import {Decimal as D} from 'decimal.js'
import {NOTE_MAX_LENGTH,noteLengthError} from './note-limit'
import {tabs,sheetFor,units,mask,now,dropdownConfigProblems,unitOptions,dateOK,idOK,addError,type Config,type Result,type Row,type Field,type Issue,type Data} from './model'
import {readRows} from './excel'
import {resolveInvoiceType} from './invoice-type'
import {normalizeContractName} from './contract-name'
import type Excel from 'exceljs'
D.set({precision:40})
const pos=/^(?:0|[1-9]\d*)(?:\.\d+)?$/
const dec=(s:string)=>pos.test(s)&&s.length<=30?new D(s):null
const zero=new D(0)
const badText=/^(?:[-—_./?？]+|无|未填|无数据|待定|待填写|待确定|不确定|暂无|测试|null|undefined|n\/a)$/i
function link(rs:Row[],k:string){return new Map(rs.map(r=>[r.d[k],r]))}
function address(i:number):string{return i>26?address(Math.floor((i-1)/26))+address((i-1)%26+1):String.fromCharCode(i+64)}
export function validate(w:Excel.Workbook,c:Config,o:Result){
 const rules=c.dictionaries,missing=dropdownConfigProblems(c)
 if(missing.length)addError(o,'基础字典缺项：'+missing.join('、'),'请更新助手，生成空白总表或迁移模板后核对基础字典','E7011','基础字典')
 const fs=readRows(w,c,o),[contracts,jobs,invoices,details,tags]=o.rows,all=[...o.rows.flat()],today=now().slice(0,10)
 const ht=link(contracts,'ht'),yj=link(jobs,'yj'),fp=link(invoices,'fp'),mx=link(details,'mx')
 const jobsByMx=link(tags,'mx'),ids=['ht','yj','fp','mx'],books=[ht,yj,fp,mx]
 function context(r:Row){const d=r.d,line=mx.get(d.mx)?.d,iv=fp.get(d.fp||line?.fp||'')?.d,j=yj.get(d.yj||jobsByMx.get(d.mx)?.d.yj||'')?.d,h=ht.get(d.ht||iv?.ht||j?.ht||'')?.d;return {ht:d.ht||h?.ht||'',name:mask('name',h?.name||''),yj:d.yj||j?.yj||'',fp:d.fp||iv?.fp||'',mx:d.mx||'',cat:d.cat||j?.cat||''}}
 function err(r:Row,k:string,why:string,fix:string,code='E'+[2,2,3,4,4][r.s]+'010',level:Issue['level']='ERROR',expected=''){
 const j=Math.max(0,fs[r.s].findIndex(f=>f.k===k)),f=fs[r.s][j];o.issues.push({level,code,why,fix,sheet:sheetFor[r.s],cell:address(j+1)+r.r,r:r.r,col:j+1,field:f.n,raw:mask(k,r.d[k]||'').slice(0,400),actual:r.types[k],expected:expected||f.t,context:context(r)})}
 if(!contracts.length)addError(o,'总表无合同数据','填写合同、发票和物资明细','E1004',tabs[0])
 for(const r of invoices){if(r.types.invoiceType==='文本'){const type=resolveInvoiceType(r.d.invoiceType,r.d.code,c);if(type)r.d.invoiceType=type}}
 const unique=new Map<string,Row>()
 function remember(r:Row,k:string,key:string,desc:string){const old=unique.get(key);if(old)err(r,k,desc+'重复，与第 '+old.r+' 行冲突','检查重复记录，修正编号或关联关系','E6001');else unique.set(key,r)}
 const names=new Map<string,Row[]>()
 for(const r of contracts){const key=normalizeContractName(r.d.name);if(key)names.set(key,[...(names.get(key)||[]),r])}
 for(const rows of names.values())if(rows.length>1)for(const r of rows){const conflicts=rows.filter(other=>other!==r).map(other=>other.r).join('、');err(r,'name','合同名称重复，与第 '+conflicts+' 行冲突','请核实合同原件并修正名称。AI 导入可按设置自动添加序号','E6008')}
 const sellers=new Set(invoices.map(r=>r.d.seller).filter(Boolean))
 for(const r of all){const d=r.d;for(const f of r.s===1||r.s===4?[]:fs[r.s]){
 const k=f.k,v=d[k],t=r.types[k],fail=(a:string,b=f.help,code?:string,exp?:string)=>err(r,k,a,b,code,'ERROR',exp)
 if(t==='非法类型'||t.startsWith('公式')){fail('Excel 错误、非标准公式或对象','仅保留正确的原始值或恢复模板自动列','E1010');continue}
 if(t==='自动'||f.t==='自动'&&!v)continue
 if(k==='note'&&noteLengthError(v)){fail(noteLengthError(v),'请将备注修改至 '+NOTE_MAX_LENGTH+' 字符以内，再重新预检','E1012','不超过 '+NOTE_MAX_LENGTH+' 字符');continue}
 if(k==='lines'&&(!/^[1-9]\d{0,3}$/.test(v)||Number(v)>5000)){fail('明细条数应为 1 至 5000 的正整数','填写本张发票实际明细条数','E1010');continue}
 if(!v.trim()){if(f.required||v)fail(f.t==='附件'?'尚未填写'+f.n+'路径':'缺少有效值',f.t==='附件'?'若文件已放入对应目录，请在资料工作台点击“同步总表附件路径”；否则补充'+f.n+'并填写相对路径':'请填写'+f.n+'，不要输入空格');continue}
 if(v.trim()!==v||/[\x00-\x1f\x7f\u200b\ufeff]/.test(v)||v.length>500||badText.test(v)&&f.t!=='字典'&&f.t!=='标签'){fail('存在首尾空格、占位值、控制字符或超长文本','移除无效字符，并按凭证填写有效内容');continue}
 if(k==='no'&&v.startsWith('DEMO-')||['name','owner','seller','person'].includes(k)&&v.startsWith('示例'))fail('检测到示例资料','替换为真实申报资料','E1008')
 if(t==='日期'&&f.t!=='日期'){fail('非日期字段被 Excel 存成日期','按原始凭证还原为文本或数字，不要粘贴日期格式');continue}
 if(f.t==='编号'){
 const p=ids.indexOf(k);if(!idOK(v,p))fail('编号格式不正确');else if(r.s===p)remember(r,k,k+v,f.n);else if(!books[p].has(v))fail('找不到引用的'+f.n,'请核对对应主表编号','E6002')
 }else if(f.t==='字典'&&!f.choices?.includes(v))fail(f.n+'“'+v+'”未匹配总表中的可选项','请核对'+f.n+'与下方预期选项'+(k==='invoiceType'?'；票面发票名称由助手按是否含代码转换为对应类型':'，并从总表下拉列表选择'),'E7002',f.choices?.length?f.choices.join('、').slice(0,500):'字典缺项')
 else if(f.t==='文字'&&(!/[\p{L}]/u.test(v)||/^[\d.\-\s]+$/.test(v)))fail('名称或描述缺少有效文字','请按原始凭证填写真实名称')
 else if(f.t==='型号'&&!/[\p{L}\d]/u.test(v))fail('型号格式不正确')
 else if(f.t==='单位'&&v!=='%'&&!/[\p{L}]/u.test(v))fail('计量单位缺少有效名称')
 else if(f.t==='姓名'&&(!/[\p{L}]/u.test(v)||!/^[\p{L}·• .'-]{1,80}$/u.test(v)))fail('联系人姓名格式不正确','填写有效联系人姓名，不含数字')
 else if(f.t==='电话'&&(t!=='文本'||! /^(?:(?:\+?86[- ]?)?1[3-9]\d{9}|(?:0\d{2,3}[- ]?)?\d{7,8}(?:-\d{1,6})?)$/.test(v)))fail('联系电话格式或单元格类型错误','用文本填写手机号或区号-座机号，可附分机')
 else if(f.t==='日期'&&(!dateOK(v)||v<'1900-01-01'||v>today))fail('无效日期或未来日期','填写 YYYY-MM-DD 格式真实日期','E2011')
 else if(f.t==='号码'){
 const allowed=k==='code'?rules.invoiceCodeLengths:k==='number'?(rules.invoiceTypes.includes(d.invoiceType)?rules.invoiceNumberLengths[d.invoiceType]||[]:[]):[6,20]
 if(t!=='文本')fail(f.n+'在 Excel 中存为'+t+'，需核对数字是否完整','先对照原票核对完整号码，再按文本重新录入，保留前导零','E3001','数字文本')
 else if(!/^\d+$/.test(v))fail(f.n+'含有非数字字符','对照原票按纯数字文本填写，不含空格、小数点或科学计数法','E3001','纯数字文本')
 else if(allowed.length&&!allowed.includes(v.length))fail(f.n+'为 '+v.length+' 位，与当前类型要求的 '+allowed.join('或')+' 位不一致','核对原票号码和发票类型，按文本填写完整号码','E3001',allowed.join('或')+'位数字文本')
 }else if(['金额','税额','数量','单价'].includes(f.t)){
 const n=dec(v),qty=k==='qty',integer=qty&&r.s===0&&c.categories[d.cat]?.integer===true,precision=k==='price'?4:qty?12:k==='total'?6:2
 if(!n||f.t!=='税额'&&n.lte(0)||integer&&!n.isInteger()||n.dp()>precision||k!=='price'&&n.sd()>15)fail(qty?'数量必须为'+(integer?'正整数':'正数')+'，不可混入中文、单位或范围':'金额或单价格式、符号、精度不合规',qty?'只填写数量，如 20；计量单位单独填写':k==='price'?'核对原票，单价必须大于0，最多保留4位小数':k==='total'?'以万元填写，最多六位小数':'核对原票，金额用元，最多两位小数',qty?'E2001':'E2002',integer?'正整数':f.t)
 }else if(k==='rate'){
 const rate=taxRate(v);if(rate===null||rate.lt(0)||rate.gt(1))fail('无效税率','填写百分比，如 13%，或按票面填写免税、零税率、不征税','E4002')
 }
 }
 if(r.s===0){remember(r,'contractFile','ht:'+d.ht,'合同附件编号')}
 if(r.s===1){
 const u=Object.hasOwn(units,d.cat)?units[d.cat]:''
 const choices=u?unitOptions(c,d.cat):[];if(r.types.unit==='自动'||!d.unit)d.unit=choices.includes(u)?u:choices.length===1?choices[0]:'';if(u&&!choices.includes(d.unit))err(r,'unit','计量单位与品类不匹配','请选择 '+choices.join('、'),'E7004')
 remember(r,'cat','cat:'+d.ht+d.cat,'同一合同同一品类')
}
 if(r.s===2){
 const need=rules.invoiceCodePresence[d.invoiceType]
 if(need==='必填'&&!d.code||need==='不适用'&&d.code)err(r,'code','发票类型与代码矛盾','此类型发票代码：'+need,'E3002')
 remember(r,'invoiceFile','fp:'+d.fp,'发票附件编号')
 r.needsProof=!!d.proofFile
 if(dec(d.net)&&dec(d.gross)&&new D(d.gross).lt(d.net))err(r,'gross','含税金额低于不含税金额','请核对发票金额','E4001')
 if(d.year&&d.year!==d.date.slice(0,4))err(r,'year','开票年份不一致','恢复自动列或按日期填写开票年份');d.year=d.date.slice(0,4)
 if(c.start&&d.date<c.start||c.end&&d.date>c.end)err(r,'date','开票日期超出申报时段','对照批次统计时段核对原票','E7005')
 if(c.supplier&&d.seller!==c.supplier&&!r.needsProof)err(r,'proofFile','销售方与申报主体不一致','核对企业名称并按需补充证明','E3004')
 if(!c.supplier&&sellers.size>1&&!r.needsProof)err(r,'seller','发票涉及多个销售方','核对平台申请主体及名称变更证明，记录复核依据','E3007','REVIEW')
 const head=ht.get(d.ht)?.d;if(head&&head.owner!==d.buyer)err(r,'buyer','购买方与合同业主不一致','核实双方关系，记录复核依据','E3005','REVIEW')
 if(head&&head.signed>d.date)err(r,'date','发票日期早于合同日期','核实签订和开票先后关系','E3006','REVIEW')
 remember(r,'number','iv:'+d.code+':'+d.number,'发票主记录')
 }
 if(r.s===2||r.s===3){const net=dec(d.net),tax=dec(d.tax),gross=dec(d.gross);if(net&&tax&&gross&&!net.plus(tax).eq(gross))err(r,'gross','不含税金额加税额不等于含税金额','核对票面金额，应为 '+net.plus(tax).toFixed(2),'E4001')
 if(r.s===3){const p=dec(d.price),q=dec(d.qty),rate=taxRate(d.rate)
 if(p&&q&&net&&p.times(q).toDP(2).minus(net).abs().gt('0.01'))err(r,'net','单价乘数量与金额存在差异','核对原票单价精度及折扣，保留复核依据','E4003','REVIEW')
 if(net&&rate&&tax&&net.times(rate).toDP(2).minus(tax).abs().gt('0.01'))err(r,'tax','税额与税率计算不符','核对票面税率、税额及舍入差异','E4004','REVIEW')
 }}
 }
 const hasH=link(jobs,'ht'),hasFp=link(invoices,'ht'),hasD=link(details,'fp'),hasY=link(tags,'yj'),sums=new Map<string,D[]>(),qty=new Map<string,D>(),ticketTotal=new Map<string,D>()
 for(const r of contracts){if(!hasH.has(r.d.ht)||!hasFp.has(r.d.ht))err(r,'ht','合同缺少发票','核对发票附件目录及购买方与合同业主','E6003')}
 for(const r of details){const d=r.d;if(!jobsByMx.has(d.mx))err(r,'mx','明细缺少合同关联','核对发票顺序、明细条数及附件目录','E6004');const a=sums.get(d.fp)||[zero,zero,zero];sums.set(d.fp,['net','tax','gross'].map((k,i)=>a[i].plus(dec(d[k])||0)))}
 for(const r of invoices){const d=r.d;if(!hasD.has(d.fp))err(r,'lines','发票没有物资明细','补齐对应明细','E6005');else ['net','tax','gross'].forEach((k,i)=>{const a=sums.get(d.fp)![i];if(dec(d[k])&&!a.eq(d[k]))err(r,k==='tax'?'gross':k,'明细金额与票面金额不一致（可能仅录入部分物资）','明细合计 '+a.toFixed(2)+' 元。若本表仅登记与申报业绩相关的部分物资，可按实际申报范围保留；若按整张发票登记，请补齐并核对全部明细。','E4005','WARNING')});ticketTotal.set(d.ht,(ticketTotal.get(d.ht)||zero).add(dec(d.gross)||0))}
 for(const r of contracts){const d=r.d;if(dec(d.total)&&ticketTotal.has(d.ht)&&!ticketTotal.get(d.ht)!.eq(new D(d.total).times(10000)))err(r,'total','发票合计与合同金额不相等','合同金额为整份合同金额，发票合计可能只覆盖本次部分开票或分批供货；此项为核对提示，不要求两者相等。','W2001','WARNING')}
 // Preflight must reject partial allocation before *any* category can be written.
 const perInvoice=new Map<string,Set<string>>(),allocation=new Map<string,number>()
 for(const r of tags){const d=r.d,j=yj.get(d.yj)?.d,m=mx.get(d.mx)?.d,invoice=m?fp.get(m.fp)?.d:null
 if(!j||!m||!invoice)continue
 if(!perInvoice.has(m.fp))perInvoice.set(m.fp,new Set());perInvoice.get(m.fp)!.add(j.yj);allocation.set(j.yj,(allocation.get(j.yj)||0)+1)
 if(j.ht!==invoice.ht)err(r,'mx','物资明细不属于该业绩合同','核对业绩ID和明细ID','E6006')
 remember(r,'mx','tag:'+j.cat+':'+d.mx,'品类内的明细关联');qty.set(d.yj,(qty.get(d.yj)||zero).add(dec(m.qty)||0))
 if(j.unit!==m.unit)err(r,'mx','物资单位与申报计量单位不同','请核实单位换算与数量','E7006','REVIEW')
 const profile=Object.hasOwn(c.categories,j.cat)?c.categories[j.cat]:undefined;if(!profile)continue
 if(profile.detailUnits?.length&&!profile.detailUnits.includes(m.unit))err(mx.get(d.mx)!,'unit','单位不在该品类的发票明细选项内','请选择 '+profile.detailUnits.join('、'),'E7014')
 for(const f of fs[4].filter(f=>f.k.startsWith('tag:'))){const v=d[f.k],def=profile.tags.find(t=>t.name===f.n);if(!def&&v)err(r,f.k,'该品类未配置此标签','检查标签列和品类配置','E7007');if(!def)continue
 if(def.required&&!v||v&&(def.type==='选项'&&!def.options.includes(v)||def.type==='正数'&&!dec(v)?.gt(0)||v==='00'&&!def.options.includes(v)))err(r,f.k,'品类标签缺失、占位或格式不符',def.type==='选项'?'有效选项：'+def.options.join('、'):'按平台填写真实'+def.name+'（'+def.type+'）','E7008')}
 }
 const perJob=new Map<string,number>()
 for(const m of details)for(const id of perInvoice.get(m.d.fp)||[])perJob.set(id,(perJob.get(id)||0)+1)
 for(const r of jobs){if(hasY.has(r.d.yj)&&perJob.get(r.d.yj)!==allocation.get(r.d.yj))err(r,'yj','同一发票的明细仅部分分配给此业绩','请先核实平台跨品类发票分配规则，保留原始票面，不拆票或重复填报','E7010')}
 for(const r of jobs){if(!hasY.has(r.d.yj))err(r,'yj','业绩没有关联明细','核对发票附件目录及对应明细条数','E6007');else if(dec(r.d.qty)&&!qty.get(r.d.yj)?.eq(r.d.qty)){const linkedQty=qty.get(r.d.yj)||zero;err(r,'qty','合同销售数量与当前已关联发票物资明细数量不同','合同销售数量 '+r.d.qty+' '+r.d.unit+'，关联明细数量合计 '+linkedQty.toString()+'。若为部分开票、分批供货或单位换算，可按实际范围核对；若明细已覆盖全部供货，请检查数量和关联关系。','E7009','WARNING')}}
}
export function taxRate(v:string){if(['零税率','免税','不征税'].includes(v))return zero;return v.endsWith('%')?dec(v.slice(0,-1))?.div(100)??null:dec(v)}
