const { app, dialog } = require("electron");
const path = require("node:path"),
  fs = require("node:fs");
const { createHash } = require("node:crypto");
function fail(code = -32006) {
  throw Object.assign(Error("review required"), { code });
}
module.exports = function jobs(win, call, env) {
  const file = path.join(app.getPath("userData"), "python-inclusions.json");
  const tasks = new Map();
  let stopped = false;
  const enabled = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : {};
  function remember(key, value) {
    const next = { ...enabled, [key]: value };
    fs.writeFileSync(file + ".tmp", JSON.stringify(next));
    fs.renameSync(file + ".tmp", file);
    Object.assign(enabled, next);
  }
  async function confirm(message, detail, ok) {
    if (message.includes("\0") || detail.includes("\0")) fail(-32602);
    const { response } = await dialog.showMessageBox(win, {
      message,
      detail,
      buttons: ["取消", ok],
      cancelId: 0,
      defaultId: 0,
    });
    return response === 1;
  }
  async function plan({ id, slot, op }) {
    const doc = await call("doc.read", { id }),
      edges = await call("edge.list", { id }),
      items = [];
    const docs = new Map([[id, doc]]);
    function add(b, placement, owner) {
      const key = id + "/" + placement;
      const version = createHash("sha256")
        .update(b.id + "\0" + b.text)
        .digest("hex");
      const embedded = placement !== b.id;
      if ((op === "all" || op === "through") && embedded && !enabled[key])
        return;
      const origin =
        (embedded ? "嵌入自 " : "本文档 ") +
        owner.title +
        " · " +
        placement.slice(-6) +
        (enabled["paste/" + b.id] ? " · 含粘贴代码" : "");
      items.push({
        id,
        slot: placement,
        block: b.id,
        code: b.text,
        version,
        origin,
        key,
        embedded,
      });
    }
    for (const b of doc.blocks) {
      if (b.kind === "python") add(b, b.id, doc);
      for (const e of edges) {
        if (e.src !== b.id || e.kind !== "embed" || e.state !== "live")
          continue;
        if (!docs.has(e.targetDoc))
          docs.set(e.targetDoc, await call("doc.read", { id: e.targetDoc }));
        const owner = docs.get(e.targetDoc),
          source = owner.blocks.find((x) => x.id === e.target);
        if (source?.kind === "python") add(source, e.slot, owner);
      }
    }
    if (op === "all") return items;
    const i = items.findIndex((x) => x.slot === slot);
    if (i < 0) fail(-32001);
    return op === "through" ? items.slice(0, i + 1) : [items[i]];
  }
  async function review(params, job) {
    const { id, op } = params,
      exe = env.selected(id);
    const items = await plan(params);
    if (!items.length) fail(-32001);
    const single = op === "single";
    if (
      single &&
      (items[0].code !== params.code || items[0].block !== params.block)
    )
      fail(-32001);
    const lines = [];
    for (const item of items) {
      const old = enabled[item.key];
      const mark =
        old && old !== item.version
          ? "版本已变化，需重新确认"
          : old
            ? "同一版本"
            : "本次复核";
      lines.push(
        item.origin + " · " + mark + " · " + item.version.slice(0, 10),
      );
      if (!single) {
        const history = await call("run.history", {
          id,
          slot: item.slot,
          op: "list",
        });
        const last = history.Items.find((x) => x.Environment);
        if (last) {
          const prev = await call("run.read", {
            id,
            slot: item.slot,
            key: last.ID,
          });
          if (prev.Code !== item.code)
            lines.push("上次运行\n" + prev.Code + "\n本次运行");
        }
        lines.push(item.code + "\n");
      }
    }
    const msg =
      (single
        ? lines[0]
        : "复核本次执行的 " + items.length + " 个代码块，按文档顺序运行。") +
      "\n代码可读写本机文件，仅运行可信代码。\n" +
      exe;
    if (
      !(await confirm(
        msg,
        single ? items[0].code : lines.join("\n"),
        single ? "运行" : "确认并运行",
      ))
    )
      return "已取消";
    const fresh = await plan(params);
    if (JSON.stringify(items) !== JSON.stringify(fresh)) fail(-32001);
    let result;
    for (const item of items) {
      if (job.stop || stopped) break;
      env.begin(id, exe);
      if (!single && item.embedded) remember(item.key, item.version);
      result = await call("run.start", {
        id,
        path: exe,
        slot: item.slot,
        block: item.block,
        code: item.code,
      });
      if (!single) {
        const records = await call("run.history", {
          id,
          slot: item.slot,
          op: "list",
        });
        if (records.Items.find((x) => x.ID === result)?.State !== "ok")
          return "批量运行已停止，请查看输出";
      }
    }
    return single ? result : "批量运行完成";
  }
  async function launch(params) {
    const { id } = params;
    if (stopped || tasks.has(id)) fail();
    const job = {};
    tasks.set(id, job);
    job.promise = review(params, job);
    try {
      return await job.promise;
    } finally {
      if (job.release) await call("session.restart", { id }).catch(() => {});
      tasks.delete(id);
    }
  }
  async function action(p) {
    const { id, slot, op } = p,
      key = id + "/" + slot;
    if (op === "paste" && slot) {
      remember("paste/" + slot, true);
      return true;
    }
    if (op === "enabled") return !!enabled[key];
    if (op === "include") {
      if (enabled[key]) {
        remember(key, "");
        return false;
      }
      const [item] = await plan(p);
      if (!item.embedded) fail();
      if (
        await confirm(
          "允许此嵌入位置参加批量运行？\n" +
            item.origin +
            "\n仅记录本版本，此次不执行。",
          item.code,
          "加入批量",
        )
      ) {
        if ((await plan(p))[0].version !== item.version) fail(-32001);
        remember(key, item.version);
      }
      return !!enabled[key];
    }
    if (op === "all" || op === "through") return launch(p);
    const job = tasks.get(id);
    if (op === "close") {
      if (!job) return "release";
      const { response } = await dialog.showMessageBox(win, {
        message: "文档仍在运行 Python",
        buttons: ["取消关闭", "后台继续", "中断并关闭"],
        defaultId: 0,
        cancelId: 0,
      });
      return ["cancel", "release", "stop"][response] || "cancel";
    }
    if (op === "stop" || op === "release") {
      if (job) {
        job.release = true;
        if (op === "stop") {
          job.stop = true;
          await call("run.interrupt", { id });
        }
      } else await call("session.restart", { id });
      return true;
    }
    fail();
  }
  return {
    launch,
    action,
    busy: () => tasks.size > 0,
    reopen(id) {
      const job = tasks.get(id);
      if (job) job.release = false;
    },
    async shutdown(mode) {
      if (mode === "wait") {
        await Promise.allSettled([...tasks.values()].map((x) => x.promise));
      }
      stopped = true;
    },
  };
};
