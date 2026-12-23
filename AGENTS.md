# Luskvel 开发约定

- 桌面改动先读 [DESIGN.md](DESIGN.md)、[交互规格](docs/09-editor.md) 与 [路线图](docs/12-roadmap.md)。文档中的远期功能按阶段实现，当前以实测证据为准。
- 采用 C 的工作区和 B 的左侧栏。新增 UI 复用 apps/desktop/ui.tsx 与 tokens.css 的语义变量。调整设计时同步更新浅色、深色、键盘焦点、禁用与错误反馈，保持中文和高缩放可用。
- 视觉改动保留块 ID、原始 LaTeX、中文输入、同步编辑、离线保存、托盘退出和 Python 逐次确认。不要在渲染器中添加 Node 权限，不要绕过 preload 或更改数据协议来实现外观效果。
- 使用合成数据和隔离用户目录，执行 pnpm build、pnpm test、pnpm smoke。涉及 Python 时设置 TEST_PYTHON=1。实际启动 Electron，检查主界面、窄窗、明暗和相关交互截图。测试证据及限制按阶段记入 docs，未验证项保留待办。
- 沿用现有测试，新增回归测试覆盖新交互。只提交本次任务文件，保留用户工作。
