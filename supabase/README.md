# Supabase 数据托管

项目使用 Supabase Free 方案保存登录账号、角色、审批日志、操作日志和简化任务摘要。工作簿、合同、发票、附件和南网专用浏览器的登录配置继续保存在使用者电脑。

## 云端初始化

目标项目是 `nanwang-performance`。数据库迁移通过版本化脚本维护，Edge Functions 会在每次请求时重新验证登录会话和管理员权限。

1. 依次应用 `migrations/202612220001_auth_and_audit.sql`、`migrations/202612220002_service_role_access.sql`、`migrations/202612220003_protect_last_admin.sql`、`migrations/202612220004_atomic_admin_actions.sql`、`migrations/202612230001_account_access_windows.sql` 和 `migrations/202612240001_device_binding.sql`、`migrations/202612250001_device_key_binding.sql` 、`migrations/202612250003_cloud_device_login.sql` 和 `migrations/202612260001_local_device_login.sql`。最新设备绑定使用连接器生成的 ECDSA P-256 公钥，私钥由 Windows DPAPI 保护并留在绑定电脑。每个普通账号只有一个公钥，管理员重新绑定后旧电脑失效。
2. 在 Supabase Dashboard 的 Authentication > Users 创建首个用户。当前账号列表为空，所以第一名管理员尚未建立。
3. 在 SQL Editor 执行 `bootstrap-first-admin.sql`，把占位邮箱替换成刚创建用户的邮箱。脚本只会在恰好更新一条记录时提交。
4. 关闭公开邮箱注册。其后账号由平台管理后台创建。
5. 部署 `admin-users`、`admin-create-user`、`admin-user-action`、`write-operation-log` 和 `device-auth` Edge Functions。普通账号登录时，官网从云端取得一次性挑战，再通过 `nanwang-connector://device-login` 唤起当前电脑的连接器。用户核对官网和连接器确认码并在连接器中确认后，连接器使用本机私钥签名并提交固定云端接口，服务端校验账号绑定公钥后发放短期设备会话。云端只保存挑战摘要和绑定公钥摘要，不再通过 Realtime 或轮询把挑战交给远程电脑自动签署。登录认证不依赖浏览器访问 127.0.0.1。管理员免设备密钥校验。先执行全部数据库迁移，再部署 Functions，最后发布网页与新版连接器。连接器最低版本为 1.14.1。旧版 `connector-pending`、`connector-sign`、`verify` 入口返回 410，升级迁移会清除旧设备会话，所有普通用户需重新登录。Windows 协议只在当前 Windows 用户下注册。取消确认使用独立签名内容，取消签名不能作为批准签名使用。绑定变更和会话创建通过数据库行锁串行处理。管理员重新绑定时会删除该账号全部设备挑战和会话。`SUPABASE_SERVICE_ROLE_KEY` 只保存在 Supabase Function secrets 中。

## 本地运行

复制 `.env.example` 为 `.env.local`，填写项目 URL 与 Publishable key，然后运行 `npm run dev`。当前工作目录已有被 Git 忽略的本地配置。

远程网页只负责登录和数据库权限。每台需要操作南网的电脑都需运行本机的“启动南网业绩助手.bat”，本机 Bridge 会验证用户登录状态和账号是否启用。南网专用浏览器配置、附件和原始资料保持在本机。

## 本机绑定验证

`npm run test` 包含设备协议、浏览器认证、云函数和账号切换回归测试。`node tools/local-device-auth-qa.mjs --live` 在已配置 Supabase 上创建临时验收账号，使用两组临时设备密钥验证绑定匹配、错配、取消、重放、账号隔离、重新绑定与旧会话撤销，结束后删除本次临时账号。测试不会改动现有用户绑定或使用期限。报告保存在 `outputs/local-device-auth-live-qa.json`，不保存口令、私钥、签名和会话令牌。

协议链接包含短期验证材料，请勿转发。每次登录都需在当前电脑确认。此方案仍依赖 Windows 用户密钥保护，不能阻止已经完全控制绑定电脑或主动转发并确认登录的人员。连接器安装和云服务继续使用现有资源，不引入收费服务。
