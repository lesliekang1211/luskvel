# 10 · 单仓库工程组织与开发规范

下图为目标代码目录，P0 已建立部分入口，见[运行说明](../README.md)。建议 Go 根模块包含两个 main，桌面用 pnpm 工作区。模块化单体便于个人维护，进程仍可独立构建、部署与回退。

```text
Luskvel/
  apps/
    desktop/            main、preload、renderer、打包资源
    kernel/             Windows Go 内核入口
    server/             Vercel Go API 入口与最小授权页
  internal/
    domain/             标识、内容、策略、集合及领域校验
    application/        保存、移动、发布、恢复等事务用例
    storage/            local、remote、assets、生成查询适配层
    sync/               操作、投影、队列和收件箱
    search/             索引、分词与检索
    execution/          会话、适配器、运行授权与输出
    transport/          stdio、HTTP、错误映射
    platform/           Windows 存储、目录、进程管理
  python/adapter/       环境探测、Jupyter 客户端和消息归一化
  packages/web-sdk/     独立 TypeScript 包、类型及兼容测试
  examples/web-sdk/     最小接入示例与独立消费项目
  contracts/            jsonrpc、openapi、schemas、fixtures
  migrations/           local 与 remote 独立版本线
  deploy/               Vercel 同源路由、环境变量说明、迁移与备份任务
  scripts/              生成、检查、构建与打包
  tests/                contract、integration、e2e、fault、performance
  docs/                 专题设计与决策记录
```

## 可以依赖谁

- 领域层保持纯业务规则，应用层依赖窄接口。入口装配存储、传输与平台实现。HTTP 路由、IPC 处理器不直接写表。服务端构建检查不能引入 Python 调度或 Windows 密钥访问。
- SQLite 与托管数据库各有迁移、sqlc 查询和事务边界。共享协议外层和公开对象校验。私人正文校验与加解密仅在可信端执行。
- renderer 按 workspace、editor、search、collections、math、python、sync、settings 切分。Tiptap 管正文，Zustand 管窗格与界面偏好，Query 管分页和读取缓存，Zod 校验跨边界对象。任何业务状态只有一个写入口。
- Adapter 无远程凭证。TypeScript Web SDK 与 Go 共用版本化协议和合成样本，独立发布。网站接入 SDK 并在浏览器端完成解锁，服务器不得接收明文密钥。

## 编码与变更检查

| 层 | 实施要求 |
|---|---|
| Go | gofmt、静态检查、错误包装与分类。I/O 接受 context，事务不过网络，明确队列容量、取消、超时、goroutine 回收和锁顺序 |
| TypeScript | strict，禁止未校验对象进入编辑器或 preload。订阅随视图释放，稳定块 ID 作键，副作用不依赖重复渲染 |
| Python | 类型标注、结构化事件、控制协议独占 stdout，明确异常清理及进程退出码。科学库为用户环境依赖 |
| 契约 | 先写请求、结果、错误与兼容样例，再生成类型。新增可选字段向后兼容，破坏性变更升级协议主版本，并测试拒绝不兼容写入 |
| 持久化 | 迁移追加新编号，禁止修改已发布脚本。库格式、内容格式、同步版本、软件版本分开。每次格式变更配前版数据夹具和恢复说明 |
| 配置 | 内置默认、TOML 与显式部署参数分层。敏感信息由系统存储或挂载密钥提供。示例仅占位值，日志和诊断包排除正文、代码、令牌、原始路径和输出 |

## 从修改到发布

每项任务关联 F 编号、阶段、影响的契约及验收样例。增加新写操作时同时设计断电、重试、撤销、历史、同步范围与权限降级。每次变更先检查契约和生成文件是否一致，再做格式、类型、单元、双库迁移与打包冒烟。跨边界修改附至少一个失败案例。关键设计变更写入 ADR，用户术语更新到[术语表](../GLOSSARY.md)。

首版建议一个版本号对应同仓库发行清单，记录可配对的桌面协议、适配器协议、远程 API 与数据库格式。允许服务与桌面错峰升级。最低兼容组合由 [P9 发布测试](11-release.md) 决定。
