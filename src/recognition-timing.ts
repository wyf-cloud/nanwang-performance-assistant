// Shared by the website (progress/logs) and the installed page helper (actual clicks).
export const RECOGNITION_WAIT_MS=10_000
export const MAX_RECOGNITION_RETRIES=9
export const MAX_RECOGNITION_CLICKS=1+MAX_RECOGNITION_RETRIES
export function requireRecognitionTiming(info:{platformRecognition?:boolean,recognitionFirstWaitMs?:number}){
 if(!info.platformRecognition||info.recognitionFirstWaitMs!==RECOGNITION_WAIT_MS)
  throw Error('当前连接器不支持新版发票识别规则。请安装 1.15.2 或更高版本的连接器，再重新连接申报页。')
}
