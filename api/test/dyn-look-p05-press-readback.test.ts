// P05 (TA2) · W20, "Use for whole funnel" pressed in the real editor, and what a person finds afterwards.
// 1. The answer toast of a funnel on a saved theme: the question's own rows "Message look", "Corners" and "Where it shows"
//    speak of what this funnel draws, at once and after a reload, and a change there stays with this funnel. "Stays for"
//    beside them belongs to the saved theme, also when both are saved together.
// 2. Exit offers: a press copies the settings this offer has, and only those, into every exit offer of the funnel. It asks
//    before it replaces a look, "no" changes nothing, and an offer without a look has nothing to give.
// 3. A save that writes the saved theme and the funnel: "no" to the question about the shared theme stores neither, and when
//    the funnel returns 500 the editor says the other changes are unconfirmed. "Saved." stands nowhere, and the next Save sends the rest.
// 4. A Button row in the quote editor's Part defaults, changed after a Button's press: the saved theme and funnel B stay.
// 5. The saved theme takes only what was changed on it, never a value of the funnel's own that stands in the same group.
// EXPECTED is S0's ruling of 23 December. Each case first shows that its setup is there.
import { answerStudioQuestion } from "./helpers/s0-studio-question";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openParents, studioControl } from "./helpers/part-style";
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

