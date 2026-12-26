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
    for (let i = 0; i < 250; i++) {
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
          if (["search", "library", "graph", "backup"].includes(page)) {
            if (page === "backup")
              await wait(
                'document.querySelector(".backups")?.dataset.guarded==="false"',
              );
            await shot(page);
          }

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

      w.setSize(1280, 820);
      const select = async (s, value) =>
        js(
          "(()=>{const el=document.querySelector(" +
            JSON.stringify(s) +
            ");el.value=" +
            JSON.stringify(value) +
            ";el.dispatchEvent(new Event('change',{bubbles:true}))})()",
        );
      const type = async (s, value) => {
        await js("document.querySelector(" + JSON.stringify(s) + ").select()");
        await wc.insertText(value);
      };
      const button = async (label) =>
        js(
          "Array.from(document.querySelectorAll('.datasets button')).find(x=>x.textContent.trim()===" +
            JSON.stringify(label) +
            ").click()",
        );
      const rev = (n) =>
        wait(
          "document.querySelector('.datasets')?.dataset.rev===" +
            JSON.stringify(String(n)) +
            "&&!document.querySelector('.datasets fieldset').disabled",
        );
      await click("#datasets");
      await wait("document.querySelector('.datasets')");
      assert(await js("!document.querySelector('dialog[open]')"));
      if (init) {
        await wait("document.querySelector('.ds-create input')");
        await type(".ds-create input", "未保存的试验");
        await button("取消");
        await wait("!document.querySelector('.ds-create')");
        await click("[aria-label=新建集合]");
        await type(".ds-create input", "双缝干涉 · 探测器标定");
        await click(".rail button");
        assert(await js("!!document.querySelector('.ds-create')"));
        await button("创建集合");
        await rev(1);
        const field = async (name, kind, config, n) => {
          await button("添加属性");
          await type(".ds-form input", name);
          await select(".ds-form select", kind);
          if (config) await type("[name=config]", config);
          await click(".ds-form .ds-primary");
          await rev(n);
        };
        await field("修正值", "formula", "([读数] + 1) * 2", 2);
        await field("原文", "link", "", 3);
        for (const [i, title] of ["中心条纹", "一级亮纹"].entries()) {
          await button("新建记录");
          await type("[name=title]", title);
          await type("[aria-label=读数]", String(i + 2));
          await select("[aria-label=状态]", "待实验");
          await select(
            "[aria-label=原文]",
            "doc:" + (await js("notes.tree()")).active,
          );
          await type("[name=detail]", "光强对照组");
          await button("保存记录");
          await rev(4 + i);
        }
        assert.match(
          await js("document.querySelector('.datasets tfoot').innerText"),
          /求和 14.*平均 7/,
        );
        await button("中心条纹");
        await select("[aria-label=原文]", "");
        await button("保存记录");
        await rev(6);
        assert.equal((await js("notes.tree()")).docs.length, 1);
        await button("撤销更改");
        await rev(7);
        await shot("records");
        await button("实验进展");
        await wait("document.querySelector('.ds-card')");
        await js(
          "(()=>{const from=document.querySelector('.ds-card'),to=document.querySelectorAll('[data-lane]')[1],dataTransfer=new DataTransfer();for(const t of ['dragstart','dragover','drop','dragend'])(t==='dragstart'||t==='dragend'?from:to).dispatchEvent(new DragEvent(t,{dataTransfer,bubbles:true,cancelable:true}))})()",
        );
        await rev(8);
        assert.equal(
          await js(
            "document.querySelectorAll('[data-lane]')[1].querySelector('strong').textContent",
          ),
          "中心条纹",
        );
        await click("#theme");
        await click("#appearance [aria-label=深色]");
        await shot("board");
        await button("全部记录");
        assert.match(
          await js("document.querySelector('.datasets tbody tr').innerText"),
          /进行中/,
        );
        await button("筛选与视图设置");
        await select(
          "[name=sort]",
          await js(
            "document.querySelector('[name=sort] option:nth-child(3)').value",
          ),
        );
        await click("[name=desc]");
        await click(".ds-config .tick:last-child input[name=hidden]");
        await button("应用设置");
        await rev(9);
        assert.match(
          await js("document.querySelector('.datasets tbody tr').innerText"),
          /一级亮纹/,
        );
        assert(
          !(await js(
            "document.querySelector('.datasets table').innerText.includes('文档 ·')",
          )),
        );
        await button("＋ 视图");
        await type("[name=view]", "中心测量");
        await button("创建视图");
        await rev(10);
        await button("筛选与视图设置");
        await type("[name=query]", "中心");
        await button("应用设置");
        await rev(11);
        assert.match(
          await js("document.querySelector('.datasets tfoot').innerText"),
          /求和 6.*平均 6/,
        );
        await button("筛选与视图设置");
        await button("删除视图并保留记录");
        await rev(12);
        assert.equal(
          await js("document.querySelectorAll('.datasets tbody tr').length"),
          2,
        );
        console.log(
          "PASS card drag, shared status, descending sort, hidden relation, filtered aggregate and delete view",
        );

        console.log(
          "PASS dataset fields, calculation, aggregate, link removal and undo",
        );
      } else {
        await rev(12);
        await button("实验进展");
        assert.match(
          await js("document.querySelector('.ds-board').innerText"),
          /文档 · 光与能量/,
        );
        console.log("PASS reopened record links");
      }

      if (init) {
        await button("公开预览");
        await click("[name=title]");
        await click("[name^=record-]");
        await button("生成静态预览");
        const snapshot = await js(
          "document.querySelector('[data-snapshot]').textContent",
        );
        assert.equal(snapshot, "记录名称一级亮纹");
        assert(
          !(await js(
            "document.querySelector('.ds-config').textContent.includes('光与能量')",
          )),
        );
        assert(
          !(await js(
            "document.querySelector('.datasets').innerText.includes('光与能量')",
          )),
        );
        await shot("snapshot");
        console.log(
          "PASS public preview excludes hidden, unselected, linked and local data",
        );
      }
      if (init) {
        await button("关闭预览");
        await button("一级亮纹");
        await button("打开已保存的原文");
        await wait("document.querySelector('.title.located')");
      } else await button("返回文档");
      await wait("document.querySelector('.page-host').dataset.page==='tree'");
      const source = "flowchart LR; A[光源] --> B[双缝] --> C[探测器]";
      const external = [];
      wc.session.webRequest.onBeforeRequest(
        { urls: ["http://*/*", "https://*/*"] },
        (info, done) => {
          external.push(info.url);
          done({ cancel: true });
        },
      );
      const imageReady = async () => {
        await wait(
          "document.querySelector('.primary .mermaid-output img')?.naturalWidth || document.querySelector('.primary .mermaid-output [role=alert]')",
        );
        assert(
          await js(
            "document.querySelector('.primary .mermaid-output img')?.naturalWidth",
          ),
          await js(
            "document.querySelector('.primary .mermaid-output').innerText",
          ),
        );
      };
      if (init) {
        await js("document.querySelector('.primary .ProseMirror').focus()");
        await select("[aria-label=段落格式]", "Mermaid");
        const replace = async (value) => {
          await js(
            "(()=>{const c=document.querySelector('.primary .ProseMirror pre');c.closest('.ProseMirror').focus();const t=c.firstChild??c;getSelection().setBaseAndExtent(t,0,t,t.textContent.length)})()",
          );
          await sleep(70);

          await wc.insertText(value);
          await wait(
            "document.querySelector('.primary .ProseMirror pre').textContent===" +
              JSON.stringify(value),
          );
        };
        for (const bad of [
          "flowchart LR A[",
          "flowchart LR A --> B; click A callback",
          "flowchart LR A[https://example.invalid/image.png]",
        ]) {
          await replace(bad);
          await wait(
            "document.querySelector('.primary .mermaid-output [role=alert]')",
          );
          assert.equal(
            await js(
              "document.querySelector('.primary .ProseMirror pre').textContent",
            ),
            bad,
          );
        }
        await replace(source);
        await imageReady();
        await shot("diagram");
        const file = path.join(suite, "chart.png");
        wc.session.once("will-download", (_e, item) => item.setSavePath(file));
        await click(".primary .mermaid-output a");
        for (let n = 0; n < 80 && !fs.existsSync(file); n++) await sleep(50);
        assert.equal(fs.readFileSync(file).subarray(1, 4).toString(), "PNG");
        await click("#save");
        await wait(
          "document.querySelector('.status').textContent.includes('已保存')",
        );
      } else {
        await imageReady();
        assert.equal(
          await js(
            "document.querySelector('.primary .ProseMirror pre').textContent",
          ),
          source,
        );
      }
      assert.deepEqual(external, []);
      console.log(
        "PASS isolated diagram, offline static PNG and durable source",
      );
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
