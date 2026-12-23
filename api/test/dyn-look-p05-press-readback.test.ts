// P05 (TA2) · W20, "Use for whole funnel" pressed in the real editor, and what a person finds afterwards.
// 1. The answer toast of a funnel on a saved theme: the question's own rows "Message look", "Corners" and "Where it shows"
//    speak of what this funnel draws, at once and after a reload, and a change there stays with this funnel. "Stays for"
//    beside them belongs to the saved theme, also when both are saved together.
// 2. Exit offers: a press copies the settings this offer has, and only those, into every exit offer of the funnel. It asks
//    before it replaces a look, "no" changes nothing, and an offer without a look has nothing to give.
// EXPECTED is P05's proposal of 23 December (the exit offer in its second version); S0 has not ruled yet. Each case first
// shows that its setup is there.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { todayRenderer } from "./helpers/dyn-look-base";
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { env, hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 300_000, TOAST = "part-answer-toast", EXIT = "part-exit-offer", WHOLE = "/style/look-for-the-whole-funnel";
let editor: Editor, second: string, answer = true;
const asked: string[] = [];
const sql = (text: string, ...args: (string | number)[]) => editor.db.prepare(text).all(...args) as Obj[];
const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
  const res = await editor.call(method, path, body);
  if (res.status > 299) throw new Error(`SETUP (not a red): ${method} ${path} ${res.status} ${res.text.slice(0, 400)}`);
  return JSON.parse(res.text) as Obj;
};
const own = (funnel: string): Obj => JSON.parse(sql("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?", funnel)[0]!.theme_json ?? "{}");
const theme = async (): Promise<Obj> => (await send("GET", `/themes/${editor.ids.theme}`)).item;

