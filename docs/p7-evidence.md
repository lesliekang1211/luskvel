# P7 · 单主机同步与远程基础

P6 合并到 main 的提交为 cca7201。P7 仅使用本机合成数据，不发布服务，不接入个人笔记，不产生云费用。部署目标仍是 Vercel，Neon 和 R2 仍为候选。

## P7.1 · 认证和设备

- [x] TestBrowser 启动临时 HTTPS 服务，使用 Cookie 容器模拟浏览器提交授权页并跟随重定向到真实 127.0.0.1 临时端口。验证 S256 PKCE、口令重放拒绝、一次性恢复码、限速、注销与设备分离、刷新轮换、换机及撤销。服务端测试使用 SQLite 运行同一组数据库事务。这里没有模拟 Neon 或验证实际 Vercel 部署。
- [x] TestDPAPI 在 Windows 当前用户下验证保护和读取合成设备凭证并拒绝损坏副本。TestVaultRecovery 验证独立主密码、恢复材料更换、密文损坏和用途隔离。登录凭据与内容解锁分开。
- 服务端入口为 api/health.go 的路由分发及 vercel.json，普通健康检查仍独立运行。配置缺失时远程路由拒绝服务。使用 LUSKVEL_ORIGIN、LUSKVEL_DATABASE_URL、LUSKVEL_LOGIN_HASH、LUSKVEL_TOTP_SEED 和 LUSKVEL_RECOVERY_DIGESTS。仅在隔离服务端设置，勿放进网站或桌面构建。口令摘要由 remote.PasswordHash 生成，TOTP 使用至少 20 字节的无填充 Base32 种子，恢复码为独立随机令牌，服务端只配置空格分隔的 remote.Digest 摘要。数据库连接要求 verify-full。首次迁移入口为 `go run ./apps/server migrate`。
- Windows 绑定工具 `go run ./apps/bind https://隔离服务域名 新凭据文件` 在系统浏览器打开独立授权页。设备文件应置于当前用户受限目录，排除工作库和备份。授权码有效 90 秒，访问凭证 10 分钟，刷新凭证 30 天。当前为专用客户端流程，未验通用 OAuth 客户端。账号使用单个活动网页登录会话。
- [ ] 实际系统浏览器授权与接替主机、远程 PostgreSQL 迁移与并发、函数冷启动、域名和大陆直连、生产和预览凭据隔离、云端对象存储及费用均待实测。未部署任何真实服务。

参考 [原生应用回环授权](https://www.rfc-editor.org/rfc/rfc8252.html)、[PKCE](https://www.rfc-editor.org/rfc/rfc7636.html) 和 [OWASP 口令存储](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)。
