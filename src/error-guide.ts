// Presentation only: keep original exceptions, retry decisions and diagnostic codes intact.
const guidance={
 account:['账号操作未完成','请核对登录邮箱和网络连接。仍有问题时，将操作时间和登录诊断日志发给管理员。'],
 admin:['账号管理操作未完成','请先刷新账号列表，确认改动是否生效，再检查管理权限。'],
 app:['工作台没有正常加载','请先保留未保存的内容，再刷新助手页面。若仍有问题，请告知管理员出错时的操作。'],
 library:['资料库操作未完成','请关闭 Excel 或 WPS 中的总表，在“资料工作台”重新打开包含《南网业绩申报总表.xlsx》的目录，并允许读写。'],
 scan:['项目扫描未完成','请确认项目放在“01_项目数据”下，检查文件夹能否打开，再点击“扫描项目”。'],
 sync:['附件路径同步未完成','请先检查总表是否已有写入，再关闭总表，核对项目目录后点击“同步总表附件路径”。'],
 migration:['旧总表迁移未完成','请保留原表，核对旧表中的合同编号、发票号码和明细归属，保存并关闭后再迁移。'],
 import:['识别结果导入未完成','请先核对总表和“04_备份”中的副本，确认哪些行已写入，再处理未导入的记录。'],
 ai:['文件识别未完成','请检查原件是否清晰、完整，在资料工作台测试 AI 连接，再对该文件点击“重新识别”。'],
 model:['AI 服务连接未完成','请在资料工作台核对 DeepSeek API Key 和网络，再点击“测试连接”。'],
 review:['复核未通过','请展开该文件详情，对照原件补齐标出的字段，再确认复核。'],
 preflight:['整表预检未完成','请保存并关闭总表，确认资料库目录可读写，再点击“开始整表预检”。'],
 connection:['申报页连接未完成','请在南网专用浏览器登录并打开“合同业绩信息”列表，清除筛选，回到助手刷新页面列表并重新连接。'],
 draft:['录入已暂停','请先到南网核对本条记录是否已保存，再回到合同列表。重新预检并连接后，可先用“仅核对”确认已有记录。'],
 report:['报告未能导出','请关闭同名文件并检查目录写入权限和剩余空间；先在“任务记录”查看流水，不要为导出报告重复录入。']
} as const
export type Area=keyof typeof guidance
export type Advice={reason:string,action:string}
type Rule=[RegExp,string,string]
const accounts:Rule[]=[
 [/invalid.*(jwt|token)|token.*expired|missing authorization token|otp_expired/i,'登录凭证或邮件链接已失效','请重新登录。若正在重置密码，请重新申请重置邮件并打开最新的链接。'],
 [/invalid login credentials/i,'邮箱或密码不正确','请核对邮箱、密码及大小写；忘记密码时可使用登录页的密码重置功能。'],
 [/email not confirmed/i,'邮箱尚未验证','请打开验证邮件中的链接，验证后再登录。'],
 [/user already registered|already been registered|email.*already.*exist/i,'该邮箱已经注册','请直接登录；管理员可在账号列表中查询已有账号。'],
 [/invalid.*email|email.*invalid/i,'邮箱格式不正确','请填写完整邮箱地址，检查是否有空格或缺少 @。'],
 [/weak password|password should|password must|password.*(?:minimum|at least).*characters|same_password/i,'新密码不符合要求','请按页面的密码要求设置与旧密码不同的新密码。'],
 [/permission denied|admin permission required|not authorized|unauthorized|forbidden/i,'当前账号没有管理员权限或登录状态已失效','请重新登录；仍被拒绝时请联系管理员核对权限。'],
 [/jwt expired|session.*(expired|missing)|invalid session/i,'登录状态已过期','请重新登录助手，再回到刚才的页面继续。'],
 [/edge function returned a non-2xx/i,'服务器处理失败','请先刷新列表确认操作结果，如仍失败，请告知管理员出错时间及操作名称。'],
 [/not found|does not exist/i,'没有找到对应的账号或记录','请刷新账号列表，核对邮箱和账号状态。'],
 [/duplicate key|unique constraint|23505/i,'这条信息已经存在','请刷新账号列表，核对已有记录，不要重复创建。']
]
const ai:Rule[]=[
 [/HTTP 401|invalid api key|authentication fails/i,'AI 服务未接受当前密钥','请在资料工作台重新填写有效的 DeepSeek API Key，测试连接成功后再识别。'],
 [/HTTP 402|insufficient balance/i,'AI 服务余额不足','请核对服务账户余额或联系密钥提供方，恢复额度后只重试失败的文件。'],
 [/HTTP 403/i,'当前密钥没有使用此 AI 服务的权限','请确认密钥可以使用所选模型或文字识别服务，再测试连接。'],
 [/HTTP 413/i,'文件超过识别服务允许的大小','请先压缩或拆分文件，确保单个文件不超过 100 MiB，重新扫描后再识别。'],
 [/HTTP 400|HTTP 422/i,'识别服务未接受这次请求','请确认原件未加密且可打开，检查模型是否可用，再单独识别该文件。'],
 [/HTTP 429|rate limit|too many requests/i,'AI 服务请求过于频繁','请稍等片刻，减少每批文件数量，只重试失败的文件。'],
 [/HTTP 5\d\d/i,'AI 服务暂时没有正常响应','请稍后测试连接，恢复后只重试失败的文件。'],
 [/模型列表为空|HTTP 404/i,'没有找到可用的 AI 模型或服务','请刷新模型列表，选择当前账号可用的模型；列表仍为空时请核对密钥权限。'],
 [/没有识别到文字/,'原件中没有识别出可用文字','请检查扫描页是否空白、模糊或倒置，换用清晰原件后重新识别。'],
 [/JSON|ZodError|结构化内容|缺少 pages|接口返回错误内容/i,'识别服务返回的内容不完整，无法读取字段','请重新识别该文件。仍失败时，换用其他可用模型或对照原件手工填写总表。']
]
const disk:Rule[]=[
 [/QuotaExceededError|可用存储空间不足/i,'保存位置的可用空间不足','请检查磁盘和浏览器的可用空间，保留资料库和备份，腾出空间后重试。'],
 [/不支持目录选择|showDirectoryPicker/i,'当前浏览器不支持选择本地资料库','请使用电脑上的新版 Chrome 或 Edge 打开助手，再选择资料库。'],
 [/NotAllowedError|SecurityError|permission denied/i,'助手未获得目录的读写权限','请在资料工作台点击“打开已有资料库”，重新选择目录，并在浏览器询问时允许读写。'],
 [/NotFoundError|could not be found/i,'原来的文件或目录已找不到','请确认文件没有被移动或改名，重新选择资料库并同步附件路径。'],
 [/NoModificationAllowedError|EBUSY|EPERM/i,'文件被占用或目录为只读','请关闭 Excel、WPS 和文件预览，检查目录是否可写，再重新操作。'],
 [/central directory|corrupt(ed)? zip|jszip|invalid signature|unsupported compression/i,'总表不是可读取的 Excel 工作簿，可能已损坏或加密','请用 Excel 或 WPS 打开检查，另存为未加密的 .xlsx 文件；无法打开时请核对“04_备份”中的副本。'],
 [/indexeddb|databaseclosederror|openfailederror|invalidstateerror|data(clone|base)error/i,'浏览器未能读取或保存本机记录','请关闭重复打开的助手窗口，允许此网站保存本地数据，再用原浏览器打开资料库。不要清空浏览器数据。']
]

