// P05 (TA2) · W20, "Use for whole funnel" pressed in the real editor, and what a person finds afterwards.
// 1. The answer toast of a funnel on a saved theme: the question's own rows "Message look", "Corners" and "Where it shows"
//    speak of what this funnel draws, and a change there stays with this funnel.
// 2. Exit offers: a press gives its look to the exit offers without one; an exit offer with a look of its own keeps it.
// EXPECTED is P05's proposal of 23 December; S0 has not ruled yet. Each case first shows that its setup is there.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { todayRenderer } from "./helpers/dyn-look-base";
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { env, hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 300_000, TOAST = "part-answer-toast", EXIT = "part-exit-offer", WHOLE = "/style/look-for-the-whole-funnel";
let editor: Editor, second: string;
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
/** Opens every fold around a row, shows it and says what a person can see of it. */
async function show(control: string) {
  const row = editor.page.locator(`[data-insp-control="${control}"]`).first();
  await row.evaluate(el => { for (let up: any = el; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true; });
  const tab = await row.evaluate(el => (el as any).closest("[data-insp-tab],[data-insp-tab-panel]")?.getAttribute("data-insp-tab") ?? "");
  return { row, tab };
}
const values = (row: string) => editor.page.locator(row).first().evaluate(el => {
  const e = el as any, on = [...e.querySelectorAll('[aria-pressed="true"],[aria-checked="true"],input:checked')].map((b: any) => (b.textContent || b.value).trim());
  return on.length ? on.join(" + ") : e.querySelector("select")?.selectedOptions[0]?.textContent.trim() ?? "nothing chosen";
});
/** Save in the top bar, answering its questions with yes; done when the editor is quiet. */
async function save() {
  const button = editor.page.locator("#lg-section-save");
  await expect.poll(() => button.isEnabled(), { message: "the editor has something to save", timeout: 5_000 }).toBe(true);
  const sent = editor.writes.length;
  await button.click();
  await editor.page.waitForTimeout(600);
  const all = editor.page.locator("[data-insp-save-all]");
  if (await all.isVisible()) await all.click();
  await expect.poll(() => editor.writes.length, { message: "the save sends something", timeout: 5_000 }).toBeGreaterThan(sent);
  await editor.page.waitForTimeout(1_500);
}

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath()))("W20: after the press of the whole funnel look", () => {
  beforeAll(async () => {
    editor = await startEditor();
    editor.page.on("dialog", d => { asked.push(d.message()); d.accept().catch(() => {}); });
    // Funnel B: the same quote and the same saved theme.
    const made = await send("POST", `/quotes/${editor.ids.quote}/funnels`, { funnel_name: "Second funnel" });
    second = made.public_id;
    const { token } = await send("GET", `/dyn/looks-move/${second}/compare`);
    await send("POST", `/dyn/looks-move/${second}`, { token });
    await send("PUT", `/funnels/${second}/theme`, { theme_json: { theme_id: editor.ids.theme } });
    await send("PUT", `/variants/${made.variants[0].public_id}`, { pages: [{ name: "toast", slots: [{ kind: "fixed", section_id: editor.ids.sections[TOAST] }] }] });
  }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); });

  it("the answer toast on a saved theme: the question's rows show what this funnel draws, and a change there stays with it", async () => {
    const node = editor.part(TOAST), first = editor.ids.funnel, qid = String(node.question_id);
    delete node.props.dyn.answer_toast;
    editor.setPart(TOAST, node);
    const T = (await theme()).dyn.toast, other = own(second), A = await toastOf(first), B = await toastOf(second);
    expect({ T, own: own(first).theme_id }, "SETUP").toEqual({ T: { style: "solid", corner: "pill", place: "top" }, own: editor.ids.theme });
    expect(A, "SETUP: both funnels draw the saved theme's toast").toEqual(B);

    // The press: Outline and Square in the toast's own box, then "whole funnel".
    const from = `${editor.ids.quote}&funnel=${first}`;
    await editor.open(TOAST, 1280, from);
    await editor.tab("Style");
    await editor.page.locator('[data-r6-toast-look="outline"]:visible').click();
    const corners = await show(`${TOAST}/style/corners`);
    await corners.row.locator("button:visible", { hasText: /^Square$/ }).click();
    const { row } = await show(TOAST + WHOLE), sent = editor.writes.length;
    await row.locator("button:visible").first().click();
    await expect.poll(() => editor.writes.length, { message: "the press stores something", timeout: 5_000 }).toBeGreaterThan(sent);
    await editor.page.waitForTimeout(800);
    const wrote = editor.writes.slice(sent).map(w => `${w.method} ${w.path.replace("/api/admin/leadgen", "")}`);
    await save();
    const pressed = await toastOf(first);
    console.log("TOAST after the press", JSON.stringify({ wrote, A, pressed, own: own(first).dyn?.toast, T: (await theme()).dyn.toast, asked }));
    expect(pressed, "the press changes what funnel A draws").not.toEqual(A);
    expect.soft((await theme()).dyn.toast, "after the press the saved theme is as it was").toEqual(T);
    expect.soft(await toastOf(second), "after the press funnel B draws as before").toEqual(B);

    // The rows of the question itself.
    const openQuestion = async () => {
      await editor.open(TOAST, 1280, from);
      await editor.page.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).first().evaluate(el => (el as any).click());
      await expect.poll(() => editor.page.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry"), { timeout: 5_000 }).toBe("part-choice");
      await editor.page.waitForTimeout(1_000); // the theme's rows fill after their request
    };
    const at = (name: string) => `[data-insp-entry="part-choice"] [data-insp-control$="message-after-an-answer/${name}"]`;
    const rows = async () => ({ look: await values(at("message-look")), corners: await values(at("corners")), place: await values(at("where-it-shows")) });
    await openQuestion();
    const shown = await rows();
    console.log("TOAST rows after the press", JSON.stringify(shown));
    expect.soft(shown, "the rows show what funnel A draws").toEqual({ look: "Outline", corners: "Square", place: "Top of the screen" });

    // A change in the row.
    const id = (await editor.page.locator(at("message-look")).first().getAttribute("data-insp-control"))!, before = { T: await theme(), B: await toastOf(second), other: own(second) }, from2 = editor.writes.length;
    for (const tab of ["Content", "Style", "Animation", "Action"]) {
      if (await editor.page.locator(`[data-insp-tab-btn="${tab}"]:visible`).count()) await editor.tab(tab);
      await show(id);
      if (await editor.page.locator(at("message-look")).first().isVisible()) break;
    }
    const look = editor.page.locator(at("message-look")).first();
    if (await look.locator("select").count()) await look.locator("select").selectOption({ label: "Soft" });
    else await look.locator("button:visible", { hasText: /^Soft$/ }).click();
    await save();
    const changed = await toastOf(first), soft = await theme();
    console.log("TOAST after the change", JSON.stringify({ wrote: editor.writes.slice(from2).map(w => `${w.method} ${w.path.replace("/api/admin/leadgen", "")} ${w.body.slice(0, 300)}`), changed, own: own(first).dyn?.toast, T: soft.dyn.toast, B: await toastOf(second), asked }));
    expect.soft(changed.bg, "funnel A draws the new look").not.toBe(pressed.bg);
    expect.soft(soft.dyn.toast, "the saved theme stays as it was").toEqual(before.T.dyn.toast);
    expect.soft(await toastOf(second), "funnel B draws as before").toEqual(before.B);
    expect.soft(own(second), "funnel B's own record").toEqual(other);
    await openQuestion();
    expect.soft((await rows()).look, "the row shows the new look").toBe("Soft");
  }, TIMEOUT);

  type Look = { shape?: string; panel?: string };
  const OWN: Look = { shape: "sheet", panel: "page_background" }, OTHER: Look = { shape: "full", panel: "text_primary" }, NEW: Look = { shape: "card", panel: "button_primary_bg" };
  it.each<[string, [Look, Look, Look], [Look, Look, Look]]>([
    ["pressed in an exit offer without a look: the two others keep theirs", [OWN, OTHER, {}], [OWN, OTHER, {}]],
    ["pressed in an exit offer with a look: one with its own keeps it, one without takes the pressed look", [OWN, {}, NEW], [OWN, NEW, NEW]],
  ])("exit offers: %s", async (_what, looks, want) => {
    const quote = editor.ids.quote, url = `/dyn/l7/settings?quote=${quote}`, { section } = fixture().screens.find(s => s.entry === EXIT)!;
    const ids = [(await send("POST", "/sections", { ...section, section_name: "Exit A" })).public_id, (await send("POST", "/sections", { ...section, section_name: "Exit B" })).public_id, editor.ids.sections[EXIT]!];
    const got = await send("GET", url), settings = (got.settings ?? got) as Obj, where = settings.rules.find((r: Obj) => r.id === EXIT || r.id === "exit-c").where;
    const rules = ids.map((popup, i) => ({ id: "exit-" + "abc"[i], popup, trigger: { kind: "leave" }, where, ...looks[i] }));
    await send("PUT", url, { rules: [...settings.rules.filter((r: Obj) => !/exit/.test(r.id)), ...rules] });
    const stored = async (): Promise<Look[]> => {
      const now = await send("GET", url), list = ((now.settings ?? now) as Obj).rules as Obj[];
      return rules.map(({ id }) => { const r = list.find(x => x.id === id)!; return { ...(r.shape && { shape: r.shape }), ...(r.panel && { panel: r.panel }) }; });
    };
    expect(await stored(), "SETUP").toEqual(looks);

    await editor.open(EXIT, 1280, quote);
    await editor.tab("Style");
    const { row } = await show(EXIT + WHOLE);
    await editor.page.waitForTimeout(800);
    const seen = { visible: await row.isVisible(), hidden: await row.evaluate(el => (el as any).hidden), buttons: await row.locator("button").allTextContents() };
    console.log("EXIT the row", JSON.stringify(seen));
    expect(seen.visible, "NOT REACHABLE (not a red of the rule): the row is hidden, nobody can press it").toBe(true);
    const sent = editor.writes.length;
    asked.length = 0;
    await row.locator("button:visible").first().click();
    const note = await row.innerText();
    await save();
    console.log("EXIT after the press", JSON.stringify({ note, asked, wrote: editor.writes.slice(sent).map(w => `${w.method} ${w.path.replace("/api/admin/leadgen", "")}`), before: looks, after: await stored() }));
    expect(await stored(), "A, B and C after the press in C").toEqual(want);
  }, TIMEOUT);
});