/** The answer toast as the funnel's visitor page sets it, read from the page in the browser. */
async function toastOf(funnel: string): Promise<Obj> {
  const today = await todayRenderer(), one = sql("SELECT * FROM leadgen_funnels WHERE public_id = ?", funnel)[0]!;
  const input = await today.resolve(env(editor.db).DB, { site_id: "p05", quote_id: one.quote_id, enabled: 1, settings_overrides_json: null }, one,
    sql("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? ORDER BY id", one.id)[0]!);
  const page = await editor.page.context().browser()!.newPage();
  try {
    await page.route("**/*", r => r.abort());
    await page.setContent(today.page(input as never, await theme()), { waitUntil: "domcontentloaded" });
    return await page.evaluate(`(() => { const css = getComputedStyle(document.querySelector("#lg-funnel-root"));
      return Object.fromEntries(["bg", "border", "radius", "place"].map(k => [k, css.getPropertyValue("--lg-dyn-toast-" + k).trim()])); })()`) as Obj;
  } finally { await page.close(); }
}
/** A row with every fold around it opened. */
async function show(control: string) {
  const row = editor.page.locator(`[data-insp-control="${control}"]`).first();
  await row.evaluate(el => { for (let up: any = el; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true; });
  return row;
}
const values = (row: string) => editor.page.locator(row).first().evaluate(el => {
  const e = el as any, on = [...e.querySelectorAll('[aria-pressed="true"],[aria-checked="true"],input:checked')].map((b: any) => (b.textContent || b.value).trim());
  return on.length ? on.join(" + ") : e.querySelector("select")?.selectedOptions[0]?.textContent.trim() ?? "nothing chosen";
});
/** Save in the top bar, answering the editor's own "Save for all" with yes; done when the editor is quiet. */
async function save(may = false) {
  const button = editor.page.locator("#lg-section-save");
  if (may) { await editor.page.waitForTimeout(500); if (!await button.isEnabled()) return "nothing to save"; }
  await expect.poll(() => button.isEnabled(), { message: "the editor has something to save", timeout: 5_000 }).toBe(true);
  await button.click();
  await editor.page.waitForTimeout(600);
  const all = editor.page.locator("[data-insp-save-all]");
  if (await all.isVisible()) await all.click();
  await editor.page.waitForTimeout(2_000);
  return "saved";
}
const wrote = (from: number) => editor.writes.slice(from).filter(w => !/preview|plan$|check-save/.test(w.path)).map(w => `${w.method} ${w.path.replace("/api/admin/leadgen", "")} ${w.body.slice(0, 250)}`);

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath()))("W20: after the press of the whole funnel look", () => {
  beforeEach(async () => {
    asked.length = 0;
    answer = true;
    editor = await startEditor();
    editor.page.on("dialog", d => { asked.push(d.message()); (answer ? d.accept() : d.dismiss()).catch(() => {}); });
    // Funnel B: the same quote and the same saved theme.
    const made = await send("POST", `/quotes/${editor.ids.quote}/funnels`, { funnel_name: "Second funnel" });
    second = made.public_id;
    const { token } = await send("GET", `/dyn/looks-move/${second}/compare`);
    await send("POST", `/dyn/looks-move/${second}`, { token });
    await send("PUT", `/funnels/${second}/theme`, { theme_json: { theme_id: editor.ids.theme } });
    await send("PUT", `/variants/${made.variants[0].public_id}`, { pages: [{ name: "toast", slots: [{ kind: "fixed", section_id: editor.ids.sections[TOAST] }] }] });
  }, TIMEOUT);
  afterEach(async () => { await editor?.stop(); });

  const rowOf = (name: string) => `[data-insp-entry="part-choice"] [data-insp-control$="message-after-an-answer/${name}"]`;
  const rows = async () => ({ look: await values(rowOf("message-look")), corners: await values(rowOf("corners")), place: await values(rowOf("where-it-shows")) });
  const SOLID = { style: "solid", corner: "pill", place: "top" };
  /** From the question's toast box to the question itself, on the page as it is. */
  async function toQuestion() {
    await editor.page.locator(`[data-outline-qid="${editor.part(TOAST).question_id}"] [data-outline-row]`).first().evaluate(el => (el as any).click());
    await expect.poll(() => editor.page.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry"), { timeout: 5_000 }).toBe("part-choice");
    await editor.page.waitForTimeout(1_000); // the theme's rows fill after their request
  }
  const reload = async () => { await editor.open(TOAST, 1280, `${editor.ids.quote}&funnel=${editor.ids.funnel}`); await toQuestion(); };
  /** Outline and Square in the toast's own box of funnel A, then "whole funnel". The section is not saved yet. */
  async function pressToast() {
    const node = editor.part(TOAST);
    delete node.props.dyn.answer_toast;
    editor.setPart(TOAST, node);
    expect({ T: (await theme()).dyn.toast, own: own(editor.ids.funnel).theme_id }, "SETUP").toEqual({ T: SOLID, own: editor.ids.theme });
    const before = await toastOf(editor.ids.funnel);
    expect(before, "SETUP: both funnels draw the saved theme's toast").toEqual(await toastOf(second));
    await editor.open(TOAST, 1280, `${editor.ids.quote}&funnel=${editor.ids.funnel}`);
    await editor.tab("Style");
    await editor.page.locator('[data-r6-toast-look="outline"]:visible').click();
    await (await show(`${TOAST}/style/corners`)).locator("button:visible", { hasText: /^Square$/ }).click();
    const sent = editor.writes.length;
    await (await show(TOAST + WHOLE)).locator("button:visible").first().click();
    await expect.poll(() => wrote(sent).length, { message: "the press stores something", timeout: 5_000 }).toBeGreaterThan(0);
    await editor.page.waitForTimeout(800);
    console.log("TOAST press", JSON.stringify({ wrote: wrote(sent), asked }));
    expect((await toastOf(editor.ids.funnel)).radius, "the press changes what funnel A draws").not.toBe(before.radius);
  }
  /** Picks an option in a row of the question, on the tab that holds it. */
  async function pick(name: string, option: string) {
    const row = editor.page.locator(rowOf(name)).first();
    for (const tab of ["Content", "Style", "Animation", "Action"]) {
      if (await editor.page.locator(`[data-insp-tab-btn="${tab}"]:visible`).count()) await editor.tab(tab);
      await show((await row.getAttribute("data-insp-control"))!);
      if (await row.isVisible()) break;
    }
    if (await row.locator("select").count()) await row.locator("select").selectOption({ label: option });
    else if (await row.locator("button").count()) await row.locator("button:visible", { hasText: new RegExp(`^${option}$`) }).click();
    else { await row.locator("input").first().fill(option); await row.locator("input").first().blur(); }
  }

  it("the toast's rows show what this funnel draws, right after the press and after a reload", async () => {
    await pressToast();
    const want = { look: "Outline", corners: "Square", place: "Top of the screen" };
    await toQuestion();
    expect.soft(await rows(), "right after the press, on the same page").toEqual(want);
    await save();
    await reload();
    expect.soft(await rows(), "after a reload").toEqual(want);
    expect.soft((await theme()).dyn.toast, "the saved theme").toEqual(SOLID);
  }, TIMEOUT);

  it.each<[string, boolean]>([["the row alone", false], ["the row and \"Stays for\" in one save", true]])("after the press, a toast row changes this funnel only: %s", async (_what, together) => {
    await pressToast();
    await save();
    await reload();
    const A = editor.ids.funnel, before = { A: await toastOf(A), B: await toastOf(second), other: own(second), T: await theme() }, sent = editor.writes.length;
    await pick("message-look", "Soft");
    if (together) await pick("stays-for", "7");
    await save();
    const after = await toastOf(A), T = await theme();
    console.log("TOAST change", JSON.stringify({ together, wrote: wrote(sent), asked, own: own(A).dyn, seconds: [before.T.dyn.popups?.toast_seconds, T.dyn.popups?.toast_seconds] }));
    expect.soft({ ...after, bg: "", border: "" }, "corners and place of funnel A").toEqual({ ...before.A, bg: "", border: "" });
    expect.soft(after.bg, "funnel A draws the new look").not.toBe(before.A.bg);
    expect.soft(T.dyn.toast, "the saved theme's toast").toEqual(before.T.dyn.toast);
    expect.soft(await toastOf(second), "funnel B draws its toast as before").toEqual(before.B);
    expect.soft(own(second), "funnel B's own record").toEqual(before.other);
    if (together) {
      expect(before.T.dyn.popups?.toast_seconds, "SETUP: another number before").not.toBe(7);
      expect.soft(T.dyn.popups?.toast_seconds, "\"Stays for\" is stored in the saved theme").toBe(7);
      expect.soft(own(A).dyn?.popups?.toast_seconds, "and not beside it").toBeUndefined();
    }
    await reload();
    expect.soft((await rows()).look, "the row shows the new look").toBe("Soft");
  }, TIMEOUT);

  type Look = { shape?: string; panel?: string };
  const OWN: Look = { shape: "sheet", panel: "page_background" }, OTHER: Look = { shape: "full", panel: "text_primary" }, NEW: Look = { shape: "card", panel: "button_primary_bg" };
  /** To the product every pop-up that opens on leaving is an exit offer (widgets/r6/p13.ts), so the funnel's other pop-ups open by hand here
   *  and must stay as they are. Exit offers A, B and C with these looks; the press is in C. `say` = the answer to a question. */
  async function pressExit(looks: Look[], say: boolean) {
    const quote = editor.ids.quote, url = `/dyn/l7/settings?quote=${quote}`, { section } = fixture().screens.find(s => s.entry === EXIT)!;
    const ids = [(await send("POST", "/sections", { ...section, section_name: "Exit A" })).public_id, (await send("POST", "/sections", { ...section, section_name: "Exit B" })).public_id, editor.ids.sections[EXIT]!];
    const list = async () => { const got = await send("GET", url); return ((got.settings ?? got) as Obj).rules as Obj[]; };
    const old = await list(), where = old.find(r => r.id === EXIT)!.where;
    const rules = ids.map((popup, i) => ({ id: "exit-" + "abc"[i], popup, trigger: { kind: "leave" }, where, ...looks[i] }));
    await send("PUT", url, { rules: [...old.filter(r => r.id !== EXIT).map(r => ({ ...r, trigger: { kind: "manual" } })), ...rules] });
    const stored = async (): Promise<Look[]> => {
      const now = await list();
      return rules.map(({ id }) => { const r = now.find(x => x.id === id)!; return { ...(r.shape && { shape: r.shape }), ...(r.panel && { panel: r.panel }) }; });
    };
    expect(await stored(), "SETUP").toEqual(looks);
    await editor.open(EXIT, 1280, quote);
    await editor.tab("Style");
    const row = await show(EXIT + WHOLE);
    await editor.page.waitForTimeout(800);
    expect(await row.isVisible(), "NOT REACHABLE (not a red of the rule): the row is hidden, nobody can press it").toBe(true);
    const sent = editor.writes.length, others = JSON.stringify((await list()).filter(r => !r.id.startsWith("exit-")));
    asked.length = 0;
    answer = say;
    await row.locator("button:visible").first().click();
    await editor.page.waitForTimeout(300);
    const note = (await row.innerText()).replace(/\s+/g, " "), saved = await save(true), after = await stored();
    console.log("EXIT", JSON.stringify({ looks, say, note, asked, saved, wrote: wrote(sent), after }));
    expect(JSON.stringify((await list()).filter(r => !r.id.startsWith("exit-"))), "the pop-ups that are no exit offers").toBe(others);
    return { note, after, asked: asked.length };
  }
  it("exit offers: pressed in one without shape and panel colour → nothing changes, and the box says what to do", async () => {
    const looks = [OWN, OTHER, {}], got = await pressExit(looks, true);
    expect.soft(got.after).toEqual(looks);
    expect(got.note).toContain("Pick a shape or panel colour first.");
  }, TIMEOUT);
  it("exit offers: pressed in one with only a shape → the others take the shape and keep their panel colour", async () => {
    const shape = "card", got = await pressExit([OWN, OTHER, { shape }], true);
    expect(got.after).toEqual([{ ...OWN, shape }, { ...OTHER, shape }, { shape }]);
  }, TIMEOUT);
  it.each([["yes", true], ["no", false]])("exit offers: pressed in one with both while another has its own look → a question; %s", async (_say, say) => {
    const looks = [OWN, {}, NEW], got = await pressExit(looks, say);
    expect.soft(got.asked, "it asks once").toBe(1);
    expect(got.after).toEqual(say ? [NEW, NEW, NEW] : looks);
  }, TIMEOUT);
});