function clean(text:string){
 return text.replace(/\b(?:bearer\s+|sk-)[\w.+/=-]+/gi,'[已隐藏]')
  .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g,'[已隐藏]')
  .replace(/((?:api[_ -]?key|access_token|refresh_token|password|authorization|密码)["']?\s*[:=]\s*["']?)[^\s"',，；}]+/gi,'$1[已隐藏]')
  .replace(/https?:\/\/[^\s，；。]+\?[^\s，；。]+/gi,'[链接已隐藏]')
  .replace(/\s+at [\w.<>]+ \([^)]*:\d+:\d+\)[\s\S]*/,'').trim()
}

export function explainFailure(error:unknown,area:Area):Advice{
 const e=error as {name?:string,message?:string,code?:string,target?:string,stage?:string}
 const raw=clean(typeof error==='string'?error:String(e?.message||''))
 const text=[e?.name,e?.code,raw].join(' ')
 const [fallback,step]=guidance[area]
 const log=raw.match(/\[日志 [^\]\r\n]+\]/)?.[0]
 const result=(reason:string,action:string):Advice=>({
  reason:(reason+(log&&!reason.includes(log)?' '+log:'')).replace(/[。；]+$/,''),
  action
 })
 const account=area==='account'||area==='admin',model=area==='model'||area==='ai'
 const match=(rules:Rule[])=>rules.find(([pattern])=>pattern.test(text))
 if(model&&/OCR 未识别到可用文字/.test(raw)){
  const pages=raw.match(/返回 \d+ 页/)?.[0]
  return result('未识别出文字'+(pages?'（'+pages+'）':'')+'，可能是原件不清晰或识别服务临时异常','请核对原件是否空白、模糊或倒置。若原件清晰，稍后只重新识别该文件。')
 }
 const rule=(account?match(accounts):model?match(ai):undefined)||match(disk)
 if(rule){
  const target=e?.target?'（'+clean(e.target)+'）':''
  const status=model?raw.match(/HTTP \d{3}/)?.[0]:''
  const action=area==='report'?rule[2]+' '+guidance.report[1]:rule[2]
  return result(rule[1]+target+(status?'（'+status+'）':''),action)
 }
 if(/failed to fetch|networkerror|network request failed|fetch failed|econnrefused|\boffline\b/i.test(text))
  return result('网络连接失败，'+fallback,area==='connection'?'请检查本机连接器是否已启动，允许浏览器访问本地网络，再刷新页面列表。':area==='draft'?step:'请检查网络是否正常，恢复后再试。')
 if(/rate limit|too many requests|HTTP 429/i.test(text))return result('操作过于频繁','请稍等片刻再试，避免连续点击。')
 if(/TimeoutError|timed out|ETIMEDOUT/i.test(text))return result(fallback+'，等待响应超时',step)
 if(/加载动态模块|dynamically imported module|ChunkLoadError|数据处理线程异常/i.test(text))
  return result('助手页面的部分功能没有加载成功','请先保存手头的修改，按 Ctrl + F5 重新加载助手，再打开资料库。')
 if(model&&/HTTP \d{3}/.test(raw))return result(fallback+'（'+raw.match(/HTTP \d{3}/)![0]+'）',step)
 const readable=/[㐀-鿿]/.test(raw)&&!/<(!doctype|html|body)|^\s*[\[{]/i.test(raw)
 let reason=readable?raw:fallback
 reason=reason.replace(/回读不一致/g,'平台显示值与填写值不一致').replace(/复读验证/g,'写入后核对').replace(/复读不一致/g,'写入后核对不一致')
  .replace(/目录句柄/g,'目录授权').replace(/控件不可编辑|为只读控件/g,'当前不能编辑')
  .replace(/单元格未进入编辑状态/g,'单元格没有进入可填写状态')
 let action=step as string
 if(area==='report')return result(reason,step)
 if(/设备绑定校验失败|设备密钥|设备验证失败|设备认证失败|设备认证挑战/.test(raw))
  action='请使用账号已绑定的电脑，启动最新版连接器，重新登录并核对确认码。更换电脑时请联系管理员核对设备绑定。'
 else if(/总表或规则已变化|总表在编辑期间|附件已[变改]|工作簿已变化|队列与预检|缺少有效的录入清单/.test(raw))
  action='请核对总表及附件的最新版本，保存并关闭总表，重新执行“开始整表预检”，再连接申报页。'
 else if(/未处于可编辑状态|新增.*入口不可用/.test(raw))
  action='请从南网业绩汇总列表进入可编辑的申请，确认能看到并使用“新增”按钮。若只能查看，请核对申报期限和账号权限。'
 else if(/附件目录过深|无效相对路径/.test(raw))
  action='请按“资料工作台”的目录说明整理文件夹，去掉多余层级，再扫描并同步总表附件路径。'
 else if(/没有表头|重复或空白表头|未匹配的字段|隐藏资料/.test(raw))
  action='请在原表副本中取消隐藏和筛选，对照空白模板核对表头名称，不要合并或留空。保存并关闭副本后重新迁移。'
 else if(/旧表.*发票|发票缺少合同|明细合同名称未唯一匹配/.test(raw))
  action='请在旧表副本中核对发票号码和明细，每张发票只对应一份合同，确认没有空号或重复号码后重新迁移。'
 else if(/冲突的|多份识别|没有可写入|完整性风险|未命中筛选/.test(raw)&&area==='import')
  action='请展开识别详情，对照原件核对项目、合同和发票归属；只勾选已确认的记录，再导入。'
 else if(/同名合同|合同名称重复/.test(raw))action=area==='draft'?'请在平台对照合同名称、型号、签订日期、金额和附件，确认是哪份合同后先用“仅核对”，不要重复新增。':'请在“合同信息”中核对重名行；确属不同合同时，请区分名称或开启合同自动编号。'
 else if(/附件上传失败|已有附件|仅支持单个文件|文件为空|附件数据未能/.test(raw))
  action='请先确认平台上已有的附件，核对原件能否打开、文件格式、大小和数量。不要重复上传已成功的文件。'
 else if(/明细列|单元格未进入|列与输入框|匹配到 \d+ 项|控件|表头|操作列|候选菜单/.test(raw))
  action='请检查南网页面是否已加载完、能否手工编辑该字段，关闭遮挡的弹窗。若仍不匹配，请保留页面截图和字段名称交给管理员。'
 else if(/回读不一致|回读未完成|平台.*不一致|与总表不一致/.test(raw))
  action='请对照总表和平台已保存的值，确认哪一项需要修正。不要重复新增，修正后先用“仅核对”。'
 else if(/分页|行数不全|清除表格搜索|列表仍在加载/.test(raw))
  action='请清空平台列表的筛选条件，调大每页条数，确认全部记录已显示后再核对。'
 else if(/已在运行|其他窗口正在录入/.test(raw))action='请回到正在录入的窗口查看进度，等任务结束后再操作，不要同时启动两批录入。'
 else if(/缺少.*工作表|总表表头|模板版本|表头.*不符|样例文件/.test(raw))
  action='请确认打开的是正式总表而非样例。旧模板请先用“迁移模板”生成副本，核对后再使用。'
 else if(/重复发票|发票号码已关联|发票路径在总表中重复/.test(raw))
  action='请对照发票原件，检查“发票信息”C 列票号与 J 列附件路径，确认同一张发票只对应一行。'
 else if(/备份|恢复失败|写入后.*不一致|复读.*失败/.test(raw)&&area!=='draft')
  action='请先保留现有总表，对照“04_备份”中的副本核实写入结果，再决定是否恢复，避免覆盖已有数据。'
 else if(/选中的合同|没有剩余任务/.test(raw))action='请查看“任务记录”确认完成情况；若只想核实已有草稿，请选择“仅核对”。'
 else if(/未查到合同|未查到发票/.test(raw))action='请在南网确认当前申请、合同名称和发票号码，清空筛选后查看完整列表。“仅核对”不会新增记录。'
 else if(readable){
  const parts=reason.match(/^(.{2,}?[。，；！])\s*((?:请|建议|可在|需要先).{5,})$/s)
  if(parts&&!/。.*请.*。.*请/.test(reason))return result(parts[1].replace(/[，。；！]$/,''),parts[2])
  if(/^请/.test(reason))return result(fallback,reason)
 }
 return result(reason,action)
}

export function guidedMessage(error:unknown,area:Area){
 const {reason,action}=explainFailure(error,area)
 return reason+'。\n下一步：'+action.replace(/[。；]+$/,'')+'。'
}
