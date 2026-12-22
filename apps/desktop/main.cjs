const { app } = require("electron");
const { spawn } = require("node:child_process");
const { connect } = require("./rpc.cjs");
const hello = require("../../contracts/jsonrpc/hello.json");
app
  .whenReady()
  .then(async () => {
    const child = spawn("bin/kernel.exe", [], { windowsHide: true });
    const call = connect(child);
    const info = await call("system.hello", hello);
    if (
      info.major !== 1 ||
      info.format !== 1 ||
      info.maxBytes !== hello.maxBytes
    )
      throw Error("version");
    console.log(process.versions.electron, process.versions.node, info);
    child.stdin.end();
    child.once("exit", () => app.quit());
  })
  .catch((e) => {
    console.error(e.message);
    app.exit(1);
  });
