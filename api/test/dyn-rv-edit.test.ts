// An editor nobody touches rests. A part with rules reports a change of its own when the open section is read (INT-M19,
// ui-section-studio.ts), so a reader that answers every change by reading again never ends. In the real editor, an unsaved
// rule on the open part: after it settled, 3 seconds without a hand bring no change and no new drawing.
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { fixture, startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

const EDIT = "https://studio.test/admin/leadgen/sections";
const part = "q_ruled";
type Kind = "without an input" | "with an input";
let editor: Editor;
const sections = {} as Record<Kind, string>;
beforeAll(async () => {
  editor = await startEditor();
  const { activity, verticals } = fixture().quote as { activity: string; verticals: string[] };
  for (const kind of ["without an input", "with an input"] as const) {
    const made = await editor.call("POST", "/sections", { activity, vertical: verticals[0], section_name: kind, headline_text: "A headline", content_json: { components: [
      kind === "with an input" ? { type: "EmailInputQuestion", question_id: "q_email", internal_field: "quiet_email", answer_type: "string" } : { type: "TextBlock", question_id: "q_first", props: { text: "First" } },
      { type: "TextBlock", question_id: part, props: { text: "Shown by a rule" } }, { type: "TextBlock", question_id: "q_other", props: { text: "Beside it" } }] } });
    expect(made.status, made.text).toBeLessThan(300);
    sections[kind] = JSON.parse(made.text).public_id;
  }
}, 200_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

// A page that never comes to rest gives no answer at all: that is said, and not waited for until the time limit.
const answer = <T>(asked: Promise<T>, what: string) => Promise.race([asked, new Promise<never>((_, no) => setTimeout(no, 10_000, new Error(`the page gives no answer: ${what}`)))]);
const ask = <T>(what: string, read: () => T) => answer(editor.page.evaluate(read), what) as Promise<T>;
const NOTE = "A note that has to stay.";

/** The section with its second part open; counts what the Studio reports and what it draws from then on. */
async function open(kind: Kind, developer = false) {
  const { page } = editor, seen = { drawn: 0, complaints: [] as string[] };
  const count = (r: { url(): string }) => { if (new URL(r.url()).pathname.endsWith("/sections/preview")) seen.drawn++; };
  const complain = (m: { type(): string; text(): string }) => { if (m.type() === "error" && m.text().includes("Studio event")) seen.complaints.push(m.text().slice(0, 200)); };
  page.on("request", count);
  page.on("console", complain);
  onTestFinished(() => { page.off("request", count); page.off("console", complain); });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(developer ? `https://studio.test/admin/leadgen/developer?section=${sections[kind]}&quote_id=${editor.ids.quote}` : `${EDIT}/${sections[kind]}/edit?q=${part}&quote_id=${editor.ids.quote}`);
  await page.waitForFunction(() => !!(globalThis as any).__LG_INSPECTOR__?.studio);
  if (developer) await answer(page.evaluate(id => (globalThis as any).__LG_INSPECTOR__.studio.select(id), part), "picking the part");
  await expect.poll(() => page.locator('[data-inspector-cond="when"] optgroup option').count()).toBeGreaterThan(0);
  await ask("opening", () => { const win = globalThis as any; win.changes = 0; win.__LG_INSPECTOR__.studio.on("change", () => { win.changes++; }); });
  return seen;
}
/** One setting of the rule, as a person sets it. */
const set = (key: string, value: string | null) => answer(editor.page.evaluate(([name, wanted]) => {
  const win = globalThis as any, el = win.document.querySelector(`[data-inspector-cond="${name}"]`);
  el.value = wanted ?? el.querySelector("optgroup option").value;
  el.dispatchEvent(new win.Event("input", { bubbles: true }));
  el.dispatchEvent(new win.Event("change", { bubbles: true }));
}, [key, value] as const), "setting " + key);
async function rule() { await set("when", null); await set("op", "gt"); await set("value", "3"); }
const changes = () => ask("counting", () => (globalThis as any).changes as number);
const stands = () => ask("reading the part", () => (globalThis as any).__LG_INSPECTOR__.studio.draftSection().content.components[1].conditional);


const say = (k: string, ...v: unknown[]) => console.log("RVE", k, v.map(x => JSON.stringify(x)).join(" | "));
const asks = () => ask("leaving", () => { const win = globalThis as any, e = new win.Event("beforeunload", { cancelable: true }); win.dispatchEvent(e); return e.defaultPrevented as boolean; });
const saveOff = () => editor.page.locator("#lg-section-save").evaluate((el: any) => el.disabled || el.getAttribute("aria-disabled") === "true");
it("leaving", async () => {
  await open("without an input"); await editor.page.waitForTimeout(1500); say("untouched: asks, save off", await asks(), await saveOff());
  await rule(); say("rule just made", await asks(), await saveOff()); await editor.page.waitForTimeout(3000); say("rule, after 3 s", await asks(), await saveOff());
  await editor.save(); await open("without an input"); await editor.page.waitForTimeout(1500); say("saved, opened again", await asks(), await saveOff());
  await set("value", "4"); await editor.page.waitForTimeout(2000); say("3 to 4", await asks(), await saveOff());
  await set("value", "3"); await editor.page.waitForTimeout(2000); say("back to 3", await asks(), await saveOff());
  await set("value", "5"); await editor.page.waitForTimeout(2000); say("to 5", await asks(), await saveOff(), await stands());
}, 90_000);
it("every older editor", async () => {
  const { page } = editor, out: string[] = []; let tried = 0, silent = 0; const end = Date.now() + 330_000;
  for (const entry of Object.keys(editor.ids.sections)) { if (Date.now() > end) { say("stopped before", entry); break; }
    try { await editor.open(entry as any, 1280); } catch (e) { out.push(entry + " not opened"); continue; }
    const n = await page.evaluate(() => { const win = globalThis as any; win.changes = 0; win.__LG_INSPECTOR__.studio.on("change", () => { win.changes++; }); return win.document.querySelectorAll("[data-insp-widget-slot] :is(select,input:not([type=file]):not([type=hidden]),textarea)").length; });
    for (let k = 0; k < Math.min(n, 14); k++) {
      const r = await answer(page.evaluate(async i => { const win = globalThis as any, el = [...win.document.querySelectorAll("[data-insp-widget-slot] :is(select,input:not([type=file]):not([type=hidden]),textarea)")][i] as any;
        if (!el || el.disabled || el.closest("[hidden]")) return null; const st = win.__LG_INSPECTOR__.studio, was = JSON.stringify(st.draftSection()), c0 = win.changes, id = el.closest("[data-insp-control]")?.getAttribute("data-insp-control");
        if (el.type === "checkbox" || el.type === "radio") el.click(); else { if (el.tagName === "SELECT") { const o = [...el.options].find((x: any) => !x.disabled && x.value !== el.value); if (!o) return null; el.value = o.value; } else el.value = el.type === "number" || el.type === "range" ? String(Number(el.value || 1) + 1) : el.type === "color" ? "#12ab34" : (el.value || "") + "7";
          el.dispatchEvent(new win.Event("input", { bubbles: true })); el.dispatchEvent(new win.Event("change", { bubbles: true })); }
        const c1 = win.changes; await new Promise(z => win.setTimeout(z, 250)); const e = new win.Event("beforeunload", { cancelable: true }); win.dispatchEvent(e);
        return { id, moved: JSON.stringify(st.draftSection()) !== was, told: c1 - c0, later: win.changes - c1, asks: e.defaultPrevented }; }, k), entry + " " + k).catch(e => ({ id: String(e).slice(0, 80), moved: false, told: 0, later: 0, asks: true }));
      if (!r) continue; tried++; if (r.moved && (!r.told && !r.later || !r.asks)) { silent++; out.push(`${entry} ${r.id} told ${r.told}+${r.later} asks ${r.asks}`); }
    } }
  say("older editors: controls tried, changed the section without a word", tried, silent, out.slice(0, 25));
}, 400_000);
