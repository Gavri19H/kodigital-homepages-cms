// Throwaway: a review of T156 by hand. It never asserts, it prints lines with the prefix PRESS and takes pictures.
import { afterAll, beforeAll, describe, it } from "vitest";
import { mkdirSync } from "node:fs";
import type { Stage } from "./helpers/t39-stage";
import { go_on } from "./helpers/t41-stage";
import { READ, frame, heading, inlet, nameTags, newStage, now, openSection, stable, type Kind, type Width } from "./helpers/dyn-t156-title";

const dir = process.env.HAND_PICTURES || "/tmp/hand";
const LONG = "A very long title about the quiet water, the small boats and the people who walk along the lake every single evening";
type Ctx = { page: any; w: Width; k: string; n: number; say: (s: string) => void; line: (s: string) => Promise<void>; pic: (s: string) => Promise<void>; writes: string[]; draws: string[]; rest: unknown };

for (const width of [390, 1280] as const) describe(width + "px", () => {
  let stage: Stage, stored: { id: string; quote: string };
  beforeAll(async () => { mkdirSync(dir, { recursive: true }); stage = await newStage(); stored = await inlet(stage); }, 60_000);
  afterAll(async () => { await stage?.close(); }, 30_000);
  const rows = () => JSON.stringify(stage.db.prepare("SELECT * FROM leadgen_sections").all().map((r: any) => [r.section_name ?? r.name, r.headline_text ?? r.headline]));
  const walk = (k: string, kind: Kind, what: (c: Ctx) => Promise<void>, high = "") => it(k, async () => {
    const say = (s: string) => console.log(`PRESS ${width} ${k} | ${s}`);
    let page: any;
    try {
      const keep = stage.open; (stage as any).open = async (...a: any[]) => page = await (keep as any).apply(stage, a);
      try { await openSection(stage, width, kind, high ? await cove(stage) : stored); } finally { (stage as any).open = keep; }
      page.setDefaultTimeout(4000);
      const c: Ctx = { page, w: width, k, n: 0, say, writes: [], draws: [], rest: await page.evaluate("window.t156.rest"),
        pic: async s => { await page.screenshot({ path: `${dir}/${width}-${k}-${String(++c.n).padStart(2, "0")}-${s.replace(/[^a-z0-9]+/gi, "_").slice(0, 30)}.png` }).catch((e: any) => say("no picture " + String(e).slice(0, 80))); },
        line: async s => {
          const n = await now(page).catch((e: any) => ({ layers: ["?" + e], canvas: null })) as any;
          const box = await page.evaluate(`document.querySelector("${heading}")?.value`), seen = await page.locator(heading).isVisible();
          say(`${s}: box ${JSON.stringify(box)}${seen ? "" : " (hidden)"} | layers ${JSON.stringify(n.layers)} | canvas ${n.canvas ? n.canvas.length + "x " : ""}${JSON.stringify(n.canvas)} | whole ${JSON.stringify(await whole(page))}`);
        } };
      page.on("request", (r: any) => { const p = new URL(r.url()).pathname; if (r.method() !== "GET") (p.endsWith("/sections/preview") ? c.draws : c.writes).push(r.method() + " " + p); });
      page.on("pageerror", (e: any) => say("PAGE ERROR " + String(e).slice(0, 200)));
      page.on("dialog", (d: any) => { say("DIALOG " + d.message()); d.accept().catch(() => {}); });
      await what(c);
      say(`end: ${c.draws.length} drawings asked, writes ${JSON.stringify(c.writes)}`);
    } catch (e: any) { say("BROKE " + String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 400)); if (page) await page.screenshot({ path: `${dir}/${width}-${k}-broke.png` }).catch(() => {}); }
    finally { await page?.close().catch(() => {}); }
  }, 110_000);

  walk("d-new", "new", async c => {
    await all(c); await c.page.keyboard.type("Fresh shore"); await c.page.waitForTimeout(60); await c.line("new typed +60ms"); await c.page.waitForTimeout(1500); await c.line("new typed +1.5s");
    const save = c.page.locator("button:visible").filter({ hasText: /^\s*(Save|Create)/ }).first(); c.say("button: " + await save.innerText()); c.writes.length = 0;
    await save.dblclick({ delay: 5 }); await c.page.waitForTimeout(3500); await c.line("new, Save twice"); await c.pic("newtwice"); c.say("writes: " + JSON.stringify(c.writes) + " address " + new URL(c.page.url()).pathname);
    c.say("stored rows: " + rows());
  });
  walk("c-token", "stored", async c => {
    await all(c); await c.page.keyboard.type("Hello "); await c.page.waitForTimeout(300);
    await tap(c, c.page.locator("button:visible").filter({ hasText: /^\s*\{\+\}\s*$/ }).first(), "{+}"); await c.page.waitForTimeout(400);
    await tap(c, c.page.locator("button:visible,[role=option]:visible").filter({ hasText: /^\s*City/ }).first(), "City"); await c.page.waitForTimeout(60); await c.line("City put in +60ms"); await c.pic("city0"); await c.page.waitForTimeout(1800); await c.line("City put in +1.8s"); await c.pic("city");
    await c.page.locator(heading).click(); await c.page.keyboard.press("ControlOrMeta+End"); await c.page.keyboard.type(" and on"); await c.page.waitForTimeout(60); await c.line("typed on +60ms"); await c.pic("on0"); await c.page.waitForTimeout(1800); await c.line("typed on +1.8s"); await c.pic("on");
    await all(c); await tap(c, c.page.locator("button:visible,summary:visible").filter({ hasText: /^\s*Format\s*$/ }).first(), "Format"); await c.page.waitForTimeout(400); await c.pic("format"); await names(c);
    const bold = c.page.locator("button:visible").filter({ hasText: /^\s*(Bold|B)\s*$/ }).first();
    if (await bold.isVisible()) { await tap(c, bold, "Bold"); await c.page.waitForTimeout(60); await c.line("Bold +60ms"); await c.page.waitForTimeout(1800); await c.line("Bold +1.8s"); await c.pic("bold"); await c.page.locator(heading).click(); await c.page.keyboard.press("ControlOrMeta+End"); await c.page.keyboard.type("!!"); await c.page.waitForTimeout(60); await c.line("Bold, typed on +60ms"); await c.page.waitForTimeout(1800); await c.line("Bold, typed on +1.8s"); await c.pic("boldon"); }
  });
  walk("c-show", "stored", async c => {
    const sw = c.page.locator('[aria-label="Show Title"]'); c.say("switch: " + await sw.evaluate((e: any) => e.outerHTML.slice(0, 160)));
    await tap(c, sw, "Show off"); await c.page.waitForTimeout(60); await c.line("Show off +60ms"); await c.page.waitForTimeout(1500); await c.line("Show off +1.5s"); await c.pic("showoff");
    if (await c.page.locator(heading).isVisible()) { await part(c, "typing while off", async () => { await all(c); await c.page.keyboard.type("While hidden"); await c.page.waitForTimeout(60); await c.line("typed while off +60ms"); await c.page.waitForTimeout(1500); await c.line("typed while off +1.5s"); await c.pic("typedoff"); }); } else c.say("the box is gone while Show is off");
    await tap(c, sw, "Show on"); await c.page.waitForTimeout(60); await c.line("Show on +60ms"); await c.page.waitForTimeout(1500); await c.line("Show on +1.5s"); await c.pic("showon");
    await all(c); await c.page.keyboard.type("After on"); await c.page.waitForTimeout(60); await c.line("typed after on +60ms"); await c.page.waitForTimeout(1500); await c.line("typed after on +1.5s");
  });
  walk("c-undo", "stored", async c => {
    await all(c); await c.page.keyboard.type("One"); await c.page.waitForTimeout(1500); await c.page.keyboard.type(" two"); await c.page.waitForTimeout(1500); await c.line("before undo");
    for (const key of ["Meta+z", "Meta+Shift+z", "Control+z", "Control+Shift+z"]) { await c.page.keyboard.press(key); await c.page.waitForTimeout(60); await c.line(key + " in the box +60ms"); await c.page.waitForTimeout(1200); await c.line(key + " in the box +1.2s"); }
    await c.page.evaluate("document.activeElement?.blur()");
    for (const key of ["Meta+z", "Meta+z", "Meta+Shift+z", "Control+z", "Control+Shift+z"]) { await c.page.keyboard.press(key); await c.page.waitForTimeout(60); await c.line(key + " outside the box +60ms"); await c.page.waitForTimeout(1200); await c.line(key + " outside the box +1.2s"); }
    await c.pic("undo");
  });
  walk("c-canvas", "stored", async c => {
    await all(c); await c.page.keyboard.type("Before press"); await c.page.waitForTimeout(1500);
    await c.page.evaluate(`document.querySelector("${frame}").scrollIntoView({ block: "center" })`); await c.page.waitForTimeout(300);
    const p = await c.page.evaluate(POINT) as any; c.say("title point on the page " + JSON.stringify(p));
    await c.page.mouse.dblclick(p.x, p.y); await c.page.waitForTimeout(700); await c.pic("dblpress"); await c.line("double press");
    c.say("focus after the double press: " + await c.page.evaluate(FOCUS));
    await c.page.keyboard.press("ControlOrMeta+A"); await c.page.keyboard.type("Made on canvas"); await c.page.waitForTimeout(60); await c.line("typed on the canvas +60ms"); await c.page.waitForTimeout(1200); await c.line("typed on the canvas +1.2s"); await c.pic("oncanvas");
    await c.page.keyboard.press("Enter"); await c.page.waitForTimeout(1200); await c.line("Enter on the canvas"); await c.pic("entered");
    await section(c); await c.line("back at the section"); await all(c); await c.page.keyboard.type("Box again"); await c.page.waitForTimeout(60); await c.line("box again +60ms"); await c.page.waitForTimeout(1500); await c.line("box again +1.5s"); await c.pic("boxagain");
  });
  walk("s1-highlight", "stored", async c => {
    const old = `[...(document.querySelector("${frame}")?.contentDocument?.querySelectorAll("h1 *") ?? [])].map(e => e.outerHTML.slice(0, 120)).join(" ")`;
    c.say("inside the drawn title: " + await c.page.evaluate(old)); await c.pic("stored");
    await all(c); await c.page.keyboard.press("End"); await each(c, "by the", "Hill", "highlight there");
    await c.page.waitForTimeout(1800); await c.line("highlight there +1.8s"); c.say("inside the drawn title: " + await c.page.evaluate(old));
    await tap(c, c.page.locator("[data-outline-row]").filter({ hasText: "Title" }).first(), "Title row"); await c.page.waitForTimeout(600);
    for (const t of ["Content", "Style"]) { await tap(c, c.page.locator(`[data-insp-tab-btn="${t}"]:visible`).first(), t); await c.page.waitForTimeout(250);
      for (const f of await c.page.locator("summary:visible").all()) if (/more|after|advanced|highlight|word|text/i.test(await f.innerText())) await f.click({ timeout: 1500 }).catch(() => {});
      await c.page.waitForTimeout(300); await c.pic("part_" + t); c.say(`fields of the Title part, ${t}: ` + await c.page.evaluate(FIELDS));
      const got = await c.page.evaluate(`(() => { const all = [...document.querySelectorAll("input,textarea,button")].filter(e => e.checkVisibility()); const name = e => (e.getAttribute("aria-label") ?? "") + " " + (e.labels?.[0]?.innerText ?? "") + " " + (e.title ?? "") + " " + (e.tagName === "BUTTON" ? e.innerText : ""); const near = e => e.closest('[data-insp-group],details,fieldset,label')?.innerText ?? "";
        const e = all.find(e => e.tagName === "BUTTON" && /remove|clear|delete|×/i.test(name(e)) && /highlight/i.test(name(e) + near(e))) ?? all.find(e => e.tagName !== "BUTTON" && e.value?.trim() === "Hill"); e?.setAttribute("data-press-high", e.tagName); return e ? e.outerHTML.slice(0, 220) : null; })()`);
      c.say(`the highlight on ${t}: ` + got); if (!got) continue;
      const h = c.page.locator("[data-press-high]"); if (await h.getAttribute("data-press-high") === "BUTTON") await tap(c, h, "remove"); else { await h.fill(""); await h.press("Tab"); } break; }
    await c.page.waitForTimeout(1800); await c.line("highlight removed"); await c.pic("removed"); c.say("inside the drawn title: " + await c.page.evaluate(old));
    await section(c); await all(c); await c.page.keyboard.press("Backspace"); await each(c, "Along lake", "", "after the removal"); await c.page.waitForTimeout(1800); await c.line("after the removal +1.8s"); await c.pic("after");
  }, "Hill");
  walk("s2-part", "stored", async c => {
    await tap(c, c.page.locator("[data-outline-row]").filter({ hasText: "Title" }).first(), "Title row"); await c.page.waitForTimeout(700); await other(c);
    const box = c.page.locator("[data-press-box]"); await box.click(); await c.page.keyboard.press("ControlOrMeta+A");
    await c.page.evaluate(`{ ${READ} window.t156.log = []; window.t156.watch(); }`);
    const words = "Along the lake at dawn"; for (const l of words) { await c.page.keyboard.type(l); await c.page.waitForTimeout(170); }
    await c.page.waitForTimeout(2500);
    const log = await c.page.evaluate("window.t156.log") as any[]; let far = 0; const back: unknown[] = [], late: unknown[] = [];
    for (const l of log) { const t = l.canvas?.[0]; if (l.canvas === null) continue; if (l.canvas.length !== 1 || (far && (t === "Hill" || t.length < far))) back.push([l.ms, l.canvas, l.layers]); else if (t !== "Hill") far = Math.max(far, t.length); if (t !== undefined && t !== l.layers[0]) late.push([l.ms, t, l.layers[0]]); }
    c.say(`${log.length} changes seen, ${c.draws.length} drawings; steps back or not one title: ${JSON.stringify(back).slice(0, 500)}; canvas unlike Layers: ${late.length} ${JSON.stringify(late).slice(0, 500)}`); await c.line("part typed +2.5s");
    await c.pic("part");
  });
  walk("s3-error", "stored", async c => {
    const say = async (when: string) => { await c.line(when); c.say(when + ": sentences " + await c.page.evaluate(`JSON.stringify([document, document.querySelector("${frame}")?.contentDocument].flatMap(d => d?.body ? [...d.body.querySelectorAll("*")] : []).filter(e => !e.children.length && e.checkVisibility() && e.getBoundingClientRect().width > 1 && /could not|couldn.t|failed|Retry|error|last edit/i.test(e.textContent) && !/SCRIPT|STYLE/.test(e.tagName)).map(e => { const r = e.getBoundingClientRect(); return e.textContent.trim().slice(0, 80) + " @" + [r.x, r.y].map(Math.round); }))`)); await c.pic(when); };
    const stop = (u: URL) => u.pathname.endsWith("/sections/preview"); await c.page.route(stop, (r: any) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"internal"}' }));
    await all(c); await c.page.keyboard.type("Typed title", { delay: 40 }); for (const ms of [1500, 6000]) { await c.page.waitForTimeout(ms); await say("error plus " + ms); }
    await c.page.keyboard.type(" more", { delay: 40 }); await c.page.waitForTimeout(1500); await say("typed on after the error");
    const retry = c.page.locator("button:visible").filter({ hasText: /^\s*Retry\s*$/ }); c.say("Retry buttons " + await retry.count()); if (await retry.count()) { await tap(c, retry.first(), "Retry"); await c.page.waitForTimeout(1500); await say("Retry with the error"); }
    await c.page.unroute(stop); if (await retry.count()) { await tap(c, retry.first(), "Retry"); await c.page.waitForTimeout(2500); await say("Retry with the server back"); }
  });
  walk("s4-switch", "stored", async c => {
    const order = c.w === 390 ? ["desktop", "phone"] : ["phone", "desktop"];
    for (const to of [...order, order[0]]) { const b = c.page.locator("button:visible").filter({ hasText: new RegExp("^\\s*" + to + "\\s*$", "i") }).first(); await tap(c, b, to); await c.page.waitForTimeout(1200); await c.line("on " + to);
      await all(c); await c.page.keyboard.press("Backspace"); await each(c, "Now " + to, "", "typed on " + to); await c.page.waitForTimeout(1500); await c.line(to + " +1.5s"); await c.pic(to);
      await tap(c, b, to + " again"); }
    const quick = c.page.locator("button:visible").filter({ hasText: new RegExp("^\\s*" + order[1] + "\\s*$", "i") }).first(); await all(c); await c.page.keyboard.type("Quick"); await tap(c, quick, "switch at once"); await c.page.waitForTimeout(60); await c.line("typed, switched at once +60ms"); await all(c); await c.page.keyboard.type("Quicker"); await c.page.waitForTimeout(60); await c.line("typed at once after the switch +60ms"); await c.page.waitForTimeout(1500); await c.line("+1.5s"); await c.pic("quick");
  });
  walk("f", "stored", async c => {
    const press = async (name: string, where: string) => part(c, where + " " + name, async () => {
      const b = c.page.locator("button:visible,summary:visible").filter({ hasText: new RegExp("^\\s*" + name.replace(/[{}+]/g, "\\$&")) }).first(); if (!await b.isVisible()) { c.say(`${where}: no ${name}`); return; }
      await tap(c, b, name); await c.page.waitForTimeout(400); await b.evaluate((e: any) => { if (e.tagName === "SUMMARY") e.scrollIntoView({ block: "center" }); }).catch(() => {}); await c.page.waitForTimeout(150); await c.pic(where + "_" + name); await c.page.keyboard.press("Escape"); await c.page.waitForTimeout(250);
    });
    for (const n of ["{+}", "Format", "Screen look", "Colours", "Advanced", "Rules", "Layout", "On answer"]) { await section(c); await press(n, "section"); }
    await section(c); await part(c, "new activity", async () => { await tap(c, c.page.locator("[data-studio-new-activity]"), "+"); await c.page.waitForTimeout(400); await c.pic("new activity"); await c.page.keyboard.press("Escape"); });
    await tap(c, c.page.locator("[data-outline-row]").filter({ hasText: "Title" }).first(), "Title row"); await c.page.waitForTimeout(500);
    for (const n of ["More", "After", "Advanced"]) await press(n, "part");
    for (const n of ["Style", "Animation", "Show when"]) await press(n, "part");
    await part(c, "row menu", async () => { await tap(c, c.page.locator("[data-outline-row] button:visible, button:visible").filter({ hasText: /^\s*(⋯|…)\s*$/ }).last(), "row ⋯"); await c.page.waitForTimeout(350); await c.pic("row menu"); });
  });
  walk("d", "stored", async c => { await saves(c, "Saved title", "Pressed twice"); c.say("stored rows: " + rows()); });
});

