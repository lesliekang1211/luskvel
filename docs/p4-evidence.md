# P4 · 本机公式验证

## P4.1 双向编辑与原文

Windows 本机使用临时资料目录与合成笔记。[Electron 测试](../tests/p4.cjs) 用 pnpm smoke:p4 先建库再重开。P3 的快照测试增加可选输出目录 LUSKVEL_P3_SHOTS，便于隔离回归截图。

- [x] [MathLive](p4/visual.png) 与 [CodeMirror](p4/source.png) 使用本地资源，按需加载。带注释、首尾空格和 CRLF 的公式、自定义命令、未闭合分式与积分各自往返两种模式，未编辑确认后文档和修订号完全相同。源码替换积分后原 ID 保持，嵌入立即更新。
- [x] 行内输入 $a+b$、双击、可视化追加 z、确认并重开。拆分时前段保留原 ID，公式与后段获得独立 ID，核对后段原文。再转为[行内公式，深色窄窗](p4/inline.png)仍保留公式块 ID。修复同时插入两块时临时键重复造成的多余预览。Go 测试限制原 ID 转换为同一原串的单个公式，拒绝与 Python 互转。
- [x] go vet ./...、pnpm build、TEST_PYTHON=1 的 pnpm test、pnpm smoke、pnpm smoke:p2、pnpm smoke:p3、pnpm smoke:p4 通过。Vite 仍提示大分包。
- [ ] 仅允许单段或单个标题直接拆出公式。列表、表格和多列内的原子暂不提供拆分。旧版本无法识别新行内节点，避免用旧客户端改写 P4 数据。待验证真实输入法、跨屏 DPI 和大文档。
