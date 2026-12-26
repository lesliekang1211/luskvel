# P7 · 单主机同步与远程基础

P6 合并到 main 的提交为 cca7201。P7 仅使用本机合成数据，不发布服务，不接入个人笔记，不产生云费用。部署目标仍是 Vercel，Neon 和 R2 仍为候选。

## P7.1 · 认证和设备

- [x] TestBrowser 启动临时 HTTPS 服务，使用 Cookie 容器模拟浏览器提交授权页并跟随重定向到真实 127.0.0.1 临时端口。验证 S256 PKCE、口令重放拒绝、一次性恢复码、限速、注销与设备分离、刷新轮换、换机及撤销。服务端测试使用 SQLite 运行同一组数据库事务。这里没有模拟 Neon 或验证实际 Vercel 部署。
- [x] TestDPAPI 在 Windows 当前用户下验证保护和读取合成设备凭证并拒绝损坏副本。TestVaultRecovery 验证独立主密码、恢复材料更换、密文损坏和用途隔离。登录凭据与内容解锁分开。
- 服务端入口为 api/health.go 的路由分发及 vercel.json，普通健康检查仍独立运行。配置缺失时远程路由拒绝服务。使用 LUSKVEL_ORIGIN、LUSKVEL_DATABASE_URL、LUSKVEL_LOGIN_HASH、LUSKVEL_TOTP_SEED 和 LUSKVEL_RECOVERY_DIGESTS。仅在隔离服务端设置，勿放进网站或桌面构建。口令摘要由 remote.PasswordHash 生成，TOTP 使用至少 20 字节的无填充 Base32 种子，恢复码为独立随机令牌，服务端只配置空格分隔的 remote.Digest 摘要。数据库连接要求 verify-full。首次迁移入口为 `go run ./apps/server migrate`。
- Windows 绑定工具 `go run ./apps/bind https://隔离服务域名 新凭据文件` 在系统浏览器打开独立授权页。设备文件应置于当前用户受限目录，排除工作库和备份。授权码有效 90 秒，访问凭证 10 分钟，刷新凭证 30 天。当前为专用客户端流程，未验通用 OAuth 客户端。账号使用单个活动网页登录会话。
- [ ] 实际系统浏览器授权与接替主机、远程 PostgreSQL 迁移与并发、函数冷启动、域名和大陆直连、生产和预览凭据隔离、云端对象存储及费用均待实测。未部署任何真实服务。

参考 [原生应用回环授权](https://www.rfc-editor.org/rfc/rfc8252.html)、[PKCE](https://www.rfc-editor.org/rfc/rfc7636.html) 和 [OWASP 口令存储](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)。

## P7.2 · 策略与队列

- [x] go vet ./...、go test ./... -count=1。TestPolicyMoves 从真实 SQLite 工作库读取文档、块与关联，验证继承和覆盖，四种范围移动与逆向移动，拒绝合成敏感内容。未配置的根文档默认不上传。查询条件、附件哈希、执行环境及本地引用目标不进入投影。集合先按所属文档做增量。
- [x] TestDurable 使用 HTTPS、临时队列数据库和服务端事务。丢回执后重开队列查证，测试重复、换载荷、乱序、离线撤权和墓碑。TestFence 验证取消后迟到的旧操作被拒，批次内一个版本冲突时整体回滚。TestCompare 覆盖共同基线、单侧更新、两侧变化、缺失和远端独有。代次不同、旧库缺文档或基线不符时阻止发送。
- Windows 命令入口 go run ./apps/sync -config 本机策略文件。JSON 字段 Root、Device、Vault、Workspace、Rules 分别指定关闭桌面后的工作库目录、绑定文件、密钥信封文件、工作库 ID 和以文档 ID 为键的布尔授权表。首次用 -init-key 指定新离线恢复文件，独立主密码在终端输入。设备和恢复文件必须分别安全存放，均不得提交。默认只预览和暂存，-send 还需确认。仅检查了命令帮助与分模块集成，尚未实际连接部署环境。
- [ ] 桌面常驻调度、保存同事务入队、跨窗口恢复对比与冲突另存、任务状态栏、退避、Python 输出、超大批次切分与实机交接待完成。单次提交当前限 3 MiB 请求体。仅本地切换通过下一次显式同步提交清理，不代表云备份已过期。
