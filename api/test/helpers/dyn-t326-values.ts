import type { Page } from "playwright";
import { editSection, type Stage, type Tab, type Obj } from "./t39-stage";
import { plus, pick, seen, stored as content } from "../dyn-t225-page";
import { equal, frame, settle } from "./dyn-t326-destination";
import { panel, heading } from "./dyn-t156-title";

export type Box = "Title" | "Subtitle" | "Text";
export const boxes: Box[] = ["Title", "Subtitle", "Text"];
export const names = ["Device type", "City", "Today", "Motivation"];
export interface At { section: string; quote?: string }
let made = 0;
export async function place(stage: Stage, alone = false): Promise<At> {
  const next = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
  const parts = [{ type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
    { type: "Subheadline", question_id: "subtitle", bind: "section_subheadline" },
    { type: "TextBlock", question_id: "words", props: { role: "body", text: "Own words" } }, next];
  if (alone) return { section: await stage.section("Separate " + ++made, parts,
    { headline_text: "Your plan", subheadline_text: "Made for you", vertical: "life" }) };
  const q = await stage.quote("Values " + ++made, [
    { headline: "Goal", parts: [{ type: "ButtonAnswerGroup", question_id: "q_motivation",
      question_key: "motivation", internal_field: "motivation", answer_type: "enum", required: true,
      props: { label: "Motivation", auto_advance: false },
      choices: [{ label: "Health", value: "health", analytics_id: "motivation_health" },
        { label: "Fun", value: "fun", analytics_id: "motivation_fun" }] }, { ...next, question_id: "b1" }] },
    { headline: "Your plan", parts }]);
  const section = q.sections[1]!;
  await stage.send("PATCH", "/sections/" + section, { subheadline_text: "Made for you" });
  return { section, quote: q.id };
}
export const scope = (p: Page, box: Box) => p.locator((box === "Text" ? "[data-insp-entry=part-text]" : panel) + ":visible").first();
const selector = (box: Box) => box === "Title" ? heading : "#lg-section-subheadline";
export const field = (p: Page, box: Box) => box === "Text"
  ? scope(p, box).locator("textarea:visible,[data-l1-variable-field]:visible").first() : p.locator(selector(box));
export const layer = (p: Page, box: Box) => p.locator("[data-outline-row=part]:visible")
  .filter({hasText: box === "Text" ? /Own words/ : box === "Title" ? /Your plan|\bTitle\b/ : /Made for you|Subtitle/}).first();
export async function select(p: Tab, box: Box) {
  if (box === "Text") await layer(p, box).click();
  else await p.locator("[data-outline-row=section]:visible").first().click();
  const contentTab = scope(p, box).locator("[data-insp-tab-btn=Content]:visible").first();
  if (await contentTab.getAttribute("aria-selected") !== "true") await contentTab.click();
  await field(p, box).waitFor();
  await settle(p);
}
export async function load(p: Tab, at: At, box: Box) {
  await p.goto("about:blank");
  await p.goto(editSection(at.section, at.quote));
  await p.locator("[data-outline-row=part]:visible").first().waitFor();
  await p.waitForTimeout(1200);
  await select(p, box);
}
export async function start(s: Stage, width: number, at: At, box: Box, before?: (p: Tab) => Promise<void>) {
  const p = await s.open(width, width === 390 ? 844 : 900);
  try { await before?.(p); await load(p, at, box); return p; }
  catch (e) { await p.context().close(); throw e; }
}
export const toggle = (p: Page) => p.locator("[data-bound-toggle=section_headline]:visible").first();
export const on = (p: Page) => toggle(p).evaluate((e: any) => e.matches("input") ? e.checked : e.getAttribute("aria-checked") === "true");
export async function pair(p: Tab, box: Box, format = false) {
  if (box === "Text") return format
    ? scope(p, box).locator("button:visible").filter({hasText:/^\s*Format\s*$/}).first() : plus(p);
  const bottom = (await field(p, box).boundingBox())!;
  const buttons = scope(p, box).locator("button:visible").filter({hasText: format ? /^\s*Format\s*$/ : /^\s*\{\+\}\s*$/});
  const index = await buttons.evaluateAll((es, y) => es.map((e, i) => ({ i, top: e.getBoundingClientRect().top }))
    .filter(b => b.top >= y - 1).sort((a,b) => a.top - b.top)[0]?.i ?? -1, bottom.y + bottom.height);
  if (index < 0) throw Error("No " + (format ? "Format" : "{+}") + " below " + box);
  return buttons.nth(index);
}
export async function windowOf(p: Tab, box: Box) {
  await (await pair(p, box)).click();
  await p.mouse.move(2, 2);
  return seen(p, w => w.rows.length > 0, "Insert a value with its list");
}
export async function add(p: Tab, box: Box, name: string) {
  await field(p, box).press("End");
  const w = await windowOf(p, box);
  const row = w.rows.find(r => r.name === name);
  if (!row) throw Error("Insert a value saw " + w.rows.map(r => r.name).join(", ") + " expected " + name);
  await pick(p, row.name);
  await p.waitForTimeout(1200);
  return row.name;
}
export const settings = (p: Page) => p.locator("[data-l1-span]:visible, div:has(> select[data-p06-format]:visible)");
export async function format(p: Tab, box: Box) {
  await (await pair(p, box, true)).click();
  await settle(p);
  await settings(p).first().waitFor();
}
export const chips = (p: Page, box: Box) => box === "Text"
  ? scope(p, box).locator("[data-l1-box-chips]:visible [data-l1-chip]")
  : p.locator(selector(box) + " ~ [data-l1-box-chips]:visible [data-l1-chip]");
export const previews = (p: Page, box: Box) => box === "Text" ? scope(p, box).locator("[data-l1-preview-for]:visible")
  : p.locator('[data-l1-preview-for="' + selector(box).slice(1) + '"]:visible');
export async function surfaces(p: Tab, box: Box, name: string, when: string) {
  const tag = [box, name, when].join(" ");
  const type = box === "Title" ? "QuestionHeadline" : box === "Subtitle" ? "Subheadline" : "TextBlock";
  const phone = p.frameLocator(frame).locator('[data-component-type="' + type + '"]');
  const read = (a: string[]) => a.map(v => v.replace(/^\{|\}$/g, "").split(/\s*·\s*/)[0]!.trim());
  const rows = await layer(p, box).allInnerTexts();
  const layers = rows.flatMap(v => [...v.matchAll(/\{([^{}]+)\}/g)].map(m => m[1]));
  equal(tag + " Layers " + JSON.stringify(rows), layers, [name]);
  equal(tag + " box", read(await chips(p, box).allTextContents()), [name]);
  equal(tag + " phone " + (await phone.allInnerTexts()).join(), read(await phone.locator("[data-l1-chip]:visible").allTextContents()), [name]);
  const preview = previews(p, box);
  equal(tag + " Shows as " + (await preview.allInnerTexts()).join(), read(await preview.locator("[data-l1-chip]").allTextContents()), [name]);
  await format(p, box);
  equal(tag + " settings", await settings(p).evaluateAll(es => es.map((e: any) =>
    (e.firstChild?.textContent || "").trim())), [name]);
  await layer(p, box).click();
  await settle(p);
  const head = await p.locator("[data-insp-entry^=part-]:visible > .builder-group:visible").allInnerTexts();
  equal(tag + " panel head " + JSON.stringify(head), head.some(h => h.includes(name) && !h.includes("Device (mobile or desktop)")), true);
}
export function stored(stage: Stage, at: At, box: Box) {
  const row = stage.db.prepare("SELECT headline_text,subheadline_text,dyn_json FROM leadgen_sections WHERE public_id=?").get(at.section) as Obj;
  const part = JSON.parse(content(stage, at.section)).components.find((n: Obj) => n.question_id === "words");
  const spans = (box === "Text" ? part.props.dyn?.vars : JSON.parse(row.dyn_json || "{}").vars_section)?.spans ?? {};
  const text = String(box === "Title" ? row.headline_text : box === "Subtitle" ? row.subheadline_text : part.props.text);
  return Array.from(text.matchAll(/\{\{v:(\w+)\}\}/g), m => spans[m[1]!]?.var);
}
export async function saveValue(p: Page) {
  const reload = p.waitForEvent("load", { timeout: 15000 });
  await p.locator("#lg-section-save").click();
  const all = p.getByRole("button", {name:"Save for all", exact:true});
  if (await Promise.race([reload.then(() => false), all.waitFor({timeout:15000}).then(() => true)])) await all.click();
  await reload;
  await p.locator("[data-outline-row=part]:visible").first().waitFor();
}
