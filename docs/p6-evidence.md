# P6 · 结构化整理与工具轨

## 工作区导航

在独立临时用户目录运行 `pnpm smoke:p6`，依次切到搜索、整理、文档层级、历史、备份和文档树，逐次检查无打开的 dialog 且主编辑器 DOM 身份保持不变。专注模式仍为布局开关。备份处理中或密钥未确认时禁止离开该页。

已复查 [浅色搜索](p6/search.png) 与 [820×600 深色历史](p6/history.png)。真实输入法、多显示器 DPI 切换仍待测。

## P6.1 · 集合与记录

- [x] Windows 本机设置 TEST_PYTHON=1，pnpm build、go vet ./...、pnpm test、pnpm smoke、smoke:p2 至 smoke:p5 在导航调整后通过。P5 退出时 Chromium 打印 GPU 状态提示，退出码为 0。
- [x] 新增集合后执行 pnpm build、pnpm smoke:p6。两个隔离 Electron 进程依次创建、重开[合成标定记录](p6/records.png)。录入 2 和 3，以 ([读数] + 1) × 2 得到 6 和 8，计数 2、求和 14、平均 7。解除文档关联后原文仍在，撤销并重启后关联恢复。
- [x] go test ./internal/workspace ./internal/backup -run 'TestDatasetRevision|TestOffline' -count=1 检查旧修订、无效数字、失效目标、历史恢复和编号不回退。完整包和恢复点还原后读取记录详情。
- 数据目前按集合写入工作库 preferences 独立命名空间，事务内保存最近 50 个旧修订。单集合上限 2 MiB、5000 条记录、64 属性、50 视图。与存储设计的分表方案有差异，远程同步前需明确迁移及增量策略。附件和图片引用已有附件，块选择范围是当前打开的文档，记录目标限同集合。详情为纯文本。仅点击保存后持久化。
- [ ] 补验全部属性类型、跨文档选块、附件源清理、大集合性能与历史空间占用。
