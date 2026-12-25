# P5 · 本机科研笔记验证

## P5.1 解释器与会话

使用 Windows 临时 Electron 资料目录和合成数据。运行 pnpm build、TEST_PYTHON=1 的 pnpm test、pnpm smoke、pnpm smoke:p5 以及 python -X utf8 tests/adapter.py。安装和运行按钮的原生授权返回由测试替身控制，实际启动本机解释器。

- [x] [环境面板](p5/environment.png) 检查本机依赖、设置文档专用解释器、重启后核对[深色窄窗](p5/narrow.png)。模拟已选文件缺失，拒绝运行，恢复全局默认。读取环境配置时无活跃会话。环境路径仅存本机 python-local.json，不随备份迁移。
- [x] 甲两次运行共享 x，乙访问时报 NameError。乙重置后甲可继续，中断无限循环仍可计算原变量，重置甲后变量消失。虚拟环境路径含中文与空格，实际内核解释器核验、忙时退出和 PID 回收通过。运行及等待退出不再受原型 12 秒和 RPC 30 秒超时限制。
- [ ] 尚未对真实 Conda 切换、联网 pip 修改环境、依赖冲突和长时科研负载做验收。安装必须另行确认，本次未改变本机 Python 环境。
