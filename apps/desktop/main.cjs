const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { pathToFileURL } = require("node:url");
const path = require("node:path"),
  fs = require("node:fs");
const { z } = require("zod");
const { connect } = require("./rpc.cjs");
const hello = require("../../contracts/jsonrpc/hello.json");
const manual = process.argv.includes("--manual-test");
const smoke = process.argv.includes("--smoke");
const profile = process.argv
  .find((arg) => arg.startsWith("--profile="))
  ?.slice(10);
if (
  profile &&
  (!path.isAbsolute(profile) ||
    !fs.existsSync(path.join(profile, "workspace", "workspace.db")))
)
  throw Error("无效的恢复目录");
app.setPath(
  "userData",
  smoke || manual
    ? fs.mkdtempSync(path.join(app.getPath("temp"), "笔记 P1 "))
    : profile || path.join(app.getPath("appData"), "Luskvel-P0"),
);
if (manual)
  fs.writeFileSync(path.join(app.getPath("userData"), "exit-on-close"), "1");
process.chdir(path.resolve(__dirname, "../.."));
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
  rich: z.string().max(1600000).optional(),
});
const note = entry.extend({ blocks: z.array(block).max(10000) });
const move = z.object({ id, rev, target: parent, position: rev });
const change = z.object({ seq: rev, ids: z.array(id) });
let child, call, w, environments;
let jobs;
async function shutdown(mode) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const done = once(child, "exit");
  await jobs.shutdown(mode);
  await call("system.shutdown", { target: mode });
  const [code] = await done;
  if (code !== 0) throw Error("kernel exit");
  if (smoke) require("../../tests/verify-exit.cjs")(app.getPath("userData"));
  console.log("PASS orderly kernel exit");
}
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
  call = connect(
    child,
    (event) => {
      if (w && !w.isDestroyed() && trusted(w.webContents.mainFrame))
        w.webContents.send("doc.changed", change.parse(event));
    },
    (event) => {
      if (w && !w.isDestroyed() && trusted(w.webContents.mainFrame))
        w.webContents.send("run.event", event);
    },
  );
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
      if (method === "run.export") {
        const content = await call("run.read", params);
        const picked = await dialog.showSaveDialog(w, {
          title: "另存运行输出",
          defaultPath: "output.txt",
        });
        if (picked.canceled) return { value: false };
        await fs.promises.writeFile(
          picked.filePath,
          content.Outputs.map((x) => x.Text).join("\n"),
          { flag: "wx" },
        );
        return { value: true };
      }
      if (method === "env.settings")
        return { value: await environments.settings(params) };
      if (method === "media.read" || method === "media.paste") {
        const stage = await fs.promises.mkdtemp(
          path.join(app.getPath("userData"), "media-"),
        );
        const file = path.join(stage, "粘贴图片.png");
        try {
          if (method === "media.read") {
            await call("asset.export", { key: params.key, path: file });
            return { value: await fs.promises.readFile(file) };
          }
          const { bytes, ...owner } = params;
          if (
            bytes.length > 64 * 1024 * 1024 ||
            !Buffer.from(bytes.subarray(0, 8)).equals(
              Buffer.from("89504e470d0a1a0a", "hex"),
            )
          )
            throw Error();
          await fs.promises.writeFile(file, bytes);
          return {
            value: await call("asset.attach", { ...owner, path: file }),
          };
        } finally {
          await fs.promises.rm(stage, { recursive: true, force: true });
        }
      }
      if (method === "asset.attach" || method === "asset.export") {
        const importing = method === "asset.attach";
        const picked = importing
          ? await dialog.showOpenDialog(w, {
              properties: ["openFile"],
              title: "添加本地附件（上限 64 MiB）",
            })
          : await dialog.showSaveDialog(w, {
              title: "另存附件到新文件",
              defaultPath: path.basename(params.name),
            });
        if (picked.canceled) return { value: false };
        params.path = importing ? picked.filePaths[0] : picked.filePath;
      }
      if (method === "run.start")
        return { value: await jobs.launch({ ...params, op: "single" }) };
      if (method === "run.control") return { value: await jobs.action(params) };
      if (method === "doc.open") jobs.reopen(params.id);
      return { value: output.parse(await call(method, params)) };
    } catch (err) {
      return {
        error: err.code ?? (err instanceof z.ZodError ? -32602 : -32004),
      };
    }
  });
}
if (!app.requestSingleInstanceLock()) app.quit();
else
  app
    .whenReady()
    .then(async () => {
      await start();
      const backups = require("./backup.cjs");
      const appearance = backups.initial(app.getPath("userData"));
      w = new BrowserWindow({
        width: 1180,
        height: 870,
        minWidth: 820,
        frame: false,
        show: !smoke,
        autoHideMenuBar: true,
        webPreferences: {
          preload: path.join(__dirname, "preload.cjs"),
          additionalArguments: ["--restored-theme=" + appearance],
          sandbox: true,
          backgroundThrottling: false,
          nodeIntegration: false,
          contextIsolation: true,
        },
      });
      w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      w.webContents.on("will-navigate", (e) => e.preventDefault());
      // Local window controls only. Window close always goes through lifecycle.
      ipcMain.on("window.control", (e, action) => {
        if (
          w.isDestroyed() ||
          e.sender !== w.webContents ||
          !trusted(e.senderFrame)
        )
          return;
        switch (action) {
          case "minimize":
            w.minimize();
            break;
          case "toggle":
            w.isMaximized() ? w.unmaximize() : w.maximize();
            break;
          case "close":
            w.close();
            break;
          case "state":
            reportWindow();
            break;
        }
      });
      function reportWindow() {
        if (!w.isDestroyed() && trusted(w.webContents.mainFrame))
          w.webContents.send("window.maximized", w.isMaximized());
      }
      w.on("maximize", reportWindow);
      w.on("unmaximize", reportWindow);
      w.on("restore", reportWindow);
      handle(
        "tree.list",
        z.object({}),
        z.object({ workspace: id, active: id, docs: z.array(entry) }),
      );
      handle("doc.create", entry.pick({ parent: true, title: true }), id);
      backups.install(w, trusted, (method, args) => call(method, args));
      handle("doc.open", z.object({ id }), note);
      handle(
        "search.run",
        z.object({
          query: z.object({
            term: z.string().max(512),
            doc: parent,
            type: z.string().max(16),
            regex: z.boolean(),
            exact: z.boolean(),
            rebuild: z.boolean(),
            since: rev,
            until: rev,
            targets: z.array(id).optional(),
          }),
        }),
        z.object({
          Hits: z.array(
            z.object({
              Doc: id,
              Block: parent,
              Kind: z.string(),
              Before: text,
              Match: text,
              After: text,
              Start: rev,
              End: rev,
              Rev: rev,
            }),
          ),
          More: z.boolean(),
        }),
      );
      handle("search.cancel", z.object({}), z.literal(true));
      require("./dataset.cjs")(handle);
      handle("doc.read", z.object({ id }), note);
      handle(
        "library",
        z.object({
          op: z.enum([
            "list",
            "day",
            "tag",
            "bookmark",
            "star",
            "template",
            "apply",
            "remove",
          ]),
          item: z.object({
            Doc: id.optional(),
            Block: parent.optional(),
            Key: id.optional(),
            Offset: rev.optional(),
            Label: z.string().max(360).optional(),
          }),
        }),
        z.object({
          Active: parent,
          Items: z.array(
            z.object({
              Key: z.string(),
              Doc: parent,
              Block: parent,
              Kind: z.string(),
              Created: rev,
              Label: z.string(),
              Offset: rev,
            }),
          ),
        }),
      );
      handle(
        "edge.list",
        z.object({ id }),
        z.array(
          z.object({
            slot: id,
            src: id,
            target: id,
            kind: z.enum(["ref", "embed"]),
            sourceDoc: id,
            targetDoc: parent,
            state: z.enum(["live", "gone", "trash"]),
          }),
        ),
      );
      const owned = z.object({ id, rev, block: id });
      handle(
        "media.read",
        z.object({ key: z.string().regex(/^[a-f0-9]{64}$/) }),
        z.unknown(),
      );
      handle(
        "media.paste",
        owned.extend({ bytes: z.instanceof(Uint8Array) }),
        z.literal(true),
      );
      handle("asset.attach", owned, z.literal(true));
      handle(
        "asset.export",
        z.object({
          key: z.string().regex(/^[0-9a-f]{64}$/),
          name: z.string().max(300),
        }),
        z.literal(true),
      );
      const version = z.object({
        Key: id,
        Doc: id,
        Name: z.string(),
        Title: z.string(),
        Reason: z.string(),
        Created: rev,
        Count: rev,
        Batch: parent,
        Block: parent,
      });
      handle(
        "journal",
        z.object({
          op: z.enum([
            "tick",
            "list",
            "preview",
            "name",
            "restore",
            "saveAs",
            "trash",
            "tree",
            "removeBlock",
            "recover",
            "purge",
            "deleteVersion",
            "clearHistory",
            "retention",
          ]),
          id: parent,
          rev: rev.optional(),
          key: id.optional(),
          name: z.string().max(240).optional(),
          block: id.optional(),
          days: rev.optional(),
          selected: z.array(id).optional(),
        }),
        z.object({
          Active: parent,
          Versions: z.array(version).nullable(),
          Trash: z.array(version).nullable(),
          Preview: z.array(block).nullable(),
          Days: rev,
          Attachments: z
            .array(z.object({ Block: id, Name: z.string(), Hash: z.string() }))
            .nullable(),
        }),
      );
      handle(
        "edge.add",
        owned.extend({ kind: z.enum(["ref", "embed"]), target: id }),
        z.literal(true),
      );
      for (const method of ["edge.remove", "embed.detach"])
        handle(method, owned, z.literal(true));
      handle(
        "block.copy",
        z.object({
          id,
          rev,
          target: parent,
          targetRev: rev,
          selected: z.array(id),
        }),
        z.object({ id, ids: z.record(id, id) }),
      );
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
      environments = require("./environments.cjs")(w, (method, p) =>
        call(method, p),
      );
      handle(
        "env.settings",
        z.object({
          id,
          op: z.enum(["list", "pick", "select", "inherit", "check", "install"]),
          index: rev.optional(),
          global: z.boolean().optional(),
        }),
        z.unknown(),
      );
      handle(
        "session.status",
        z.object({ id }),
        z.object({
          active: z.boolean(),
          running: z.boolean(),
          token: z.string(),
        }),
      );
      for (const method of ["run.interrupt", "session.restart"])
        handle(method, z.object({ id }), z.boolean());
      jobs = require("./jobs.cjs")(
        w,
        (method, p) => call(method, p),
        environments,
      );
      handle(
        "run.control",
        z.object({
          id,
          op: z.enum([
            "enabled",
            "paste",
            "include",
            "all",
            "through",
            "close",
            "release",
            "stop",
          ]),
          slot: id.optional(),
        }),
        z.unknown(),
      );
      const placement = z.object({ id, slot: id });
      handle(
        "run.history",
        placement.extend({
          op: z.enum(["list", "star", "delete", "keep", "clear"]),
          key: id.optional(),
          position: rev.optional(),
        }),
        z.unknown(),
      );
      for (const name of ["run.read", "run.export"])
        handle(name, placement.extend({ key: id }), z.unknown());
      handle(
        "run.start",
        z.object({ id, code: text, block: id, slot: id }),
        text,
      );
      const lifecycle = require("./lifecycle.cjs")(w, {
        trusted,
        shutdown,
        running: jobs.busy,
        smoke,
      });
      await w.loadFile(file);
      if (manual) w.setTitle("Luskvel · P1 手动测试");
      if (smoke) {
        await require("../../tests/editor.cjs")(w, async () => {
          const done = once(child, "exit");
          child.kill();
          await done;
          await start();
        });
        await require("../../tests/tree.cjs")(w);
        await require("../../tests/lifecycle.cjs")(
          w,
          lifecycle,
          app.getPath("userData"),
        );
        if (!(await lifecycle.close(true))) throw Error("quit vetoed");
      }
    })
    .catch((e) => {
      console.error(e.message);
      child?.stdin.end();
      app.exit(1);
    });
