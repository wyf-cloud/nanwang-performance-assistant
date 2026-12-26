import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {existsSync} from 'node:fs'
import {mkdir, copyFile, cp, readFile, writeFile, rename} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {buildPageHelper} from '../platform-messenger.mjs'
import {readLocalSupabaseConfig} from '../bridge-auth.mjs'
import {build as esbuildBuild} from 'esbuild'

const root = fileURLToPath(new URL('../../', import.meta.url))
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const installerRoot = path.join(root, 'outputs', 'installer')
const output = path.join(installerRoot, 'v' + pkg.version)
const stage = path.join(root, 'outputs', 'connector-build', 'payload-' + Date.now())
const app = path.join(stage, 'app')
const runtime = path.join(stage, 'runtime')
const desktop = path.join(stage, 'desktop')
function run(command, args, options = {}) {
  const result = spawnSync(command, args, {cwd: root, encoding: 'utf8', ...options})
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.error) throw result.error
  if (result.status !== 0) throw Error('构建步骤失败，退出码 ' + result.status)
  return result
}
if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('请在 Windows x64 上运行安装包构建。')
const iscc = process.env.ISCC_PATH || path.join(process.env.LOCALAPPDATA, 'Programs', 'Inno Setup 6', 'ISCC.exe')
const c = readLocalSupabaseConfig(root)
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(c.supabaseUrl)) throw Error('请配置有效的 Supabase 项目地址。')
let isPublic = /^sb_publishable_[A-Za-z0-9_-]+$/.test(c.publishableKey)
if (!isPublic && c.publishableKey.split('.').length === 3) {
  try { isPublic = JSON.parse(Buffer.from(c.publishableKey.split('.')[1], 'base64url')).role === 'anon' } catch {}
}
if (!isPublic) throw Error('安装包只接受 Supabase 公开访问密钥。')
if (!existsSync(iscc)) throw Error('请安装 Inno Setup 6 或设置 ISCC_PATH。')
const preferredNode = path.join(process.env.LOCALAPPDATA, 'Programs', 'node-v24.22.1', 'node.exe')
const node = process.env.CONNECTOR_NODE_EXE || (existsSync(preferredNode) ? preferredNode : process.execPath)
const nodeRoot = path.dirname(node)
const license = path.join(nodeRoot, 'LICENSE')
if (!existsSync(license)) throw Error('缺少 Node.js 随附 LICENSE，请设置 CONNECTOR_NODE_EXE 指向包含 LICENSE 的官方运行时。')
const nodeVersion = spawnSync(node, ['--version'], {encoding: 'utf8'}).stdout.trim()
console.log('构建连接器 ' + pkg.version + '，运行时 ' + nodeVersion)
await mkdir(path.join(app, 'tools'), {recursive: true})
await mkdir(runtime, {recursive: true})
await mkdir(output, {recursive: true})
const electronRoot = path.join(root, 'node_modules', 'electron')
const electronVersion = JSON.parse(await readFile(path.join(electronRoot, 'package.json'), 'utf8')).version
if (!existsSync(path.join(electronRoot, 'dist', 'electron.exe'))) throw Error('请先执行 node node_modules/electron/install.js 安装 Electron 运行环境。')
await cp(path.join(electronRoot, 'dist'), desktop, {recursive: true})
await rename(path.join(desktop, 'electron.exe'), path.join(desktop, 'NanwangConnector.exe'))
const desktopApp = path.join(desktop, 'resources', 'app')
await mkdir(desktopApp, {recursive: true})
for (const file of ['main.cjs', 'device-login.cjs', 'preload.cjs', 'index.html', 'window.css', 'renderer.js']) await copyFile(path.join(root, 'tools', 'connector', 'desktop', file), path.join(desktopApp, file))
await copyFile(path.join(root,'tools','device-identity.cjs'),path.join(desktopApp,'device-identity.cjs'))
await writeFile(path.join(desktopApp, 'package.json'), JSON.stringify({name: 'nanwang-connector', productName: '南网连接器', version: pkg.version, main: 'main.cjs', private: true}, null, 2) + '\n')
await copyFile(node, path.join(runtime, 'node.exe'))
await copyFile(license, path.join(runtime, 'LICENSE'))
const files = ['browser-bridge.mjs', 'bridge-auth.mjs', 'platform-messenger.mjs', 'runtime-log.mjs', 'connector-metadata.mjs', 'device-identity.cjs']
for (const file of files) await copyFile(path.join(root, 'tools', file), path.join(app, 'tools', file))
await copyFile(path.join(root, 'tools', 'connector', 'connector.mjs'), path.join(app, 'tools', 'connector.mjs'))
await mkdir(path.join(app,'tools','connector'),{recursive:true})
await copyFile(path.join(root,'tools','connector','device-key-client.mjs'),path.join(app,'tools','connector','device-key-client.mjs'))
await esbuildBuild({entryPoints:[path.join(root,'tools','connector','cloud-device-channel.mjs')],bundle:true,platform:'node',format:'esm',target:'node22',outfile:path.join(app,'tools','connector','cloud-device-channel.mjs'),logLevel:'silent'})
await writeFile(path.join(app, 'package.json'), JSON.stringify({name: 'nanwang-connector-runtime', version: pkg.version, private: true, type: 'module'}, null, 2) + '\n')
await writeFile(path.join(app, '.env.local'), 'VITE_SUPABASE_URL=' + c.supabaseUrl + '\nVITE_SUPABASE_PUBLISHABLE_KEY=' + c.publishableKey + '\n')
const helper = await buildPageHelper()
await writeFile(path.join(app, 'page-helper.js'), helper)
const dependencies = {}
for (const name of ['playwright', 'playwright-core']) {
  await cp(path.join(root, 'node_modules', name), path.join(app, 'node_modules', name), {recursive: true, dereference: true})
  dependencies[name] = JSON.parse(await readFile(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version
}
const manifest = {
  product: 'nanwang-connector', version: pkg.version, platform: 'win32-x64',
  nodeVersion, dependencies, helperSha256: createHash('sha256').update(helper).digest('hex'),
  website: 'https://wyf-cloud.github.io/nanwang-performance-assistant/',
  supabaseUrl: c.supabaseUrl, builtAt: new Date().toISOString(), signed: false,
  launchMode: 'desktop-window', updateMode: 'manual-reinstall', electronVersion,
  deviceAuthTransport: 'local-protocol', deviceAuthProtocolVersion: 2, remoteSigningEnabled: false,
}
await writeFile(path.join(app, 'connector-manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
const instructions = `南网业绩助手连接器 ${pkg.version}\r\n\r\n适用 Windows 10/11 64 位，电脑需已安装 Chrome 或 Edge。Node.js 运行环境已包含在安装包中。\r\n\r\n一、安装与使用\r\n双击安装程序，按提示完成安装。安装仅作用于当前 Windows 用户，无需管理员权限。默认创建桌面快捷方式并勾选“登录 Windows 后自动打开连接器窗口”，可在安装时取消。\r\n双击桌面或开始菜单中的“南网连接器”，会显示独立控制窗口。点击“打开官网”进入业绩助手平台。运行时可以最小化到任务栏，重复双击快捷方式会重新显示窗口。无需运行旧版 bat 脚本。关闭窗口会结束此连接器本次启动的服务，请先保存正在处理的任务。\r\n平台网址 https://wyf-cloud.github.io/nanwang-performance-assistant/\r\n使用管理员分配的账号登录平台。普通账号登录时，点击官网“打开本机连接器”，允许浏览器打开连接器，核对确认码并确认本机登录。需要在当前电脑安装本版本。设备认证不需要设置浏览器本地网络权限。点击平台中的浏览器功能按钮后，浏览器可能询问访问本机服务的权限，请按页面提示允许。\r\n\r\n控制窗口提供“导出设备绑定码到记事本”。连接器为本机生成 ECDSA P-256 密钥，私钥使用 Windows DPAPI 加密保存在当前 Windows 用户的本机配置中，报告只包含公钥。将绑定码交给管理员，在平台“用户与权限”中绑定该公钥。普通账号登录时，官网通过 Windows 本机协议把一次性挑战交给当前电脑连接器。用户核对确认码并确认后，连接器用本机私钥签名，服务器验证后才开放账号数据。连接器不再通过云端接收并自动签署其他电脑的登录请求。每个账号只有一个有效设备公钥，重新绑定后旧设备会立即失效。管理员账号免设备密钥校验。\r\n\r\n二、证书与提示\r\n本安装包未做数字签名。Windows 可能显示“未知发布者”或 SmartScreen 提示。请确认安装文件来源。组织策略可能限制未签名程序运行，此限制需要由电脑管理员处理。\r\n\r\n三、旧版服务与端口\r\n连接器默认使用本机 127.0.0.1:5174。如果出现端口占用提示，请检查是否已运行连接器或旧版启动脚本，保留一个服务窗口即可。安装程序不会终止其它 Node.js 服务。\r\n安装前如已运行旧版 bat，请保存正在处理的任务，再自行关闭旧版服务窗口，然后从开始菜单打开“南网连接器”。\r\n\r\n四、数据与卸载\r\n账号和使用期限继续由 Supabase 校验。本地服务仅监听本机地址，允许平台网页来源，业务接口仍要求有效登录。安装包只包含公开连接配置，没有管理员密码或 Supabase 管理密钥。\r\n合同、发票、资料库、浏览器配置及日志保存在原位置。卸载只移除程序和本程序创建的快捷方式，不删除这些资料。\r\n卸载前请保存任务并关闭连接器窗口，然后在 Windows“设置 — 应用”中卸载“南网业绩助手连接器”。\r\n运行日志位于 %LOCALAPPDATA%\\NanwangPerformanceAssistant\\logs。窗口启动诊断位于同目录 connector-window.log。界面会显示连接状态和中文操作提示。\r\n\r\n五、更新\r\n此版本使用手动覆盖安装更新。请先关闭连接器窗口，再安装新的安装包。不会自动下载或执行更新。\r\n\r\n第三方组件包括 Node.js、Playwright 及其随附依赖。许可证与第三方声明随安装目录内对应组件分发。\r\n`
await writeFile(path.join(stage, '安装说明.txt'), '\ufeff' + instructions)
run(iscc, ['/Qp', '/DPayloadDir=' + stage, '/DOutputDir=' + output, '/DAppVersion=' + pkg.version, path.join(root, 'tools', 'connector', 'installer.iss')])
const installer = path.join(output, `NanwangConnector-${pkg.version}-Setup-x64.exe`)
const data = await readFile(installer)
if (data.subarray(0, 2).toString() !== 'MZ') throw Error('安装文件格式校验失败。')
const report = {installer, payload: stage, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'), ...manifest}
await writeFile(path.join(output, 'build-result.json'), JSON.stringify(report, null, 2) + '\n')
await writeFile(installer + '.sha256', report.sha256 + '  ' + path.basename(installer) + '\n')
await copyFile(path.join(stage, '安装说明.txt'), path.join(output, '安装说明.txt'))
console.log(JSON.stringify(report, null, 2))

