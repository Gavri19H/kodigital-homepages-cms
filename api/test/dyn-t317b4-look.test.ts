import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { js, openEditor, picsDir, quiet, reload, save, toPanel, vis, world, N, type Ed, type One } from "./helpers/dyn-t226-page";
const log = (...a: unknown[]) => { for (const x of a.map(x => typeof x === "string" ? x : N(x)).join(" ").replace(/\s+/g, " ").match(/.{1,200}/g) ?? []) console.log("T317 " + x); };
it("T317 look", async () => {
  const w = await world(["part-card", "part-group", "part-grid"]);
  const stored = (one: One) => { const rows = (w.s.db as any).prepare("SELECT content_json FROM leadgen_sections").all() as any[];
    for (const r of rows) for (const c of JSON.parse(r.content_json).components ?? []) if (c.question_id === one.q) return N({ ...c.props, children: undefined, items: undefined, left: undefined, right: undefined }).slice(0, 600); return "?"; };
  const tab = async (p: Ed, one: One, name: string) => {
    const b = vis(p, `[data-insp-tab-btn="${name}"]`).first();
    await p.locator(`[data-outline-qid="${one.q}"] [data-outline-row]`).first().evaluate((e: any) => e.click());
    for (let i = 0; i < 60 && !await b.isVisible(); i++) await p.waitForTimeout(100);
    await b.click(); await quiet(p);
    await js(p, `document.querySelectorAll(".studio-cell-inspector details").forEach(d=>{d.open=true})`);
  };
  const folds = (p: Ed) => js(p, `document.querySelectorAll(".studio-cell-inspector details").forEach(d=>{d.open=true})`);
  const field = (p: Ed, id: string) => p.locator(`.studio-cell-inspector [data-insp-control="${id}"]`).first();
  const marks = async (p: Ed) => (await js<any>(p, `[...document.querySelectorAll(".studio-cell-inspector [data-here-dot]")].filter(e=>e.checkVisibility()).map(e=>{const f=e.closest("[data-insp-control],[data-look-key]"),b=f.querySelector("[data-look-reset]"),n=f.querySelector("[data-here-name]"),t=x=>x&&Math.round(x.getBoundingClientRect().top+x.getBoundingClientRect().height/2);return (f.getAttribute("data-insp-control")||"look:"+f.getAttribute("data-look-key"))+" dots"+f.querySelectorAll("[data-here-dot]").length+" resets"+f.querySelectorAll("[data-look-reset]").length+" y"+[t(e),t(n),t(b)]+" cut"+(n?n.scrollWidth>n.clientWidth:"-")})`)).filter((x: any) => !String(x).startsWith("look:")).map((x: any) => String(x).split(" ")[0]);
  const shows = (p: Ed, id: string) => js(p, `(()=>{const f=document.querySelector('.studio-cell-inspector [data-insp-control="${id}"]');return [f.innerText.replace(/\\s+/g," ").slice(0,90),[...f.querySelectorAll("[aria-pressed=true]")].map(e=>e.innerText||e.title).join("+"),[...f.querySelectorAll("select,input")].map(e=>e.value).join("|")].join(" / ")})()`);
  const press = async (p: Ed, id: string, word: string) => {
    await folds(p);
    if (word[0] === "#") { const i = field(p, id).locator("input").filter({ visible: true }).first(); await i.fill(word.slice(1), { timeout: 4000 }); await i.press("Tab"); return quiet(p); }
    const f = field(p, id), b = f.locator("[data-insp-option],button").filter({ visible: true, hasText: word }).first(), s = f.locator("select").filter({ visible: true }).first();
    if (word && await b.count()) await b.click({ timeout: 4000 });
    else if (await s.count()) await s.selectOption(word ? { label: word } : { index: 1 });
    else await f.locator("[data-insp-option],button").filter({ visible: true }).nth(1).click();
    await quiet(p);
  };
  const C = "sit-on-a-corner-of-the-part-above";
  // Name line and control of a row, from the row's top: marked and unmarked.
  const tall = (p: Ed, id: string) => js<string>(p, `(()=>{const f=document.querySelector('.studio-cell-inspector [data-insp-control="${id}"]');if(!f||!f.checkVisibility())return "hidden";const r=f.getBoundingClientRect(),n=f.querySelector(":scope>.form-label,:scope>label"),c=[...f.querySelectorAll("[data-insp-option],input:not([type=hidden]),select")].find(e=>e.checkVisibility()&&e.getBoundingClientRect().height>2),g=getComputedStyle(f);return [f.hasAttribute("data-here-set")?"MARKED":"plain",g.display,"rowgap "+g.rowGap,"row "+r.height.toFixed(1),"name "+(n?(n.getBoundingClientRect().top-r.top).toFixed(1)+"+"+n.getBoundingClientRect().height.toFixed(1):"-"),"control "+(c?(c.getBoundingClientRect().top-r.top).toFixed(1):"-"),[...f.children].map(e=>e.tagName+"."+String(e.className).slice(0,18)+":"+e.getBoundingClientRect().height.toFixed(0)).join(",")].join(" ")})()`);
  const spot = (p: Ed, one: One) => js<string>(p, `(()=>{const d=document.getElementById("lg-studio-canvas-frame").contentDocument,h=d.querySelector('[data-question-id="${one.q}"]');if(!h)return "no host";let s=h;while(s.parentElement&&(s.parentElement.classList.contains("lg-el")||s.parentElement.hasAttribute("data-selection-wrap")))s=s.parentElement;const a=s.previousElementSibling,n=s.nextElementSibling;const b=e=>e?(r=>[r.left,r.top,r.right,r.bottom].map(x=>Math.round(x*10)/10).join(","))(e.getBoundingClientRect()):"none";const what=e=>e?e.tagName+"."+String(e.className).slice(0,40)+"|"+(e.getAttribute("data-component-type")||""):"none";return ["part",b(h),"slot",b(s),what(s),getComputedStyle(s).position,"above",b(a),what(a),"pad",a?getComputedStyle(a).paddingLeft+"/"+getComputedStyle(a).paddingRight:"","next",b(n),"frame",d.documentElement.clientWidth,"outline",getComputedStyle(h).outline.slice(0,40),"parent",s.parentElement.tagName+"."+String(s.parentElement.className).slice(0,30)].join(" ")})()`);
  const width = async (p: Ed, name: string) => { const b = p.locator(`button[aria-label*="${name}" i],button[title*="${name}" i],button:text-is("${name}"),button[data-preview-device="${name === "Phone" ? "mobile" : "desktop"}"]`).filter({ visible: true }).first();
    if (!await b.count()) return log("no button", name); await b.click({ timeout: 3000 }).catch((e: any) => log("WIDTH", String(e).slice(0, 150))); await p.waitForTimeout(500); await quiet(p); };
  const pic = async (p: Ed, name: string) => { const d = picsDir(); if (d) writeFileSync(`${d}/${name}.png`, await p.screenshot()); };
  const reset = async (p: Ed, id: string) => { await folds(p); await field(p, id).locator(":scope > [data-look-reset]").click({ timeout: 2500 }).catch((e: any) => log("NO RESET", id, String(e).slice(0, 80))); await quiet(p); await p.waitForTimeout(300); };
  try {
    // A picture above Group and Grid; the headline stays above Card.
    const db = w.s.db as any, all = db.prepare("SELECT rowid AS r, content_json FROM leadgen_sections").all() as any[];
    let image: any; const seek = (c: any) => { if (!image && c?.type === "ImageBlock") image = c; for (const k of Object.values(c ?? {})) if (k && typeof k === "object") seek(k); };
    for (const r of all) seek(JSON.parse(r.content_json));
    log("image", image?.question_id);
    for (const r of all) { const content = JSON.parse(r.content_json), at = (content.components ?? []).findIndex((c: any) => [w.parts.get("part-group")!.q, w.parts.get("part-grid")!.q].includes(c.question_id));
      if (at >= 0 && image) { const c = structuredClone(image); c.question_id = "above_pic_" + r.r; delete c.look; content.components.splice(at, 0, c); db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE rowid = ?").run(N(content), r.r); } }
    for (const entry of ["part-card", "part-group", "part-grid"]) {
      const one = w.parts.get(entry)!, p = await openEditor(w.s, one, 1280);
      const errors: string[] = []; p.on("pageerror", (e: any) => errors.push(String(e).slice(0, 200)));
      const st = entry + "/style/", an = entry + "/animation/";
      try {
        await tab(p, one, "Style"); log("==", entry, stored(one));
        if (entry !== "part-grid") {
          if (entry === "part-group") await press(p, st + "background", "Card");
          for (const id of ["card-colour", "strength", "text-colour-on-the-card"]) { if (id !== "card-colour") log("H", id, await tall(p, st + id));
            await press(p, st + id, id === "strength" ? "Solid" : "").catch(e => log("PRESS", id, String(e).slice(0, 150))); log("H", id, await tall(p, st + id)); }
          log("marks", await marks(p)); await save(p); await quiet(p); log("SAVED", stored(one)); await reload(p); await tab(p, one, "Style"); log("marks after reload", await marks(p));
          await field(p, st + "card-colour").scrollIntoViewIfNeeded(); await pic(p, entry + "-solid");
          await reset(p, st + "text-colour-on-the-card"); log("reset text", await marks(p), await shows(p, st + "strength"), await shows(p, st + "text-colour-on-the-card"));
          await save(p); await quiet(p); log("SAVED", stored(one)); await press(p, st + "text-colour-on-the-card", "");
          await reset(p, st + "strength"); log("reset strength", await marks(p), await shows(p, st + "card-colour"), await shows(p, st + "strength"), await tall(p, st + "text-colour-on-the-card"));
          await pic(p, entry + "-tint"); await save(p); await quiet(p); log("SAVED", stored(one));
          await press(p, st + "strength", "Solid"); await reset(p, st + "card-colour"); log("reset colour", await marks(p)); await save(p); await quiet(p); log("SAVED", stored(one));
        }
        await tab(p, one, "Animation"); const appear = an + (entry === "part-grid" ? "tiles-appear" : "parts-inside-appear"), gap = an + "gap-between-them";
        log("H", "appear", await tall(p, appear)); await press(p, appear, "One by one"); log("H", "appear", await tall(p, appear)); log("H gap", await tall(p, gap)); log("marks", await marks(p));
        await reset(p, gap); log("H gap", await tall(p, gap)); log("reset gap", await marks(p), await shows(p, gap)); await press(p, gap, "#1.5"); log("H gap", await tall(p, gap)); await pic(p, entry + "-gap");
        await save(p); await quiet(p); log("SAVED", stored(one)); await reset(p, gap); log("reset gap", await marks(p), await shows(p, gap)); await save(p); await quiet(p); log("SAVED", stored(one));
        await reset(p, appear); log("reset appear", await marks(p), "gap row", await tall(p, gap)); await save(p); await quiet(p); log("SAVED", stored(one));
        await tab(p, one, "Style"); await folds(p);
        const id = st + "more-placement/" + C, real = await js<string>(p, `[...document.querySelectorAll('.studio-cell-inspector [data-insp-control*="corner-of-the-part-above"]')].map(e=>e.getAttribute("data-insp-control")).find(e=>e.startsWith("${entry}"))||""`) || id;
        log("corner row", real, "H", await tall(p, real)); log("none", await spot(p, one));
        for (const at of ["Top right", "Top left", "Bottom right", "Bottom left"]) {
          await press(p, real, at).catch(e => log("PRESS", at, String(e).slice(0, 200))); await p.waitForTimeout(500);
          log(at, "Desktop", await spot(p, one)); await pic(p, `${entry}-${at}-desktop`.replace(/ /g, "-"));
          await width(p, "Phone"); log(at, "Phone", await spot(p, one)); await pic(p, `${entry}-${at}-phone`.replace(/ /g, "-")); await width(p, "Desktop");
        }
        log("H corner", await tall(p, real)); await save(p); await quiet(p); log("SAVED", stored(one));
        await reload(p); await p.waitForTimeout(800); log("after reload", await spot(p, one)); await tab(p, one, "Style"); await folds(p);
        await reset(p, real); await p.waitForTimeout(500); log("reset corner", await spot(p, one)); await press(p, real, "Top right"); await press(p, real, "No"); await p.waitForTimeout(500); log("No", await spot(p, one));
        await save(p); await quiet(p); log("SAVED", stored(one));
        await p.setViewportSize({ width: 390, height: 900 }); await quiet(p); await toPanel(p); await folds(p); log("H390 plain", await tall(p, real)); await press(p, real, "Top right").catch(() => {}); log("H390", await tall(p, real));
      } catch (e) { log("STOPPED", entry, String(e).slice(0, 500)); }
      log("page errors", errors.filter(e => !e.includes("serviceWorker"))); await p.context().close();
    }
  } finally { await w.close(); }
}, 1500000);
