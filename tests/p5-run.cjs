const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { spawnSync } = require("node:child_process");
const suite = fs.mkdtempSync(path.join(os.tmpdir(), "Luskvel-P5-"));
const exe = fs.existsSync("bin/electron/electron.exe")
  ? "bin/electron/electron.exe"
  : require("electron");
for (const phase of process.argv.includes("--scenarios")
  ? ["scenarios"]
  : ["init", "again", "restored"]) {
  const arg =
    phase === "restored"
      ? "--profile=" + path.join(suite, "restore")
      : phase !== "again"
        ? "--manual-test"
        : "--profile=" + fs.readFileSync(path.join(suite, "root"), "utf8");
  const result = spawnSync(exe, ["tests/p5.cjs", arg], {
    stdio: "inherit",
    env: { ...process.env, LUSKVEL_TEST_SUITE: suite, LUSKVEL_P5_PHASE: phase },
    timeout: 160000,
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
