# P4 · 本机公式验证

## P4.1 双向编辑与原文

Windows 本机使用临时资料目录与合成笔记。[Electron 测试](../tests/p4.cjs) 用 pnpm smoke:p4 先建库再重开。P3 的快照测试增加可选输出目录 LUSKVEL_P3_SHOTS，便于隔离回归截图。

- [x] [MathLive](p4/visual.png) 与 [CodeMirror](p4/source.png) 使用本地资源，按需加载。带注释、首尾空格和 CRLF 的公式、自定义命令、未闭合分式与积分各自往返两种模式，未编辑确认后文档和修订号完全相同。源码替换积分后原 ID 保持，嵌入立即更新。
- [x] 行内输入 $a+b$、双击、可视化追加 z、确认并重开。拆分时前段保留原 ID，公式与后段获得独立 ID，核对后段原文。再转为[行内公式，深色窄窗](p4/inline.png)仍保留公式块 ID。修复同时插入两块时临时键重复造成的多余预览。Go 测试限制原 ID 转换为同一原串的单个公式，拒绝与 Python 互转。
- [x] go vet ./...、pnpm build、TEST_PYTHON=1 的 pnpm test、pnpm smoke、pnpm smoke:p2、pnpm smoke:p3、pnpm smoke:p4 通过。Vite 仍提示大分包。
- [ ] 仅允许单段或单个标题直接拆出公式。列表、表格和多列内的原子暂不提供拆分。旧版本无法识别新行内节点，避免用旧客户端改写 P4 数据。待验证真实输入法、跨屏 DPI 和大文档。

## P4.2 科研输入与 F05

本轮使用 [三次启动的测试脚本](../tests/p4-run.cjs)。可通过 LUSKVEL_P4_SHOTS 指定截图目录。展示和编辑按 [ADR 0006](adr/0006-latex-source-preservation.md) 统一到 MathLive，静态标记用 DOMPurify 限定标签和属性，CodeMirror 6 负责源码。渲染失败回退到原文。

- [x] 先建库再重开，修改带注释分式的分母 b 为 c。确认后一次 Ctrl+Z 逐字恢复原始分母、缩进、注释和 CRLF。行内公式用段落撤销，独立公式聚焦时可撤销和重做，核对了嵌入预览和落盘值。撤销栈限本次打开的块，转换或切换文档后不保留。
- [x] [深色窄窗矩阵](p4/matrix.png) 创建 2×3 方括号矩阵，增删行列。分段函数从两行用 Shift+Enter 加到三行。[多行推导](p4/aligned.png) 混合等号自动对齐和手动 & 对齐。抽测分式、根式、偏导、θ、期望、全称量词和范数。
- [x] 键盘输入 alpha 后按空格展开，Ctrl+Z 恢复缩写。xalpha 不展开。Tab 移动分式占位符，Esc 丢弃草稿。用 photon 保存本机模板，验证点击插入、输入展开和重开后模板仍在。模板跟随 Electron 配置，未纳入工作空间备份。
- [x] 空段输入 `$$` 自动进入独立公式，模拟组合事件期间空格不展开。确认、点击外部与实际焦点移到标题框均可提交有效修改。源码中 `alpha ` 含尾空格原样保留。[错误定位](p4/error.png) 测试第二行未知命令，点击外部后旧值不变，显式保留源码后可撤销。诊断位置为近似位置。
- [x] 第二次重开[科研笔记样本](p4/structures.png)，核对矩阵、分段、光子能量推导及本机 SymPy 1.14.0 对 x² 积分所得的 LaTeX 样本。静态显示、编辑和源码预览均可打开，关闭后原文与修订号不变。
- [x] pnpm build、go vet ./...、TEST_PYTHON=1 的 pnpm test 和 pnpm smoke、pnpm smoke:p2、pnpm smoke:p3、pnpm smoke:p4 全部通过。P4 另跑一次扩展用例，逐个检查 67 个工具按钮插入内容非空且未报排版错误，六种矩阵定界符的环境名及错误状态均符合预期。两次完整运行的标题焦点事件均为原生事件。若系统焦点在其他应用，脚本会标明使用模拟事件。
- [ ] 待补验真实 Windows 输入法候选框、跨屏 DPI、多列和表格内拆分、复杂嵌套符号组合、大矩阵与长篇性能。SymPy 使用已生成的原串，Python 运行输出和 Web API 示例对照随对应阶段补验。Vite 提示主包 693.58 kB、按需加载的公式渲染包 837.20 kB 超过警戒值。

## 合并前复验

- [x] 在 e8fedde 使用隔离目录重新执行 go vet ./...、pnpm build、开启 TEST_PYTHON 的 pnpm test、pnpm smoke 与 smoke:p2、smoke:p3、smoke:p4。七项 Node 测试及桌面全流程通过，标题失焦为原生事件，67 个符号、6 种矩阵和两次重开复验通过。保留以上硬件和扩展场景待办。
