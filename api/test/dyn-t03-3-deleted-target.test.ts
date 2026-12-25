// T03.3: a stored link to a screen or pop-up that was deleted later: other changes are saved, Checks names it. Written from
// the page alone (tasks/T03-tester.md, X107), before any product code of it was read.
// Readings: "the part's own words" are the question's label, the button's label and the text the linked word stands in;
// a line about a deleted target is one that says it no longer exists, is deleted, missing or gone.
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { click, run, typeOver, until, visit, type Case } from "./helpers/dyn-t03-rows";

let kit: Awaited<ReturnType<typeof openKit>>;
const T = 120_000, GONE = /no longer exist|does ?n.t exist|does not exist|deleted|missing|\bgone\b|not found/i;
const PARTS = { answer: "Which size", button: "Tell me more", link: "Read the terms here" };

interface Place { id: string; funnel: string; variant: string; section: string; target: string; spare: string; one: string; two: string; three: string }
interface To { answer?: string; button?: string; link?: string; big?: string }
const parts = (to: To): Obj[] => {
  const go = { ...(to.answer && { small: to.answer }), ...(to.big && { big: to.big }) };
  return [
    { type: "ButtonAnswerGroup", question_id: "q_size", question_key: "size", internal_field: "size", answer_type: "enum", required: true,
      props: { label: PARTS.answer, auto_advance: false, ...(Object.keys(go).length && { dyn: { after_answer: { then: "go_to", go_to: go } } }) },
      choices: [{ label: "Small one", value: "small", analytics_id: "size_small" }, { label: "Big one", value: "big", analytics_id: "size_big" }] },
    { type: "TextBlock", question_id: "t", props: { role: "body", text: PARTS.link, ...(to.link && { dyn: { linked_words: { links: [{ words: "terms", popup: to.link }] } } }) } },
    { type: "ContinueButton", question_id: "b", props: { label: PARTS.button, ...(to.button && { dyn: { button_action: { do: "popup_open", popup: to.button } } }) } }];
};
const plain = (n: string): Obj[] => [{ type: "TextBlock", question_id: "x", props: { role: "body", text: n } }, { type: "ContinueButton", question_id: "y", props: { label: "Continue" } }];
let made = 0;
async function place(which: (keyof To)[] = ["answer", "button", "link"]): Promise<Place> {
  const n = ++made, popup = async (name: string) => String((await kit.send("POST", "/sections", { section_name: `${name} ${n}`, activity: "quote_funnel", vertical: "life", headline_text: name, status: "active",
    display_mode: "popup", continue_mode: "button", content_json: { components: plain(name) } })).public_id);
  const q = await kit.quote(`Links ${n}`, [{ headline: "Start", parts: parts({}) }, { headline: "Spare", parts: plain("Spare") }, { headline: "Target", parts: plain("Target") }]);
  const p: Place = { id: q.id, funnel: q.funnel, variant: q.variant, section: q.sections[0]!, target: q.sections[2]!, spare: q.sections[1]!, one: await popup("One"), two: await popup("Two"), three: await popup("Three") };
  await rules(p, [p.one, p.two, p.three]);
  const to: To = { answer: p.target, button: p.one, link: p.two };
  await kit.send("PATCH", `/sections/${p.section}`, { content_json: JSON.stringify({ components: parts(Object.fromEntries(which.map(k => [k, to[k]]))) }) });
  return p;
}
const rules = (p: Place, popups: string[]) => kit.send("PUT", `/dyn/l7/settings?quote=${p.id}`, { rules: popups.map((popup, i) => ({ id: `r${i}`, popup, trigger: { kind: "manual" }, where: [p.section], once: true })) });
/** Takes the three targets out of the funnel, removes their pop-up rules and deletes them. */
async function takeAway(p: Place) {
  await kit.send("PUT", `/variants/${p.variant}`, { sections: [p.section, p.spare].map((id, position) => ({ section_id: (kit.database.prepare("SELECT id FROM leadgen_sections WHERE public_id = ?").get(id) as Obj).id, position })) });
  await rules(p, [p.three]);
  for (const id of [p.target, p.one, p.two]) await kit.send("DELETE", `/sections/${id}`);
  const left = kit.database.prepare("SELECT COUNT(*) AS n FROM leadgen_sections WHERE public_id IN (?, ?, ?)").get(p.target, p.one, p.two) as Obj;
  if (left.n) throw new Error(`set-up: ${left.n} targets are still stored`);
}
async function gone() { const p = await place(); await takeAway(p); return p; }

