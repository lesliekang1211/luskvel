const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = async function testLifecycle(w, lifecycle, dir) {
  const js = (s) => w.webContents.executeJavaScript(s);
  async function wait(s, limit = 4000) {
    const start = Date.now();
    do {
      if (await js(s)) return;
      await pause(20);
    } while (Date.now() - start < limit);
    throw Error("timeout " + s);
  }
  const wc = w.webContents;
  wc.debugger.attach();
  await wc.debugger.sendCommand("Network.enable");
  await wc.debugger.sendCommand("Network.emulateNetworkConditions", {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await js(
    "window.events=[];window.notes.subscribe(()=>events.push(performance.now()));document.querySelector('.ProseMirror').focus()",
  );
  const start = () => js("events.length=0;performance.now()");
  const insert = (text) => wc.insertText(text);
  const elapsed = async (t) => {
    await wait("events.length>0");
    return Math.round((await js("events[0]")) - t);
  };
  await start();
  await wc.debugger.sendCommand("Input.imeSetComposition", {
    text: "pinyin",
    selectionStart: 6,
    selectionEnd: 6,
  });
  await pause(700);
  assert.equal(await js("events.length"), 0);
  const t0 = await start();
  await wc.debugger.sendCommand("Input.insertText", { text: "拼音" });
  const idle = await elapsed(t0);
  assert(idle >= 460 && idle < 1300, "idle " + idle);
  const t1 = await start();
  for (let i = 0; i < 12; i++) {
    await insert("写");
    await pause(190);
  }
  const continuous = await elapsed(t1);
  assert(continuous >= 1850 && continuous < 2500, "continuous " + continuous);
  await wait(
    "document.querySelector('[role=status]').textContent.includes('已保存')",
  );
  const t2 = await start();
  await insert("手动");
  wc.sendInputEvent({ type: "keyDown", keyCode: "S", modifiers: ["control"] });
  const manual = await elapsed(t2);
  assert(manual < 450, "manual " + manual);
  console.log(
    "PASS offline IME / idle / continuous / Ctrl+S ms",
    idle,
    continuous,
    manual,
  );
  const db = path.join(dir, "workspace", "workspace.db");
  function fault(enable) {
    execFileSync(
      "node",
      [
        "--no-warnings",
        "-e",
        "const db=new(require('node:sqlite').DatabaseSync)(process.argv[1]);db.exec(process.argv[2]);db.close()",
        db,
        enable
          ? "CREATE TRIGGER refuse BEFORE UPDATE ON blocks BEGIN SELECT RAISE(ABORT,'test'); END"
          : "DROP TRIGGER refuse",
      ],
      { windowsHide: true },
    );
  }
  fault(true);
  await insert("故障文字");
  await wait("document.body.innerText.includes('保存失败')");
  assert.equal(await lifecycle.close(true), false);
  assert(!w.isDestroyed() && !lifecycle.tray.isDestroyed());
  assert(
    await js(
      "document.querySelector('.ProseMirror').textContent.includes('故障文字')",
    ),
  );
  fault(false);
  await wait(
    "document.querySelector('[role=status]').textContent.includes('已保存')",
  );
  await js("document.querySelector('.ProseMirror').focus()");
  await insert("托盘");
  w.close();
  await pause(100);
  await wait(
    "!document.querySelector('.layout').inert && document.body.innerText.includes('已保存')",
  );
  assert(!w.isDestroyed() && !w.isVisible() && !lifecycle.tray.isDestroyed());
  const text = await js(
    "(async()=>{const t=await notes.tree();return (await notes.open(t.active)).blocks[0].text})()",
  );
  assert(
    text.includes("托盘") &&
      text.includes("故障文字") &&
      !text.includes("pinyin"),
  );
  console.log(
    "PASS failed quit veto, retained input, auto retry and flush on tray close",
  );
  wc.debugger.detach();
  w.setOpacity(0);
  w.setSkipTaskbar(true);
  w.setFocusable(false);
  lifecycle.tray.emit("click");
  await pause(100);
  assert(w.isVisible());
  w.hide();
  w.setFocusable(true);
  await js("document.querySelector('.ProseMirror').focus()");
  await insert("退出前");
  assert(
    await js(
      "document.querySelector('.ProseMirror').textContent.includes('退出前')",
    ),
  );
};
