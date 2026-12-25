const { app, dialog } = require("electron"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const suite = process.env.LUSKVEL_TEST_SUITE,
  init = process.env.LUSKVEL_P5_PHASE === "init";
if (!suite) throw Error("use p5-run");
const dir = process.env.LUSKVEL_P5_SHOTS || path.resolve("docs/p5");
fs.mkdirSync(dir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.once("browser-window-created", (_, w) => {
  const wc = w.webContents,
    js = (s) => wc.executeJavaScript(s),
    errors = [];
  wc.on("console-message", (e) => {
    if (e.level === "error") errors.push(e.message.slice(0, 180));
  });
  const click = (s) =>
    js("document.querySelector(" + JSON.stringify(s) + ").click()");
  async function wait(s) {
    for (let i = 0; i < 400; i++) {
      if (await js("!document.querySelector('.layout')?.inert&&!!(" + s + ")"))
        return;
      await sleep(65);
    }
    throw Error(s + " " + (await js("document.body.innerText.slice(-370)")));
  }
  async function shot(name) {
    await sleep(300);
    fs.writeFileSync(
      path.join(dir, name + ".png"),
      (await wc.capturePage()).toPNG(),
    );
  }
  let response = 1;
  const dialogs = [];
  dialog.showMessageBox = async (win, options) => {
    assert.equal(options.defaultId, 0);
    dialogs.push(options);
    return { response };
  };
  wc.once("did-finish-load", async () => {
    try {
      await wait("document.querySelector('.primary .python')");
      const id = (await js("notes.tree()")).active;
      const invoke = (name, ...args) =>
        js("notes." + name + "(..." + JSON.stringify(args) + ")");
      const session = () => invoke("session", id);
      assert.equal((await session()).active, false);
      if (init) {
        fs.writeFileSync(path.join(suite, "root"), app.getPath("userData"));
        await click("#theme");
        await click("#appearance [aria-label=浅色]");
        const info = await invoke("environment", id, "check");
        assert(info.available && info.missing === false);
        await invoke(
          "environment",
          id,
          "select",
          info.options.indexOf(info.path),
          false,
        );
        assert((await invoke("environment", id)).custom);
        await click('[aria-label="Python 环境"]');
        await wait("document.querySelector('#environment:popover-open')");
        await shot("environment");
        await js("document.querySelector('#environment').hidePopover()");
        assert.equal((await session()).active, false);
        const run = (code) => invoke("run", id, code);
        const other = await invoke("create", "", "计算乙");
        await run("x=[1,2,3]");
        assert.equal(await run("print(sum(x))"), "6\n");
        assert.match(await invoke("run", other, "print(x)"), /NameError/);
        await invoke("restart", other);
        const task = run("while True: pass");
        await sleep(600);
        assert((await session()).running);
        await invoke("interrupt", id);
        assert.match(await task, /KeyboardInterrupt/);
        assert.equal(await run("print(sum(x))"), "6\n");
        await invoke("restart", id);
        assert.match(await run("print(x)"), /NameError/);
        console.log(
          "PASS lazy session, interpreter, A/B isolation, interrupt and restart",
        );
        // OUTPUTS
      } else {
        assert((await invoke("environment", id)).custom);
        await click("#theme");
        await click("#appearance [aria-label=深色]");
        w.setSize(840, 650);
        await click('[aria-label="Python 环境"]');
        await shot("narrow");
        await js("document.querySelector('#environment').hidePopover()");
        const missing = path.join(suite, "missing", "python.exe");
        dialog.showOpenDialog = async () => ({ filePaths: [missing] });
        await invoke("environment", id, "pick");
        await assert.rejects(invoke("run", id, "print(123)"), /-32003/);
        await invoke("environment", id, "inherit");
        assert(!(await invoke("environment", id)).custom);
        assert.equal((await session()).active, false);
        console.log("PASS persisted choice, missing interpreter no fallback");
        // REOPEN
      }
      assert.deepEqual(errors, []);
      w.close();
    } catch (e) {
      console.error(e, errors, suite);
      fs.writeFileSync(
        path.join(suite, "failure.png"),
        (await wc.capturePage()).toPNG(),
      );
      app.exit(1);
    }
  });
});
require("../apps/desktop/main.cjs");
