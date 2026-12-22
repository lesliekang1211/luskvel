const test = require("node:test"),
  assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { connect } = require("../apps/desktop/rpc.cjs");
const hello = require("../contracts/jsonrpc/hello.json");
test("writer exclusion, change sequences, stale revision and crash recovery", async (t) => {
  const dir = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "multi-")),
    "workspace",
  );
  const events = [];
  async function start() {
    const child = spawn("bin/kernel.exe", [dir]);
    t.after(() => child.stdin.end());
    const call = connect(child, (event) => events.push(event));
    await call("system.hello", hello);
    return { child, call };
  }
  const a = await start(),
    b = await start();
  const { active: id } = await a.call("tree.list", {});
  await assert.rejects(
    b.call("tree.list", {}),
    (e) => e.code === -32004 && e.message.includes("locked"),
  );
  const d = await a.call("doc.open", { id });
  const sub = await a.call("doc.create", { parent: id, title: "子文档" });
  d.blocks[0].text = "已写入";
  const saved = await a.call("doc.apply", d);
  await assert.rejects(a.call("doc.apply", d), (e) => e.code === -32001);
  assert.deepEqual(events, [
    { seq: 1, ids: [sub] },
    { seq: 2, ids: [id] },
  ]);
  const done = once(a.child, "exit");
  a.child.kill();
  await done;
  await b.call("tree.list", {});
  assert.deepEqual(await b.call("doc.open", { id }), saved);
});
