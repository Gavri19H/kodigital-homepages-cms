// Throwaway: a review of T156 by hand. It never asserts, it prints lines with the prefix PRESS and takes pictures.
import { afterAll, beforeAll, describe, it } from "vitest";
import { mkdirSync } from "node:fs";
import type { Stage } from "./helpers/t39-stage";
import { READ, frame, heading, inlet, nameTags, newStage, now, openSection, stable, type Kind, type Width } from "./helpers/dyn-t156-title";

const dir = process.env.HAND_PICTURES || "/tmp/hand";
const LONG = "A very long title about the quiet water, the small boats and the people who walk along the lake every single evening";
type Ctx = { page: any; w: Width; k: string; n: number; say: (s: string) => void; line: (s: string) => Promise<void>; pic: (s: string) => Promise<void>; writes: string[]; draws: string[]; rest: unknown };

for (const width of [390, 1280] as const) describe(width + "px", () => {
  let stage: Stage, stored: { id: string; quote: string };
  beforeAll(async () => { mkdirSync(dir, { recursive: true }); stage = await newStage(); stored = await inlet(stage); }, 60_000);
  afterAll(async () => { await stage?.close(); }, 30_000);
  const walk = (k: string, kind: Kind, what: (c: Ctx) => Promise<void>) => it(k, async () => {
    const say = (s: string) => console.log(`PRESS ${width} ${k} | ${s}`);
    let page: any;
    try {
      const o = await openSection(stage, width, kind, stored); page = o.page;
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
  }, 85_000);

  walk("a", "stored", async c => {
    await names(c); await c.pic("start");
    const type = async (words: string, what: string) => {
      await all(c); await c.page.keyboard.type(words, { delay: 8 });
      await c.page.waitForTimeout(40); await c.line(what + " +40ms"); await c.page.waitForTimeout(2000); await c.line(what + " +2s"); await c.pic(what);
    };
    await type("Quick brown fox by the lake", "fast");
    await all(c); await c.page.keyboard.press("Backspace"); await c.page.waitForTimeout(40); await c.line("empty +40ms"); await c.pic("empty0");
    await c.page.waitForTimeout(2000); await c.line("empty +2s"); await c.pic("empty");
    await c.page.keyboard.type("Pasted words here"); await c.page.keyboard.press("ControlOrMeta+A"); await c.page.keyboard.press("ControlOrMeta+X");
    await c.page.waitForTimeout(100); await c.line("cut"); await c.page.keyboard.press("ControlOrMeta+V");
    await c.page.waitForTimeout(40); await c.line("paste +40ms"); await c.page.waitForTimeout(2000); await c.line("paste +2s");
    await all(c); await c.page.keyboard.type("First line"); await c.page.keyboard.press("Enter"); await c.page.keyboard.type("Second line");
    await c.page.waitForTimeout(40); await c.line("two lines +40ms"); await c.pic("two0"); await c.page.waitForTimeout(2000); await c.line("two lines +2s"); await c.pic("two");
    await all(c); await c.page.keyboard.type("a < b & c "); await c.page.keyboard.insertText("🎉");
    await c.page.waitForTimeout(40); await c.line("signs +40ms"); await c.pic("signs0"); await c.page.waitForTimeout(2000); await c.line("signs +2s"); await c.pic("signs");
  });

  walk("b", "stored", async c => {
    const row = c.page.locator("[data-outline-row]").filter({ hasText: "Title" }).first();
    await tap(c, row, "Title row"); await c.page.waitForTimeout(900); await c.pic("selected"); await c.line("selected"); await geometry(c, "selected");
    if (!await c.page.locator(heading).isVisible()) { await names(c); c.say("the Title box is not on the panel with the part selected; box used: " + await other(c)); }
    const box = c.page.locator(await c.page.locator(heading).isVisible() ? heading : "[data-press-box]");
    for (const [what, words] of [["long", LONG], ["short again", "Pond"]]) {
      await box.click(); await c.page.keyboard.press("ControlOrMeta+A"); await c.page.keyboard.insertText(words.slice(0, -1)); await c.page.keyboard.type(words.slice(-1));
      const from = Date.now();
      for (const ms of [100, 400, 2000]) { await c.page.waitForTimeout(Math.max(0, ms - (Date.now() - from))); await geometry(c, `${what} +${Date.now() - from}ms`); await c.pic(`${what}_${ms}`); }
      await c.line(what);
    }
  });

  walk("c", "stored", async c => {
    c.say("fields of the panel: " + await c.page.evaluate(FIELDS));
    for (const token of ["Hello {{state}} friend", "Hello {state} friend"]) {
      await all(c); await c.page.keyboard.type(token); await c.page.waitForTimeout(60); await c.line("token +60ms"); await c.page.waitForTimeout(1800); await c.line("token +2s"); await c.pic("token");
    }
    const insert = c.page.locator("button:visible").filter({ hasText: /token|insert|value|personal|\{/i });
    for (let i = 0; i < Math.min(2, await insert.count()); i++) {
      const name = await insert.nth(i).innerText().catch(() => "?"); await tap(c, insert.nth(i), "insert button " + name); await c.page.waitForTimeout(400); await c.pic("insert"); await c.line("after button " + name); await c.page.keyboard.press("Escape");
    }
    const high = c.page.getByLabel(/highlight/i).first();
    if (await high.isVisible().catch(() => false)) {
      await all(c); await c.page.keyboard.type("Walk along the lake"); await c.page.waitForTimeout(500);
      await high.click(); await high.fill("along").catch(e => c.say("highlight field takes no words: " + String(e).slice(0, 80))); await c.page.waitForTimeout(1800); await c.line("highlight 'along'"); await c.pic("highlight");
      await c.page.locator(heading).click(); await c.page.keyboard.press("End"); await c.page.keyboard.type(" now"); await c.page.waitForTimeout(60); await c.line("highlight, typed on +60ms"); await c.pic("highlight0"); await c.page.waitForTimeout(1800); await c.line("highlight, typed on +2s"); await c.pic("highlight");
    } else c.say("no highlight field seen");
    await part(c, "show", async () => {
      c.say("switch nearest to the Title box: " + await c.page.evaluate(SHOW));
      const sw = c.page.locator("[data-press-show]");
      await tap(c, sw, "Show off"); await c.page.waitForTimeout(1500); await c.line("Show off"); await c.pic("showoff");
      if (await c.page.locator(heading).isVisible()) { await all(c); await c.page.keyboard.type("While hidden"); await c.page.waitForTimeout(60); await c.line("typed while off +60ms"); await c.page.waitForTimeout(1500); await c.line("typed while off +1.5s"); }
      else c.say("the box is gone while Show is off");
      await tap(c, sw, "Show on"); await c.page.waitForTimeout(60); await c.line("Show on +60ms"); await c.page.waitForTimeout(1500); await c.line("Show on +1.5s"); await c.pic("showon");
    });
    await part(c, "undo", async () => {
      await all(c); await c.page.keyboard.type("One"); await c.page.waitForTimeout(1500); await c.page.keyboard.type(" two"); await c.page.waitForTimeout(1500); await c.line("before undo");
      for (const key of ["Meta+z", "Meta+Shift+z", "Control+z", "Control+Shift+z"]) { await c.page.keyboard.press(key); await c.page.waitForTimeout(60); await c.line(key + " in the box +60ms"); await c.page.waitForTimeout(1200); await c.line(key + " in the box +1.2s"); }
      await c.page.evaluate("document.activeElement?.blur()");
      for (const key of ["Meta+z", "Meta+Shift+z"]) { await c.page.keyboard.press(key); await c.page.waitForTimeout(1200); await c.line(key + " outside the box +1.2s"); }
      await c.pic("undo");
    });
    await part(c, "canvas", async () => {
      await all(c); await c.page.keyboard.type("Before press"); await c.page.waitForTimeout(1500);
      const p = await c.page.evaluate(POINT) as any; c.say("title point on the page " + JSON.stringify(p));
      await c.page.mouse.dblclick(p.x, p.y); await c.page.waitForTimeout(700); await c.pic("dblpress");
      c.say("focus after the double press: " + await c.page.evaluate(FOCUS));
      await c.page.keyboard.press("ControlOrMeta+A"); await c.page.keyboard.type("Made on canvas"); await c.page.waitForTimeout(60); await c.line("typed on the canvas +60ms"); await c.page.waitForTimeout(1200); await c.line("typed on the canvas +1.2s"); await c.pic("oncanvas");
      await c.page.keyboard.press("Enter"); await c.page.waitForTimeout(1200); await c.line("Enter on the canvas"); await c.pic("entered");
      if (!await c.page.locator(heading).isVisible()) { const s = c.page.locator("[data-outline-current-section]").first(); await tap(c, s, "section row"); await c.page.waitForTimeout(400); if (!await c.page.locator(heading).isVisible()) await tap(c, c.page.locator('[data-insp-tab-btn="Content"]:visible').first(), "Content tab"); }
      await all(c); await c.page.keyboard.type("Box again"); await c.page.waitForTimeout(60); await c.line("box again +60ms"); await c.page.waitForTimeout(1500); await c.line("box again +1.5s"); await c.pic("boxagain");
    });
  });

  walk("e", "stored", async c => {
    const text = `[document.body.innerText, document.querySelector("${frame}")?.contentDocument?.body?.innerText ?? ""].join("\\n").split("\\n").map(s => s.trim()).filter(Boolean)`;
    const before = new Set(await c.page.evaluate(text) as string[]);
    let bad = 0; const stop = (u: URL) => u.pathname.endsWith("/sections/preview");
    await c.page.route(stop, (r: any) => { bad++; return r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"internal"}' }); });
    await all(c); await c.page.keyboard.type("Typed without a server", { delay: 30 }); await c.page.waitForTimeout(60); await c.line("500 +60ms");
    for (const ms of [1000, 3000]) { await c.page.waitForTimeout(ms); await c.line(`500 +${ms}ms more`); await c.pic("err" + ms); c.say(`${bad} drawings refused; new on the page: ` + JSON.stringify((await c.page.evaluate(text) as string[]).filter(t => !before.has(t))).slice(0, 500)); }
    await c.page.unroute(stop); await c.page.keyboard.type("!"); await c.page.waitForTimeout(2500); await c.line("server back"); await c.pic("back");
    c.say("new on the page: " + JSON.stringify((await c.page.evaluate(text) as string[]).filter(t => !before.has(t))).slice(0, 400));
  });

  walk("f", "stored", async c => {
    const shut = async () => { await c.page.keyboard.press("Escape"); await c.page.waitForTimeout(250); };
    await c.pic("start");
    for (const name of ["Add", "Layers"]) await part(c, name, async () => {
      const b = c.page.locator('button:visible,[role="tab"]:visible').filter({ hasText: new RegExp("^\\s*" + name + "\\s*$") }).first();
      await tap(c, b, name); await c.page.waitForTimeout(500); await c.pic(name); });
    if (!await c.page.locator(heading).isVisible()) await tap(c, c.page.locator("[data-outline-current-section]").first(), "section row").catch(() => {});
    const tabs = await c.page.locator("[data-insp-tab-btn]:visible").evaluateAll((l: any[]) => l.map(e => e.getAttribute("data-insp-tab-btn"))); c.say("tabs of the panel: " + JSON.stringify(tabs));
    for (const t of tabs) await part(c, "tab " + t, async () => {
      await tap(c, c.page.locator(`[data-insp-tab-btn="${t}"]:visible`).first(), "tab " + t); await c.page.waitForTimeout(400); await c.pic("tab_" + t);
      const folds = JSON.parse(await c.page.evaluate(FOLDS) as string) as string[]; c.say(`folds and menus on ${t}: ` + JSON.stringify(folds));
      for (let i = 0; i < Math.min(folds.length, 7); i++) await part(c, "fold " + folds[i], async () => {
        const f = c.page.locator(`[data-press-fold="${i}"]`); if (!await f.isVisible()) { c.say("not visible any more: " + folds[i]); return; }
        await tap(c, f, "fold " + folds[i]); await c.page.waitForTimeout(350); await c.pic(`${t}_${folds[i]}`); await shut(); });
    });
    await part(c, "more", async () => { const m = c.page.locator("button:visible,summary:visible").filter({ hasText: /^\s*(⋯|…|•••|⋮)\s*$/ }); c.say("⋯ buttons: " + await m.count());
      for (let i = 0; i < Math.min(3, await m.count()); i++) { await tap(c, m.nth(i), "⋯ " + i); await c.page.waitForTimeout(350); await c.pic("more" + i); await shut(); } });
    await part(c, "checks", async () => { const b = c.page.locator('button:visible,[role="tab"]:visible,summary:visible').filter({ hasText: /check|problem|issue/i }).first(); c.say("checks button: " + await b.innerText()); await tap(c, b, "Checks"); await c.page.waitForTimeout(500); await c.pic("checks"); await shut(); });
    for (const id of ["activity", "vertical"]) await part(c, id, async () => {
      if (!await c.page.locator("#lg-section-" + id).isVisible() && !await c.page.locator(`#lg-section-${id} + *`).isVisible()) await tap(c, c.page.locator('[data-insp-tab-btn="Content"]:visible').first(), "Content tab");
      c.say(id + ": " + await c.page.evaluate(`(() => { const s = document.querySelector("#lg-section-${id}"), n = s?.nextElementSibling; return s ? s.outerHTML.slice(0, 160) + " || " + (n?.outerHTML ?? "").slice(0, 220) : "none"; })()`));
      const l = c.page.locator("#lg-section-" + id), near = c.page.locator(`#lg-section-${id} + *`);
      await tap(c, await l.isVisible() ? l : near, id + " list"); await c.page.waitForTimeout(400); await c.pic(id); await shut(); });
  });

  walk("d", "stored", async c => {
    await saves(c, "Saved title", "Pressed twice");
    c.say("stored rows: " + JSON.stringify(stage.db.prepare("SELECT * FROM leadgen_sections").all().map((r: any) => [r.section_name ?? r.name, r.headline_text ?? r.headline])));
  });
  walk("d-new", "new", async c => {
    await all(c); await c.page.keyboard.type("Fresh shore"); await c.page.waitForTimeout(60); await c.line("new typed +60ms");
    const save = c.page.locator("button:visible").filter({ hasText: /^\s*(Save|Create)/ }).first(); c.say("button: " + await save.innerText()); c.writes.length = 0;
    await save.dblclick({ delay: 5 }); await c.page.waitForTimeout(3500); await c.line("new, Save twice"); await c.pic("newtwice"); c.say("writes: " + JSON.stringify(c.writes) + " address " + new URL(c.page.url()).pathname);
    c.say("stored rows: " + JSON.stringify(stage.db.prepare("SELECT * FROM leadgen_sections").all().map((r: any) => [r.section_name ?? r.name, r.headline_text ?? r.headline])));
  });
});

async function saves(c: Ctx, one: string, two: string) {
  const save = c.page.locator("button:visible").filter({ hasText: /^\s*Save/ }).first(); c.say("save button: " + await save.innerText());
  await all(c); await c.page.keyboard.type(one); await c.page.waitForTimeout(60); await c.line("typed +60ms"); c.writes.length = 0;
  await tap(c, save, "Save"); await c.page.waitForTimeout(100); await c.line("Save +100ms"); await c.page.waitForTimeout(2500); await c.line("Save +2.5s"); await c.pic("saved"); c.say("writes of one Save: " + JSON.stringify(c.writes));
  const again = async (what: string) => { await c.page.reload(); await c.page.locator("[data-outline-current-section]").first().waitFor({ timeout: 10000 }); await c.page.waitForTimeout(3000); await c.page.evaluate(stable); await c.page.evaluate(`{ ${READ} window.t156.rest = ${JSON.stringify(c.rest)}; }`); await c.line(what); await c.pic(what); };
  await again("reloaded");
  if (!await c.page.locator(heading).isVisible()) await tap(c, c.page.locator("[data-outline-current-section]").first(), "section row");
  if (!await c.page.locator(heading).isVisible()) await tap(c, c.page.locator('[data-insp-tab-btn="Content"]:visible').first(), "Content tab");
  await all(c); await c.page.keyboard.type(two); c.writes.length = 0;
  await c.page.locator("button:visible").filter({ hasText: /^\s*Save/ }).first().dblclick({ delay: 5 }); await c.page.waitForTimeout(3000); await c.line("Save twice"); await c.pic("twice"); c.say("writes of Save pressed twice: " + JSON.stringify(c.writes));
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
