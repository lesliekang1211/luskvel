const { app, dialog } = require("electron"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const suite = process.env.LUSKVEL_TEST_SUITE,
  init = process.env.LUSKVEL_P6_PHASE === "init";
if (!suite) throw Error("use p6-run");
const dir = process.env.LUSKVEL_P6_SHOTS || path.resolve("docs/p6");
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
  wc.once("did-finish-load", async () => {
    try {
      await wait("document.querySelector('.primary .python')");
      if (init) {
        fs.writeFileSync(path.join(suite, "root"), app.getPath("userData"));
        w.setSize(1250, 820);
        await js(
          "window.editorBefore=document.querySelector('.primary .ProseMirror');true",
        );
        for (const page of [
          "search",
          "library",
          "graph",
          "timeline",
          "backup",
          "tree",
        ]) {
          if (page === "tree")
            await wait(
              'document.querySelector(".backups")?.dataset.guarded==="false"',
            );
          await click(page === "tree" ? ".rail button" : "#" + page);
          await wait(
            "document.querySelector('.page-host').dataset.page===" +
              JSON.stringify(page),
          );
          assert(
            await js(
              "!document.querySelector('dialog[open]')&&window.editorBefore===document.querySelector('.primary .ProseMirror')",
            ),
          );
          if (page === "search") await shot("search");
          if (page === "timeline") {
            w.setSize(820, 600);
            await click("#theme");
            await click("#appearance [aria-label=深色]");
            await shot("history");
          }
        }
        await click("#theme");
        await click("#appearance [aria-label=浅色]");
        console.log("PASS rail page switching, no modal and stable editor");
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
