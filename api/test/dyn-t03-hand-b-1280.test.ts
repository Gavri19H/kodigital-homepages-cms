// T03 K2: an answer that goes to a screen can be removed. Written from the page alone (tasks/T03-tester-2.md), before any
// product code of it was read. "Goes to" stands in the answer part's panel under After; Remove under the answer's own More.
// An answer without a screen of its own goes to the next screen.
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, EDITOR, VISITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { click, run, texts, until, visit, type Case } from "./helpers/dyn-t03-rows";

let kit: Awaited<ReturnType<typeof openKit>>;
const shot = async (p: Page, name: string, sel?: string) => { if (sel) await p.locator(sel).filter({ visible: true }).first().evaluate((e: any) => e.scrollIntoView({ block: "center" })).catch(() => {}); await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.HAND_PICTURES}/${name}-1280.png` }); };
const T = 180_000, PANEL = "[data-insp-entry=part-choice]", QUESTION = "Which one suits you";
const HEADS = ["Next screen", "Alpha screen", "Beta screen", "Gamma screen"] as const;

/* ---------- a question with four answers, the first three each to a screen of its own ---------- */

type Answer = [label: string, value: string, id: string, to: string | null];
interface Place { id: string; funnel: string; section: string; next: string; answers: Answer[] }
const question = (answers: Answer[], more: Obj = {}): Obj[] => [
  { type: "ButtonAnswerGroup", question_id: "q_one", question_key: "one", internal_field: "one", answer_type: "enum", required: true,
    props: { label: QUESTION, auto_advance: false, dyn: { after_answer: { then: "go_to", go_to: { ...Object.fromEntries(answers.filter(a => a[3]).map(a => [a[1], a[3]])), ...more } } } },
    choices: answers.map(([label, value, analytics_id]) => ({ label, value, analytics_id })) },
  { type: "ContinueButton", question_id: "b", props: { label: "Continue" } }];
const plain = (n: string): Obj[] => [{ type: "TextBlock", question_id: "x", props: { role: "body", text: `Text of ${n}` } }, { type: "ContinueButton", question_id: "y", props: { label: "Continue" } }];
let made = 0;
async function place(): Promise<Place> {
  const q = await kit.quote(`Four ${++made}`, [{ headline: "Start", parts: plain("Start") }, ...HEADS.map(h => ({ headline: h, parts: plain(h) }))]);
  const [section, next, a, b, g] = q.sections as [string, string, string, string, string];
  const answers: Answer[] = [["Red one", "val_red", "id_red", a], ["Green one", "val_green", "id_green", b], ["Blue one", "val_blue", "id_blue", g], ["Grey one", "val_grey", "id_grey", null]];
  await kit.send("PATCH", `/sections/${section}`, { content_json: JSON.stringify({ components: question(answers) }) });
  return { id: q.id, funnel: q.funnel, section, next, answers };
}
const row = (at: Place) => (kit.database.prepare("SELECT content_json AS c FROM leadgen_sections WHERE public_id = ?").get(at.section) as Obj).c as string;
const inStore = (at: Place): Answer[] => { const q = JSON.parse(row(at)).components[0], go = q.props.dyn?.after_answer?.go_to ?? {}; return q.choices.map((a: Obj) => [a.label, a.value, a.analytics_id, go[a.value] ?? null]); };

/* ---------- the editor ---------- */

async function open(at: Place): Promise<Page> {
  const p = await kit.open(1280, 1000);
  await visit(p, `${EDITOR}/admin/leadgen/sections/${at.section}/edit?quote_id=${at.id}&funnel=${at.funnel}`);
  await p.locator("[data-outline-row=part]").first().waitFor(); await p.waitForTimeout(1000);
  await answersPanel(p);
  return p;
}
const answersPanel = (p: Page) => until(p, p.locator(`${PANEL} [data-choice-field=label]`).first(), async () => {
  await p.locator("[data-outline-row=part]").filter({ hasText: /Choice/ }).first().click({ timeout: 2000 }); await click(p, '[data-insp-tab-btn="Content"]'); });
const labels = (p: Page) => p.locator(`${PANEL} [data-choice-field=label]`).evaluateAll((l: any[]) => l.map(e => e.value as string));
async function remove(p: Page, label: string) {
  const i = (await labels(p)).indexOf(label), gone = p.locator(`${PANEL} [data-choice-remove]`).nth(i);
  await until(p, gone, () => p.locator(`${PANEL} summary`).filter({ hasText: /^More$/, visible: true }).nth(i).click({ timeout: 2000 }));
  await gone.click(); await p.waitForTimeout(400);
  if ((await labels(p)).includes(label)) throw new Error(`set-up: "${label}" still stands in the panel`);
}
const goesTo = (p: Page, label: string) => p.locator(`${PANEL} select[aria-label="Goes to, ${label}"]`);
async function sendTo(p: Page, label: string, screen: string) {
  await click(p, "[data-outline-row=section]"); await answersPanel(p); // the list under After is drawn when the part is opened
  const s = goesTo(p, label);
  await until(p, s, () => p.locator(`${PANEL} summary`).filter({ hasText: /^After$/, visible: true }).first().click({ timeout: 2000 }));
  await s.focus(); await s.click().catch(() => {}); // the list is filled when it is opened
  await s.locator(`option[value="${screen}"]`).waitFor({ state: "attached" }); await s.selectOption(screen); await p.waitForTimeout(400);
}
async function save(c: Case, p: Page, at: Place) {
  const came = p.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(`/sections/${at.section}`), { timeout: 8000 }).catch(() => null);
  await click(p, "#lg-section-save"); const res = await came;
  c.note(res ? `${res.status()}${res.ok() ? "" : ` ${(await res.text()).slice(0, 260)}`}` : "nothing sent"); c.is("the save", res?.status() ?? null, 200);
}
/** What the editor shows after a reload: every answer's label, saved value, Analytics ID and screen. */
async function shown(at: Place): Promise<Answer[]> {
  const p = await open(at), all = (f: string) => p.locator(`${PANEL} [data-choice-field=${f}]`).evaluateAll((l: any[]) => l.map(e => e.value as string));
  const [l, v, i] = [await all("label"), await all("value"), await all("analytics_id")];
  await until(p, goesTo(p, l[0]!), () => p.locator(`${PANEL} summary`).filter({ hasText: /^After$/, visible: true }).first().click({ timeout: 2000 }));
  const out: Answer[] = [];
  for (const [n, label] of l.entries()) out.push([label, v[n]!, i[n]!, await goesTo(p, label).inputValue() || null]);
  await goesTo(p, l[0]!).evaluate((e: any) => e.scrollIntoView({ block: "center" })); await shot(p, "answers-goes-to"); await p.locator(`${PANEL} [data-choice-field=label]`).first().evaluate((e: any) => e.scrollIntoView({ block: "center" })); await shot(p, "answers"); await p.context().close(); return out;
}
/** Removes answers and saves; the rest has to stand as it was, in the store and after a reload. */
async function removed(c: Case, at: Place, label: string, want: Answer[], beside?: (p: Page) => Promise<void>, first = false) {
  const p = await open(at);
  if (first) await beside?.(p);
  await remove(p, label);
  if (!first) await beside?.(p);
  await save(c, p, at); await p.context().close();
  c.is("stored", inStore(at), want); c.is("the editor after a reload", await shown(at), want);
}
const without = (at: Place, label: string) => at.answers.filter(a => a[0] !== label);

/* ---------- the visitor ---------- */

/** The screen a visitor lands on after this answer, known by its text. */
async function lands(label: string, width: number): Promise<string> {
  const p = await kit.open(width, 900), odd: string[] = [];
  p.on("console", m => { if (m.type() === "error") odd.push(m.text().slice(0, 160)); }); p.on("pageerror", e => { odd.push(String(e).slice(0, 160)); });
  p.on("requestfailed", r => { odd.push(`failed ${r.url().slice(0, 120)}`); });
  try {
    await visit(p, `${VISITOR}/lg`); await p.waitForTimeout(1000);
    await p.getByText(label, { exact: true }).filter({ visible: true }).first().click();
    for (let i = 0; i < 40; i++) { // an answer with a screen goes there by itself; Continue is pressed only while the question still stands
      await p.waitForTimeout(150);
      for (const h of HEADS) if (await p.getByText(`Text of ${h}`, { exact: true }).filter({ visible: true }).count()) { await shot(p, `visitor-lands-${label.replace(" ", "-")}`); return h; }
      if (i === 12 && await p.getByText(label, { exact: true }).filter({ visible: true }).count()) await p.getByText("Continue", { exact: true }).filter({ visible: true }).first().click();
    }
    return `none of the four screens: ${[...new Set([...(await texts(p)), ...odd])].join(" / ").slice(0, 700)}`;
  } finally { await p.context().close(); }
}
async function everyLanding(c: Case, at: Place, want: [string, string][]) {
  kit.live(at);
  for (const width of [1280]) {
    const got: [string, string][] = []; for (const [label] of want) got.push([label, await lands(label, width)]);
    c.is(`where a visitor lands at ${width}`, got, want);
    const p = await kit.open(width, 900); await visit(p, `${VISITOR}/lg`); await p.getByText(want[0]![0], { exact: true }).filter({ visible: true }).first().waitFor();
    await shot(p, "visitor-question"); const seen: string[] = []; for (const [label] of at.answers) if (await p.getByText(label, { exact: true }).filter({ visible: true }).count()) seen.push(label);
    c.is(`the answers a visitor sees at ${width}`, seen, want.map(w => w[0])); await p.context().close();
  }
}

describe.skipIf(!hasSqlite)("T03 K2 An answer that goes to a screen is removed", () => {
  beforeAll(async () => { kit = await openKit(); }, T);
  afterAll(async () => { await kit?.close(); });

  it("the set-up itself: four answers, stored, shown, and where a visitor lands", () => run("T03.K2 set-up", async c => {
    const at = await place(); c.is("stored", inStore(at), at.answers); c.is("the editor", await shown(at), at.answers);
    await everyLanding(c, at, [["Red one", HEADS[1]], ["Green one", HEADS[2]], ["Blue one", HEADS[3]], ["Grey one", HEADS[0]]]);
  }), T);
  for (const [name, label] of [["row 1: the first", "Red one"], ["row 2: the middle one", "Green one"], ["row 2: the last one that goes to a screen", "Blue one"], ["row 3: the fourth, without a screen", "Grey one"]] as const)
    it(name, () => run(`T03.K2 ${name}`, async c => { const at = await place(); await removed(c, at, label, without(at, label)); }), T);

  for (const first of [false, true]) it(`row 4: the first removed, the third's screen changed ${first ? "before" : "after"} it, one save`, () => run(`T03.K2 row 4 screen changed ${first ? "before" : "after"}`, async c => {
    const at = await place(), want = without(at, "Red one").map(a => (a[0] === "Blue one" ? [a[0], a[1], a[2], at.next] : a) as Answer);
    await removed(c, at, "Red one", want, p => sendTo(p, "Blue one", at.next), first);
  }), T);

  it("row 5: the middle one removed, a visitor chooses each of the others", () => run("T03.K2 row 5", async c => {
    const at = await place(), p = await open(at); await remove(p, "Green one"); await shot(p, "just-removed"); await save(c, p, at); await p.waitForTimeout(800); await shot(p, "saved"); await p.context().close(); await shown(at);
    await everyLanding(c, at, [["Red one", HEADS[1]], ["Blue one", HEADS[3]], ["Grey one", HEADS[0]]]);
  }), T);

  for (const beside of [false, true]) it(`row 6: by request, a screen under a saved value that no answer has${beside ? ", an answer removed beside it" : ""}`, () => run(`T03.K2 row 6${beside ? " beside a removal" : ""}`, async c => {
    const at = await place(), before = row(at), answers = beside ? without(at, "Green one") : at.answers;
    const res = await kit.ask(`${API}/sections/${at.section}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ content_json: JSON.stringify({ components: question(answers, { val_nobody: at.next }) }) }) });
    const said = Object.values((JSON.parse(await res.text()).fields ?? {}) as Obj).map(String);
    c.note(`${res.status} "${said.join(" + ")}"`); c.is("status", res.status, 400);
    c.ok("no sentence names the saved value", said.some(t => /val_nobody/.test(t) && /no answer/i.test(t)), said); c.is("the store changed", row(at) === before, true);
  }), T);
});