/* ---------- the editor ---------- */

const checked = (p: Page) => p.waitForResponse(r => /\/dyn\/check\/section\//.test(r.url()), { timeout: 20_000 });
async function open(at: Place): Promise<Page> {
  const p = await kit.open(1280, 1000), done = checked(p);
  await visit(p, `${EDITOR}/admin/leadgen/sections/${at.section}/edit?quote_id=${at.id}&funnel=${at.funnel}`);
  await p.locator("[data-outline-row=part]").first().waitFor(); await done; await p.waitForTimeout(500);
  return p;
}
/** The lines of Checks, asked for again so that they speak of what is stored now. */
async function checks(p: Page): Promise<string[]> {
  const panel = p.locator("[data-studio-check-panel]");
  await until(p, panel, () => click(p, "[data-studio-validation-chip]"));
  const done = checked(p); await click(p, "[data-check-again]"); await done; await p.waitForTimeout(700);
  return (await panel.locator("li").allInnerTexts()).map(t => t.replace(/\s+/g, " ").trim());
}
const dead = (lines: string[]) => lines.filter(l => GONE.test(l));
async function afresh(at: Place): Promise<string[]> { const p = await open(at), l = await checks(p); await p.context().close(); return l; }
async function save(p: Page, at: Place): Promise<number> {
  const came = p.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(`/sections/${at.section}`));
  await click(p, "#lg-section-save");
  return (await came).status();
}
const NAMES: Record<string, RegExp[]> = { answer: [/Which size/, /Small one/], button: [/Tell me more/], link: [/Read the terms here/] };
function names(c: Case, when: string, lines: string[], want: string[]) {
  const d = dead(lines); c.note(`${when}: ${d.map(l => `"${l}"`).join(", ") || "no line"}`);
  c.is(`${when}: lines about a deleted target`, d.length, want.length);
  for (const [k, words] of Object.entries(NAMES)) c.is(`${when}: a line names the ${k}`, d.some(l => words.every(w => w.test(l))), want.includes(k));
}
const row = (p: Place) => kit.database.prepare("SELECT headline_text AS h, content_json AS c FROM leadgen_sections WHERE public_id = ?").get(p.section) as Obj;

/** Opens the part and chooses the new target in its panel. */
const CHOOSE: Record<string, (p: Page, at: Place) => Promise<void>> = {
  async answer(p, at) {
    const s = p.locator('[data-insp-entry=part-choice] select[aria-label="Goes to, Small one"]');
    await until(p, s, async () => { await part(p, /Choice/); if (!await s.isVisible()) await p.locator("[data-insp-entry=part-choice] summary").filter({ hasText: /^After$/, visible: true }).first().click({ timeout: 2000 }); });
    await pick(p, s, at.spare);
  },
  async button(p, at) { const s = p.locator("#l4-popup").filter({ visible: true }).first(); await until(p, s, async () => {
    await part(p, /Button/); if (!await s.isVisible()) await p.locator("[data-insp-entry=part-button] summary").filter({ hasText: /^Settings for the chosen action$/, visible: true }).first().click({ timeout: 2000 }); });
    await pick(p, s, at.three); },
  async link(p, at) {
    const s = p.locator("[data-insp-entry=part-text] select[data-l2=link-popup]");
    await until(p, s, async () => { await part(p, /Text/); if (!await s.isVisible()) await p.locator("[data-insp-entry=part-text] summary").filter({ hasText: /^Linked words$/, visible: true }).first().click({ timeout: 2000 }); });
    await pick(p, s, at.three);
  },
};
const part = async (p: Page, name: RegExp) => { await p.locator("[data-outline-row=part]").filter({ hasText: name }).first().click({ timeout: 2000 }); await click(p, '[data-insp-tab-btn="Content"]'); };
/** The list of targets is filled when it is opened. */
async function pick(p: Page, s: ReturnType<Page["locator"]>, id: string) {
  await s.focus(); await s.click().catch(() => {});
  await s.locator(`option[value="${id}"]`).waitFor({ state: "attached" }); await s.selectOption(id); await p.waitForTimeout(300);
}

