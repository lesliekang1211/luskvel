# Luskvel · Windows 离线开发版

P7 在开发分支提供单主机同步和加密检索的本机验证。桌面仍默认离线，未部署远程服务。请使用隔离的合成工作库，暂勿接入个人笔记。见[配置、测试与待办](docs/p7-evidence.md)。

- `go test ./...` 覆盖授权、同步、分片、备份及索引读取。`pnpm sdk` 在 Electron 浏览器环境验证 Go 加密数据的解锁和增量检索。

P6 增加独立功能页、数据集合、共享看板和 Mermaid。[操作截图、实测与待办](docs/p6-evidence.md)

- 从左侧工具轨切换文档、搜索、整理、层级、集合、历史和备份。Esc 返回文档。集合编辑请先保存或取消，退出应用前请确认表单已保存。
- 新建集合后，点击记录名称编辑详情。数字公式可写作 `([读数] + 1) * 2`。在“实验进展”拖动卡片或直接修改状态。视图可独立筛选、分组、排序、隐藏列。公开预览仅在本机显示本次勾选的行和列。
- 在正文的段落格式中选择 Mermaid，输入 `flowchart LR; A[光源] --> B[双缝] --> C[探测器]`。源码随正文保存，预览可另存为 PNG，禁止外部资源与回调。
- `pnpm smoke:p6` 使用临时用户目录验证视图、集合、快照与图表。可指定 LUSKVEL_P6_SHOTS 输出截图。

P5 提供文档级 Python 会话、批量复核和持久化输出。[操作截图、实测与待办](docs/p5-evidence.md)

- 顶部终端图标可选择本文档或全局解释器、检查依赖、重启会话。自动查找 PATH、当前虚拟环境、项目 venv 和 Conda 环境列表，也可以手选可信 python.exe。设置仅保存在本机。
- 运行前请核对来源、代码和解释器。Python 以当前用户权限执行，可以读写本机文件。安装内核依赖需单独确认。打开笔记、查看历史、还原备份不会执行笔记中的代码。
- Ctrl+Enter 在原位运行，Shift+Enter 运行后跳到下一代码块，Alt+Enter 运行后在下方插入代码块。可运行至当前块或运行全部。直接嵌入的代码在当前文档会话执行，默认不参加批量运行。
- 历史默认保留最近 5 次，以及收藏和最近一次成功。清空展示不会删除记录。不同文档不共享变量，重启会话或应用后内存变量失效。计算中关闭标签可选择留在后台或中断。移动代码时，已开始的结果仍归原执行文档和位置。
- P5 升级工作空间格式至 4。升级前保留副本。请勿用旧版修改升级后的库。当前结果记录上限约 2.4 MB 或 2,000 项，超限提示不完整。

P4 支持行内和独立 LaTeX 公式。[公式操作与测试截图](docs/p4-evidence.md)

- 在正文输入 `$a+b$`，或在空段落输入 `$$` 新建独立公式。双击公式进入可视化编辑，也可切换到 LaTeX 源码。点“转独立公式”前先确认行内修改。
- 从“常用”下拉框选择微积分、概率统计、矩阵、分段、多行对齐等结构。Tab 切换占位符，Shift+Enter 在矩阵或分段内加行。多行对齐按每行的等号排列，也可用 `&` 指定位置。
- 在可视化编辑器内输入 `alpha` 或 `sqrt` 后按空格展开，Ctrl+Z 撤销。“我的模板”使用英文字母命名，`#?` 表示占位符。模板保存在当前 Electron 用户配置中，工作空间备份不包含这些设置。
- Enter 确认，Esc 取消。无法排版时可点“保留源码”。确认后，独立公式聚焦时按 Ctrl+Z 撤销该次修改，行内修改可在原段落中撤销。旧版不能识别新的行内节点，请避免用旧版改写这些笔记。

P3 增加可恢复的分屏工作区、富文本工具、全文检索和笔记整理。[操作截图与验证范围](docs/p3-evidence.md)

- 空段落按 / 查找编辑命令。Ctrl 点多个块柄可批量设置格式。右键分屏按钮切换布局，右键标签固定，Ctrl+Shift+T 恢复最近关闭的标签。
- Ctrl+Shift+F 搜索本地笔记，Ctrl+F 或 Ctrl+H 在当前文档查找和替换。左侧星标打开收藏、标签、位置书签、最近访问、日记与模板。用 / 分隔多级标签，父标签可检索下级内容。Alt+左右方向键前进后退。
- P3 增加块内排版数据。试用建议使用隔离配置，避免旧版客户端改写 P3 文档后丢失格式。

