// Offline design proof only. Run using the project's Electron binary.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const local = (file) => path.join(__dirname, file);
for (const dir of ["dist", "shots"])
  fs.mkdirSync(local(dir), { recursive: true });
app.setPath("userData", fs.mkdtempSync(local("dist/profile-")));
app.commandLine.appendSwitch("force-device-scale-factor", "1");
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
app
  .whenReady()
  .then(async () => {
    const w = new BrowserWindow({
      width: 1440,
      height: 960,
      show: false,
      useContentSize: true,
      webPreferences: {
        backgroundThrottling: false,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    w.setMenu(null);
    const wc = w.webContents,
      js = (s) => wc.executeJavaScript(s);
    const errors = [];
    wc.on("console-message", (e) => {
      if (e.level === "error") errors.push(e.message);
    });
    const check = async (expr) => assert.ok(await js("!!(" + expr + ")"), expr);
    const click = (k) =>
      js(`document.querySelector('[data-do="${k}"]').click()`);
    async function capture(name, keep = true) {
      await js("document.fonts.ready.then(()=>true)");
      await delay(220);
      const im = await wc.capturePage();
      assert.ok(!im.isEmpty());
      if (keep) fs.writeFileSync(local("shots/" + name + ".png"), im.toPNG());
      fs.writeFileSync(
        local("dist/" + name + ".png"),
        im.resize({ width: Math.min(im.getSize().width, 900) }).toPNG(),
      );
    }
    const resize = async (x, y) => {
      w.setContentSize(x, y);
      await delay(180);
    };
    for (const v of ["a", "b", "c"]) {
      await resize(1440, 960);
      await w.loadFile(local(v + ".html"));
      for (const theme of ["light", "dark"]) {
        if (theme === "dark") await click("theme");
        await capture(v + "-" + theme);
        await check(
          "$('#plot').getBoundingClientRect().bottom <= $('footer').getBoundingClientRect().top",
        );
        console.log(
          v,
          theme,
          await js(
            `[innerWidth,innerHeight, ...['h1','#cell','#plot','footer'].map(s=>Math.round($(s).getBoundingClientRect().bottom))]`,
          ),
        );
        await check(`(() => {
 const read = k => getComputedStyle(root).getPropertyValue('--'+k).trim()
 const luminance = hex => hex.slice(1).match(hex.length===4?/./g:/../g).map(p=>parseInt(p.length===1?p+p:p,16)/255).map(t=>t<.04045?t/12.92:((t+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)
 const ratio=(a,b)=>{const p=luminance(a)+.05,q=luminance(b)+.05;return Math.max(p/q,q/p)}
 return ['ink','muted','accent'].every(f=>['paper','panel','tool'].every(b=>ratio(read(f),read(b))>=4.5))&&ratio('#fff',read('action'))>=4.5
 })()`);
        await check(
          "root.dataset.theme==='" +
            theme +
            "'&&document.querySelectorAll('#plot').length===1&&$('.plot svg').clientWidth>150",
        );
        for (const [x, y] of [
          [1180, 760],
          [820, 600],
          [660, 650],
        ]) {
          await resize(x, y);
          if (x === 820) await capture(v + "-narrow-" + theme, false);
          await check(
            "document.body.scrollWidth<=innerWidth && $('article').scrollWidth<=$('article').clientWidth+1 && $('#gap').offsetWidth>0 && $('.toolbar').scrollWidth<=$('.toolbar').clientWidth+1",
          );
          if (x < 1100 && v !== "a") {
            await click("side");
            await check("$('.lab,.relations').offsetWidth>0");
            await click("side");
          }
          if (x === 660) {
            await click("nav");
            await check("$('aside').offsetWidth>0");
            await click("nav");
          }
        }
        await resize(1440, 960);
      }
      await click("favorite");
      await check("!saved.has(0)");
      await click("favorites");
      await check("!dialog.querySelector('[aria-current]')");
      await click("close");
      await click("favorite");
      await check("saved.has(0)");
      await click("foldAll");
      await check("document.querySelectorAll('nav .branch').length===4");
      await click("foldAll");
      await check("document.querySelectorAll('nav .branch').length===0");
      await click("fold:0");
      await js(
        "$('.prose').innerText='验证草稿';$('.prose').dispatchEvent(new Event('input',{bubbles:true}))",
      );
      await click("doc:2");
      await check("$('h1').textContent==='单缝衍射'");
      await click("back");
      await check("$('.prose').innerText==='验证草稿'");
      await click("search");
      await js("$('dialog input').value='偏振';$('dialog input').oninput()");
      await check("$('.hits').innerText.includes('相干光')");
      await click("close");
      await click("focus");
      await check("!$('aside').offsetWidth&&$('#gap').offsetWidth>0");
      await click("focus");
      await js("$('#eq summary').click()");
      await check("$('#eq').open");
      await js(
        "$('#gap').value='3';$('#gap').dispatchEvent(new Event('change',{bubbles:true}))",
      );
      await check("$('.result').innerText.includes('上次结果')");
      await click("run");
      await check("dialog.open");
      await click("confirm");
      await check("$('.result').innerText.includes('2.1280')");
      await click("envelope");
      await check("$('.dashed').getAttribute('aria-pressed')==='false'");
      await click("table");
      await check("document.querySelectorAll('tbody tr').length===801");
      await click("close");
      const outputFile = local("dist/" + v + ".csv");
      const downloaded = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error("CSV timeout")), 5000);
        wc.session.once("will-download", (_, item) => {
          item.setSavePath(outputFile);
          item.once("done", (_, state) => {
            clearTimeout(timeout);
            resolve(state);
          });
        });
      });
      await click("csv");
      assert.equal(await downloaded, "completed");
      const rows = fs.readFileSync(outputFile, "utf8").trim().split("\n");
      assert.equal(rows.length, 802);
      assert.equal(rows[401], "0.00,1.000000,1.000000");
      await click("history");
      await click("case:2");
      await check("$('.result').innerText.includes('2.5536')");
      if (v === "b") {
        await click("mode:1");
        await check("$('.instruments table').rows.length===802");
        await click("mode:0");
      }
      if (v === "c") {
        await js(
          "$('.map [data-do=\"doc:3\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))",
        );
        await check("active===3");
      }
    }
    await resize(1440, 960);
    const follow = async (selector) => {
      const loaded = new Promise((resolve) =>
        wc.once("did-finish-load", resolve),
      );
      await js(`document.querySelector('${selector}').click()`);
      await loaded;
    };
    await w.loadFile(local("index.html"));
    const loadedImages = async (n) =>
      check(
        `document.images.length===${n} && Array.from(document.images).every(i=>i.complete && i.naturalWidth>0)`,
      );
    await loadedImages(6);
    await js(
      "Promise.all(Array.from(document.images,i=>i.decode())).then(()=>true)",
    );
    console.log(
      "Gallery size",
      await js("[document.body.scrollWidth,document.body.scrollHeight]"),
    );
    await capture("overview");
    await follow("header a");
    await loadedImages(5);
    await check(
      "document.querySelectorAll('table').length===5 && document.body.scrollWidth<=innerWidth",
    );
    await capture("report", false);
    for (let i = 0; i < 6; i++) {
      await follow(i === 0 ? "header a" : "footer a");
      await follow(
        "section:nth-of-type(" +
          (Math.floor(i / 2) + 1) +
          ") .preview:nth-of-type(" +
          ((i % 2) + 1) +
          ")",
      );
      await check(
        `view==='${"abc"[Math.floor(i / 2)]}'&&root.dataset.theme==='${i % 2 ? "dark" : "light"}'`,
      );
    }
    assert.deepEqual(errors, []);
    console.log("Prototype checks passed");
    app.exit(0);
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