/** The funnel's visitor page. */
async function pageOf(funnel: string): Promise<string> {
  const today = await todayRenderer(), one = sql("SELECT * FROM leadgen_funnels WHERE public_id = ?", funnel)[0]!;
  const input = await today.resolve(env(editor.db).DB, { site_id: "p05", quote_id: one.quote_id, enabled: 1, settings_overrides_json: null }, one,
    sql("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? ORDER BY id", one.id)[0]!);
  return today.page(input as never, await theme());
}
/** The answer toast as the funnel's visitor page sets it, read from the page in the browser. */
async function toastOf(funnel: string): Promise<Obj> {
  const html = await pageOf(funnel);
  const page = await editor.page.context().browser()!.newPage();
  try {
    await page.route("**/*", r => r.abort());
    await page.setContent(html, { waitUntil: "domcontentloaded" });
    return await page.evaluate(`(() => { const css = getComputedStyle(document.querySelector("#lg-funnel-root"));
      return Object.fromEntries(["bg", "border", "radius", "place"].map(k => [k, css.getPropertyValue("--lg-dyn-toast-" + k).trim()])); })()`) as Obj;
  } finally { await page.close(); }
}
/** A row with every fold around it opened. */
async function show(control: string) {
  const row = editor.page.locator(`[data-insp-control="${control}"]`).first();
  await row.waitFor({ state: "attached" });
  await openParents(row);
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

describe.skipIf(!hasSqlite)("W20: after the press of the whole funnel look", () => {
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
    await editor.page.locator(`[data-outline-qid="${editor.part(TOAST).question_id}"]:visible [data-outline-row]`).first().click();
    await expect.poll(() => editor.page.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry"), { timeout: 5_000 }).toBe("part-choice");
    await editor.page.waitForTimeout(1_000); // the theme's rows fill after their request
  }
  const reload = async () => { await editor.open(TOAST, 1280, `${editor.ids.quote}&funnel=${editor.ids.funnel}`); await toQuestion(); };
  async function openToastStyle() {
    await editor.open(TOAST, 1280, `${editor.ids.quote}&funnel=${editor.ids.funnel}`);
    await editor.tab("Style");
  }
  /** Outline and Square in the toast's own box of funnel A, then Save and "whole funnel".
   *  `bare` = the saved theme has no toast settings and only Outline is picked. */
  async function pressToast(bare = false) {
    const node = editor.part(TOAST);
    delete node.props.dyn.answer_toast;
    editor.setPart(TOAST, node);
    if (bare) await send("PATCH", `/themes/${editor.ids.theme}`, { dyn: { toast: null } });
    expect({ T: (await theme()).dyn.toast, own: own(editor.ids.funnel).theme_id }, "SETUP").toEqual({ T: bare ? undefined : SOLID, own: editor.ids.theme });
    const before = await toastOf(editor.ids.funnel);
    expect(before, "SETUP: both funnels draw the saved theme's toast").toEqual(await toastOf(second));
    await openToastStyle();
    await editor.page.locator('[data-r6-toast-look="outline"]:visible').click();
    if (!bare) await (await show(`${TOAST}/style/corners`)).locator("button:visible", { hasText: /^Square$/ }).click();
    // T334 promotes only a saved look. Keep the section PATCH out of the press's writes.
    await editor.save();
    expect(editor.part(TOAST).props.dyn.answer_toast).toMatchObject(bare
      ? { look: "outline" } : { look: "outline", corners: "square" });
    await openToastStyle();
    const sent = editor.writes.length;
    await (await show(TOAST + WHOLE)).locator("button:visible").first().click();
    await answerStudioQuestion(editor.page, /^Use this look for every /, "Use");
    await expect.poll(() => wrote(sent).length, { message: "the press stores something", timeout: 5_000 }).toBeGreaterThan(0);
    await editor.page.waitForTimeout(800);
    console.log("TOAST press", JSON.stringify({ wrote: wrote(sent), asked }));
    expect((await toastOf(editor.ids.funnel)).bg, "the press changes what funnel A draws").not.toBe(before.bg);
  }
  /** Picks an option in a row of the question, on the tab that holds it. */
  async function pick(name: string, option: string) {
    const row = editor.page.locator(rowOf(name)).first();
    for (const tab of ["Content", "Style", "Animation", "Action"]) {
      if (await editor.page.locator(`[data-insp-tab-btn="${tab}"]:visible`).count()) await editor.tab(tab);
      await show((await row.getAttribute("data-insp-control"))!);
      if (await row.isVisible()) break;
    }
    if (await row.locator("select, button").count()) await studioControl(row).pick(option);
    else await studioControl(row.locator("input")).fill(option);
  }

  it("the toast's rows show what this funnel draws, right after the press and after a reload", async () => {
    await pressToast();
    const want = { look: "Outline", corners: "Square", place: "Top of the screen" };
    await toQuestion();
    expect.soft(await rows(), "right after the press, on the same page").toEqual(want);
    await reload();
    expect.soft(await rows(), "after a reload").toEqual(want);
    expect.soft((await theme()).dyn.toast, "the saved theme").toEqual(SOLID);
  }, TIMEOUT);

  type Pick = { row: "message-look" | "where-it-shows" | "corners"; option: string; key: "bg" | "place" | "radius" };
  const SOFT: Pick = { row: "message-look", option: "Soft", key: "bg" }, PLACE: Pick = { row: "where-it-shows", option: "Bottom of the screen", key: "place" };
  const ROUND: Pick = { row: "corners", option: "Rounded", key: "radius" }; // Soft and Rounded are what the rows show when nothing is stored
  it.each<[string, Pick, boolean]>([["Message look: Soft", SOFT, false], ["Message look: Soft, and \"Stays for\" in the same save", SOFT, true], ["Corners: Rounded", ROUND, false],
    ["Where it shows", PLACE, false], ["Where it shows, and \"Stays for\" in the same save", PLACE, true]])("after the press, a toast row changes this funnel only: %s", async (_what, { row, option, key }, together) => {
    await pressToast();
    await reload();
    const A = editor.ids.funnel, before = { A: await toastOf(A), B: await toastOf(second), other: own(second), T: await theme() }, sent = editor.writes.length;
    await pick(row, option);
    if (together) await pick("stays-for", "7");
    await save();
    const after = await toastOf(A), T = await theme();
    console.log("TOAST change", JSON.stringify({ option, together, wrote: wrote(sent), asked, own: own(A).dyn, before: before.A, after, seconds: [before.T.dyn.popups?.toast_seconds, T.dyn.popups?.toast_seconds] }));
    const drops = key === "bg" ? { bg: "", border: "" } : { [key]: "" };
    expect.soft({ ...after, ...drops }, "what else funnel A draws").toEqual({ ...before.A, ...drops });
    expect.soft(after[key], "funnel A draws the change").not.toBe(before.A[key]);
    expect.soft(after[key], "and not the saved theme's value").not.toBe(before.B[key]);
    expect.soft(T.dyn.toast, "the saved theme's toast").toEqual(before.T.dyn.toast);
    if (!together) expect.soft(JSON.stringify(T), "the saved theme's whole record, byte for byte").toBe(JSON.stringify(before.T));
    expect.soft(await toastOf(second), "funnel B draws its toast as before").toEqual(before.B);
    expect.soft(own(second), "funnel B's own record").toEqual(before.other);
    if (together) {
      expect(before.T.dyn.popups?.toast_seconds, "SETUP: another number before").not.toBe(7);
      expect.soft(T.dyn.popups?.toast_seconds, "\"Stays for\" is stored in the saved theme").toBe(7);
      expect.soft(own(A).dyn?.popups?.toast_seconds, "and not beside it").toBeUndefined();
    }
    await reload();
    const now = await rows();
    expect.soft({ "message-look": now.look, corners: now.corners, "where-it-shows": now.place }[row], "the row shows it after a reload").toBe(option);
  }, TIMEOUT);

  // An emptied number box is no change to the editor, so a row cannot be given back to the saved theme here.
  it("\"Stays for\" with a number of the funnel's own: the row shows it, and a new one stays with this funnel", async () => {
    const A = editor.ids.funnel, url = `/themes/${editor.ids.theme}`, popups = (await theme()).dyn.popups;
    await send("PATCH", url, { dyn: { popups: { ...popups, toast_seconds: 5 } } });
    await send("PUT", `/funnels/${A}/theme`, { theme_json: { theme_id: editor.ids.theme, dyn: { popups: { ...popups, toast_seconds: 9 } } } });
    const seconds = async (funnel: string) => /--lg-dyn-popups-toast-seconds:\s*([\d.]+)/.exec(await pageOf(funnel))?.[1], T = JSON.stringify(await theme()), other = JSON.stringify(own(second));
    expect([await seconds(A), await seconds(second)], "SETUP: funnel A has its own number").toEqual(["9", "5"]);
    await reload();
    const box = editor.page.locator(`${rowOf("stays-for")} input`).first();
    expect.soft(await box.inputValue(), "the row shows funnel A's number").toBe("9");
    await pick("stays-for", "7");
    const sent = editor.writes.length;
    await save();
    await reload();
    console.log("SECONDS own", JSON.stringify({ wrote: wrote(sent), shown: await box.inputValue(), own: own(A).dyn, page: await seconds(A) }));
    expect.soft(await box.inputValue(), "the row shows the new number").toBe("7");
    expect.soft([await seconds(A), await seconds(second)], "funnel A's page uses it, funnel B's does not").toEqual(["7", "5"]);
    expect.soft(JSON.stringify(own(second)), "funnel B's own record").toBe(other);
    expect.soft(JSON.stringify(await theme()), "the saved theme's whole record").toBe(T);
  }, TIMEOUT);

  it("a saved theme without toast settings: Outline for the whole funnel, then Soft in the row → stored, and the funnel stays on its theme", async () => {
    const A = editor.ids.funnel, colours = async (funnel: string) => [...new Set((await pageOf(funnel)).match(/--lg-(?!dyn-toast)[\w-]*:\s*#[0-9a-f]{3,8}/gi) ?? [])].sort(), want = await colours(A);
    await pressToast(true);
    await reload();
    const T = JSON.stringify(await theme()), other = JSON.stringify(own(second)), B = await toastOf(second);
    expect(want.join(), "SETUP: the page carries the theme's colours").toContain("#1f4e79");
    await pick("message-look", "Soft");
    const seen = await lines(), sent = editor.writes.length;
    await save();
    const said = await lines(seen);
    console.log("NO TOAST", JSON.stringify({ wrote: wrote(sent), said, own: own(A), drawn: await toastOf(A), B }));
    expect.soft(said.filter(l => /could not|not saved|error/i.test(l)), "the save works").toEqual([]);
    expect.soft(own(A).theme_id, "funnel A's stored theme still names the saved one").toBe(editor.ids.theme);
    // A chosen Soft has no border (l5/looks.ts); a toast without any setting has a thin one.
    expect.soft(await toastOf(A), "funnel A draws Soft, the rest as without a setting").toEqual({ ...B, border: "0" });
    expect.soft(await colours(A), "funnel A's page keeps every colour it had on the saved theme").toEqual(want);
    expect.soft(JSON.stringify(await theme()), "the saved theme's whole record").toBe(T);
    expect.soft(JSON.stringify(own(second)), "funnel B's own record").toBe(other);
    await reload();
    expect.soft((await rows()).look, "the row").toBe("Soft");
  }, TIMEOUT);

  // Order 98 (S0, REQUESTS row 2476): Soft, Rounded and Under the answers are stored choices, so the way back to the theme is a
  // button of its own, there only where this funnel has message settings of its own.
  it("Follow the theme gives the three toast rows back to the saved theme, for this funnel only", async () => {
    const A = editor.ids.funnel, back = editor.page.locator('[data-insp-toast-theme] button:visible');
    const values = async () => own(A).dyn, SAID = "This funnel has its own message settings. Following the theme gives back all four: look, corners, place and motion.";
    const OWN = { style: "soft", corner: "rounded", place: "inline", appear: "pop", leave: "drop_down" };
    // Another group of the funnel's own stands beside the toast's: it stays.
    await reload();
    expect.soft(await back.count(), "nothing of its own: no button").toBe(0);
    await send("PUT", `/funnels/${A}/theme`, { theme_json: { theme_id: editor.ids.theme, dyn: { toast: OWN, card_look: { label: "pill" } } } });
    const T = JSON.stringify(await theme()), other = JSON.stringify(own(second)), B = await toastOf(second), before = await toastOf(A);
    expect(before, "SETUP: funnel A draws its own").not.toEqual(B);
    await reload();
    expect.soft(await rows()).toEqual({ look: "Soft", corners: "Rounded", place: "Under the answers" });
    await show((await editor.page.locator(rowOf("message-look")).first().getAttribute("data-insp-control"))!);
    expect(await back.count(), "one button").toBe(1);
    const note = editor.page.locator('[data-insp-toast-theme]:visible [role="status"]');
    expect.soft(await note.textContent()).toBe(SAID);
    // "No" stores nothing.
    answer = false;
    let sent = editor.writes.length;
    await back.click();
    await editor.page.waitForTimeout(500);
    expect.soft(wrote(sent), "after No").toEqual([]);
    expect.soft(asked.at(-1)).toContain("in this funnel");
    // A refused save says so and leaves everything as it was.
    answer = true;
    await editor.page.route("**/funnels/*/theme", route => route.request().method() === "PUT"
      ? route.fulfill({ status: 412, contentType: "application/json", body: JSON.stringify({ error: "Changed elsewhere." }) }) : route.fallback(), { times: 2 });
    await back.click();
    // 99ed2a579: a refusal is announced as an alert.
    const refusal = editor.page.locator('[data-insp-toast-theme]:visible [role="alert"]');
    await expect.poll(() => refusal.textContent(), { timeout: 5_000 }).toContain("Changed elsewhere.");
    expect.soft(await values()).toMatchObject({ toast: OWN });
    await editor.page.unroute("**/funnels/*/theme");
    // An unsaved pick in the same rows goes with them.
    await pick("corners", "Square");
    sent = editor.writes.length;
    await back.click();
    await expect.poll(() => back.textContent(), { message: "the button becomes Undo", timeout: 5_000 }).toBe("Undo");
    await editor.page.waitForTimeout(1_000);
    expect.soft(wrote(sent).length, "one write").toBe(1);
    const want = { look: "Solid", corners: "Pill", place: "Top of the screen" };
    expect.soft(await rows(), "the rows show the theme's, at once").toEqual(want);
    expect.soft(await values(), "only the message settings left").toEqual({ card_look: { label: "pill" } });
    expect.soft(await save(true), "no change is left waiting").toBe("nothing to save");
    expect.soft(await toastOf(A), "the page draws the theme's").toEqual(B);
    expect.soft(JSON.stringify(await theme()), "the saved theme's whole record").toBe(T);
    expect.soft(JSON.stringify(own(second)), "funnel B's own record").toBe(other);
    // Undo brings all four back, and then the way to the theme is offered again; a second round ends the same.
    await back.click();
    await expect.poll(() => back.textContent(), { timeout: 5_000 }).toBe("Follow the theme");
    await editor.page.waitForTimeout(1_000);
    expect.soft(await values(), "all four are stored again").toEqual({ toast: OWN, card_look: { label: "pill" } });
    expect.soft(await toastOf(A), "and drawn").toEqual(before);
    expect.soft(await rows()).toEqual({ look: "Soft", corners: "Rounded", place: "Under the answers" });
    await back.click();
    await expect.poll(() => back.textContent(), { timeout: 5_000 }).toBe("Undo");
    await editor.page.waitForTimeout(1_000);
    expect.soft(await values()).toEqual({ card_look: { label: "pill" } });
    // It follows: a later change of the theme reaches this funnel.
    await send("PATCH", `/themes/${editor.ids.theme}`, { dyn: { toast: { ...SOLID, corner: "square" } } });
    expect.soft(await toastOf(A)).toEqual(await toastOf(second));
    await reload();
    expect.soft(await rows()).toEqual({ ...want, corners: "Square" });
    expect.soft(await back.count()).toBe(0);
  }, TIMEOUT);

  // No row of the section Studio reaches a group such as button_style on the saved theme, so this goes through the page's own
  // save function for the saved theme (the record the rows are bound to).
  it("a change on the saved theme carries nothing of the funnel's own that stands in the same group", async () => {
    const A = editor.ids.funnel, { page } = editor;
    await send("PUT", `/funnels/${A}/theme`, { theme_json: { theme_id: editor.ids.theme, button_style: { fill: "soft" } } });
    const before = await theme();
    expect([before.button_style, own(A).button_style], "SETUP").toEqual([{ fill: "outline" }, { fill: "soft" }]);
    await page.addInitScript(`(() => { let api; window.p05Records = {}; Object.defineProperty(window, "__LG_INSPECTOR__", { configurable: true, get: () => api,
      set: v => { const records = v.records; v.records = function (name, provider) { window.p05Records[name] = provider; return records.apply(this, arguments); }; api = v; } }); })()`);
    await reload();
    const sent = editor.writes.length;
    const said = await page.evaluate(`(async () => { const T = window.p05Records.theme, next = JSON.parse(JSON.stringify(await T.read()));
      next.button_style.selected = "mark"; try { await T.write(next, ["button_style.selected"]); return "written"; } catch (e) { return String(e.message || e); } })()`);
    const after = await theme();
    console.log("SHARED", JSON.stringify({ said, wrote: wrote(sent), T: after.button_style, own: own(A).button_style }));
    expect(said).toBe("written");
    expect.soft(after.button_style, "the saved theme takes the one change").toEqual({ fill: "outline", selected: "mark" });
    const rest = ({ button_style: _b, updated_at: _u, ...all }: Obj) => all;
    expect.soft(rest(after), "and nothing else").toEqual(rest(before));
    expect.soft(own(A).button_style, "funnel A's own value").toEqual({ fill: "soft" });
  }, TIMEOUT);

  /** The lines of the page a person can read, those that were there before left out. */
  const lines = async (before: string[] = []) => ((await editor.page.evaluate("document.body.innerText")) as string).split("\n").map(l => l.trim()).filter(l => l && !before.includes(l));
  it("one save with a toast row and \"Stays for\", and \"no\" to the question about the shared theme → neither is stored, and the box says so", async () => {
    await pressToast();
    await reload();
    const A = editor.ids.funnel, before = { A: JSON.stringify(own(A)), T: JSON.stringify(await theme()) }, sent = editor.writes.length;
    asked.length = 0;
    answer = false;
    await pick("where-it-shows", "Bottom of the screen");
    await pick("stays-for", "7");
    const seen = await lines();
    await save();
    const said = await lines(seen);
    console.log("TOAST no", JSON.stringify({ asked, wrote: wrote(sent), said }));
    expect(asked.some(q => q.includes("used by 2 funnels")), "it asks about the shared theme").toBe(true);
    expect.soft(JSON.stringify(own(A)), "funnel A's own record").toBe(before.A);
    expect.soft(JSON.stringify(await theme()), "the saved theme's record").toBe(before.T);
    expect.soft(said.filter(l => /\bSaved\.|^Saved$/.test(l) || /\ball (?:changes )?(?:are )?saved\b/i.test(l)), "nothing claims it is saved").toEqual([]);
    expect.soft(said).toContain("Section saved. Other changes not saved. Try again.");
  }, TIMEOUT);

  it("one save with a toast row and \"Stays for\", and the funnel's half fails → other changes are unconfirmed, and the next Save sends the rest", async () => {
    await pressToast();
    await reload();
    const A = editor.ids.funnel, before = { A: JSON.stringify(own(A)), T: await theme() };
    let broken = true, refused = 0;
    await editor.page.route(url => url.pathname.endsWith(`/funnels/${A}/theme`), route => {
      if (!broken || route.request().method() === "GET") return route.fallback();
      refused++;
      return route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"planted by the test"}' });
    });
    const shared = (from: number) => editor.writes.slice(from).filter(w => w.path.endsWith(`/themes/${editor.ids.theme}`)).length, sent = editor.writes.length;
    await pick("where-it-shows", "Bottom of the screen");
    await pick("stays-for", "7");
    const seen = await lines();
    await save();
    const said = await lines(seen);
    console.log("TOAST 500", JSON.stringify({ refused, wrote: wrote(sent), said }));
    expect.soft(refused, "the toast row goes to the funnel's own address, which fails").toBe(1);
    expect.soft((await theme()).dyn.popups?.toast_seconds, "\"Stays for\" is stored in the saved theme").toBe(7);
    expect.soft((await theme()).dyn.toast, "the saved theme's toast").toEqual(before.T.dyn.toast);
    expect.soft(JSON.stringify(own(A)), "funnel A's own record").toBe(before.A);
    expect.soft(said.filter(l => /\bSaved\.|^Saved$/.test(l) || /\ball (?:changes )?(?:are )?saved\b/i.test(l)), "nothing claims it is saved").toEqual([]);
    expect.soft(said).toContain("Section saved. Other changes not confirmed. Try again.");
    broken = false;
    const again = editor.writes.length;
    await save();
    console.log("TOAST again", JSON.stringify({ wrote: wrote(again), own: own(A).dyn }));
    expect.soft(own(A).dyn?.toast?.place, "the next Save stores the toast row on funnel A").toBe("bottom");
    expect.soft(shared(again), "and does not write the shared theme again").toBe(0);
  }, TIMEOUT);

  it("after a Button's press, a Button row in the quote editor's Part defaults changes this funnel only", async () => {
    const A = editor.ids.funnel, button = "part-button", { page } = editor;
    await editor.open(button, 1280, `${editor.ids.quote}&funnel=${A}`);
    await editor.tab("Style");
    const from = editor.writes.length;
    await (await show(button + WHOLE)).locator("button:visible").first().click();
    await answerStudioQuestion(editor.page, /^Use this look for every /, "Use");
    await expect.poll(() => wrote(from).length, { message: "SETUP: the press stores something", timeout: 5_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(800);
    const T = JSON.stringify(await theme()), B = { own: JSON.stringify(own(second)), page: await pageOf(second) }, mine = JSON.stringify(own(A)), sent = editor.writes.length;
    expect(await pageOf(second), "SETUP: two drawings of funnel B are the same").toBe(B.page);
    await page.goto(`https://studio.test/admin/leadgen/quotes/${editor.ids.quote}/edit?funnel=${A}`);
    await page.locator('[data-insp-screen="part-defaults"]').first().evaluate(el => (el as any).click());
    await page.waitForTimeout(1_000);
    const letters = await show("part-defaults/buttons/letters");
    await letters.locator("button").first().waitFor({ state: "visible" });
    await letters.locator('button[aria-pressed="false"]:visible').first().click(); // the one it is not on now
    await page.locator("[data-insp-host-save]:visible").first().click();
    await page.waitForTimeout(2_000);
    console.log("BUTTON", JSON.stringify({ pressed: wrote(from).slice(0, 2), changed: wrote(sent), asked, own: own(A) }));
    expect.soft(JSON.stringify(own(A)), "funnel A's own record takes the change").not.toBe(mine);
    expect.soft(JSON.stringify(await theme()), "the saved theme's whole record").toBe(T);
    expect.soft(JSON.stringify(own(second)), "funnel B's own record").toBe(B.own);
    expect.soft(await pageOf(second) === B.page, "funnel B's page is the same").toBe(true);
  }, TIMEOUT);

  type Look = { shape?: string; panel?: string };
  const OWN: Look = { shape: "sheet", panel: "page_background" }, OTHER: Look = { shape: "full", panel: "text_primary" }, NEW: Look = { shape: "card", panel: "button_primary_bg" };
  /** To the product every pop-up that opens on leaving is an exit offer (widgets/r6/p13.ts), so the funnel's other pop-ups open by hand here
   *  and must stay as they are. Exit offers A, B and C with these looks; the press is in C. `say` = the answer to a question.
   *  `leaving` = the first of the other pop-ups opens on leaving too, so it is changed as well. */
  async function pressExit(looks: Look[], say: boolean, leaving = false) {
    const quote = editor.ids.quote, url = `/dyn/l7/settings?quote=${quote}`, { section } = fixture().screens.find(s => s.entry === EXIT)!;
    const ids = [(await send("POST", "/sections", { ...section, section_name: "Exit A" })).public_id, (await send("POST", "/sections", { ...section, section_name: "Exit B" })).public_id, editor.ids.sections[EXIT]!];
    const list = async () => { const got = await send("GET", url); return ((got.settings ?? got) as Obj).rules as Obj[]; };
    const old = await list(), where = old.find(r => r.id === EXIT)!.where;
    const rules = ids.map((popup, i) => ({ id: "exit-" + "abc"[i], popup, trigger: { kind: "leave" }, where, ...looks[i] }));
    const free: Obj[] = old.filter(r => r.id !== EXIT).map((r, i) => ({ ...r, trigger: { kind: leaving && !i ? "leave" : "manual" } }));
    expect(free.length, "SETUP: an ordinary pop-up that opens on leaving and one that opens by hand").toBeGreaterThan(1);
    await send("PUT", url, { rules: [...free, ...rules] });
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
    const sent = editor.writes.length, others = JSON.stringify((await list()).filter(r => !r.id.startsWith("exit-") && !(leaving && r.id === free[0]!.id))), all = await list();
    asked.length = 0;
    answer = say;
    await row.locator("button:visible").first().click();
    await editor.page.waitForTimeout(300);
    const note = (await row.innerText()).replace(/\s+/g, " "), saved = await save(true), after = await stored();
    const now = await list(), changed = now.filter(r => JSON.stringify(r) !== JSON.stringify(all.find(x => x.id === r.id))).map(r => r.id);
    console.log("EXIT", JSON.stringify({ looks, say, note, asked, saved, changed, wrote: wrote(sent), after }));
    expect(JSON.stringify(now.filter(r => !r.id.startsWith("exit-") && !(leaving && r.id === free[0]!.id))), "the pop-ups that open by hand").toBe(others);
    return { note, after, asked: asked.length, question: asked.join(" "), changed, free: free[0]!.id as string };
  }
  it("exit offers: pressed in one without shape and panel colour → nothing changes, and the box says what to do", async () => {
    const looks = [OWN, OTHER, {}], got = await pressExit(looks, true);
    expect.soft(got.after).toEqual(looks);
    expect(got.note).toContain("Pick a shape or panel colour first.");
  }, TIMEOUT);
  it("exit offers: pressed in one with only a shape → the others take the shape and keep their panel colour", async () => {
    const shape = "card", got = await pressExit([OWN, OTHER, { shape }], true);
    expect.soft(got.asked, "it asks once").toBe(1);
    expect.soft(got.question, "the question names what is replaced").toMatch(/shape/i);
    expect.soft(`${got.question} ${got.note}`, "and does not speak of the panel colour, which stays").not.toMatch(/panel/i);
    expect(got.after).toEqual([{ ...OWN, shape }, { ...OTHER, shape }, { shape }]);
  }, TIMEOUT);
  it.each([["yes", true], ["no", false]])("exit offers: pressed in one with both while another has its own look → a question; %s", async (_say, say) => {
    const looks = [OWN, {}, NEW], got = await pressExit(looks, say);
    expect.soft(got.asked, "it asks once").toBe(1);
    expect(got.after).toEqual(say ? [NEW, NEW, NEW] : looks);
  }, TIMEOUT);
  it.each<[string, Look, number]>([["all three have another look", OTHER, 3], ["one has this look already", NEW, 2]])("exit offers: the question counts the other pop-ups that open on leaving, an ordinary one included, one opened by hand not: %s", async (_what, b, differ) => {
    const got = await pressExit([OWN, b, NEW], true, true);
    expect(got.changed, "the pop-ups that had another look").toHaveLength(differ);
    expect(got.changed).toContain(got.free);
    expect((got.question.match(/\d+/g) ?? []).map(Number), `the number in "${got.question}"`).toEqual([3]);
  }, TIMEOUT);
});
