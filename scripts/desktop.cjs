const fs = require("node:fs");
const exe = fs.existsSync("bin/electron/electron.exe")
  ? "bin/electron/electron.exe"
  : require("electron");
const result = require("node:child_process").spawnSync(
  exe,
  [
    process.argv.includes("--sdk")
      ? "tests/browser.cjs"
      : "apps/desktop/main.cjs",
    ...process.argv.slice(2),
  ],
  { stdio: "inherit", windowsHide: true },
);
process.exitCode = result.status ?? 1;
