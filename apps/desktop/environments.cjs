const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const exec = require("node:util").promisify(
  require("node:child_process").execFile,
);
const { app, dialog } = require("electron");
function discover() {
  const files = new Set();
  function add(dir) {
    if (!dir || !path.isAbsolute(dir)) return;
    for (const name of ["python.exe", "Scripts/python.exe"]) {
      const candidate = path.resolve(dir, name);
      if (
        !candidate.toLowerCase().includes("\\windowsapps\\") &&
        fs.existsSync(candidate)
      )
        files.add(candidate);
    }
  }
  for (const dir of (process.env.PATH || "").split(path.delimiter)) add(dir);
  add(process.env.VIRTUAL_ENV);
  add(process.env.CONDA_PREFIX);
  add(path.resolve(".venv"));
  add(path.resolve("venv"));
  const list = path.join(os.homedir(), ".conda", "environments.txt");
  if (fs.existsSync(list))
    for (const dir of fs.readFileSync(list, "utf8").split(/\r?\n/))
      add(dir.trim());
  return [...files];
}
module.exports = function environments(win, call) {
  const file = path.join(app.getPath("userData"), "python-local.json");
  let prefs;
  function load() {
    if (!prefs)
      prefs = fs.existsSync(file)
        ? JSON.parse(fs.readFileSync(file, "utf8"))
        : {};
    return prefs;
  }
  function current(id) {
    const p = load();
    const options = discover();
    const exe =
      p[id] || p.global || process.env.LUSKVEL_PYTHON || options[0] || "";
    return {
      path: exe,
      options: [...new Set([exe, ...options].filter(Boolean))],
      custom: !!p[id],
      available: !!exe && path.isAbsolute(exe) && fs.existsSync(exe),
    };
  }
  function selected(id) {
    const info = current(id);
    if (!info.available)
      throw Object.assign(Error("python missing"), { code: -32003 });
    return info.path;
  }
  const active = new Set();
  let changing = false;
  async function settings({ id, op, index, global }) {
    if (op === "list") return current(id);
    if (changing) throw Error("busy");
    changing = true;
    try {
      if (op === "check" || op === "install") {
        const exe = selected(id);
        if (op === "install") {
          const { response } = await dialog.showMessageBox(win, {
            message: "确认联网安装 Python 运行依赖？",
            detail:
              exe +
              "\n将通过 pip 安装 jupyter_client==8.10.0 和 ipykernel==7.3.0，可能改变已有依赖。",
            buttons: ["取消", "安装"],
            defaultId: 0,
            cancelId: 0,
          });
          if (!response) return { ...current(id), message: "已取消安装" };
          await exec(
            exe,
            [
              "-I",
              "-m",
              "pip",
              "install",
              "--disable-pip-version-check",
              "--no-input",
              "-r",
              path.resolve("python/requirements.txt"),
            ],
            {
              env: Object.fromEntries(
                Object.entries(process.env).filter(
                  ([name]) => !/^LUSKVEL_/i.test(name),
                ),
              ),
              windowsHide: true,
              timeout: 180000,
            },
          );
        }
        const { stdout } = await exec(
          exe,
          [
            "-I",
            "-c",
            "import sys, importlib.util as u; print(sys.version.split()[0]); print(', '.join(x for x in ['jupyter_client','ipykernel'] if not u.find_spec(x)))",
          ],
          {
            env: Object.fromEntries(
              Object.entries(process.env).filter(
                ([name]) => !/^LUSKVEL_/i.test(name),
              ),
            ),
            windowsHide: true,
            timeout: 10000,
          },
        );
        const [version, missing] = stdout.split(/\r?\n/);
        return {
          ...current(id),
          message:
            "Python " +
            version +
            (missing ? " · 缺少 " + missing : " · 内核依赖已找到"),
          missing: !!missing,
        };
      }
      let exe = "";
      if (op === "pick") {
        const picked = await dialog.showOpenDialog(win, {
          title: "选择可信 Python 解释器",
          properties: ["openFile"],
          filters: [{ name: "Python", extensions: ["exe"] }],
        });
        if (picked.canceled) return current(id);
        exe = picked.filePaths[0];
      } else if (op === "select") exe = current(id).options[index];
      if (
        op !== "inherit" &&
        (!exe || !/^python(?:\d+(?:\.\d+)?)?\.exe$/i.test(path.basename(exe)))
      )
        throw Error("invalid interpreter");
      const key = global ? "global" : id;
      if (
        !(
          await dialog.showMessageBox(win, {
            message: global
              ? "更新全局环境并重置使用默认环境的会话？"
              : "更换文档环境并清空内存变量？",
            detail:
              (exe || "跟随全局环境") +
              "\n请仅选择可信解释器。已保存的输出会保留。",
            buttons: ["取消", "切换"],
            cancelId: 0,
            defaultId: 0,
          })
        ).response
      )
        return current(id);
      const affected = global ? [...active].filter((doc) => !prefs[doc]) : [id];
      for (const doc of affected)
        if ((await call("session.status", { id: doc })).running)
          throw Object.assign(Error("busy"), { code: -32006 });
      for (const doc of affected) await call("session.restart", { id: doc });
      const next = { ...load(), [key]: exe };
      fs.writeFileSync(file + ".tmp", JSON.stringify(next));
      fs.renameSync(file + ".tmp", file);
      prefs = next;
      return { ...current(id), message: "环境设置已保存" };
    } finally {
      changing = false;
    }
  }
  return {
    settings,
    selected,
    begin(id, exe) {
      if (changing || exe !== selected(id))
        throw Object.assign(Error("environment changed"), { code: -32006 });
      active.add(id);
    },
  };
};
