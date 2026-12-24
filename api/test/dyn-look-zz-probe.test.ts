// Throwaway: prints boxes, claims nothing.
import { readFileSync } from "node:fs";
import type { Frame } from "playwright";
import { it } from "vitest";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { part, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { startEditor } from "./helpers/dyn-look-p05-editor";
import { next, startBoth, text } from "./helpers/dyn-look-editor-page";
type Obj = Record<string, any>;
const one = `const one = e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return [e.tagName, e.id && "#" + e.id, String(e.getAttribute("class") || "").slice(0, 90), "x" + Math.round(r.left) + " y" + Math.round(r.top) + " w" + Math.round(r.width) + " h" + Math.round(r.height), c.display, "minh " + c.minHeight, "maxw " + c.maxWidth, "m " + c.margin, "p " + c.padding, c.boxSizing].filter(Boolean).join(" | "); };`;
const up = (id: string) => new Function("return () => {" + one + `let e = [...document.querySelectorAll('[data-question-id="${id}"]')].find(x => x.getClientRects().length); if (!e) return null; const out = []; for (; e; e = e.parentElement) out.push(one(e)); return out; }`)();
const down = (depth: number) => new Function("return () => {" + one + `if (![...document.querySelectorAll("button")].some(x => x.getClientRects().length)) return null; const out = []; const walk = (e, d) => { if (!e.getClientRects().length || ["STYLE","SCRIPT"].includes(e.tagName)) return; out.push(" ".repeat(d) + one(e)); if (d < ${depth}) for (const c of e.children) walk(c, d + 1); }; walk(document.body, 0); return out; }`)();
const html = (id: string) => new Function(`return () => { const e = [...document.querySelectorAll('[data-question-id="${id}"],[data-lg-dyn-id="${id}"]')].find(x => x.getClientRects().length); return e ? [e.parentElement.outerHTML.slice(0, 1500), [...document.querySelectorAll("style")].map(s => (s.id || Object.keys(s.dataset).join()) + ":" + s.textContent.length + (s.textContent.includes("l1-phone-country") ? " PHONE" : "")).join(" ")] : null; }`)();
const say = (name: string, x: unknown) => console.log("PROBE " + name + "\n" + (Array.isArray(x) ? x.join("\n") : JSON.stringify(x)));

it("yes or no, footer, other screen", async () => {
  const both = await startBoth();
  try {
    const all = (JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")) as Obj).screens as Obj[];
    const { layout: _l, look: _k, ...yn } = structuredClone(all.find(s => s.entry === "part-yes-no")!.section.content_json.components[1]) as Obj;
    delete yn.props.dyn;
    const { layout: _m, look: _n, ...ph } = structuredClone(all.find(s => s.entry === "part-phone")!.section.content_json.components[1]) as Obj;
    await both.show([{ ...yn, question_id: "q_yn", internal_field: "f_yn", design_overrides: { size: { width: "l" } } }, next()]);
    for (const where of ["page", "canvas", "other screen"] as const) say("yes-no " + where, await both.measure(where, 390, up("q_yn"), undefined));
    say("yes-no rules on the page", await both.page.evaluate(() => [...(globalThis as any).document.styleSheets].flatMap((s: any) => [...s.cssRules]).map((r: any) => r.cssText).filter((t: string) => /q_yn/.test(t))));
    await both.show([{ ...ph, question_id: "q_ph", internal_field: "f_ph", props: { ...ph.props, dyn: { phone_country: { country: { picker: "flag_and_code", starts_in: "united_states", countries_offered: [{ iso: "IL", pattern: "il" }, { iso: "US", pattern: "nanp" }] } } } } }, next()]);
    for (const where of ["canvas", "other screen"] as const) say("phone " + where, await both.measure(where, 390, html("q_ph"), undefined));
    await both.show([text("q_words", "Some words"), next()]);
    both.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify({ progress: { style: "bar", position: "under_header" } }), FUNNEL);
    for (const where of ["page", "preview"] as const) say("footer " + where, await both.measure(where, 390, down(7), undefined));
    void SEC;
  } finally { await both.stop(); }
}, 300_000);

it("the bar", async () => {
  const editor = await startEditor();
  try {
    const id = editor.ids.sections["part-text"]!, words = (n: number, t: string) => { const x = part("part-text", n) as Obj; return { ...x, props: { ...x.props, text: t } }; };
    const group = part("part-group", 4) as Obj;
    for (const stick of [undefined, { to: "bottom" }]) for (const width of WIDTHS) {
      const stored = JSON.parse((editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id) as Obj).content_json);
      stored.components = [stored.components[0], { ...words(1, "First"), question_id: stored.components[1].question_id }, words(2, "Last"), { ...group, props: { ...group.props, dyn: { ...group.props?.dyn, stick } }, children: [words(5, "In the bar")] }];
      editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(stored), id);
      await editor.open("part-text", 1280);
      await editor.page.locator(`[data-canvas-viewport="${width === 390 ? "mobile" : "desktop"}"]`).first().evaluate((el: any) => el.click());
      const frame = await (await editor.page.waitForSelector("#lg-studio-canvas-frame")).contentFrame() as Frame;
      await editor.page.waitForTimeout(4000);
      say(`bar ${stick ? "stuck" : "not stuck"} ${width}`, await frame.evaluate(new Function("return () => {" + one + `const out = ["innerHeight " + innerHeight]; const walk = (e, d) => { if (!e.getClientRects().length || ["STYLE","SCRIPT"].includes(e.tagName)) return; out.push(" ".repeat(d) + one(e)); if (d < 6) for (const c of e.children) walk(c, d + 1); }; walk(document.documentElement, 0); return out; }`)()));
    }
  } finally { await editor.stop(); }
}, 400_000);
