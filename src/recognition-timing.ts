// Shared by the website (progress/logs) and the installed page helper (actual clicks).
export type RecognitionTiming={intervalSeconds:number,retryCount:number}
export const defaultTiming:Readonly<RecognitionTiming>={intervalSeconds:40,retryCount:3}
// Leave room for the RPC timeout margin below the browser's 32-bit timer limit.
export const maxIntervalSeconds=Math.floor((2_147_483_647-120_000)/1000)
export function recognitionTiming(value:RecognitionTiming=defaultTiming):RecognitionTiming{
 if(!Number.isSafeInteger(value?.intervalSeconds)||value.intervalSeconds<1||value.intervalSeconds>maxIntervalSeconds)
  throw Error('重试间隔时间必填，请输入 1 至 '+maxIntervalSeconds+' 之间的整数秒。')
 if(!Number.isSafeInteger(value.retryCount)||value.retryCount<0||value.retryCount>=Number.MAX_SAFE_INTEGER)
  throw Error('重试次数必填，请输入非负整数。填写 0 表示仅识别一次。')
 return {intervalSeconds:value.intervalSeconds,retryCount:value.retryCount}
}
export function timingSummary({intervalSeconds,retryCount}:RecognitionTiming){
 return '每次最多等待 '+intervalSeconds+' 秒，'+(retryCount?'最多重试 '+retryCount+' 次（含首次共 '+(retryCount+1)+' 次）':'只识别一次，不重试')
}
export function requireRecognitionTiming(info:{platformRecognition?:boolean,customRecognitionTiming?:boolean}){
 if(!info.platformRecognition||!info.customRecognitionTiming)
  throw Error('当前连接器不支持自定义发票识别间隔和次数。请安装 1.15.4 或更高版本的连接器，再重新连接申报页。')
}
