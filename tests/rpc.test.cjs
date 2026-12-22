const test = require("node:test"),
  assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { frame, connect } = require("../apps/desktop/rpc.cjs");
const hello = require("../contracts/jsonrpc/hello.json");
test("fragmented, coalesced and reversed replies", async () => {
  const child = new (require("node:events").EventEmitter)();
  const { PassThrough } = require("node:stream");
  child.stdout = new PassThrough();
  child.stdin = new PassThrough();
  const call = connect(child);
  const replies = Promise.all([call("a"), call("b")]);
  const data = Buffer.concat(
    ["2", "1"].map((id) => frame({ jsonrpc: "2.0", id, result: "中文" + id })),
  );
  for (const part of [
    data.subarray(0, 2),
    data.subarray(2, 12),
    data.subarray(12),
  ])
    child.stdout.write(part);
  assert.deepEqual(await replies, ["中文1", "中文2"]);
});
test("incompatible protocol blocks writes, interrupted child rejects calls", async (t) => {
  const child = spawn("bin/kernel.exe");
  t.after(() => child.kill());
  const call = connect(child);
  await assert.rejects(call("system.hello", { ...hello, major: 2 }), /version/);
  await assert.rejects(call("doc.apply", {}), /hello/);
  assert.equal((await call("system.hello", hello)).major, 1);
  child.kill();
  await assert.rejects(call("system.hello", hello), /disconnect/);
});
