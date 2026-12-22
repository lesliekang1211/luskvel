# Luskvel · Windows 开发原型

当前版本可离线编辑一篇合成笔记。正文有两个视图，Python 和 LaTeX 各有一个源码框。点击「保存」并等到显示修订号再关闭。当前没有自动保存和退出保护。运行代码需要本机确认，代码具备当前账户权限。请只用合成数据和可信代码。

本机已经构建。项目根目录执行 `pnpm start`。数据位于 `%APPDATA%\Luskvel-P0\prototype.db`。测试使用独立临时目录。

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

```powershell
go mod verify
go vet ./...
$env:TEST_PYTHON = '1'
pnpm test
pnpm smoke
python -X utf8 tests/adapter.py
pnpm sdk
go test -count=1 -v ./internal/storage
```

不设置 TEST_PYTHON 时跳过真实 Python 桥测试。pnpm smoke 用隐藏窗口测试保存、杀内核和重开。pnpm sdk 构建浏览器验证页，生成含合成恢复材料的本地夹具，禁止部署该目录。可用 `go run ./apps/server` 测试回环地址上的 /api/health。`./scripts/probe.ps1` 会联网探测三个供应商公开页面。

[实测、限制与待办](docs/p0-evidence.md) · [路线图](docs/12-roadmap.md) · [设计索引](docs/README.md)
