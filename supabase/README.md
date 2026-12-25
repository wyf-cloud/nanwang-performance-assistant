# Supabase 数据托管

项目使用 Supabase Free 方案保存登录账号、角色、审批日志、操作日志和简化任务摘要。工作簿、合同、发票、附件和南网专用浏览器的登录配置继续保存在使用者电脑。

## 云端初始化

目标项目是 `nanwang-performance`。数据库迁移通过版本化脚本维护，Edge Functions 会在每次请求时重新验证登录会话和管理员权限。

1. 依次应用 `migrations/202612220001_auth_and_audit.sql`、`migrations/202612220002_service_role_access.sql`、`migrations/202612220003_protect_last_admin.sql`、`migrations/202612220004_atomic_admin_actions.sql`、`migrations/202612230001_account_access_windows.sql` 和 `migrations/202612240001_device_binding.sql`、`migrations/202612250001_device_key_binding.sql` 和 `migrations/202612250003_cloud_device_login.sql`。最新设备绑定使用连接器生成的 ECDSA P-256 公钥，私钥由 Windows DPAPI 保护并留在绑定电脑。每个普通账号只有一个公钥，管理员重新绑定后旧电脑失效。
2. 在 Supabase Dashboard 的 Authentication > Users 创建首个用户。当前账号列表为空，所以第一名管理员尚未建立。
3. 在 SQL Editor 执行 `bootstrap-first-admin.sql`，把占位邮箱替换成刚创建用户的邮箱。脚本只会在恰好更新一条记录时提交。
4. 关闭公开邮箱注册。其后账号由平台管理后台创建。
5. 部署 `admin-users`、`admin-create-user`、`admin-user-action`、`write-operation-log` 和 `device-auth` Edge Functions。普通账号登录时，官网把一次性挑战保存到云端，连接器主动通过 Supabase Realtime 接收挑战并签名，服务端校验后发放短期设备会话。登录认证不依赖浏览器访问 127.0.0.1。管理员免设备密钥校验。先执行全部数据库迁移，再部署 Functions，最后发布网页与新版连接器。旧连接器不包含签名通道，需重新安装新版。`SUPABASE_SERVICE_ROLE_KEY` 只保存在 Supabase Function secrets 中。

## 本地运行

复制 `.env.example` 为 `.env.local`，填写项目 URL 与 Publishable key，然后运行 `npm run dev`。当前工作目录已有被 Git 忽略的本地配置。

远程网页只负责登录和数据库权限。每台需要操作南网的电脑都需运行本机的“启动南网业绩助手.bat”，本机 Bridge 会验证用户登录状态和账号是否启用。南网专用浏览器配置、附件和原始资料保持在本机。
