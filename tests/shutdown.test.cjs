const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { connect } = require("../apps/desktop/rpc.cjs");
const hello = require("../contracts/jsonrpc/hello.json");

for (const target of ["wait", "stop"]) {
  test(
    "shutdown " + target + " with active Python and concurrent save",
    { skip: !process.env.TEST_PYTHON, timeout: 30000 },
    async (t) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shutdown-"));
      const child = spawn("bin/kernel.exe", [path.join(dir, "workspace")], {
        windowsHide: true,
      });
      const done = once(child, "exit");
      t.after(() => child.stdin.end());
      const call = connect(child);
      await call("system.hello", hello);
      const { active: id } = await call("tree.list", {});
      const d = await call("doc.open", { id });
      const run = (code) => call("run.start", { id, code });
      const pid = Number(await run("import os, time; print(os.getpid())"));
      assert(Number.isInteger(pid) && pid > 0);
      const pending = run(
        "time.sleep(" + (target === "stop" ? 120 : 1) + "); print(42)",
      ).catch((e) => e);
      await assert.rejects(run("print(1)"), (e) => e.code === -32006);
      d.blocks[0].text = "运行中保存";
      assert.equal((await call("doc.apply", d)).rev, 1);
      const then = Date.now();
      assert.equal(await call("system.shutdown", { target }), true);
      const value = await pending;
      if (target === "wait") assert.equal(value, "42\n");
      assert.equal((await done)[0], 0);
      assert(Date.now() - then < 9000);
      assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    },
  );
}
