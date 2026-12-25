import {fileURLToPath} from 'node:url'
import path from 'node:path'
import os from 'node:os'
import {readFileSync, mkdirSync, appendFileSync} from 'node:fs'

const appRoot = fileURLToPath(new URL('../', import.meta.url))
const manifest = JSON.parse(readFileSync(new URL('../connector-manifest.json', import.meta.url), 'utf8'))
process.chdir(appRoot)
process.env.NW_CONNECTOR_VERSION = manifest.version
process.env.NW_CONNECTOR_MANAGED = '1'
process.env.NW_HELPER_FILE = fileURLToPath(new URL('../page-helper.js', import.meta.url))
process.env.NW_LOG_DIR ||= path.join(process.env.LOCALAPPDATA || appRoot, 'NanwangPerformanceAssistant', 'logs')
process.env.NW_DESKTOP_DIR ||= path.join(os.homedir(), 'Desktop')
process.env.NW_BRIDGE_PORT ||= '5174'
process.env.NW_ALLOWED_ORIGINS = 'https://wyf-cloud.github.io'
process.title = '南网业绩助手连接器'
console.log('南网业绩助手连接器 ' + manifest.version)
console.log('运行时请保留此窗口，可以将窗口最小化。关闭窗口会断开网页与专用浏览器的连接。')
console.log('平台网址 https://wyf-cloud.github.io/nanwang-performance-assistant/')
console.log('日志目录 ' + process.env.NW_LOG_DIR)
process.on('uncaughtException', error => {
  if (error.code === 'EADDRINUSE') {
    console.error('连接端口已被占用。如果此前打开过连接器或旧版启动脚本，请保留一个服务窗口即可。')
  } else {
    console.error('连接器启动失败，请重新安装或联系管理员。错误代码 ' + (error.code || 'START_FAILED'))
  }
  try {
    mkdirSync(process.env.NW_LOG_DIR, {recursive: true})
    appendFileSync(path.join(process.env.NW_LOG_DIR, 'connector-startup.log'), new Date().toISOString() + ' 连接器启动失败 ' + (error.code || 'START_FAILED') + '\n')
    console.error('请查看运行日志目录中的 connector-startup.log。')
  } catch { console.error('启动诊断日志写入失败，请检查文件夹写入权限。') }
  process.exitCode = 1
})
await import('./browser-bridge.mjs')
