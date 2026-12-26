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
      const scenarios = () =>
        require("./p5-scenarios.cjs")({
          invoke,
          wait,
          click,
          js,
          shot,
          sleep,
          respond: (n) => (response = n),
          dialogs,
        });
      if (process.env.LUSKVEL_P5_PHASE === "restored") {
        const b = (await invoke("read", id)).blocks[1];
        const h = await invoke("runs", id, b.id);
        const star = h.Items.find((x) => x.Starred);
        const data = await invoke("result", id, b.id, star.ID);
        assert.equal(
          data.Outputs.find((x) => x.Kind === "plot").Text,
          fs.readFileSync(path.join(suite, "chart"), "utf8"),
        );
        assert(!(await session()).active);
        await click(".primary .output button[aria-expanded]");
        await wait(
          "document.querySelector('.primary .py-history>div:nth-of-type(2) button')",
        );
        await click(".primary .py-history>div:nth-of-type(2) button");
        await wait(
          "document.querySelector('.primary .plot img')?.naturalWidth",
        );
        assert(!(await session()).active);
        console.log(
          "PASS full encrypted restore, identical favorite Matplotlib PNG without Python",
        );
      } else if (process.env.LUSKVEL_P5_PHASE === "scenarios") {
        await scenarios();
      } else if (init) {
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
        const a = await invoke("create", "", "独立甲"),
          other = await invoke("create", "", "独立乙");
        async function run(code, host = a) {
          let doc = await invoke("read", host);
          let block = doc.blocks.find((b) => b.kind === "python");
          if (!block) {
            block = { id: "", kind: "python" };
            doc.blocks.push(block);
          }
          block.text = code;
          doc = await invoke("save", doc);
          const slot = doc.blocks.at(-1).id;
          const record = await invoke("run", host, code, slot, slot);
          return (await invoke("result", host, slot, record)).Outputs.map(
            (x) => x.Text,
          ).join("");
        }
        await run("x=[1,2,3]");
        assert.equal(await run("print(sum(x))"), "6\n");
        assert.match(await run("print(x)", other), /NameError/);
        await invoke("restart", other);
        const task = run("while True: pass");
        await sleep(700);
        assert((await invoke("session", a)).running);
        await invoke("interrupt", a);
        assert.match(await task, /KeyboardInterrupt/);
        assert.equal(await run("print(sum(x))"), "6\n");
        await invoke("restart", a);
        assert.match(await run("print(x)"), /NameError/);
        console.log(
          "PASS lazy session, interpreter, A/B isolation, interrupt and restart",
        );
        const code = `%matplotlib inline
import matplotlib.pyplot as plt, pandas as pd, sympy as sy
from PIL import Image
from IPython.display import display, Math
from tqdm import tqdm
print("开始积分")
display(pd.DataFrame({"t":[1,2,3],"x":[1,4,9]}))
display(Math(sy.latex(sy.integrate(sy.Symbol('x')**2,sy.Symbol('x')))))
display(Image.new("RGB",(60,24),"#1976bd"))
plt.figure(figsize=(3,1.5))
plt.plot([1,2,3],[1,4,9])
plt.show()
for _ in tqdm(range(4)): pass
42`;
        const focus = ".primary .py-code .cm-content";
        const key = (keyCode, modifiers = []) => {
          wc.sendInputEvent({ type: "keyDown", keyCode, modifiers });
          wc.sendInputEvent({ type: "keyUp", keyCode, modifiers });
        };
        const replace = async (text) => {
          await js(
            "document.querySelector('.primary .py-code .cm-content').focus()",
          );
          key("A", ["control"]);
          await sleep(90);
          await wc.insertText(text);
          await sleep(220);
        };
        await replace(code);
        key("Enter", ["control"]);
        await wait("document.querySelector('.primary .py-item.value')");
        const kinds = await js(
          "Array.from(document.querySelectorAll('.primary .py-item'),e=>e.dataset.output)",
        );
        console.log("formats", kinds);
        for (const kind of [
          "stdout",
          "pil",
          "plot",
          "table",
          "math",
          "progress",
          "value",
        ])
          assert(kinds.includes(kind), kind);
        await wait(
          "document.querySelector('.py-item.math .ML__latex')&&document.querySelector('.py-item.plot img')?.naturalWidth",
        );
        await js(
          "document.querySelector('.primary .output').scrollIntoView({block:'center'})",
        );
        await shot("outputs");
        await click(".primary .output button[aria-pressed]");
        await wait(
          "document.querySelector('.primary .output button[aria-pressed=true]')",
        );
        await replace("raise ValueError('测试异常')");
        await wait(
          "document.querySelector('.primary .py-meta')?.innerText.includes('可能过时')",
        );
        await click(".primary .run");
        await wait(
          "document.querySelector('.primary .py-item.error')?.innerText.includes('ValueError')",
        );
        await click(".primary .output button[aria-expanded]");
        await wait("document.querySelector('.py-history')");
        await shot("history");
        console.log(
          "PASS Python CodeMirror, real eight outputs, star, changed code and traceback",
        );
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
        await assert.rejects(invoke("run", id, "print(123)", id, id), /-32003/);
        await invoke("environment", id, "inherit");
        assert(!(await invoke("environment", id)).custom);
        assert.equal((await session()).active, false);
        console.log("PASS persisted choice, missing interpreter no fallback");
        const b = (await invoke("read", id)).blocks[1];
        const history = await invoke("runs", id, b.id);
        assert.equal(history.Items.length, 2);
        assert(history.Items[1].Starred);
        const result = await invoke("result", id, b.id, history.Items[1].ID);
        assert(result.Outputs.find((o) => o.Kind === "plot").Text.length > 100);
        assert(!(await session()).active);
        console.log("PASS restored chart and code without executing Python");
        fs.writeFileSync(
          path.join(suite, "chart"),
          result.Outputs.find((x) => x.Kind === "plot").Text,
        );
        const pkg = path.join(suite, "full.luskvel"),
          dest = path.join(suite, "restore");
        fs.mkdirSync(dest);
        dialog.showSaveDialog = async () => ({ filePath: pkg });
        const pack = await invoke("backup", {
          op: "export",
          theme: "dark",
          password: "Synthetic-P5-package-123",
        });
        dialog.showOpenDialog = async (_, opts) => ({
          filePaths: [opts.properties.includes("openFile") ? pkg : dest],
        });
        await invoke("backup", {
          op: "import",
          recovery: pack.key,
          theme: "dark",
        });
        fs.renameSync(pkg, pkg + ".offline");
        fs.writeFileSync(path.join(dest, "exit-on-close"), "1");
        const empty = path.join(suite, "无依赖 venv");
        require("node:child_process").execFileSync(
          (await invoke("environment", id)).path,
          ["-I", "-m", "venv", "--without-pip", empty],
          { windowsHide: true },
        );
        dialog.showOpenDialog = async () => ({
          filePaths: [path.join(empty, "Scripts", "python.exe")],
        });
        await invoke("environment", id, "pick");
        assert((await invoke("environment", id, "check")).missing);
        response = 0;
        assert.equal(
          (await invoke("environment", id, "install")).message,
          "已取消安装",
        );
        assert((await invoke("environment", id, "check")).missing);
        response = 1;
        await invoke("environment", id, "inherit");
        console.log(
          "PASS dependency detection and install cancellation without network or environment changes",
        );
        const out = path.join(suite, "output.txt");
        dialog.showSaveDialog = async () => ({ filePath: out });
        await invoke("exportResult", id, b.id, history.Items[0].ID);
        assert(fs.readFileSync(out, "utf8").includes("ValueError"));
        assert.equal((await invoke("runs", id, b.id, "clear")).Items.length, 2);
        console.log("PASS text export and non-destructive clear");
        w.setSize(1180, 870);
        await sleep(300);
        await scenarios();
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
