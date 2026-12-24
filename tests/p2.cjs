// Real application and Go kernel, isolated data. Run via project Electron.
const { app, dialog } = require("electron");
const assert = require("node:assert/strict");
const path = require("node:path"),
  fs = require("node:fs");
const dir = process.env.LUSKVEL_SHOTS||path.resolve("docs/p2");
fs.mkdirSync(dir, { recursive: true });
const reopen = process.argv.includes("--reopen"),
  offline = process.argv.includes("--offline");
const suite = process.env.LUSKVEL_TEST_SUITE;
if (
  (reopen || offline) &&
  (!suite || !process.argv.some((a) => a.startsWith("--profile=")))
)
  throw Error("Missing temporary test profile");
if (!reopen && !offline) process.argv.push("--manual-test");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
app.once("browser-window-created", (_, w) => {
  const wc = w.webContents,
    js = (s) => wc.executeJavaScript(s);
  const errors = [];
  wc.on("console-message", (e) => {
    if (e.level === "error") errors.push(e.message);
  });
  const click = (selector) =>
    js("document.querySelector(" + JSON.stringify(selector) + ").click()");
  const wait = async (expr) => {
    for (let i = 0; i < 160; i++) {
      if (
        await js("!document.querySelector('.layout')?.inert&&!!(" + expr + ")")
      )
        return;
      await sleep(65);
    }
    throw Error(expr + " " + (await js("document.body.innerText.slice(-340)")));
  };
  const shot = async (name) => {
    await sleep(300);
    const image = await wc.capturePage();
    fs.writeFileSync(path.join(dir, name + ".png"), image.toPNG());
    assert(
      await js(
        "document.querySelector('.scroll').scrollWidth<=document.querySelector('.scroll').clientWidth+1",
      ),
    );
  };
  wc.once("did-finish-load", async () => {
    try {
      await wait("document.querySelector('.ProseMirror')");
      if (reopen || offline) {
        const config = path.join(
          app.getPath("userData"),
          "backup-settings.json",
        );
        await wait("document.querySelector('.file-link')");
        if (reopen) {
          let cfg;
          for (let n = 0; n < 150; n++) {
            cfg = JSON.parse(fs.readFileSync(config));
            if (cfg.last > 1) break;
            await sleep(100);
          }
          assert(cfg.last > 1);
          assert.equal(
            fs.readdirSync(cfg.dir).filter((n) => n.endsWith(".point")).length,
            2,
          );
          fs.renameSync(cfg.dir, cfg.dir + "-offline");
          console.log(
            "PASS restart catch-up, DPAPI and second automatic point",
          );
        } else {
          assert(!fs.existsSync(config));
          assert.equal(
            await js("document.documentElement.dataset.theme"),
            "light",
          );
          assert(
            await js(
              "(async()=>{const id=(await notes.tree()).active; return (await notes.journal({op:'list',id})).Versions.some(v=>v.Name==='干涉基线')})()",
            ),
          );
          await shot("restored");
          console.log(
            "PASS offline isolated Electron profile, theme, history and attachment",
          );
        }
        assert.deepEqual(errors, []);
        w.close();
        return;
      }
      await click("#theme");
      await click("#appearance [aria-label=浅色]");
      const source = await js(`(async()=>{
 const id=await notes.create("","波动光学 · 公式索引")
 const n=await notes.open(id)
 n.blocks[0].text="中心亮纹的位置"
 await notes.save(n)
 return id
})()`);
      await wait(`document.querySelector('[data-doc="${source}"]')`);
      await click(".paragraph .handle>button");
      await click(".paragraph [aria-label=嵌入]");
      const select = async (selector, value) =>
        js(
          `(()=>{const input=document.querySelector(${JSON.stringify(selector)});input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('change',{bubbles:true}))})()`,
        );
      await select(".link-choice select", source);
      await wait(
        "document.querySelector('.link-choice label:last-of-type select').options.length===2",
      );
      const target = await js(
        "document.querySelector('.link-choice label:last-of-type select').options[1].value",
      );
      await select(".link-choice label:last-of-type select", target);
      await click(".link-choice button");
      await wait(
        "document.querySelector('.embed p')?.innerText.includes('中心亮纹')",
      );
      await click("[aria-label=编辑原块]");
      await js("document.querySelector('.origin-edit textarea').select()");
      await wc.insertText("光程差为零时，两束光在中心相长干涉。");
      await click(".origin-edit button:last-child");
      await wait(
        "document.querySelector('.embed p')?.innerText.includes('相长干涉')",
      );
      await shot("embed");
      await click(".jump");
      await wait("document.querySelector('.incoming')");
      await js("document.querySelector('.incoming summary').click()");
      await click(".incoming button");
      await wait("document.querySelector('.embed')");
      await js(`(async()=>{
 const id=(await notes.tree()).active,n=await notes.read(id),other=await notes.read("${source}")
 await notes.link({id:other.id,rev:other.rev,block:other.blocks[0].id,target:n.blocks[0].id,kind:'embed'})
})()`);
      await wait("document.body.innerText.includes('循环')");
      await click("[aria-label=转为副本]");
      await wait("document.querySelectorAll('section.paragraph').length===2");
      await click("#organize");
      await click("[aria-label=复制整篇文档]");
      await wait("document.querySelector('.title').value.includes('副本')");
      console.log(
        "PASS P2.1 embeds, edit, jump, backlink, cycle, detach and copy",
      );
      // HISTORY
      const pick = dialog.showOpenDialog,
        save = dialog.showSaveDialog;
      const png = path.join(dir, "embed.png"),
        copy = path.join(app.getPath("userData"), "副本.png");
      dialog.showOpenDialog = async () => ({ filePaths: [png] });
      dialog.showSaveDialog = async () => ({ filePath: copy });
      await click(".paragraph .handle>button");
      await click(".paragraph [aria-label=添加附件]");
      await wait("document.querySelector('.file-link')");
      await click("#theme");
      await click("#appearance [aria-label=深色]");
      await click("#timeline");
      await wait("document.querySelector('.journal input')");
      await js("document.querySelector('.journal input').focus()");
      await wc.insertText("干涉基线");
      await click(".journal .commit");
      await wait(
        "document.querySelector('.version-list')?.innerText.includes('干涉基线')",
      );
      await js(
        "[...document.querySelectorAll('.version-list button')].find(x=>x.innerText.includes('干涉基线')).click()",
      );
      await wait("document.querySelector('.preview-list .file-link')");
      await shot("history");
      w.setSize(840, 660);
      await shot("history-narrow");
      w.setSize(1180, 870);
      await click(".preview-list .file-link");
      for (let n = 0; n < 100 && !fs.existsSync(copy); n++) await sleep(50);
      await sleep(100);
      assert(fs.readFileSync(copy).equals(fs.readFileSync(png)));
      dialog.showOpenDialog = pick;
      dialog.showSaveDialog = save;
      await click(".preview-list button");
      await click(".journal .commit");
      await wait(
        "!document.querySelector('.journal')&&document.querySelector('.file-link')",
      );
      console.log("PASS P2.2 history, attachment round trip and block restore");
      // BACKUP
      const root = app.getPath("userData"),
        parent = suite || root;
      const dest = path.join(parent, "已还原");
      fs.mkdirSync(dest);
      const pkg = path.join(parent, "移动包.luskvel");
      dialog.showOpenDialog = async () => ({ filePaths: [parent] });
      dialog.showSaveDialog = async () => ({ filePath: pkg });
      await click("#theme");
      await click("#appearance [aria-label=浅色]");
      await click("#backup");
      await wait("document.querySelector('.plan input')");
      await shot("backup");
      w.setSize(840, 660);
      await shot("backup-narrow");
      w.setSize(1180, 870);
      const password = "test-only-backups";
      await js(
        "document.querySelector('.backups input[type=password]').focus()",
      );
      await wc.insertText(password);
      await click(".backups .commit");
      await wait("document.querySelector('.backups input[readonly]')");
      const recovery = await js(
        "document.querySelector('.backups input[readonly]').value",
      );
      const config = path.join(root, "backup-settings.json"),
        raw = fs.readFileSync(config, "utf8");
      assert(
        recovery.length > 40 &&
          !raw.includes(password) &&
          !raw.includes(recovery),
      );
      await click(".backups .commit");
      await click("[aria-label=关闭备份]");
      const task = (args) =>
        js("notes.backup(" + JSON.stringify({ ...args, theme: "light" }) + ")");
      const cfg = JSON.parse(raw);
      assert(cfg.token);
      assert((await task({ op: "save" })).skipped);
      const autoDest = path.join(parent, "恢复点");
      fs.mkdirSync(autoDest);
      dialog.showOpenDialog = async () => ({ filePaths: [cfg.dir] });
      const auto = await task({ op: "list", password });
      assert.equal(auto.points.length, 1);
      dialog.showOpenDialog = async () => ({ filePaths: [autoDest] });
      await task({ op: "restore", point: auto.points[0], password });
      assert(fs.existsSync(path.join(autoDest, "workspace", "workspace.db")));
      const exported = await task({ op: "export", password });
      dialog.showOpenDialog = async (_, opts) => ({
        filePaths: [opts.properties.includes("openFile") ? pkg : dest],
      });
      await task({ op: "import", recovery: exported.key });
      assert(fs.existsSync(path.join(dest, "workspace", "requirements.txt")));
      fs.renameSync(pkg, pkg + ".offline");
      dialog.showOpenDialog = pick;
      dialog.showSaveDialog = save;
      if (suite) {
        fs.writeFileSync(path.join(suite, "root.txt"), root);
        await js('notes.create("","重启前新增")');
        fs.writeFileSync(config, JSON.stringify({ ...cfg, last: 1 }));
      }
      console.log(
        "PASS P2.3 encrypted backup, unchanged skip, export and recovery key import",
      );
      assert.deepEqual(errors, []);
      w.close();
    } catch (e) {
      console.error(e, errors);
      app.exit(1);
    }
  });
});
require("../apps/desktop/main.cjs");
