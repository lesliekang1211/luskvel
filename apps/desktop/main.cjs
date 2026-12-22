const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { pathToFileURL } = require("node:url");
const path = require("node:path"),
  fs = require("node:fs");
const { z } = require("zod");
const { connect } = require("./rpc.cjs");
const hello = require("../../contracts/jsonrpc/hello.json");
const smoke = process.argv.includes("--smoke");
app.setPath(
  "userData",
  smoke
    ? fs.mkdtempSync(path.join(app.getPath("temp"), "luskvel-ui-"))
    : path.join(app.getPath("appData"), "Luskvel-P0"),
);
const file = path.resolve("apps/desktop/dist/index.html");
const text = z.string().max(200000);
const note = z.object({
  rev: z.number().int().nonnegative(),
  blocks: z.array(text).length(3),
});
let child, call;
app.on("before-quit", () => child?.stdin.end());
app
  .whenReady()
  .then(async () => {
    const dir = smoke
      ? fs.mkdtempSync(path.join(app.getPath("temp"), "笔记 P0 "))
      : app.getPath("userData");
    async function start() {
      child = spawn("bin/kernel.exe", [path.join(dir, "prototype.db")], {
        windowsHide: true,
      });
      call = connect(child);
      const info = await call("system.hello", hello);
      if (
        info.major !== 1 ||
        info.format !== 1 ||
        info.maxBytes !== hello.maxBytes
      )
        throw Error("version");
      console.log(process.versions.electron, process.versions.node, info);
    }
    await start();
    const w = new BrowserWindow({
      width: 1050,
      height: 850,
      show: !smoke,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("will-navigate", (e) => e.preventDefault());
    function handle(method, fn) {
      ipcMain.handle(method, (e, value) => {
        if (
          e.sender !== w.webContents ||
          !e.senderFrame ||
          e.senderFrame !== w.webContents.mainFrame ||
          e.senderFrame.url !== pathToFileURL(file).href
        )
          throw Error("origin");
        return fn(value);
      });
    }
    handle("doc.open", async () => note.parse(await call("doc.open", {})));
    handle("doc.apply", async (n) =>
      z
        .number()
        .int()
        .parse(await call("doc.apply", note.parse(n))),
    );
    handle("run.start", async (value) => {
      const code = text.parse(value);
      const result = await dialog.showMessageBox(w, {
        message: "代码将以当前用户权限运行，可读写本机文件。仅运行可信代码。",
        detail: code,
        buttons: ["取消", "运行"],
        cancelId: 0,
        defaultId: 0,
      });
      if (!result.response) return "已取消";
      return text.parse(await call("run.start", { code }));
    });
    await w.loadFile(file);
    if (smoke) {
      await require("../../tests/editor.cjs")(w, async () => {
        const done = once(child, "exit");
        child.kill();
        await done;
        await start();
      });
      app.quit();
    }
  })
  .catch((e) => {
    console.error(e.message);
    child?.stdin.end();
    app.exit(1);
  });