async function section(c: Ctx) { if (await c.page.locator(heading).isVisible()) return; await tap(c, c.page.locator("[data-outline-current-section]").first(), "section row"); await c.page.waitForTimeout(400); if (!await c.page.locator(heading).isVisible()) await tap(c, c.page.locator('[data-insp-tab-btn="Content"]:visible').first(), "Content tab"); await c.page.waitForTimeout(200); }
async function each(c: Ctx, words: string, before: string, what: string) { let t = before; const out: string[] = []; for (const l of words) { t += l; await c.page.keyboard.type(l); const n = await c.page.evaluate(`{ ${READ} window.t156.after(${JSON.stringify(t)}) }`) as any; const w = String(await whole(c.page)).replace(/^H1: /, "").trim(); out.push(w === t.trim() ? "ok" : JSON.stringify([t, n.canvas, w])); await c.page.waitForTimeout(80); } c.say(`${what}, letter by letter within 90ms: ` + out.join(" ")); }
async function saveAll(c: Ctx, twice: boolean) {
  const save = c.page.locator("button:visible").filter({ hasText: /^\s*Save\s*$/ }).first(), every = c.page.locator("button:visible").filter({ hasText: /^\s*Save for all\s*$/ }).first();
  if (twice) await save.dblclick({ delay: 5 }); else await tap(c, save, "Save"); await c.page.waitForTimeout(900);
  c.say("Save for all asked: " + await every.isVisible()); if (await every.isVisible()) { if (twice) await every.dblclick({ delay: 5 }).catch((e: any) => c.say("second press: " + String(e).slice(0, 120))); else await tap(c, every, "Save for all"); }
  await c.page.waitForTimeout(100); await c.line("Save for all +100ms"); await c.page.waitForTimeout(3000);
}
async function cove(stage: Stage) {
  const id = await stage.section("Cove", [{ type: "QuestionHeadline", question_id: "heading", bind: "section_headline", props: { dyn: { highlight: { words: ["Hill"] } } } } as any, go_on("next")], { activity: "Sample", vertical: "Sample", headline_text: "Hill" });
  const made = await stage.send("POST", "/quotes", { quote_name: "Cove walk", funnel_name: "Cove walk", activity: "Sample", verticals: ["Sample"], status: "active" });
  const quote = String(made.public_id ?? made.quote.public_id), first = made.funnels[0];
  await stage.pages(first.variants[0].public_id, [id]); const move = "/dyn/looks-move/" + first.public_id, { token } = await stage.send("GET", move + "/compare"); await stage.send("POST", move, { token });
  return { id, quote };
}
async function saves(c: Ctx, one: string, two: string) {
  await all(c); await c.page.keyboard.type(one); await c.page.waitForTimeout(60); await c.line("typed +60ms"); c.writes.length = 0;
  await saveAll(c, false); await c.line("Save +3s"); await c.pic("saved"); c.say("writes of one Save: " + JSON.stringify(c.writes));
  const again = async (what: string) => { await c.page.reload(); await c.page.locator("[data-outline-current-section]").first().waitFor({ timeout: 10000 }); await c.page.waitForTimeout(3000); await c.page.evaluate(stable); await c.page.evaluate(`{ ${READ} window.t156.rest = ${JSON.stringify(c.rest)}; }`); await c.line(what); await c.pic(what); };
  await again("reloaded");
  if (!await c.page.locator(heading).isVisible()) await tap(c, c.page.locator("[data-outline-current-section]").first(), "section row");
  if (!await c.page.locator(heading).isVisible()) await tap(c, c.page.locator('[data-insp-tab-btn="Content"]:visible').first(), "Content tab");
  await all(c); await c.page.keyboard.type(two); c.writes.length = 0;
  await saveAll(c, true); await c.line("Save twice"); await c.pic("twice"); c.say("writes of Save pressed twice: " + JSON.stringify(c.writes));
  await again("reloaded after twice");
}
async function part(c: Ctx, what: string, go: () => Promise<void>) { try { await go(); } catch (e: any) { c.say(`BROKE at ${what}: ` + String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 260)); await c.pic("broke_" + what); } }
async function all(c: Ctx) { await c.page.locator(heading).click(); await c.page.keyboard.press("ControlOrMeta+A"); }
async function tap(c: Ctx, l: any, what: string) { try { await l.click({ timeout: 2500 }); } catch (e: any) { c.say(`${what}: a real press didn't reach it (${String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 330)}); pressed by script`); await l.evaluate((x: any) => x.click(), undefined, { timeout: 1500 }); } }
async function names(c: Ctx) { c.say("buttons: " + await c.page.evaluate(`JSON.stringify([...document.querySelectorAll('button,[role="tab"],summary,[role="switch"]')].filter(e => e.checkVisibility()).map(e => (e.innerText.trim() || "~" + (e.getAttribute("aria-label") ?? e.title ?? "")).replace(/\\s+/g, " ").slice(0, 26)))`)); }
async function other(c: Ctx) { return c.page.evaluate(`(() => { const t = [...document.querySelectorAll("textarea,input")].filter(e => e.checkVisibility()); const e = t.find(e => e.value === "Hill"); e?.setAttribute("data-press-box", ""); return (e?.outerHTML.slice(0, 200) ?? "none") + " of " + t.map(e => (e.id || e.name || e.type) + "=" + e.value.slice(0, 20)).join(", "); })()`); }
const TITLE_EL = `(() => { const t = window.t156, rest = [...t.rest]; const e = (t.drawn(true) ?? []).find(e => { const w = t.words(e.textContent), i = rest.indexOf(w); if (i < 0) return true; rest.splice(i, 1); return false; }); return e?.closest("h1,h2,h3,h4") ?? e; })()`;
const whole = (page: any) => page.evaluate(`(() => { ${READ} const e = ${TITLE_EL}; return e ? e.tagName + ": " + e.innerText.slice(0, 140) : null; })()`).catch((e: any) => "?" + String(e).slice(0, 60));
const FIELDS = `JSON.stringify([...document.querySelectorAll("input,textarea,select,[contenteditable=true]")].filter(e => e.checkVisibility()).map(e => (e.labels?.[0]?.innerText || e.getAttribute("aria-label") || e.id || e.name || e.type).replace(/\\s+/g, " ").slice(0, 30)))`;
const SHOW = `(() => { let b = document.querySelector("${heading}"); while (b && b !== document.body) { b = b.parentElement; const s = [...b.querySelectorAll('input[type="checkbox"],[role="switch"]')].filter(e => (e.closest("label") ?? e).checkVisibility()); if (s.length) { s[0].setAttribute("data-press-show", ""); return s.map(e => (e.closest("label")?.innerText || e.getAttribute("aria-label") || e.id) + "=" + (e.checked ?? e.getAttribute("aria-checked"))).join(" / "); } } return "none"; })()`;
const POINT = `(() => { ${READ} const f = document.querySelector("${frame}"), r = f.getBoundingClientRect(), s = r.width / f.contentWindow.innerWidth, t = ${TITLE_EL}.getBoundingClientRect(); return { x: r.x + (t.x + t.width / 2) * s, y: r.y + (t.y + t.height / 2) * s, scale: s }; })()`;
const FOCUS = `(() => { const d = document.activeElement, i = d?.contentDocument?.activeElement ?? null; return (d?.tagName + "#" + d?.id) + (i ? " > " + i.outerHTML.slice(0, 200) : ""); })()`;
const FOLDS = `(() => { document.querySelectorAll("[data-press-fold]").forEach(e => e.removeAttribute("data-press-fold")); const panel = document.querySelector("[data-insp-tab-btn]")?.closest("[data-insp-entry],aside") ?? document; return JSON.stringify([...panel.querySelectorAll('summary,[aria-expanded="false"],[aria-haspopup]')].filter(e => e.checkVisibility()).map((e, i) => { e.setAttribute("data-press-fold", i); return (e.innerText.trim() || e.getAttribute("aria-label") || "?").replace(/\\s+/g, " ").slice(0, 28); })); })()`;
async function geometry(c: Ctx, when: string) {
  c.say(`rectangles ${when}: ` + await c.page.evaluate(`(() => { ${READ}
    const f = document.querySelector("${frame}"), doc = f.contentDocument, o = f.getBoundingClientRect(), s = o.width / f.contentWindow.innerWidth, t = ${TITLE_EL};
    const box = (r, k = 1) => [r.x * k, r.y * k, r.width * k, r.height * k].map(Math.round).join(","), who = e => e.tagName.toLowerCase() + "." + String(e.className?.baseVal ?? e.className).slice(0, 40) + "[" + [...e.attributes].map(a => a.name).filter(a => a.startsWith("data-")).join(" ").slice(0, 60) + "]";
    if (!t) return "no title drawn";
    const out = ["title " + box(t.getBoundingClientRect())], g = doc.createRange(); g.selectNodeContents(t); out.push("its words " + box(g.getBoundingClientRect()));
    for (let e = t; e && e !== doc.body; e = e.parentElement) { const q = doc.defaultView.getComputedStyle(e); if (q.outlineStyle !== "none" && parseFloat(q.outlineWidth) > 0) out.push("outline on " + who(e) + " " + box(e.getBoundingClientRect())); }
    for (const e of [...doc.querySelectorAll("[data-lg-editor-only],${nameTags}")].filter(e => e.checkVisibility() && e.getBoundingClientRect().width).slice(0, 8)) out.push("in canvas " + who(e) + " '" + (e.innerText ?? "").slice(0, 16) + "' " + box(e.getBoundingClientRect()));
    const near = f.parentElement.parentElement; let n = 0;
    for (const e of near.querySelectorAll("*")) { if (e === f || n >= 10 || !e.checkVisibility()) continue; const p = getComputedStyle(e).position, r = e.getBoundingClientRect(); if ((p !== "absolute" && p !== "fixed" && !e.matches("${nameTags}")) || !r.width) continue; n++; out.push("over canvas " + who(e) + " '" + (e.innerText ?? "").slice(0, 16) + "' " + [(r.x - o.x) / s, (r.y - o.y) / s, r.width / s, r.height / s].map(Math.round).join(",")); }
    return out.join(" ; ") + " ; scale " + s.toFixed(2); })()`).catch((e: any) => "failed " + String(e).slice(0, 200)));
}
