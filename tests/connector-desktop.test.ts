import {describe,it,expect} from 'vitest'
import {readFileSync} from 'node:fs'
const read=(file:string)=>readFileSync(new URL('../tools/connector/'+file,import.meta.url),'utf8')
describe('连接器独立控制窗口',()=>{
 it('安装快捷方式打开可见桌面窗体',()=>{
  const installer=read('installer.iss')
  expect(installer).toContain('desktop\\NanwangConnector.exe')
  expect(installer).not.toContain('runminimized')
  expect(installer).toContain('登录 Windows 后自动打开连接器窗口')
 })
 it('官网按钮固定打开已部署的平台',()=>{
  const main=read('desktop/main.cjs')
  expect(main).toContain("const WEBSITE = 'https://wyf-cloud.github.io/nanwang-performance-assistant/'")
  expect(main).toContain('shell.openExternal(WEBSITE)')
  expect(main).toContain("app.on('second-instance',(_event,argv)=>{showWindow();dispatchDeviceLogin(argv)})")
  expect(main).toContain('window.restore()')
 })
 it('页面隔离 Node 并限制导航',()=>{
  const main=read('desktop/main.cjs')
  expect(main).toContain('nodeIntegration:false')
  expect(main).toContain('contextIsolation:true')
  expect(main).toContain('sandbox:true')
  expect(main).toContain("setWindowOpenHandler(()=>({action:'deny'}))")
  expect(read('desktop/index.html')).toContain("script-src 'self'")
 })
 it('断开连接时保留官网按钮',()=>{
  expect(read('desktop/index.html')).toContain('aria-label="打开官网"')
  const renderer=read('desktop/renderer.js')
  expect(renderer).not.toContain("byId('open-website').disabled")
  expect(renderer).toContain('window.connector.openWebsite()')
 })
})
