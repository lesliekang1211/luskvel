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
    ? fs.mkdtempSync(path.join(app.getPath("temp"), "笔记 P1 "))
    : path.join(app.getPath("appData"), "Luskvel-P0"),
);
const file = path.resolve("apps/desktop/dist/index.html");
const id = z.uuidv7(),
  parent = z.union([id, z.literal("")]),
  text = z.string().max(400000),
  rev = z.int().nonnegative();
const entry = z.object({ id, parent, title: z.string().min(1).max(400), rev });
const block = z.object({
  id,
  kind: z.enum(["heading", "paragraph", "formula", "python"]),
  text,
});
const note = entry.extend({ blocks: z.array(block).max(10000) });
const move = z.object({ id, rev, target: parent, position: rev });
const change = z.object({ seq: rev, ids: z.array(id) });
let child, call, w;
app.on("before-quit", () => child?.stdin.end());
function trusted(frame) {
  return (
    frame &&
    frame === w.webContents.mainFrame &&
    frame.url === pathToFileURL(file).href
  );
}
async function start() {
  child = spawn(
    "bin/kernel.exe",
    [path.join(app.getPath("userData"), "workspace")],
    { windowsHide: true },
  );
  call = connect(child, (event) => {
    if (w && !w.isDestroyed() && trusted(w.webContents.mainFrame))
      w.webContents.send("doc.changed", change.parse(event));
  });
  const info = await call("system.hello", hello);
  if (
    info.major !== hello.major ||
    info.format !== hello.format ||
    info.maxBytes !== hello.maxBytes
  )
    throw Error("version");
}
function handle(method, input, output) {
  ipcMain.handle(method, async (e, value) => {
    if (e.sender !== w.webContents || !trusted(e.senderFrame))
      throw Error("origin");
    try {
      const params = input.parse(value);
      if (method === "run.start") {
        const result = await dialog.showMessageBox(w, {
          message: "代码将以当前用户权限运行，可读写本机文件。仅运行可信代码。",
          detail: params.code,
          buttons: ["取消", "运行"],
          cancelId: 0,
          defaultId: 0,
        });
        if (!result.response) return { value: "已取消" };
      }
      return { value: output.parse(await call(method, params)) };
    } catch (err) {
      return {
        error: err.code ?? (err instanceof z.ZodError ? -32602 : -32004),
      };
    }
  });
}
app
  .whenReady()
  .then(async () => {
    await start();
    w = new BrowserWindow({
      width: 1180,
      height: 870,
      minWidth: 820,
      show: !smoke,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("will-navigate", (e) => e.preventDefault());
    handle(
      "tree.list",
      z.object({}),
      z.object({ workspace: id, active: id, docs: z.array(entry) }),
    );
    handle("doc.create", entry.pick({ parent: true, title: true }), id);
    handle("doc.open", z.object({ id }), note);
    handle(
      "doc.apply",
      entry.extend({
        blocks: z.array(block.extend({ id: parent })).max(10000),
      }),
      note,
    );
    handle("doc.move", move, z.literal(true));
    handle(
      "block.move",
      move
        .omit({ position: true })
        .extend({ target: id, targetRev: rev, block: id }),
      z.literal(true),
    );
    handle("run.start", z.object({ id, code: text }), text);
    await w.loadFile(file);
    if (smoke) {
      await require("../../tests/editor.cjs")(w, async () => {
        const done = once(child, "exit");
        child.kill();
        await done;
        await start();
      });
      await require("../../tests/tree.cjs")(w);
      app.quit();
    }
  })
  .catch((e) => {
    console.error(e.message);
    child?.stdin.end();
    app.exit(1);
  });
