// Exercise restart with a real second process, then start only the restored profile.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { spawnSync } = require("node:child_process");
const suite = fs.mkdtempSync(path.join(os.tmpdir(), "Luskvel-P2-"));
function run(...args) {
  const exe = fs.existsSync("bin/electron/electron.exe")
    ? "bin/electron/electron.exe"
    : require("electron");
  const result = spawnSync(exe, ["tests/p2.cjs", ...args], {
    stdio: "inherit",
    env: { ...process.env, LUSKVEL_TEST_SUITE: suite },
    timeout: 90000,
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
run();
run(
  "--reopen",
  "--profile=" + fs.readFileSync(path.join(suite, "root.txt"), "utf8"),
);
run("--offline", "--profile=" + path.join(suite, "已还原"));
