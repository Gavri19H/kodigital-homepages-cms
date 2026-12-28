import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { js, openEditor, picsDir, quiet, save, vis, world, N, type Ed, type One } from "./helpers/dyn-t226-page";
const log = (...a: unknown[]) => { for (const x of a.map(x => typeof x === "string" ? x : N(x)).join(" ").replace(/\s+/g, " ").match(/.{1,200}/g) ?? []) console.log("T317 " + x); };
const text = (id: string, t: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: t } });
it("T317 look", async () => {
  const names = ["part-grid", "part-group", "part-card", "part-columns", "part-text", "part-headline", "part-background"];
  const { PARTS } = await import("./helpers/dyn-t226-page");
  const wraps = PARTS.filter(e => !names.slice(0, 4).includes(e) && /text|image|divider|quote|badge|list/.test(e)).slice(0, 3); log("extra", wraps);
  const w = await world([...names.slice(0, 4), ...wraps]), db = w.s.db as any;
  const row = (one: One) => (db.prepare("SELECT rowid AS r, content_json FROM leadgen_sections").all() as any[]).find(r => (JSON.parse(r.content_json).components ?? []).some((c: any) => c.question_id === one.q));
  const put = (one: One, make: (own: any, all: any[]) => any[]) => { const r = row(one), c = JSON.parse(r.content_json), next = c.components.at(-1);
    c.components = [...make(c.components.find((x: any) => x.question_id === one.q), c.components), next]; db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE rowid = ?").run(N(c), r.r); };
  const stored = (one: One) => { const c = JSON.parse(row(one).content_json).components.find((c: any) => c.question_id === one.q); return N({ ...c.props }).slice(0, 300); };
  const grid = (id: string, sizing: string, cols?: number) => ({ type: "GridContainer", question_id: id, children: [1, 2, 3, 4].map(i => text(id + "_" + i, "Tile " + i)),
    props: { columnsMobile: 2, columnsTablet: 2, columnsDesktop: 3, gap: "s", sizing, dyn: cols ? { tablet_columns: cols } : { limit: { reveal: "one_by_one", gap_s: .1 } } } });
  const P = (e: string) => w.parts.get(e)!;
  // The same screen without and with the tablet number.
  for (const [e, a, b] of [["part-group", 0, 0], ["part-grid", 4, 3]] as const) put(P(e), () => [grid(P(e).q, "equal", a),
    { type: "CardPanel", question_id: "in_card_" + e, props: { padding: "s" }, children: [grid("inner_" + e, "auto", b), text("after_" + e, "After")] }]);
  const picture = { type: "ImageBlock", question_id: "", props: {} as any };
  const seek = (c: any) => { if (c?.type === "ImageBlock" && !picture.question_id) Object.assign(picture, structuredClone(c), { look: undefined }); for (const k of Object.values(c ?? {})) if (k && typeof k === "object") seek(k); };
  for (const r of db.prepare("SELECT content_json FROM leadgen_sections").all() as any[]) seek(JSON.parse(r.content_json));
  const kids = (e: string) => [text("k1_" + e, "Overview"), text("k2_" + e, "More")];
  const boxes: [string, string, any, any, boolean][] = [["part-card", "CardPanel", {}, undefined, false], ["part-columns", "Columns", { ratio: "50/50" }, undefined, false],
    [wraps[0]!, "CardPanel", {}, undefined, true], [wraps[1]!, "Columns", { ratio: "50/50" }, { width: "m" }, false], [wraps[2]!, "CardPanel", { width: "s" }, undefined, false]];
  for (const [e, type, props, layout, pic] of boxes) if (e) put(P(e), (_o, all) => [pic && picture.question_id ? { ...picture, question_id: "pic_" + e } : all[0].question_id === P(e).q ? text("ab_" + e, "Above words") : all[0],
    { type, question_id: P(e).q, children: kids(e), props: { ...props, dyn: { corner: { at: "top_right" } } }, ...(layout && { layout }) }]);
  const pic = async (p: any, name: string) => { const d = picsDir(); if (d) writeFileSync(`${d}/${name}.png`, await p.screenshot()); };
  const visitor = async <T>(one: One, width: number, script: string, name?: string) => { const p = await w.s.open(width, 844) as any;
    try { await p.goto(`https://one.test/lg/${one.slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); await p.waitForTimeout(2500); if (name) await pic(p, name); return await js<T>(p, script); }
    finally { await p.context().close(); } };
  const measure = (q: string, doc: string) => `(()=>{const d=${doc},h=d.querySelector('[data-question-id="${q}"]');if(!h)return "no part";let s=h;while(s.parentElement&&(s.parentElement.classList.contains("lg-el")||s.parentElement.hasAttribute("data-selection-wrap")))s=s.parentElement;let a=s.previousElementSibling;const b=e=>e?(r=>[r.left,r.top,r.width,r.height].map(x=>Math.round(x*10)/10).join(","))(e.getBoundingClientRect()):"none";return "part "+b(h)+" slot "+b(s)+"."+s.className.slice(0,20)+" above "+b(a)+" pad "+(a?getComputedStyle(a).paddingRight:"")+" wrap "+(a?getComputedStyle(a).overflowWrap:"")})()`;
  const canvas = 'document.getElementById("lg-studio-canvas-frame").contentDocument';
  const cols = (doc: string) => `[...${doc}.querySelectorAll(".lg-grid-container")].map(g=>g.getAttribute("data-sizing")+" top "+Math.round(g.getBoundingClientRect().top*10)/10+" cols "+getComputedStyle(g).gridTemplateColumns.split(" ").length).join(" | ")`;
  const device = async (p: Ed, name: string) => { const b = p.locator(`button[aria-label*="${name}" i],button[title*="${name}" i],button:text-is("${name}")`).filter({ visible: true }).first();
    if (!await b.count()) return log("no button", name); await b.click({ timeout: 3000 }).catch((e: any) => log("WIDTH", String(e).slice(0, 120))); await p.waitForTimeout(700); await quiet(p); };
  const step = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e) { log("STOPPED", name, String(e).slice(0, 400)); } };
  try {
    await step("tops", async () => { for (const width of [820]) for (const e of ["part-group", "part-grid"])
      log(e === "part-grid" ? "PRESSED" : "before ", width, await visitor(P(e), width, cols("document") + '+" styles in body "+document.querySelectorAll("#lg-funnel-root style").length+" rule "+document.documentElement.innerHTML.includes("--lg-tablet-cols),")', width === 820 ? "page-" + e : undefined)); });
    await step("corner page", async () => { for (const [e, type, , layout, pic] of boxes) if (e) for (const width of [390, 1280]) log("PAGE", type, layout ? "row width" : pic ? "picture" : "plain", e, width, await visitor(P(e), width, measure(P(e).q, "document"), `page-${e}-${width}`)); });
    for (const [e, type, , layout, pc] of boxes) if (e) await step("corner canvas " + e, async () => { const p = await openEditor(w.s, P(e), 1280);
      for (const d of ["Desktop", "Phone"]) { await device(p, d); await p.waitForTimeout(400); log("CANVAS", type, layout ? "row width" : pc ? "picture" : "plain", e, d, await js(p, measure(P(e).q, canvas))); await pic(p, `canvas-${e}-${d}`); }
      await p.context().close(); });
    await step("canvas 900", async () => { const p = await openEditor(w.s, P("part-grid"), 900); for (const d of ["Desktop", "Phone"]) { await device(p, d); log("CANVAS 900", d, await js(p, canvas + ".documentElement.clientWidth"), await js(p, cols(canvas)), "rule", await js(p, canvas + '.documentElement.innerHTML.includes("--lg-tablet-cols),")')); await pic(p, "canvas-900-" + d); } await p.context().close(); });
    await step("preview", async () => { const c = JSON.parse(row(P("part-grid")).content_json);
      for (const extra of [{}, { runtime: true, studio_play: true }, { picture_editor: true, picture_quote: 1 }]) { const r = await w.s.send("POST", "/sections/preview", { content_json: N(c), viewport: "desktop", ...extra }); log("API", extra, "rule", r.preview.css.includes("--lg-tablet-cols),"), r.preview.events_html ? r.preview.events_html.includes("--lg-tablet-cols),") : ""); } });
    await step("rows", async () => { const e = "part-group", p = await openEditor(w.s, P(e), 1280);
      const b = vis(p, '[data-insp-tab-btn="Content"],[data-insp-tab-btn="Layout"]').first();
      await p.locator(`[data-outline-qid="${P(e).q}"] [data-outline-row]`).first().evaluate((x: any) => x.click()); await p.waitForTimeout(800); await quiet(p);
      const says = () => js<string>(p, `[...document.querySelectorAll('.studio-cell-inspector [data-insp-control*="columns-on-"]')].filter(f=>f.checkVisibility()).map(f=>f.getAttribute("data-insp-control").split("/").pop()+"="+([...f.querySelectorAll("[aria-pressed=true],[aria-checked=true]")].map(x=>x.innerText).join("+")||[...f.querySelectorAll("select,input")].map(x=>x.value).join("|"))+(f.hasAttribute("data-here-set")?" MARKED":"")).join(", ")`);
      const f = (n: string) => p.locator(`.studio-cell-inspector [data-insp-control$="/columns-on-${n}"]`).first();
      if (!await f("desktop").isVisible()) for (const t of await vis(p, "[data-insp-tab-btn]").all()) { await t.click(); await quiet(p); await js(p, `document.querySelectorAll(".studio-cell-inspector details").forEach(d=>{d.open=true})`); if (await f("desktop").isVisible()) break; }
      const press = async (n: string, word: string) => { const o = f(n).locator("[data-insp-option],button").filter({ visible: true, hasText: word }).first(); if (await o.count()) await o.click({ timeout: 4000 }); else await f(n).locator("select").first().selectOption({ label: word }); };
      const reset = async (n: string) => f(n).locator("[data-look-reset]").first().click({ timeout: 4000 });
      const say = async (what: string) => { await p.waitForTimeout(60); const at = await says(); await quiet(p); log("ROW", what, ":", at, "then", await says()); };
      await say("open"); await press("desktop", "4"); await say("desktop 4"); await pic(p, "rows-desktop-4");
      log("undo", await js(p, `(()=>{const b=[...document.querySelectorAll('[data-studio-act="undo"]')].find(b=>!b.disabled);b?.click();return !!b})()`)); await say("undo"); log("redo", await js(p, `(()=>{const b=[...document.querySelectorAll('[data-studio-act="redo"]')].find(b=>!b.disabled);b?.click();return !!b})()`)); await say("redo");
      await reset("desktop"); await say("desktop Reset"); await press("desktop", "2"); await say("desktop 2"); await press("tablets", "3"); await say("tablets 3"); await press("desktop", "4"); await say("desktop 4, tablets own"); 
      await reset("tablets"); await say("tablets Reset"); await save(p); await quiet(p); log("SAVED", stored(P(e))); await p.context().close(); });
  } finally { await w.close(); }
}, 1500000);
