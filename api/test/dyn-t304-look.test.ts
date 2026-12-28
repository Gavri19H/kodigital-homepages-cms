// @ts-nocheck
import { mkdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { startWorld, type World } from "./helpers/dyn-t232-page";
import { settle } from "./helpers/dyn-t232-pieces";
import { chooseRow, exact, panel, visible } from "./helpers/dyn-t232-readers";
import { editSection } from "./helpers/t39-stage";
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const say = (s: string) => process.stdout.write("T304 " + s + "\n");
let w: World | undefined;
afterEach(async () => { await w?.close(); w = undefined; });
const KEYS = ["text.size", "text.weight", "text.font", "text.line_height", "size.min_height", "size.max_width"];
const text = (id, role, extra = {}) => ({ type: "TextBlock", question_id: id, props: { role, text: "Words of " + id, ...(extra.props || {}) }, ...(extra.look ? { look: extra.look } : {}), ...(extra.design_overrides ? { design_overrides: extra.design_overrides } : {}) });
const PARTS = [
  text("t_plain", "heading"),
  text("t_both", "body", { props: { dyn: { text_look: { size: "large", weight: "bold" } } }, look: { body_text: { "text.size": 20, "text.weight": 300, "text.line_height": "1.8x" } }, design_overrides: { size: { width: "m" } } }),
  ...[["t_old", "helper"], ["t_oldh", "heading"], ["t_oldb", "body"], ["t_oldk", "category_label"]].map(([id, role]) => text(id, role, { props: { dyn: { text_look: { size_px: 22, weight: "semi_bold", font: "system_sans", line_height_pct: 150 } } }, design_overrides: { size: { width: { custom_px: 300 }, height: { custom_px: 92 } } } })),
  text("t_odd", "category_label", { look: { chip: { "text.font": "Playfair Display", "text.weight": 200, "size.min_height": 70, "size.max_width": "50%", "text.size@desktop": 30 } } }),
  { type: "ContinueButton", question_id: "p_go", props: { label: "Continue" } },
];
for (const width of [1280, 390]) describe("T304 look " + width, () => {
  it("pictures", { timeout: 540_000 }, async () => {
    w = await startWorld(width, { root: panel } as any);
    const db = w.kit.database, p = w.page;
    const put = () => db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: PARTS }), w.pieces);
    const saved = (id) => { const c = JSON.parse(db.prepare("SELECT content_json AS c FROM leadgen_sections WHERE public_id = ?").get(w.pieces).c); const n = c.components.find(x => x.question_id === id); return JSON.stringify({ dyn: n.props.dyn, look: n.look, over: n.design_overrides }); };
    const open = async (id) => {
      await p.goto(editSection(w.pieces, w.quote), { waitUntil: "domcontentloaded" });
      await visible(p, "[data-outline-current-section]").first().waitFor({ timeout: 15000 }); await settle(p); await p.waitForTimeout(600);
      await chooseRow(p, id, "part-text");
      await visible(p.locator(panel), "[data-insp-tab-btn]").filter({ hasText: exact("Style") }).first().click({ timeout: 5000 }); await p.waitForTimeout(500);
      await folds();
    };
    const folds = async () => { await p.evaluate(sel => { for (const d of document.querySelectorAll(sel + " details:not([open])")) if (d.querySelector("[data-one-control]")) d.open = true; }, panel); await p.waitForTimeout(200); };
    const read = async (what) => say(width + " " + what + "\n" + await p.evaluate(keys => keys.map(k => {
      const r = [...document.querySelectorAll('[data-look-key="' + k + '"][data-one-control]')].find(e => e.checkVisibility()) || document.querySelector('[data-look-key="' + k + '"]');
      if (!r) return k + " NO ROW";
      const s = r.querySelector("select[aria-label]"), shown = [...r.querySelectorAll("*")].filter(e => /^(SELECT|INPUT|BUTTON)$/.test(e.tagName) && e.checkVisibility({ checkVisibilityCSS: true })).map(e => e.tagName[0] + ":" + (e.tagName === "SELECT" ? e.selectedOptions[0]?.textContent : e.tagName === "INPUT" ? "[" + e.value + "]" : (e.getAttribute("aria-label") || e.textContent) + (e.getAttribute("aria-pressed") === "true" ? "*" : "")));
      return "  " + k + (r.checkVisibility() ? "" : " HIDDEN") + (r.dataset.oneControl === undefined ? " NOT ONE" : "") + " value=" + s?.value + " | " + shown.join(" , ") + " | reset " + !r.querySelector("[data-look-reset]")?.hidden + " dot " + !!r.querySelector("[data-here-dot]");
    }).join("\n"), KEYS) + "\n  unsaved: " + await p.evaluate(() => [...document.querySelectorAll(".studio-unsaved,.builder-unsaved")].filter(e => e.checkVisibility()).length) + " alerts: " + await p.evaluate(() => [...document.querySelectorAll("[role=alert]")].filter(e => e.checkVisibility()).map(e => e.innerText).join(" / ")));
    const photo = async (name) => { const dir = process.env.HAND_PICTURES; if (!dir) return; mkdirSync(dir, { recursive: true }); await p.mouse.move(2, 2);
      await p.evaluate(() => [...document.querySelectorAll("[data-one-control]")].find(e => e.checkVisibility())?.scrollIntoView({ block: "start" })); await p.waitForTimeout(250);
      const b = await visible(p, panel).first().boundingBox(), v = p.viewportSize(), y = Math.max(0, b.y);
      await p.screenshot({ path: `${dir}/${name}-${width}.png`, clip: { x: Math.max(0, b.x), y, width: Math.min(b.width, v.width - Math.max(0, b.x)), height: Math.max(50, Math.min(v.height, b.y + b.height) - y) } }); };
    /** As a person: the bar's button where the studio shows one, else the list. */
    const choose = async (k, word) => { const r = visible(p, `[data-look-key="${k}"]`).first(); const b = r.locator("button:not([data-look-desktop]):not([data-look-reset])").filter({ hasText: exact(word) });
      for (const x of await b.all()) if (await x.isVisible()) { await x.click({ timeout: 4000 }); await p.waitForTimeout(400); return; }
      await r.locator("select:visible").first().selectOption({ label: word }, { timeout: 4000 }); await p.waitForTimeout(400); };
    const type = async (k, v) => { const i = visible(p, `[data-look-key="${k}"]`).first().locator("input:visible").first(); await i.fill(v, { timeout: 4000 }); await i.press("Tab"); await p.waitForTimeout(500); };
    const undo = async () => { await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press("ControlOrMeta+z"); await p.waitForTimeout(600); await folds(); };
    const reset = async (k) => { await visible(p, `[data-look-key="${k}"]`).first().locator("[data-look-reset]").click({ timeout: 4000 }); await p.waitForTimeout(400); };
    const desktop = async (k) => { await visible(p, `[data-look-key="${k}"]`).first().locator("[data-look-desktop]").click({ timeout: 4000 }); await p.waitForTimeout(400); };
    const save = async () => { await visible(p, "button").filter({ hasText: /^\s*Save\s*$/ }).first().click({ timeout: 4000 }); await p.waitForTimeout(1200);
      const all = p.locator("button:visible").filter({ hasText: /^\s*Save for all\s*$/ }); if (await all.count()) await all.first().click(); await p.waitForTimeout(1500); };
    const step = async (what, go) => { try { await go(); } catch (e) { say(width + " FAILED " + what + ": " + String(e.message).slice(0, 500)); } };
    p.on("pageerror", e => say(width + " PAGEERROR " + e.message + " " + String(e.stack).slice(0, 400)));
    put();
    p.on("response", async r => { if (r.request().method() !== "GET" && r.url().includes("/sections/") && r.status() >= 400) say(width + " ANSWER " + r.status() + " " + new URL(r.url()).pathname.slice(-30) + " " + (await r.text().catch(() => "")).slice(0, 400)); });
    await step("plain", async () => { await open("t_plain"); await read("t_plain at rest"); await photo("rest"); });
    for (const id of ["t_old", "t_oldh", "t_oldb", "t_oldk"]) await step(id, async () => { await open(id); await read(id + ": 22, semi-bold, system, 1.5, 300, 90"); await photo(id); });
    await step("old word, undo, save", async () => { await open("t_oldb"); await choose("text.size", "Medium"); await choose("size.max_width", "Small"); await read("old: Medium, Small"); await undo(); await undo(); await read("two undos"); await choose("size.min_height", "Large"); await read("Large height alone");
      say("HEIGHT " + await p.evaluate(() => [...document.querySelectorAll('[data-insp-control="part-text/style/more-placement/height"] [data-insp-option]')].map(b => b.dataset.inspOption + "=" + b.getAttribute("aria-pressed")).join(" "))); await reset("text.line_height"); await read("Large height, line height reset"); await save(); say("stored " + saved("t_oldb")); await open("t_oldb"); await read("old after reload"); });
    await step("px left empty", async () => { await open("t_plain"); await choose("text.size", "px"); await choose("text.line_height", "×"); await choose("size.max_width", "px"); await choose("size.min_height", "px"); await read("units with no number"); await photo("empty");
      say("GAP " + await p.evaluate(() => { let e = document.querySelector('[data-one-control][data-look-key="text.line_height"] [data-look-input] input'); const out = []; for (; e && !e.dataset.lookKey; e = e.parentElement) { const c = getComputedStyle(e); out.push(e.tagName + "." + e.className + JSON.stringify(e.dataset) + " m" + c.marginTop + " p" + c.paddingTop + " " + c.display + " h" + e.offsetHeight + " gap" + c.rowGap); } return out.join(" < "); })); await choose("text.size", "Small"); await choose("text.line_height", "Not set"); await choose("size.max_width", "Full"); await choose("size.min_height", "Auto"); await read("words after the empty boxes"); await photo("words"); });
    await step("computer and back", async () => { await open("t_both"); await desktop("text.size"); await read("size on the computer"); await desktop("text.size"); await read("back on the phone"); });
    await step("odd", async () => { await open("t_odd"); await read("t_odd: Playfair, 200, 70, 50 %"); await photo("odd"); await desktop("text.size"); await read("t_odd size on the computer (30)"); await photo("computer"); });
    await step("both", async () => { await open("t_both"); await read("t_both: 20, light, 1.8, medium"); await photo("both"); });
    await step("small and undo", async () => { await choose("text.size", "Small"); await read("Small picked"); await undo(); await read("Undo once"); });
    await step("refusal", async () => { await open("t_both"); await choose("text.size", "Large"); await choose("text.size", "px"); await read("Large, then px"); await photo("px"); await type("text.size", "5"); await read("5 typed"); await save(); await read("Save pressed"); await photo("refused"); say("stored " + saved("t_both"));
      await choose("text.size", "Large"); await read("Large after the refusal"); await save(); say("stored " + saved("t_both")); });
    await step("set all", async () => { await open("t_both"); await choose("text.weight", "Bold"); await choose("text.font", "System sans"); await choose("text.font", "Inter"); await choose("text.line_height", "×"); await type("text.line_height", "1.5"); await choose("size.min_height", "Medium"); await choose("size.min_height", "px"); await type("size.min_height", "70"); await choose("size.max_width", "Small"); await choose("size.max_width", "px"); await type("size.max_width", "200"); await read("all set"); await save(); say("stored " + saved("t_both")); await open("t_both"); await read("after reload"); });
    await step("computer", async () => { await desktop("text.weight"); await choose("text.weight", "Black"); await desktop("text.font"); await choose("text.font", "Roboto"); await read("computer Black, Roboto"); await save(); say("stored " + saved("t_both")); });
    await step("tab", async () => { await open("t_both"); const r = visible(p, `[data-look-key="size.min_height"]`).first(); await r.locator("input:visible").first().focus(); await p.keyboard.press("Shift+Tab"); await photo("tab"); });
    await step("reset", async () => { for (const k of KEYS) await reset(k).catch(e => say("no reset " + k)); await read("all reset"); await save(); say("stored " + saved("t_both")); });
    if (width === 1280) {
      const W = "size.max_width", H = "size.min_height";
      const canvas = async (id) => say("CANVAS " + await p.evaluate(q => { const out = []; const look = (d) => { for (const e of d.querySelectorAll('[data-question-id="' + q + '"],[data-qid="' + q + '"]')) { const c = (e.ownerDocument.defaultView || window).getComputedStyle(e); out.push(e.tagName + " " + Math.round(e.getBoundingClientRect().width) + "x" + Math.round(e.getBoundingClientRect().height) + " max " + c.maxWidth + " min-h " + c.minHeight); } for (const f of d.querySelectorAll("iframe")) if (f.contentDocument) look(f.contentDocument); }; look(document); return out.slice(0, 4).join(" ; "); }, id));
      const keep = async (what) => { await canvas("t_plain"); await p.waitForTimeout(4000); say("4 s later"); await canvas("t_plain"); await save(); say("STORED " + what + ": " + saved("t_plain")); await open("t_plain"); await read("REOPENED " + what); say("CANVAS reopened"); await canvas("t_plain"); };
      await step("R fresh", async () => { put(); await open("t_plain"); });
      await step("R1 width", async () => { await choose(W, "Small"); await keep("1a width Small"); await choose(W, "px"); await type(W, "200"); await read("200 typed"); await keep("1b then px 200"); });
      await step("R1 percent", async () => { await choose(W, "Small"); await keep("1c Small again"); await choose(W, "%"); await type(W, "50"); await keep("1d then % 50"); });
      await step("R1 content", async () => { await choose(W, "Small"); await keep("1e Small again"); await choose(W, "Content"); await keep("1f then Content"); });
      await step("R2 height", async () => { await choose(H, "Large"); await keep("2 height Large"); await desktop(H); await read("height on the computer"); await desktop(H); });
      await step("R3 height", async () => { await choose(H, "Small"); await read("Small picked after Large"); await keep("3 height Small"); });
      await step("R4 width", async () => { await choose(W, "Large"); await keep("4a width Large"); await choose(W, "Small"); await keep("4b width Small"); });
      await step("R5 reset", async () => { await reset(H); await reset(W); await read("both reset"); await keep("5 Reset"); });
      await step("R7 numbers only", async () => { await choose(W, "px"); await type(W, "210"); await keep("7a px 210"); await type(W, "250"); await keep("7b px 250 over 210, no older word"); await reset(W); await keep("7c reset"); });
      await step("R8 computer words", async () => { const seed = JSON.parse(JSON.stringify(PARTS)); seed[0].look = { headline: { [H + "@desktop"]: "large", [W + "@desktop"]: "s" } };
        db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: seed }), w.pieces); await open("t_plain"); await desktop(H); await read("computer height large"); await desktop(H); await desktop(W); await read("computer width small"); await reset(W); await read("computer width reset"); await desktop(W); await keep("8 computer width reset, height kept"); put(); await open("t_plain"); });
      await step("R6 Full", async () => { await choose(W, "Medium"); await keep("6a width Medium"); await choose(W, "Full"); await keep("6b width Full"); });
    }
    expect(1).toBe(1);
  });
});
