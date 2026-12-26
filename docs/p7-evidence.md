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
- Windows 命令入口 go run ./apps/sync -config 本机策略文件。JSON 字段 Root、Device、Vault、Workspace、Rules 分别指定关闭桌面后的工作库目录、绑定文件、密钥信封文件、工作库 ID 和以文档 ID 为键的布尔授权表。首次用 -init-key 指定新离线恢复文件，独立主密码在终端输入。设备和恢复文件必须分别安全存放，均不得提交。默认只预览和暂存，-send 还需确认。已检查命令帮助、离线预览与分模块集成，尚未实际连接部署环境。
- [ ] 桌面常驻调度、保存同事务入队、跨窗口恢复对比与冲突另存、任务状态栏、退避、Python 输出、超大批次切分与实机交接待完成。单次提交当前限 3 MiB 请求体。仅本地切换通过下一次显式同步提交清理，不代表云备份已过期。

### 无需登录的本机检查

关闭桌面应用，在已初始化的合成工作库上执行。两条命令都不读取设备凭据，不联网，不写同步队列。工作数据库以只读方式打开，沿用独占锁。列出文档时会在本机终端显示标题，请勿共享个人库的命令输出。

1. `go run ./apps/sync -list "C:/Lab/Synthetic"` 输出工作库 ID 和文档树。
2. 新建工作库外的 `policy.json`，将以下三个标识替换为列表中的真实合成 ID。父文档允许同步，指定子文档仍仅本地，其余后代沿最近的规则继承。

```json
{
  "Root": "C:/Lab/Synthetic",
  "Workspace": "工作库ID",
  "Rules": { "父文档ID": true, "子文档ID": false }
}
```

3. `go run ./apps/sync -preview -config policy.json` 按 ID 显示各篇的范围与规则来源。任何一篇命中敏感信息检查都会暂停整批。本步骤仅预览范围，绑定后才能计算待传密文和远端清理项。

- [x] TestOfflinePreview、TestSyncCannotWrite、TestOversizeBeforeSend 通过。拒绝空工作目录、其他工作库 ID、未知文档、桌面占用和对只读库的写入。敏感内容预览只输出 ID 与状态。计入加密封装和 Base64 后超过 3 MiB 的批次在本机被拒，后续小批次可正常入队。另有每批 5,000 项上限。

## P7.3 · 加密资源与备份

- [x] go test ./internal/remote -count=1 -v、go vet ./...、go test ./...。TestParts 在两个独立 TLS 端点之间测试 9750000 字节样本。客户端以 8 MiB 为单位先加密后直传，第二片返回 503，重开 SQLite 队列后第一片仍仅上传一次。比对解密结果，检查正文撤销后拒绝完成，模拟临时授权到期后清理。测试默认 50 MiB 和 1 GiB 两个边界及多一字节的判断，未实际上传 1 GiB。
- [x] TestPresign 使用虚构凭证检查 SigV4 参数、300 秒有效期和密文校验头。候选实现将每片保存为独立私有对象。[R2 临时授权参考](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)。服务侧配置 LUSKVEL_R2_ACCOUNT、LUSKVEL_R2_BUCKET、LUSKVEL_R2_KEY、LUSKVEL_R2_SECRET。未连接真实桶。
- [x] TestDaily 模拟九个 UTC 日期，每天执行两次，只留最近七天的独立恢复点。TestParts 在源分片清理后从独立库校验两片和对象版本。缺失或过期的外部版本水位阻止恢复。快照不复制会话、设备或恢复码，不自动重新上线。此处为隔离数据读取，未验生产服务重建。
- 外部作业入口 go run ./apps/server backup 需要独立的 LUSKVEL_ARCHIVE_URL，cleanup 负责清理旧版本的过期对象。作业未部署、未调度。当前实现按文档修订归属资源，修订变化需重建挂接。校验会读取密文，网络开销需在候选桶测量。
- [ ] 待接桌面附件任务、下载和完整恢复、变更复用、大文件实传、R2 校验头与过期票据、跨区恢复、外部撤权日志、七天真实定时任务。

## P7.4 · 加密索引和浏览器信任

- [x] `go build api/health.go`、`go vet ./...`、`go test ./... -count=1`、`pnpm sdk`、`pnpm build`、`pnpm test`、`TEST_PYTHON=1` 下的 `pnpm smoke` 通过。单文件函数入口同时处理原健康检查、OAuth 和私有路由，缺少数据库配置时后两者返回 503 并禁止缓存。未部署 Vercel。
- [x] TestPrivateIndex 在本机 HTTPS 服务验证登录后读取密文、序号冲突、移除最后一篇后不再读取旧索引、分别撤销当前和所有浏览器。登录仍为单活动会话。信任令牌有效期 30 天，服务端保存摘要，设备代次或密钥信封变更会撤销信任。
- [x] Electron 隔离用户目录读取三篇合成笔记的五次 Go 队列输出。主密码解锁后按块检索，显式信任才把不可导出密钥存入 IndexedDB。重启后修改一篇仅取一份变更分片，另两篇分别从授权范围移除和删除后检索不到。恢复密钥、主动锁定、密钥替换、分片中断、远端撤销通过。请求中未包含检索词和正文对象 ID。此组通过样本传输函数模拟网络变化。原 P0 十万块单包另测，不能替代 P7 容量验收。
- 入口为 `new PrivateIndex(sameOrigin(csrf))`。索引覆盖标题、块文本、标签和集合行标题与详情，返回文档与块或行的标识。先读取密钥信封与加密清单，再按固定序号读取变化的密文。刷新失败会清空当前实例的检索缓存。已下载的数据无法保证远程擦除，服务端撤销在下一次请求时生效。
- [ ] 待验真实站点和跨浏览器兼容性、多标签页锁定联动、单次大批量写入及增量压力、远端恢复和密钥轮换。当前队列遇到工作库中消失的文档仍需恢复比对，不能仅按缺失推断为确认删除。

### 浏览器和 API 联调

- [x] pnpm sdk 新增 TestLive。用真实队列向本地临时 HTTPS 服务提交 20 次，每次新增 50 篇，每篇 100 块。Go 服务端使用内存 SQLite。Electron 使用隔离目录，测试仅对本次回环地址和指定测试叶证书放行。初次自签证书握手可能记录 unknown certificate，随后校验证书并重试。未修改应用的证书策略。
- [x] 登录、HttpOnly 会话、同源 CSRF、授权索引解密与检索、精确定位末篇末块、另一实例自动解锁、忘记设备后刷新返回 401、注销后会话返回 401 均通过。三次本机从发起登录到首次完整检索分别为 1,657 ms、1,518 ms 和 1,493 ms，不含预先写入。显式撤销主机时也清理浏览器信任，TestPrivateIndex 回归验证。
- [ ] 此数据为短文本合成样本。整库首次一次性提交、真实网络延迟和更大单文档仍待验。

## 本轮回归

只读预览及批次限制接入后，启用 TEST_PYTHON=1，依次通过 go vet ./...、go test ./... -count=1、pnpm build、pnpm test（8 项 Node 测试通过）、pnpm smoke、pnpm sdk。Electron 验证离线输入保存、异常退出后恢复、退出失败重试、Python 确认与正常关闭。P7 暂未接入桌面自动同步。
