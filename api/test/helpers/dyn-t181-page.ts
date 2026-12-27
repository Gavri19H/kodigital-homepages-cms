// T181: an answer that sets something is removed. All words and finders of the two test files, by what a person sees, and the fresh
// place with the four answers of every trial (adapted from T03 K2). Written from the page of the task (tasks/T181-tester.md) alone.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { EDITOR, openStage, type Obj, type Stage, type Tab } from "./t39-stage";
import { pick } from "./t41-stage";
import { picture } from "./cms-design";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES; // before cms-design writes its first picture
export type { Stage, Tab, Obj, Page, Locator };

/* ---------- the place: a question with four answers, the first three each to a screen of its own ---------- */

export type Answer = { label: string; value: string; id: string; to: string | null };
export type Sets = Record<string, { var: string; value: string }[]>;
export interface Place { id: string; funnel: string; section: string; next: string; answers: Answer[]; sets: Sets }
export const VARS: Record<string, string> = { "Price country": "ready:price_country", Country: "ready:visitor_country", Currency: "ready:price_currency", Plan: "ready:price_plan", Label: "ready:answer_label" };
export const set = (name: string, value: string) => ({ var: VARS[name]!, value });
export const SETS: Sets = { val_red: [set("Price country", "GB")], val_green: [set("Price country", "DE"), set("Label", "Leaf")], val_grey: [set("Currency", "EUR")] };
const HEADS = ["Next screen", "Alpha screen", "Beta screen", "Gamma screen"];
const plain = (n: string): Obj[] => [{ type: "TextBlock", question_id: "x", props: { role: "body", text: `Text of ${n}` } }, { type: "ContinueButton", question_id: "y", props: { label: "Continue" } }];
const question = (answers: Answer[], sets: Sets): Obj[] => [
  { type: "ButtonAnswerGroup", question_id: "q_one", question_key: "one", internal_field: "one", answer_type: "enum", required: true,
    props: { label: "Which one suits you", auto_advance: false, dyn: { after_answer: { then: "go_to", go_to: Object.fromEntries(answers.filter(a => a.to).map(a => [a.value, a.to])) },
      ...(Object.keys(sets).length ? { answer_sets: sets } : {}) } },
    choices: answers.map(({ label, value, id }) => ({ label, value, analytics_id: id })) },
  { type: "ContinueButton", question_id: "b", props: { label: "Continue" } }];

export const stageAt = (width: number) => openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true, hasTouch: width === 390 });
let made = 0;
export async function place(s: Stage, sets: Sets = SETS): Promise<Place> {
  const q = await s.quote(`Four ${++made}`, [{ headline: "Start", parts: plain("Start") }, ...HEADS.map(h => ({ headline: h, parts: plain(h) }))]);
  const [section, next, a, b, g] = q.sections as [string, string, string, string, string];
  const answers: Answer[] = [{ label: "Red one", value: "val_red", id: "id_red", to: a }, { label: "Green one", value: "val_green", id: "id_green", to: b },
    { label: "Blue one", value: "val_blue", id: "id_blue", to: g }, { label: "Grey one", value: "val_grey", id: "id_grey", to: null }];
  await s.send("PATCH", `/sections/${section}`, { content_json: JSON.stringify({ components: question(answers, sets) }) });
  return { id: q.id, funnel: q.funnel, section, next, answers, sets };
}
/** The stored question. */
export const row = (s: Stage, at: Place): Obj => s.stored(at.section)[0]!;

/* ---------- finders ---------- */

export const visible = (area: Page | Locator, css: string) => area.locator(css).filter({ visible: true });
export const standing = async (p: Page) => (await p.locator("body").innerText()).replace(/\s*\n\s*/g, " | ").slice(0, 1500);
export async function there(what: string, item: Locator, timeout = 6000): Promise<Locator> {
  try { await item.first().waitFor({ timeout }); }
  catch { throw new Error(`${what} doesn't stand there. The page reads: ${await standing(item.page())}`); }
  return item.first();
}
export const frame = (p: Page) => p.evaluate("document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))))");
export function keep(name: string, text: string) {
  const dir = process.env.DESIGN_PICS;
  if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), text); }
}
/** The picture; a screen without Inter is pictured all the same and the reason is given back. */
export async function shoot(p: Page, name: string): Promise<string | null> {
  try { await picture(p, name); return null; }
  catch (error) {
    const dir = process.env.DESIGN_PICS;
    if (dir) { mkdirSync(dir, { recursive: true }); await p.screenshot({ path: join(dir, `${name}-${p.viewportSize()!.width}.png`) }); }
    return (error as Error).message;
  }
}

export const PANEL = "[data-insp-entry=part-choice]";
export async function openAt(s: Stage, at: Place, width: number): Promise<Tab> {
  const p = await s.open(width, width === 390 ? 844 : 900) as Tab;
  await p.goto(`${EDITOR}/admin/leadgen/sections/${at.section}/edit?quote_id=${at.id}&funnel=${at.funnel}`);
  await pick(p, "q_one");
  await there("The label of the first answer", visible(p, `${PANEL} [data-choice-field=label]`));
  await frame(p);
  return p;
}
