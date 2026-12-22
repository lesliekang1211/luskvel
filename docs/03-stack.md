# 03 · 技术选型与依赖边界

## 已选择的组件

| 组合 | 职责 | 锁定依赖前的验证 |
|---|---|---|
| Electron、React、TypeScript、Vite、pnpm | 单窗口、打包、渲染、构建 | preload 隔离，离线加载字体和资源，开发与安装路径一致 |
| Tiptap、ProseMirror | 正文、节点视图、事务与选区 | Windows 中文输入、跨文档剪贴、分屏撤销和节点 ID |
| CodeMirror 6、MathLive、Mermaid | 代码与公式源码、公式可视化及静态渲染、图表 | 源码保真、错误输入、焦点交接、禁止不受信任脚本 |
| Zustand、TanStack Query、Zod | 布局偏好、查询缓存、边界校验 | 正文无第二份可写缓存，事件失效后只刷新受影响查询 |
| Tailwind CSS、Radix UI、shadcn/ui、Lucide | 主题、键盘交互、按需组件和图标 | 中文缩放、暗色高亮、无鼠标操作、第三方许可 |
| TanStack Table、dnd-kit | 集合表格、卡片与拖放 | 排序后按永久 ID 拖拽，取消拖动不落库 |
| Go 标准库 net/http、Chi、OpenAPI 3.1 | HTTP 服务与路由、远程接口说明 | 权限中间件分组，旧版契约与请求限制 |
| database/sql、modernc.org/sqlite、sqlc、Goose | 本地查询、事务、类型化访问层、迁移 | 桌面驱动、外键、WAL、FTS5、备份与真实迁移联测 |
| Go 协程、SQLite 队列、slog、TOML、UUIDv7 | 调度、操作日志、配置与稳定标识 | 崩溃恢复、日志脱敏、ID 不作为时间顺序或授权依据 |
| Python、本机 venv 或 Conda、jupyter_client、ipykernel | 本机运行及消息管理 | 明确指定解释器，验证含空格与中文的路径、中断和回收 |
| electron-builder、NSIS、Vercel | Windows 安装与网站、Go API 部署 | 安装、域名直连、弱网恢复、Go 运行时、环境隔离、数据回退 |
| TypeScript Web SDK | 提供类型化客户端、浏览器端解锁与加密索引检索 | 与 Go 跨端兼容、可信设备支持、独立消费项目构建及首载开销 |
| 外部托管数据库与私有对象存储 | 私人密文、公开版本、资源与授权 | 首测 Neon PostgreSQL 与 Cloudflare R2。供应商依据网络、价格和功能验证再锁定 |

## 依赖与验证顺序

1. P0 建候选兼容矩阵，记录 Windows 构建号、CPU 架构、Electron 与内置 Node、构建用 Node、pnpm、Go、Python、SQLite 实际版本及扩展能力。为每组组合保留锁文件、测试日期和失败样例。不提前承诺未验证的最低版本。
2. 本地用 SQLite 验证短词、外键、备份和还原。远程建议 PostgreSQL，独立维护 SQL 方言、迁移和连接池。远程只索引已发布内容。验证跨端加解密、断网与回退，禁止函数实例持有唯一状态。
3. 按需加载公式键盘、代码语言包、Mermaid 与看板。字体、样式、运行脚本随应用分发，不依赖在线 CDN。与用户自己的 Python 环境分开管理。缺少科研第三方包时给出环境和错误提示，不静默安装。
4. 版本锁定后记录直接与传递依赖、来源、许可证、再分发限制及更新记录。特别核对图标、字体、编辑器扩展和安装器。发布清单绑定锁文件与源代码修订号。

## 提议的实现约束

- 每个独立运行时只处理自己的协议。JSON-RPC 用于管道，OpenAPI 对应 HTTPS。统一领域枚举和错误语义，不将本地表直接作为公开对象。
- 初期优先用纯 Go SQLite 驱动减少桌面打包依赖。若备份、并发或索引实测不满足要求，再对照替代驱动并记录决定。
- 搜索按 [FTS5 trigram 的短词限制](https://www.sqlite.org/fts5.html#the_trigram_tokenizer) 分流，中文一二字另建候选索引。普通搜索、正则和查找替换分开测试。
- 加密备份优先验证成熟工具或库，要求支持多种解锁凭据、去重、保留与恢复校验。可评估 [restic 的密钥管理](https://restic.readthedocs.io/en/stable/070_encryption.html)，单文件导出、明文模式及与安装包的兼容性需独立验收。尚未指定最终备份实现。

[测试与发布](11-release.md) · [工程目录](10-engineering.md)
