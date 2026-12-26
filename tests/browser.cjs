const { app, BrowserWindow } = require("electron");
const fs = require("node:fs"),
  path = require("node:path");
const dir = path.resolve("examples/web-sdk/dist");
app.setPath("userData", process.argv[2]);
const live = process.argv[3] === "live";
const origin = process.env.LUSKVEL_TEST_ORIGIN;
if (live) {
  if (!/^https:\/\/127\.0\.0\.1:\d+$/.test(origin))
    throw Error("loopback only");
  app.on("certificate-error", (event, contents, url, error, cert, callback) => {
    event.preventDefault();
    const leaf = new (require("node:crypto").X509Certificate)(cert.data);
    callback(
      new URL(url).origin === origin &&
        leaf.raw.toString("base64") === process.env.LUSKVEL_TEST_LEAF,
    );
  });
}
app.commandLine.appendSwitch("enable-precise-memory-info");
app
  .whenReady()
  .then(async () => {
    if (process.argv[3] === "init") {
      const fixture = require("node:child_process").execFileSync(
        "bin/fixture.exe",
        [],
        { maxBuffer: 32 << 20, windowsHide: true },
      );
      fs.writeFileSync(
        path.join(dir, "fixture.js"),
        "window.fixture=" + fixture.toString(),
      );
    }
    app.on("window-all-closed", () => {});
    for (const hash of [process.argv[3] === "reload" ? "reload" : ""]) {
      const w = new BrowserWindow({
        show: false,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      if (live) await w.loadURL(origin);
      else await w.loadFile(path.join(dir, "index.html"), { hash });
      let status;
      for (let i = 0; i < 200; i++) {
        status = await w.webContents.executeJavaScript(
          "document.querySelector('pre').textContent",
        );
        if (status !== "测试中") break;
        await new Promise((r) => setTimeout(r, 100));
      }
      console.log(status);
      w.destroy();
      if (
        !status.startsWith(
          live
            ? "PASS HTTPS"
            : hash
              ? "PASS trusted reload and forget"
              : "PASS unlock",
        )
      )
        throw Error("browser validation");
    }
    app.quit();
  })
  .catch((e) => {
    console.error(e.message);
    app.exit(1);
  });