describe.skipIf(!hasSqlite)("T03.3 A link to a deleted screen or pop-up", () => {
  beforeAll(async () => { kit = await openKit(); }, T);
  afterAll(async () => { await kit?.close(); });

  it("row 1: the headline is changed and saved; Checks names each of the three", () => run("T03.3 row 1", async c => {
    const at = await gone(), content = row(at).c, p = await open(at), box = p.locator("#lg-section-headline");
    await until(p, box, () => click(p, "[data-outline-row=section]"));
    await typeOver(p, box, "Another start");
    c.is("the save", await save(p, at), 200);
    c.is("stored", [row(at).h, JSON.parse(row(at).c).components.map((x: Obj) => x.props.dyn)], ["Another start", JSON.parse(content).components.map((x: Obj) => x.props.dyn)]);
    await p.context().close();
    const again = await open(at), box2 = again.locator("#lg-section-headline");
    await until(again, box2, () => click(again, "[data-outline-row=section]"));
    c.is("the headline after a reload", await box2.inputValue(), "Another start");
    names(c, "Checks", await checks(again), ["answer", "button", "link"]);
    await again.context().close();
  }), T);

  const UNKNOWN = "lgs_01ZZZZZZZZZZZZZZZZZZZZZZZZ";
  const set = async (c: Case, at: Place, to: To) => {
    const before = JSON.stringify(row(at)), res = await kit.ask(`${API}/sections/${at.section}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ content_json: JSON.stringify({ components: parts(to) }) }) });
    const text = await res.text(), said = Object.values((JSON.parse(text).fields ?? {}) as Obj).map(String).join(" + ");
    c.note(`${res.status} "${said || text.slice(0, 160)}"`);
    c.is("status", res.status, 400);
    c.ok("no sentence says the target doesn't exist", /screen|target|pop-up/i.test(said) && /exist|deleted|found|choose/i.test(said), said);
    c.is("the store changed", JSON.stringify(row(at)) === before, true);
  };
  it("row 2: the answer is newly set to a target that never existed", () => run("T03.3 row 2 never existed", async c => { const at = await place(); await set(c, at, { answer: UNKNOWN, button: at.one, link: at.two }); }), T);
  it("row 2: from no target to a deleted one", () => run("T03.3 row 2 deleted", async c => { const at = await place(["button"]); await takeAway(at); await set(c, at, { answer: at.target, button: at.one }); }), T);
  it("row 2: the older deleted ones stay, the answer is newly set to an unknown one", () => run("T03.3 row 2 beside older ones", async c => { const at = await gone(); await set(c, at, { answer: UNKNOWN, button: at.one, link: at.two }); }), T);
  // An edge the page doesn't speak of.
  it("row 2, edge: another answer is newly set to the deleted target its neighbour holds", () => run("T03.3 row 2 edge neighbour's target", async c => { const at = await gone(); await set(c, at, { answer: at.target, big: at.target, button: at.one, link: at.two }); }), T);

  for (const which of ["answer", "button", "link"]) it(`row 3: a new target for the ${which}, chosen in the panel`, () => run(`T03.3 row 3 ${which}`, async c => {
    const at = await gone(), p = await open(at);
    await CHOOSE[which]!(p, at);
    c.is("the save", await save(p, at), 200);
    c.ok("the new target isn't stored", row(at).c.includes(which === "answer" ? at.spare : at.three));
    await p.context().close();
    names(c, "after a reload", await afresh(at), ["answer", "button", "link"].filter(k => k !== which));
  }), T);

  it("row 4: targets that exist", () => run("T03.3 row 4 exist", async c => { const at = await place(); names(c, "Checks", await afresh(at), []); }), T);
  it("row 4: no targets", () => run("T03.3 row 4 none", async c => { const at = await place([]); names(c, "Checks", await afresh(at), []); }), T);
  it("row 4: targets that are archived, not deleted", () => run("T03.3 row 4 archived", async c => {
    const at = await place();
    for (const id of [at.target, at.one, at.two]) await kit.send("PATCH", `/sections/${id}`, { status: "archived" });
    const lines = await afresh(at); c.note(`all lines: ${lines.length}`); names(c, "Checks", lines, []);
  }), T);
});
