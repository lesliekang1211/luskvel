const fs = require("node:fs");
const exe = fs.existsSync("bin/electron/electron.exe")
  ? "bin/electron/electron.exe"
  : require("electron");
const live = process.argv.includes("--sdk-live");
const sdk = live || process.argv.includes("--sdk");
const profile = sdk
  ? fs.mkdtempSync(
      require("node:path").join(require("node:os").tmpdir(), "luskvel-sdk-"),
    )
  : "";
for (const phase of live ? ["live"] : sdk ? ["init", "reload"] : ["desktop"]) {
  const result = require("node:child_process").spawnSync(
    exe,
    sdk
      ? ["tests/browser.cjs", profile, phase]
      : ["apps/desktop/main.cjs", ...process.argv.slice(2)],
    { stdio: "inherit", windowsHide: sdk || process.argv.includes("--smoke") },
  );
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    break;
  }
}
