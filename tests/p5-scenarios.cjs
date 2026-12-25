const assert = require("node:assert/strict");
module.exports = async ({
  invoke,
  wait,
  click,
  js,
  shot,
  sleep,
  respond,
  dialogs,
}) => {
  const read = (id) => invoke("read", id);
  async function create(title, code) {
    const id = await invoke("create", "", title),
      d = await read(id);
    d.blocks.unshift(...code.map((text) => ({ kind: "python", id: "", text })));
    return invoke("save", d);
  }
  async function change(id, block, text) {
    const d = await read(id);
    d.blocks.find((x) => x.id === block).text = text;
    return invoke("save", d);
  }
  const launch = (id, b, slot = b.id) => invoke("run", id, b.text, b.id, slot);
  const session = (id) => invoke("session", id);
  const list = (id, slot) => invoke("runs", id, slot);
  const text = async (id, slot) => {
    const h = await list(id, slot);
    return (await invoke("result", id, slot, h.Display)).Outputs.map(
      (x) => x.Text,
    )
      .join("")
      .trim();
  };
  const open = async (id) => {
    const selector = '[data-doc="' + id + '"]';
    await wait("document.querySelector(" + JSON.stringify(selector) + ")");
    await click(selector);
    await wait(
      "document.querySelector(" +
        JSON.stringify(selector) +
        ")?.getAttribute('aria-current')==='true'",
    );
  };
  const a = await create("公式来源", ["x=10", "print(x*2)"]);
  const b = await create("复现实验", ["x=100"]);
  const target = a.blocks[1].id;
  await invoke("link", {
    id: b.id,
    rev: b.rev,
    block: b.blocks[1].id,
    target,
    kind: "embed",
  });
  const slot = (await invoke("edges", b.id)).find(
    (x) => x.target === target,
  ).slot;
  await invoke("control", a.id, "through", target);
  assert.equal(await text(a.id, target), "20");
  await invoke("control", b.id, "all");
  assert.equal((await list(b.id, slot)).Items.length, 0);
  await open(b.id);
  await wait("document.querySelector('.primary .embed .run')");
  await click(".primary .embed .run");
  await wait(
    "document.querySelector('.primary .embed .stdout')?.textContent.trim()==='200'",
  );
  assert.equal(await text(b.id, slot), "200");
  await click(".primary .embed .include");
  await wait(
    "document.querySelector('.primary .embed .include')?.ariaPressed==='true'",
  );
  await js(
    "document.querySelector('.primary .embed').scrollIntoView({block:'center'})",
  );
  await shot("embedded");
  const latest = await change(a.id, target, "print(x*3)");
  await wait(
    "document.querySelector('.primary .embed .py-meta')?.textContent.includes('过时')",
  );
  respond(0);
  assert.equal(await invoke("control", b.id, "all"), "已取消");
  assert.match(dialogs.at(-1).detail, /版本已变化/);
  assert.match(dialogs.at(-1).detail, /print\(x\*2\)[\s\S]+print\(x\*3\)/);
  assert.equal((await list(b.id, slot)).Items.length, 1);
  respond(1);
  await assert.rejects(launch(b.id, a.blocks[1], slot), /-32001/);
  await invoke("control", b.id, "all");
  assert.equal(await text(b.id, slot), "300");
  assert.equal(await text(a.id, target), "20");
  console.log(
    "PASS A/B 20 vs 200, opt-in, stale source rejected, review cancel, 300 after confirmation",
  );
  const background = await create("后台计算", [
    "import time\nprint('running',flush=True)\ntime.sleep(3)\nprint(73)",
  ]);
  await open(background.id);
  const cb = background.blocks[0];
  const job = launch(background.id, cb);
  await wait(
    "document.querySelector('.primary .py-live')?.textContent.includes('running')",
  );
  await click('[aria-label="关闭标签 · 后台计算"]');
  await wait("!document.querySelector('[aria-label=\"关闭标签 · 后台计算\"]')");
  await open(background.id);
  await job;
  await wait(
    "document.querySelector('.primary .output')?.textContent.includes('73')",
  );
  assert.equal((await list(background.id, cb.id)).Items.length, 1);
  assert((await session(background.id)).active);
  const second = launch(background.id, cb);
  await wait(
    "document.querySelector('.primary .py-live')?.textContent.includes('running')",
  );
  await click('[aria-label="关闭标签 · 后台计算"]');
  await second;
  assert(!(await session(background.id)).active);
  assert.equal((await list(background.id, cb.id)).Items.length, 2);
  console.log(
    "PASS background reopen attached once and closed background session released",
  );
  const crash = await change(a.id, target, "import os\nos._exit(23)");
  await launch(a.id, crash.blocks[1]);
  assert.equal((await list(a.id, target)).Items[0].State, "lost");
  assert(!(await session(a.id)).active);
  const safe = await change(a.id, target, "print(x*3)");
  await launch(b.id, safe.blocks[1], slot);
  assert.equal(await text(b.id, slot), "300");
  await launch(a.id, safe.blocks[1]);
  assert.match(await text(a.id, target), /NameError/);
  console.log("PASS kernel exit isolation and lazy fresh session");
  const move = await create("移动测试", [
    "import time\ntime.sleep(2)\nprint(701)",
  ]);
  const moved = move.blocks[0];
  const pending = launch(move.id, moved);
  await sleep(600);
  assert((await session(move.id)).running);
  const dest = await read(background.id);
  await invoke("moveBlock", {
    id: move.id,
    rev: move.rev,
    block: moved.id,
    target: dest.id,
    targetRev: dest.rev,
    position: 0,
  });
  await pending;
  assert.equal((await list(dest.id, moved.id)).Items.length, 0);
  assert.equal(await text(move.id, moved.id), "701");
  assert.equal((await list(move.id, moved.id)).Items.length, 1);
  console.log("PASS moved block result remains at original execution document");
  const shortcut = await create("长日志", ["print('note'*600)", "print(99)"]);
  await open(shortcut.id);
  const press = async (modifier) => {
    const wc = require("electron").BrowserWindow.getAllWindows()[0].webContents;
    wc.sendInputEvent({
      type: "keyDown",
      keyCode: "Enter",
      modifiers: [modifier],
    });
    wc.sendInputEvent({
      type: "keyUp",
      keyCode: "Enter",
      modifiers: [modifier],
    });
    await sleep(180);
  };
  await js("document.querySelector('.primary .py-code .cm-content').focus()");
  await press("shift");
  await wait("document.querySelector('.primary .stdout button')");
  await wait(
    "document.activeElement===document.querySelectorAll('.primary .py-code .cm-content')[1]",
  );
  await press("alt");
  await wait("document.querySelectorAll('.primary .py-code').length===3");
  await click(".primary .stdout button");
  await wait(
    "document.querySelector('.primary .stdout pre')?.textContent.length>=2400",
  );
  console.log("PASS Shift+Enter, Alt+Enter, folded log and full text");
};
