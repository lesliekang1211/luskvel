# P2 · 本地数据可靠性验证

使用合成数据、临时 SQLite 库与项目 Electron。P1.5 已在 main 的 6505aeb 合并，P2 在独立分支开发。桌面端先 pnpm build，再设置 TEST_PYTHON=1 运行 pnpm test、pnpm smoke。新增 [Electron 场景](../tests/p2.cjs) 用下列命令执行。

```powershell
node -e "process.exitCode=require('node:child_process').spawnSync('bin/electron/electron.exe',['tests/p2.cjs'],{stdio:'inherit'}).status??1"
```

## P2.1 · 引用、动态嵌入与复制

- [x] [SQLite 用例](../internal/workspace/edges_test.go) 将 A、B 双向嵌入并让 A 引用范围外 C。一次复制 A、B 后，两条内部边指向新 ID，外部边仍指 C。移动 C 后反查显示新所属文档，旧修订解除嵌入被拒绝，转副本生成独立块。
- [x] [桌面截图](p2/embed.png) 从块菜单选择来源文档和原块，展开嵌入、编辑来源、跳转原块、从反链返回，形成环后出现跳转提示，转副本和整篇复制成功。Go 包、Node 7 项、原 Electron 冒烟测试通过。
- 每条关系由宿主块和独立槽位标识。只读展示不执行代码。每次加载最多读取 64 篇关联文档，嵌套最多展开 6 层，每个嵌套位置最多展示四条下游边。块菜单复制从当前块到选定末块，文档整理菜单可复制全文。
- [ ] 超大关系网、行内富文本和跨进程剪贴板移动尚未验证。

## P2.2 · 历史、回收站和共享附件

- [x] [事务测试](../internal/workspace/history_test.go) 采用可控时钟。初始三个块，修改一块后第 599 秒无新增，第 600 秒共有两个版本、四个唯一片段。甲的公式移入乙并修改，甲恢复单块后获得历史内容的新 ID，乙保留修改，丙仍引用乙。
- [x] 测试覆盖原 ID 恢复回收块、单删父文档提升子级、整树删除和恢复、回收状态、独立清除及清单变化拒绝。模拟 32 天后，命名版本仍能保留共享附件，最后依赖删除后文件才回收。历史和回收站默认 30 天，可在回收站调整。
- [x] Electron [深色预览](p2/history.png) 和 [窄窗](p2/history-narrow.png) 用文件选择替身传入合成 PNG，真实导入、命名、预览、另存比对字节并恢复单块。构建、Go、Node 7 项与原桌面冒烟回归通过。
- [ ] 当前差异标记按正文比较，图片通过另存读取，单文件限 64 MiB。图片内联预览、逐字差异、超大历史列表分页和连续 30 天运行保留待办。
