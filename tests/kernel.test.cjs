const test = require("node:test"),
  assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { connect } = require("../apps/desktop/rpc.cjs");
const hello = require("../contracts/jsonrpc/hello.json");
for (const missing of [true, false]) {
  test(
    "kernel Python unavailable=" + missing,
    { skip: !missing && !process.env.TEST_PYTHON },
    async (t) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-"));
      const child = spawn("bin/kernel.exe", [path.join(dir, "a.db")], {
        env: missing
          ? { ...process.env, LUSKVEL_PYTHON: path.join(dir, "absent.exe") }
          : process.env,
      });
      t.after(() => child.stdin.end());
      const call = connect(child);
      await call("system.hello", hello);
      const { active: id } = await call("tree.list", {});
      const n = await call("doc.open", { id });
      const run = (code) => call("run.start", { id, code });
      if (missing) await assert.rejects(run("pass"), /python/);
      else {
        await run("x=7");
        assert.equal(await run("print(x)"), "7\n");
      }
      assert.equal((await call("doc.apply", n)).rev, 1);
    },
  );
}