P2 增加块引用与嵌入、历史和回收站、完整工作空间备份。[实测与范围](docs/p2-evidence.md)

- 块菜单可添加引用、嵌入或附件。左侧时钟打开历史与回收站，归档盒打开备份与迁移。
- 自动备份需自行选择目录。备份包含仅本地内容，建议另存到独立磁盘。密码和一次显示的恢复密钥请分开保管。
- 从完整包或指定的自动恢复点还原到空目录。完全退出后，在项目根目录运行 `node scripts/desktop.cjs --profile="D:\已还原"`，将路径换成刚才的还原目录。普通启动仍打开原工作空间。还原后按需重新配置 Python 和自动备份。

P1.5 使用参考 VS Code 的灰蓝明暗主题。[设计规范](DESIGN.md) · [新版界面与实测](docs/p1.5-evidence.md) · [早期方案对照](design/p1.5/README.md)

本机已经构建。打开项目根目录，运行 `pnpm start`。也可运行 `node scripts/desktop.cjs --manual-test` 试用独立的临时配置，该模式关窗直接退出。

- 左栏新建、筛选文档，正文上方添加子文档。工具栏的“整理文档”可上下移动或更改上级。指向或聚焦内容块后，点左侧块菜单进行重排、跨文档移动或就地插入。Enter 在当前块后新增段落。
- Ctrl+P 按标题打开，F8 切换专注模式。工具栏可开关同步编辑、文档树和层级面板。顶栏空白处可拖动窗口，右上角切换浅色、深色或跟随系统。最小化、最大化或还原、关闭都在同一行。顶部标签、布局和阅读位置在本机恢复。点“编辑公式”查看 LaTeX 原串。
- 停笔 500 ms 或持续输入 2 秒发起本地保存。Ctrl+S 立即保存。失败时保留输入，检查状态栏并重试。运行 Python 前会显示代码和权限提示，仅确认可信代码。
- 默认关窗保存并隐藏到托盘。点击托盘图标恢复，在右键菜单完全退出。菜单另有直接退出和登录启动开关，默认不主动注册自启。
- 工作空间在 `%APPDATA%\Luskvel-P0\workspace`，主库为 workspace.db。首次初始化会只读导入上一级 prototype.db，保留旧文件。旧原型后续修改不会再次导入，请勿同时编辑两个版本。

当前适合用合成数据验证。P2 才接入完整历史、回收站和备份，P0 加密实验没有接入工作空间。

## 从源码复现

使用 Windows x64、Node 26.13.1、pnpm 12.21.0、Go 1.27.5。Go 在 PATH 即可，本机使用了项目内未提交的工具目录。默认通过 Electron npm 包获取运行时，如另行准备了已校验的 Electron 45.8.2 解压目录，可放到 bin/electron。

```powershell
if (Test-Path bin/go/bin/go.exe) {
    $env:Path = "$PWD\bin\go\bin;$PWD\bin;$env:Path"
    if (!(Test-Path bin/go.mod)) { Set-Content bin/go.mod 'module localtools' }
}
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

生成查询已入库。修改 SQL 后用 sqlc 1.30.0 执行 `sqlc generate`。Python 为可选功能，使用 PATH 上的 python 或设置 `LUSKVEL_PYTHON` 为解释器绝对路径。测试环境需有 python/requirements.txt 中的依赖和 psutil，应用不会自动安装。

`pnpm smoke:p5` 始终使用真实 Python，需要能使用 venv、pandas、Matplotlib、matplotlib-inline、Pillow、SymPy 和 tqdm。测试仅操作临时用户目录与合成数据，包含一次主动退出测试内核的故障场景。可设置 `LUSKVEL_P5_SHOTS` 将回归截图另存到指定目录。

```powershell
go mod verify
go vet ./...
$env:TEST_PYTHON = '1'
pnpm test
pnpm smoke
pnpm smoke:p2
pnpm smoke:p3
pnpm smoke:p4
pnpm smoke:p5
python -X utf8 tests/adapter.py
pnpm sdk
go test -count=1 -v ./internal/storage
```

不设置 TEST_PYTHON 时跳过真实 Python 桥测试。pnpm smoke 用隐藏窗口测试保存、杀内核和重开。pnpm sdk 构建浏览器验证页，生成含合成恢复材料的本地夹具，禁止部署该目录。可用 `go run ./apps/server` 测试回环地址上的 /api/health。`./scripts/probe.ps1` 会联网探测三个供应商公开页面。

[P1 实测与限制](docs/p1-evidence.md) · [P0 原型记录](docs/p0-evidence.md) · [路线图](docs/12-roadmap.md) · [设计索引](docs/README.md)
