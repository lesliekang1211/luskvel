const { app, dialog, ipcMain, safeStorage } = require("electron");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { z } = require("zod");
const count = z.int().min(1).max(8760);
const schedule = z.object({
  interval: count,
  Hours: count,
  Days: count,
  Weeks: count,
  Months: count,
});
const defaults = { interval: 4, Hours: 24, Days: 7, Weeks: 4, Months: 12 };
const theme = z.enum(["light", "dark", "system"]);
const input = z
  .object({
    op: z.enum([
      "tick",
      "status",
      "init",
      "save",
      "policy",
      "stop",
      "export",
      "import",
      "list",
      "restore",
    ]),
    password: z.string().max(1024).default(""),
    recovery: z.string().max(128).default(""),
    point: z
      .string()
      .regex(/^\d{13}\.point$/)
      .optional(),
    theme: theme.default("system"),
    policy: schedule.default(defaults),
  })
  .strict();
const settings = z.object({
  dir: z.string(),
  token: z.string(),
  last: z.int(),
  policy: schedule,
});
function initial(root) {
  const file = path.join(root, "workspace", "profile.json");
  if (!fs.existsSync(file)) return "system";
  const pref = JSON.parse(fs.readFileSync(file, "utf8"));
  const applied = path.join(root, "profile-installed");
  if (!fs.existsSync(applied)) {
    if (pref.Direct === true)
      fs.writeFileSync(path.join(root, "exit-on-close"), "1");
    fs.writeFileSync(applied, "1");
  }
  return theme.parse(pref.Theme);
}
function worker(request) {
  return new Promise((resolve, reject) => {
    const child = spawn("bin/kernel.exe", ["--backup"], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    let data = "";
    child.stdout.setEncoding("utf8").on("data", (s) => (data += s));
    child.once("error", reject);
    child.stdin.once("error", reject);
    child.once("close", (code) => {
      try {
        if (code !== 0) throw Error("backup");
        resolve(JSON.parse(data));
      } catch (err) {
        reject(err);
      }
    });
    child.stdin.end(JSON.stringify(request));
  });
}
function install(w, trusted, call) {
  const root = app.getPath("userData"),
    config = path.join(root, "backup-settings.json");
  let selected = "",
    busy = false;
  function read() {
    return fs.existsSync(config)
      ? settings.parse(JSON.parse(fs.readFileSync(config, "utf8")))
      : null;
  }
  function write(c) {
    const tmp = config + "." + randomUUID();
    fs.writeFileSync(tmp, JSON.stringify(c), { flag: "wx", flush: true });
    fs.renameSync(tmp, config);
  }
  async function choose(title, file = false) {
    const result = await dialog.showOpenDialog(w, {
      title,
      properties: file ? ["openFile"] : ["openDirectory", "createDirectory"],
    });
    return result.canceled ? "" : result.filePaths[0];
  }
  async function run(a) {
    let c = read();
    const status = () => ({
      dir: c?.dir,
      last: c?.last,
      policy: c?.policy ?? defaults,
      encrypted: !!c?.token,
    });
    if (a.op === "status") return status();
    if (a.op === "stop") {
      fs.rmSync(config, { force: true });
      c = null;
      return status();
    }
    if (a.op === "policy") {
      if (!c) throw Error();
      c.policy = a.policy;
      write(c);
      return status();
    }
    if (
      a.op === "tick" &&
      (!c || Date.now() - c.last < c.policy.interval * 3600000)
    )
      return {};
    const q = {
      Op: a.op,
      Password: a.password,
      Recovery: a.recovery,
      Policy: a.policy,
      Point: a.point,
    };
    const cancel = { canceled: true };
    if (a.op === "list" || a.op === "import") {
      q.Dir = await choose(
        a.op === "list"
          ? "选择含 format.json 的自动备份目录"
          : "选择独立备份包",
        a.op === "import",
      );
      if (!q.Dir) return cancel;
    }
    if (a.op === "list") {
      const r = await worker(q);
      selected = q.Dir;
      return { points: r.Points, source: selected };
    }
    if (a.op === "restore" || a.op === "import") {
      if (a.op === "restore") {
        if (!selected || !q.Point) throw Error();
        q.Dir = selected;
      }
      q.Dest = await choose("选择空目录，用于恢复新的工作空间");
      if (!q.Dest) return cancel;
      await worker(q);
      return { restored: q.Dest };
    }
    if (a.op === "export") {
      const target = await dialog.showSaveDialog(w, {
        title: "导出独立完整包，选择新文件",
        defaultPath: "Luskvel-" + Date.now() + ".luskvel",
      });
      if (target.canceled) return cancel;
      q.Dest = target.filePath;
    } else if (a.op === "init") {
      if (q.Password && !(await safeStorage.isAsyncEncryptionAvailable()))
        throw Error();
      const dir = await choose(
        "备份含仅本地笔记。云盘目录可能自动上传，请慎重选择",
      );
      if (!dir) return cancel;
      q.Dir = path.join(dir, "Luskvel-" + randomUUID());
    } else {
      if (!c) throw Error();
      q.Op = "save";
      q.Dir = c.dir;
      q.Policy = c.policy;
      q.Password = "";
      q.Recovery = "";
      if (c.token) {
        const unlocked = await safeStorage.decryptStringAsync(
          Buffer.from(c.token, "base64"),
        );
        q.Recovery = unlocked.result;
        if (unlocked.shouldReEncrypt)
          c.token = (await safeStorage.encryptStringAsync(q.Recovery)).toString(
            "base64",
          );
      }
      await fs.promises.access(path.join(q.Dir, "format.json"));
    }
    const stage = await fs.promises.mkdtemp(
      path.join(root, "workspace", "staging", "backup-"),
    );
    try {
      await call("backup.snapshot", { path: stage });
      fs.writeFileSync(
        path.join(stage, "profile.json"),
        JSON.stringify({
          Theme: a.theme,
          Direct: fs.existsSync(path.join(root, "exit-on-close")),
          Python: process.env.LUSKVEL_PYTHON ? "custom" : "python",
        }),
      );
      fs.copyFileSync(
        "python/requirements.txt",
        path.join(stage, "requirements.txt"),
      );
      q.Source = stage;
      const result = await worker(q);
      if (q.Op !== "export") {
        c = {
          dir: q.Dir,
          last: Date.now(),
          policy: q.Policy,
          token:
            q.Op === "save"
              ? c.token
              : result.Recovery
                ? (
                    await safeStorage.encryptStringAsync(result.Recovery)
                  ).toString("base64")
                : "",
        };
        write(c);
      }
      return { ...status(), key: result.Recovery, skipped: result.Skipped };
    } finally {
      await fs.promises.rm(stage, { recursive: true, force: true });
    }
  }
  ipcMain.handle("backup", async (event, value) => {
    if (event.sender !== w.webContents || !trusted(event.senderFrame))
      throw Error("origin");
    if (busy) return value?.op === "tick" ? { value: {} } : { error: "busy" };
    busy = true;
    try {
      return { value: await run(input.parse(value)) };
    } catch {
      return { error: "backup" };
    } finally {
      busy = false;
    }
  });
}
module.exports = { initial, install };
