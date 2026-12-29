// T03.3: a stored link to a screen or pop-up that was deleted later: other changes are saved, Checks names it. Written from
// the page alone (tasks/T03-tester.md, X107), before any product code of it was read.
// Readings: "the part's own words" are the question's label, the button's label and the text the linked word stands in;
// a line about a deleted target is one that says it no longer exists, is deleted, missing or gone.
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { click as pressControl, run, typeOver, until, visit, type Case } from "./helpers/dyn-t03-rows";

// T115 groups the current controls. Keep the failed selector in the first
// line because the shared row reporter prints only that line.
async function click(p: Page, selector: string) {
  try { await pressControl(p, selector); }
  catch (error) {
    throw new Error(selector + " " + String(error).replace(/\s+/g, " ").slice(0, 650));
  }
}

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
  async button(p, at) { await popupTarget(p, "b", "button", "select[data-l4=popup]", at.three); },
  async link(p, at) { await popupTarget(p, "t", "text", "select[data-l2=link-popup]", at.three); },
};
// T115 nests the destination rows in Content. Open their closed groups from the outside in.
async function popupTarget(p: Page, qid: string, kind: string, selector: string, id: string) {
  await click(p, `[data-outline-qid="${qid}"] [data-outline-row=part]`);
  const entry = p.locator(`[data-insp-entry="part-${kind}"]:visible`);
  await entry.locator('[data-insp-tab-btn="Content"]').click();
  const content = entry.locator('[data-insp-tab="Content"]');
  const target = content.locator(selector);
  await until(p, target, async () => {
    await content.locator("details:not([open])").filter({ has: p.locator(selector) })
      .locator(":scope > summary:visible").first().click({ timeout: 2000 });
  });
  await pick(p, target, id);
}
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

  /* ---------- second tester: several answers of one question, their screens deleted ---------- */

  // An older answer without an ID: every save asks for that ID whatever its screens are (a rule of its own, seen on the base), so
  // the ID is typed in the same save as the change.
  // An answer's own ID is what the panel calls "Analytics ID" (analytics_id); go_to holds the screens by the answer's saved value.
  type Answer = [label: string, to: string | null, id?: string | null];
  const slug = (l: string) => l.toLowerCase().replace(/ /g, "_");
  const asked = (answers: Answer[]): Obj[] => {
    const go = Object.fromEntries(answers.filter(a => a[1]).map(a => [slug(a[0]), a[1]]));
    return [{ type: "ButtonAnswerGroup", question_id: "q_size", question_key: "size", internal_field: "size", answer_type: "enum", required: true, props: { label: PARTS.answer, auto_advance: false, dyn: { after_answer: { then: "go_to", go_to: go } } },
      choices: answers.map(([label, , id]) => ({ label, value: slug(label), ...(id !== null && { analytics_id: id ?? `size_${slug(label)}` }) })) }, { type: "ContinueButton", question_id: "b", props: { label: PARTS.button } }];
  };
  interface Asked extends Place { x: string; y: string; answers: Answer[] }
  const LABELS = ["Small one", "Middle one", "Big one"];
  /** Small and Big hold screens that are deleted, Middle one that exists. */
  async function several(how: { same?: boolean; noId?: boolean; only?: boolean; idIsValue?: boolean; middle?: null; alive?: boolean } = {}): Promise<Asked> {
    const n = ++made, q = await kit.quote(`Several ${n}`, [{ headline: "Start", parts: plain("Start") }, ...["Spare", "First target", "Second target"].map(h => ({ headline: h, parts: plain(h) }))]);
    const [section, spare, x, y] = q.sections as [string, string, string, string];
    const answers: Answer[] = [[LABELS[0]!, x], [LABELS[1]!, how.middle === null ? null : spare], [LABELS[2]!, how.only ? null : how.same ? x : y]];
    if (how.idIsValue) for (const x of answers) x[2] = slug(x[0]);
    await kit.send("PATCH", `/sections/${section}`, { content_json: JSON.stringify({ components: asked(answers) }) });
    if (how.noId) { for (const a of answers) a[2] = null; kit.database.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: asked(answers) }), section); }
    const all = { id: q.id, funnel: q.funnel, variant: q.variant, section, spare, target: x, one: "", two: "", three: "", x, y, answers };
    if (how.alive) return all;
    await kit.send("PUT", `/variants/${q.variant}`, { sections: [section, spare].map((id, position) => ({ section_id: (kit.database.prepare("SELECT id FROM leadgen_sections WHERE public_id = ?").get(id) as Obj).id, position })) });
    for (const id of [x, y]) await kit.send("DELETE", `/sections/${id}`);
    if ((kit.database.prepare("SELECT COUNT(*) AS n FROM leadgen_sections WHERE public_id IN (?, ?)").get(x, y) as Obj).n) throw new Error("set-up: the screens are still stored");
    return all;
  }
  /** The stored answers, each with the screen it goes to. */
  const goes = (at: Place) => { const q = JSON.parse(row(at).c).components[0]; return q.choices.map((a: Obj) => [a.label, q.props.dyn?.after_answer?.go_to?.[a.value] ?? null]); };
  function once(c: Case, lines: string[], want: string[], not: string[]) {
    const d = dead(lines), all = d.join("\n"); c.note(`Checks: ${d.map(l => `"${l}"`).join(", ") || "no line"}`);
    for (const l of want) c.is(`Checks: times it names "${l}"`, all.split(l).length - 1, 1);
    for (const l of not) c.is(`Checks: times it names "${l}"`, all.split(l).length - 1, 0);
  }
  const LABEL = "[data-insp-entry=part-choice] [data-choice-field=label]";
  const answersPanel = (p: Page) => until(p, p.locator(LABEL).first(), () => part(p, /Choice/));
  const headline = async (p: Page) => { const box = p.locator("#lg-section-headline"); await until(p, box, () => click(p, "[data-outline-row=section]")); await typeOver(p, box, "Another start"); };
  const more = (p: Page, i: number) => p.locator("[data-insp-entry=part-choice] summary").filter({ hasText: /^More$/, visible: true }).nth(i).click({ timeout: 2000 });
  const ids = async (p: Page) => {
    await answersPanel(p);
    for (const i of [0, 1, 2]) { const box = p.locator("[data-choice-field=analytics_id]").nth(i); await until(p, box, () => more(p, i)); await typeOver(p, box, `size_new_${i}`); }
  };
  const move = async (p: Page) => { // Small one down, then Big one up: Middle, Big, Small
    await answersPanel(p); await p.locator('[data-choice-row-move="down"]').nth(0).click(); await p.waitForTimeout(300); await p.locator('[data-choice-row-move="up"]').nth(2).click(); await p.waitForTimeout(300);
  };
  const [S, M, B] = LABELS as [string, string, string];
  const removeMiddle = async (p: Page) => {
    await answersPanel(p); const gone = p.locator("[data-choice-remove]").nth(1);
    await until(p, gone, () => more(p, 1)); await gone.click(); await p.waitForTimeout(300);
  };
  type Do = [name: string, how: Parameters<typeof several>[0], act: (p: Page, at: Asked) => Promise<void>, stored: (at: Asked) => Answer[], named: string[]];
  const saved: Do[] = [
    ["the headline", {}, headline, at => [[S, at.x], [M, at.spare], [B, at.y]], [S, B]],
    ["the headline, both hold the same deleted screen", { same: true }, headline, at => [[S, at.x], [M, at.spare], [B, at.x]], [S, B]],
    ["answers moved down and up", {}, move, at => [[M, at.spare], [B, at.y], [S, at.x]], [S, B]],
    ["answers moved, both hold the same deleted screen", { same: true }, move, at => [[M, at.spare], [B, at.x], [S, at.x]], [S, B]],
    ["an answer's label", {}, async p => { await answersPanel(p); await typeOver(p, p.locator(LABEL).nth(0), "Tiny one"); }, at => [["Tiny one", at.x], [M, at.spare], [B, at.y]], ["Tiny one", B]],
    ["the answer in between removed, no screen of its own", { middle: null }, removeMiddle, at => [[S, at.x], [B, at.y]], [S, B]],
    ["the answer in between removed, it goes to an existing screen; no screen was deleted", { alive: true }, removeMiddle, at => [[S, at.x], [B, at.y]], []],
    ["the answer in between removed, it goes to an existing screen", {}, removeMiddle, at => [[S, at.x], [B, at.y]], [S, B]],
    ["an answer added that goes to an existing screen", {}, async (p, at) => {
      await answersPanel(p); await click(p, "#lg-choice-add"); await p.locator(LABEL).nth(3).waitFor(); await typeOver(p, p.locator(LABEL).nth(3), "Added one"); await p.keyboard.press("Tab"); await p.waitForTimeout(300);
      await click(p, "[data-outline-row=section]"); await answersPanel(p); // the list under After is drawn when the part is opened
      const s = p.locator('[data-insp-entry=part-choice] select[aria-label="Goes to, Added one"]');
      await until(p, s, () => p.locator("[data-insp-entry=part-choice] summary").filter({ hasText: /^After$/, visible: true }).first().click({ timeout: 2000 })); await pick(p, s, at.spare);
    }, at => [[S, at.x], [M, at.spare], [B, at.y], ["Added one", at.spare]], [S, B]],
    ["the headline, answers without an ID", { noId: true }, async p => { await ids(p); await headline(p); }, at => [[S, at.x], [M, at.spare], [B, at.y]], [S, B]],
    ["answers moved, answers without an ID", { noId: true }, async p => { await ids(p); await move(p); }, at => [[M, at.spare], [B, at.y], [S, at.x]], [S, B]],
  ];
  for (const [name, how, act, want, named] of saved) it(`more, saved in the editor: ${name}`, () => run(`T03.3 more D editor: ${name}`, async c => {
    const at = await several(how), p = await open(at);
    await act(p, at);
    const came = p.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(`/sections/${at.section}`)); await click(p, "#lg-section-save");
    const res = await came; if (!res.ok()) c.note(`refused: ${(await res.text()).slice(0, 300)}`);
    c.is("the save", res.status(), 200); await p.context().close();
    c.is("stored", goes(at), want(at)); if (/headline/.test(name)) c.is("the headline", row(at).h, "Another start");
    once(c, await afresh(at), named, [S, M, B, "Added one"].filter(l => !named.includes(l)));
  }), T);

  const patch = async (at: Asked, answers: Answer[], h?: string) => {
    const res = await kit.ask(`${API}/sections/${at.section}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...(h && { headline_text: h }), content_json: JSON.stringify({ components: asked(answers) }) }) }), text = await res.text();
    return { status: res.status, said: Object.values((JSON.parse(text).fields ?? {}) as Obj).map(String).join(" + ") || (res.ok ? "" : text.slice(0, 160)) };
  };
  // The same by request; the older answers get their IDs in this same save.
  for (const noId of [false, true]) it(`more, saved by request: headline, moved, removed, added, ${noId ? "older ones without IDs" : "with IDs"}`, () => run(`T03.3 more D request, ${noId ? "older ones without IDs" : "with IDs"}`, async c => {
    if (noId) { const at = await several({ noId }), r = await kit.ask(`${API}/sections/${at.section}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ headline_text: "Alone" }) }); c.note(`the headline without the IDs: ${r.status} ${(await r.text()).slice(0, 170)}`); }
    const id = undefined, named = (a: Answer[]): Answer[] => a.map(([l, to]) => [l, to]);
    for (const [name, make] of [["headline", (a: Answer[]) => a], ["moved", (a: Answer[]) => [a[2], a[0], a[1]]], ["one removed", (a: Answer[]) => [a[0], a[2]]], ["one added", (a: Answer[], at: Asked) => [["Added one", at.spare, id], ...a]]] as [string, (a: Answer[], at: Asked) => Answer[]][]) {
      const at = await several({ noId }), next = make(named(at.answers), at), r = await patch(at, next, "Another start");
      c.note(`${name} ${r.status}${r.said && ` "${r.said}"`}`); c.is(`${name}: status`, r.status, 200); c.is(`${name}: stored`, goes(at), next.map(a => [a[0], a[1]]));
    }
  }), T);
  for (const noId of [false, true]) for (const [name, make] of [
    ["answer 2 newly set to it", (a, at) => [a[0], a[1], [B, at.x, a[2]![2]]]], ["taken from answer 1 and given to answer 2", (a, at) => [[S, null, a[0]![2]], a[1], [B, at.x, a[2]![2]]]],
    ["an added answer set to it", (a, at) => [...a, ["Added one", at.x, undefined]]], ["answer 2 newly set to it and moved to the top", (a, at) => [[B, at.x, a[2]![2]], a[0], a[1]]],
  ] as [string, (a: Answer[], at: Asked) => Answer[]][]) it(`more, refused: answer 1 holds a deleted screen, ${name}, ${noId ? "older ones without IDs" : "with IDs"}`, () => run(`T03.3 more D refused: ${name}, ${noId ? "older ones without IDs" : "with IDs"}`, async c => {
    const at = await several({ only: true, noId }), before = JSON.stringify(row(at)), r = await patch(at, make(at.answers.map(([l, to]) => [l, to]), at));
    c.note(`${r.status} "${r.said}"`); c.is("status", r.status, 400);
    c.ok("no sentence says the target doesn't exist", /screen|target|pop-up/i.test(r.said) && /exist|deleted|found|choose/i.test(r.said), r.said);
    c.is("the store changed", JSON.stringify(row(at)) === before, true);
  }), T);

  // Second repair: the answer's own ID is changed, nothing else. Its saved value stays, so it is the same answer.
  for (const idIsValue of [true, false]) it(`more, saved by request: only the Analytics ID of the answer with a deleted screen, ${idIsValue ? "the same word as its value" : "another word"}`, () => run(`T03.3 more E request only the ID, ${idIsValue ? "ID = value" : "ID other than value"}`, async c => {
    const at = await several({ idIsValue }), next = at.answers.map(([l, to, id], i) => [l, to, i ? id : "another_id"] as Answer), r = await patch(at, next);
    c.note(`${r.status} "${r.said}"`); c.is("status", r.status, 200); c.is("stored", goes(at), next.map(a => [a[0], a[1]]));
    c.is("the ID", JSON.parse(row(at).c).components[0].choices[0].analytics_id, "another_id");
  }), T);
  it("more, saved in the editor: only the Analytics ID of the answer with a deleted screen", () => run("T03.3 more E editor only the ID", async c => {
    const at = await several({ idIsValue: true }), p = await open(at), box = p.locator("[data-choice-field=analytics_id]").nth(0);
    await answersPanel(p); await until(p, box, () => more(p, 0)); await typeOver(p, box, "another_id"); await p.keyboard.press("Tab"); await p.waitForTimeout(300);
    c.is("the save", await save(p, at), 200); await p.context().close();
    c.is("stored", [goes(at), JSON.parse(row(at).c).components[0].choices[0].analytics_id], [at.answers.map(a => [a[0], a[1]]), "another_id"]);
    once(c, await afresh(at), [S, B], [M]);
  }), T);
  it("more, refused: answer 1 gets another ID and answer 2 is newly set to its deleted screen", () => run("T03.3 more E refused beside a new ID", async c => {
    const at = await several({ only: true, idIsValue: true }), before = JSON.stringify(row(at)), r = await patch(at, [[S, at.x, "another_id"], at.answers[1]!, [B, at.x, at.answers[2]![2]]]);
    c.note(`${r.status} "${r.said}"`); c.is("status", r.status, 400); c.ok("no sentence", /screen/i.test(r.said) && /exist|deleted/i.test(r.said), r.said); c.is("the store changed", JSON.stringify(row(at)) === before, true);
  }), T);
});
