import type {Job} from './jobs'

export interface DraftEntryInput {
 contractOnly?:boolean
 upgradeRequired?:boolean
 browserReady:boolean
 root:boolean
 passed:boolean
 ready:boolean
 connected:boolean
 jobs:Pick<Job,'yj'>[]
 mode:string
 selected:string
 busy:string
 running:boolean
}

export function draftEntryStatus(s:DraftEntryInput){
 const reasons:string[]=[]
 if(s.upgradeRequired)reasons.push('先更新浏览器服务，再连接申报页录入。当前仅可查看，不能保存草稿。')
 if(!s.browserReady)reasons.push('打开南网专用浏览器并登录平台，进入合同业绩列表后刷新页面列表。')
 if(!s.root)reasons.push('在当前窗口打开本次录入使用的资料库。')
 if(s.root&&!s.passed)reasons.push('在当前窗口完成数据预检，并处理全部拦截项。')
 if(s.passed&&!s.ready)reasons.push('录入曾中断，请重新预检并连接当前申报页。')
 if(!s.connected&&!s.upgradeRequired)reasons.push('预检通过后，点击“连接申报页”以确认当前申请与目标页面。')
 if(s.connected&&!s.jobs.length)reasons.push(s.contractOnly?'本批次没有可录入合同，请核对合同信息及合同附件路径并重新预检。':'本批次没有可录入合同，请检查预检结果中的合同与发票关联。')
 if(s.jobs.length&&s.mode==='录入选中的合同'&&!s.jobs.some(j=>j.yj===s.selected))reasons.push('请选择一份要录入的合同。')
 if(s.running)reasons.push('当前任务正在执行，请等待完成或暂停。')
 else if(s.busy)reasons.push(`正在${s.busy}，请等待完成。`)
 return {allowed:reasons.length===0,reasons}
}
