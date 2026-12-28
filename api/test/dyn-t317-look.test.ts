import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { js, openEditor, picsDir, quiet, reload, save, toPanel, vis, world, N, type Ed, type One } from "./helpers/dyn-t226-page";
const log = (...a: unknown[]) => { for (const x of a.map(x => typeof x === "string" ? x : N(x)).join(" ").replace(/\s+/g, " ").match(/.{1,200}/g) ?? []) console.log("T317 " + x); };
it("T317 look", async () => {
  const w = await world(["part-grid", "part-group", "part-card", "part-columns"]);
  const stored = (one: One) => { const rows = (w.s.db as any).prepare("SELECT content_json FROM leadgen_sections").all() as any[];
    for (const r of rows) for (const c of JSON.parse(r.content_json).components ?? []) if (c.question_id === one.q) return N({ ...c.props, children: undefined, items: undefined, left: undefined, right: undefined }).slice(0, 600); return "?"; };
  const tab = async (p: Ed, one: One, name: string) => {
    const b = vis(p, `[data-insp-tab-btn="${name}"]`).first();
    await p.locator(`[data-outline-qid="${one.q}"] [data-outline-row]`).first().evaluate((e: any) => e.click());
    for (let i = 0; i < 60 && !await b.isVisible(); i++) await p.waitForTimeout(100);
    await b.click(); await quiet(p);
    await js(p, `document.querySelectorAll(".studio-cell-inspector details").forEach(d=>{d.open=true})`);
  };
  const field = (p: Ed, id: string) => p.locator(`.studio-cell-inspector [data-insp-control="${id}"]`).first();
  const marks = (p: Ed) => js(p, `[...document.querySelectorAll(".studio-cell-inspector [data-here-dot]")].filter(e=>e.checkVisibility()).map(e=>{const f=e.closest("[data-insp-control],[data-look-key]"),b=f.querySelector("[data-look-reset]"),n=f.querySelector("[data-here-name]"),t=x=>x&&Math.round(x.getBoundingClientRect().top+x.getBoundingClientRect().height/2);return (f.getAttribute("data-insp-control")||"look:"+f.getAttribute("data-look-key"))+" dots"+f.querySelectorAll("[data-here-dot]").length+" resets"+f.querySelectorAll("[data-look-reset]").length+" y"+[t(e),t(n),t(b)]+" cut"+(n?n.scrollWidth>n.clientWidth:"-")})`);
  const shows = (p: Ed, id: string) => js(p, `(()=>{const f=document.querySelector('.studio-cell-inspector [data-insp-control="${id}"]');return [f.innerText.replace(/\\s+/g," ").slice(0,90),[...f.querySelectorAll("[aria-pressed=true]")].map(e=>e.innerText||e.title).join("+"),[...f.querySelectorAll("select,input")].map(e=>e.value).join("|")].join(" / ")})()`);
  const press = async (p: Ed, id: string, word: string) => {
    const f = field(p, id), b = f.locator("[data-insp-option],button").filter({ visible: true, hasText: word }).first(), s = f.locator("select").filter({ visible: true }).first();
    if (word && await b.count()) await b.click({ timeout: 4000 });
    else if (await s.count()) await s.selectOption(word ? { label: word } : { index: 1 });
    else await f.locator("[data-insp-option],button").filter({ visible: true }).nth(1).click();
    await quiet(p);
  };
  try {
    for (const [entry, name, rows] of [
      ["part-grid", "Style", [["part-grid/style/columns-on-phones", "2"], ["part-grid/style/tile-sizes", "Fit their content"], ["part-grid/style/columns-on-tablets", "2"]]],
      ["part-grid", "Animation", [["part-grid/animation/tiles-appear", "One by one"]]],
      ["part-group", "Style", [["part-group/style/background", "Card"], ["part-group/style/card-colour", ""], ["part-group/style/direction", "Side by side"], ["part-group/style/space-between-parts", "Large"]]],
      ["part-group", "Animation", [["part-group/animation/parts-inside-appear", "One by one"]]],
      ["part-columns", "Style", [["part-columns/style/split", "60 / 40"]]],
      ["part-card", "Style", [["part-card/style/background", "Outline only"], ["part-card/style/card-colour", ""], ["part-card/style/more-placement/sit-on-a-corner-of-the-part-above", "Top left"]]],
    ] as [string, string, [string, string][]][]) {
      const one = w.parts.get(entry)!, p = await openEditor(w.s, one, 1280);
      const errors: string[] = []; p.on("pageerror", (e: any) => errors.push(String(e).slice(0, 200)));
      try {
        await tab(p, one, name); log("==", entry, name, "BEFORE", stored(one)); log("marks at start", await marks(p));
        for (const [id] of [...rows].reverse()) await field(p, id).locator(":scope > [data-look-reset]").click({ timeout: 2500 }).catch(() => log("nothing to reset first", id));
        await quiet(p); await save(p).catch(() => log("nothing to save first")); await quiet(p); log("NEVER STORED", stored(one));
        log("WHERE", await js(p, `[...document.querySelectorAll(".studio-cell-inspector .form-label,.studio-cell-inspector [data-part-caption]")].filter(e=>e.checkVisibility()&&/^(Card colour|Background|Shadow|Border|Strength|Tiles appear|Gap between them)$/.test(e.textContent.trim())).map(e=>{let o=e.textContent.trim()+": ";for(let a=e,i=0;a&&i<5;a=a.parentElement,i++)o+=" < "+a.tagName+[...a.attributes].filter(x=>/^data|hidden/.test(x.name)).map(x=>"["+x.name+"="+x.value.slice(0,60)+"]").join("");return o})`));
        const first: Record<string, unknown> = {};
        for (const [id, word] of rows) {
          first[id] = await shows(p, id);
          if (id.match(/card.style.background|card.style.card-colour|parts-inside/)) log("HTML", await js<string>(p, `(()=>{const f=document.querySelector('[data-insp-control="${id}"]'),g=getComputedStyle(f);return g.display+" "+g.gridTemplateColumns+" "+f.outerHTML.slice(0,900)})()`));
          await press(p, id, word).catch(e => log("PRESS", id, String(e).slice(0, 200)));
          log("pressed", id, await shows(p, id));
        }
        log("marks", await marks(p));
        await save(p); await quiet(p); log("PRESSED+SAVED", stored(one));
        for (const width of [1280, 390]) {
          await p.setViewportSize({ width, height: 900 }); await quiet(p); await toPanel(p);
          await field(p, rows[0]![0]).scrollIntoViewIfNeeded().catch(() => {}); log("marks", width, await marks(p));
          const d = picsDir(); if (d) writeFileSync(`${d}/${entry}-${name}-${width}.png`, await p.screenshot());
        }
        await p.setViewportSize({ width: 1280, height: 900 }); await reload(p); await tab(p, one, name); log("marks after reload", await marks(p));
        for (const [id] of rows) {
          await field(p, id).locator("[data-look-reset]").click().catch((e: any) => log("RESET", id, String(e).slice(0, 200))); await p.waitForTimeout(300);
          log("reset", id, await shows(p, id) === first[id] ? "as never stored" : ["WAS", first[id], "NOW", await shows(p, id)], "focus", await js(p, `(()=>{const a=document.activeElement;return a.tagName+" "+(a.closest("[data-insp-control]")?.getAttribute("data-insp-control")||"")+" "+(a.innerText||a.value||"").slice(0,30)})()`));
        }
        log("marks after reset", await marks(p));
        await js(p, "document.activeElement.blur()"); await p.keyboard.press("Control+z"); await quiet(p); log("undo", await marks(p)); await p.keyboard.press("Control+Shift+z"); await quiet(p); log("redo", await marks(p));
        await save(p); await quiet(p); log("RESET+SAVED", stored(one));
        await reload(p); await tab(p, one, name); log("marks at end", await marks(p));
      } catch (e) { log("STOPPED", entry, String(e).slice(0, 500)); }
      log("page errors", errors); await p.context().close();
    }
  } finally { await w.close(); }
}, 900000);
