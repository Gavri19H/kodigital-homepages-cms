// T142: a refused save of the Event plan. Words and finders by what a person sees, and the fresh Spring draft of every trial
// (adapted from T149 and T140, for Pine alone). The page of the task is the only source of the expected words.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import type { ConnectorsArea } from "../../src/public/leadgen/dynamic/l11/shared/model";
import { EDITOR, openStage, type Tab } from "./t39-stage";
import { openPlace } from "./quote-tabs";
import { picture } from "./cms-design";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES; // before cms-design writes its first picture

export const NOT_SAVED = "Not saved. Try again.", NO_FUNNEL = "Check the funnel.";
export const LIST = EDITOR + "/admin/leadgen/quotes";
const PUT_AREA = /\/dyn\/l11\/quotes\/[^/]+\/connectors$/;
export type Which = "Save" | "Save settings";
export interface Answer { status: number; body: string; type?: string }

export function check(ok: unknown, why: string, seen: unknown): asserts ok {
  if (!ok) throw new Error(why + " — " + JSON.stringify(seen));
}
export const visible = (area: Page | Locator, css: string) => area.locator(css).filter({ visible: true });
export const button = (area: Page | Locator, text: RegExp) =>
  visible(area, "button, a, [role=button], summary, [role=tab], [role=option], [role=menuitem]").filter({ hasText: text });
export const frame = (p: Page) => p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
/** What stands on the page, for the message of a finder that found nothing. */
export const standing = async (p: Page) => (await p.locator("body").innerText()).replace(/\s*\n\s*/g, " | ").slice(0, 1500);
/** Waits for the thing itself; the message says what stood there instead. */
export async function there(what: string, item: Locator, timeout = 6000): Promise<Locator> {
  try { await item.first().waitFor({ timeout }); }
  catch { throw new Error(what + " doesn't stand there. The page reads: " + await standing(item.page())); }
  return item.first();
}
export function keep(name: string, text: string) {
  const dir = process.env.DESIGN_PICS;
  if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), text); }
}

/** The picture; a screen without Inter (or with a wrong refusal) is pictured all the same and the reason is given back. */
export async function shoot(p: Page, name: string): Promise<string | null> {
  try { await picture(p, name); return null; }
  catch (error) {
    const dir = process.env.DESIGN_PICS;
    if (dir) mkdirSync(dir, { recursive: true });
    if (dir) await p.screenshot({ path: join(dir, `${name}-${p.viewportSize()!.width}.png`) });
    const fonts = await p.evaluate("[...document.fonts].map(f => [f.family, f.weight, f.status].join(' ')).slice(0, 12)");
    return `${(error as Error).message} (fonts of the page: ${JSON.stringify(fonts)})`;
  }
}

export const plan = (p: Page) => visible(p, '.lg-qpanel[data-panel="dyn-connectors"]');
const HEADS = "thead th, th[scope=col], [role=columnheader]";
export const grid = (p: Page) => visible(plan(p), "table, [role=table]").filter({ has: visible(p, HEADS).filter({ hasText: /^\s*Moment\b/i }) });
export const start = (p: Page) => button(grid(p), /^\s*Start\s*$/);
const nameBox = (p: Page) => visible(p, "input[name=event]").or(p.getByRole("textbox", { name: /^Event name$/i })).filter({ visible: true });
export const cellOf = (p: Page) => button(p, /^\s*Save cell\s*$/).locator('xpath=ancestor::*[.//input[@name="event"] or .//input[@aria-label="Event name"]][1]');
const fieldName = (cell: Locator) => visible(cell, "[name=field_name]").or(cell.getByRole("textbox", { name: /^Field$/i })).filter({ visible: true });
/** The two buttons of the page: below the table, and right of the tabs. */
export const saveAt = (p: Page, which: Which) => which === "Save" ? visible(p, "[data-l11-save]")
  : p.getByRole("button", { name: /\bSave settings\b/i }).or(visible(p, '[title="Save settings" i]')).filter({ visible: true });

async function settled(p: Page) { await p.evaluate("document.fonts.ready"); await frame(p); }
async function dataTab(p: Page) {
  const tab = visible(p, '[data-insp-screen="scr-event-plan"]');
  for (let n = 0; n < 5 && !await tab.count(); n++) { await openPlace(p, "dyn-connectors"); await tab.waitFor({ timeout: 800 }).catch(() => {}); }
  return there("Data › Event plan", tab);
}
export async function showGrid(p: Page) {
  const tab = await dataTab(p);
  if (!await grid(p).count()) await tab.click();
  await there("The table of the Event plan", grid(p));
  await there("Column Pine", visible(grid(p), HEADS).filter({ hasText: /Pine/i }));
  await there("Moment Funnel started", visible(grid(p), "tbody tr > :first-child, [role=row] > :first-child").filter({ hasText: /Funnel started/i }));
  await settled(p);
}
/** Fixed choices are a bar where they fit, else a list. */
async function choose(cell: Locator, name: RegExp) {
  const bar = button(cell, name), list = visible(cell, "select").filter({ has: cell.page().locator("option").filter({ hasText: name }) });
  await there("Choice " + name, bar.or(list));
  if (await bar.count()) return bar.first().click();
  await list.first().selectOption({ index: await list.first().locator("option").filter({ hasText: name }).evaluate((e: any) => e.index) });
}
export async function openStart(p: Page) {
  if (!await cellOf(p).count()) await (await there("Event Start", start(p))).click();
  return there("The open event", cellOf(p));
}
export async function saveCell(p: Page) {
  await button(cellOf(p), /^\s*Save cell\s*$/).click();
  await nameBox(p).waitFor({ state: "hidden" });
  await there("Event Start", start(p));
  await frame(p);
}

export type Shot = (name: string, p: Page, root: string) => Promise<void>;
const nothing: Shot = async () => {};
/** Puts nick into Start; Save cell keeps it in the page alone. */
export async function applyNick(p: Page, shot: Shot = nothing) {
  const cell = await openStart(p);
  await button(cell, /^\s*\+?\s*Add field\s*$/i).click();
  await (await there("The field's name", fieldName(cell))).fill("nick");
  await choose(cell, /^\s*Variable\s*$/i);
  await (await there("+ Variable", button(cell, /^\s*\+\s*Variable\s*$/i))).click();
  await pickNickname(p, shot);
  await there("Nickname as the picked variable", cell.getByText(/^\s*Nickname\s*$/).filter({ visible: true }));
  await settled(p);
  await shot("data-plan-field", p, "[data-t142-cell]");
  await saveCell(p);
}
async function pickNickname(p: Page, shot: Shot) {
  const entry = visible(p, "button, a, [role=option], [role=menuitem], [role=button], li").filter({ hasText: /^\s*Nickname\b/ });
  await there("Nickname in the list of values", entry);
  await settled(p);
  await shot("data-values", p, "body");
  await entry.first().click();
}
/** Start as a person reads it: its fields, the picked source, the name of the variable. */
export async function readStart(p: Page) {
  const cell = await openStart(p);
  return cell.evaluate((root: any) => {
    const w = globalThis as any, seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1;
    const all = (css: string): any[] => [...root.querySelectorAll(css)].filter(seen), kind = /^(Variable|Fixed value|Event detail)$/;
    const picked = [...all("select").map((e: any) => String(e.selectedOptions[0]?.text ?? "").trim()),
      ...all("button").filter((e: any) => e.getAttribute("aria-pressed") === "true" || w.getComputedStyle(e).backgroundColor === "rgb(27, 58, 92)").map((e: any) => String(e.innerText).trim())];
    const own = (e: any) => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join("").trim();
    return { event: all("input[name=event]").map((e: any) => e.value), fields: all('[name=field_name], input[aria-label="Field"]').map((e: any) => String(e.value)),
      source: picked.filter((t: string) => kind.test(t)), variable: all("*").map(own).filter((t: string) => t === "Nickname") };
  });
}

/** A fresh draft for one trial, opened through the list, with Pine and Start stored and nothing typed. */
export async function spring(width: number, shot: Shot = nothing) {
  const stage = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true, hasTouch: width === 390 });
  try {
    const section = (name: string, more: Record<string, unknown>[] = []) => stage.section(name, [
      { type: "QuestionHeadline", question_id: "title", props: { text: name } },
      { type: "TextBlock", question_id: "line", props: { role: "body", text: name + " text" } }, ...more,
      { type: "ContinueButton", question_id: "go", props: { label: "Continue" } },
    ], { vertical: "life" });
    const welcome = await section("Welcome");
    const details = await section("Details", [{ type: "FreeTextQuestion", question_id: "q_nick", question_key: "nick", internal_field: "nickname",
      answer_type: "string", required: false, props: { label: "Nickname" } }]);
    const quote = await stage.send("POST", "/quotes", { quote_name: "Spring", activity: "quote_funnel", verticals: ["life"], status: "draft" });
    const id = String(quote.public_id), shared = "/quotes/" + id + "/shared-page";
    if (!(await stage.send("GET", shared)).shared_page) await stage.send("POST", shared, {});
    await stage.send("PUT", shared, { slots: [{ kind: "fixed", section_id: welcome }] });
    await stage.pages(quote.funnels[0].variants[0].public_id, [details]);
    const stored = async () => { const a = await stage.send("GET", "/dyn/l11/quotes/" + id + "/connectors") as ConnectorsArea; return { connectors: a.connectors, plan: a.plan }; };

    const p: Tab = await stage.open(width, width === 390 ? 844 : 900);
    p.setDefaultTimeout(6000);
    const asked: string[] = [], puts: { body: string; answered: number | "server" }[] = [], answers: Answer[] = [];
    p.removeAllListeners("dialog"); // every question is dismissed: the person stays on the page
    p.on("dialog", d => { asked.push(d.type()); void d.dismiss().catch(() => {}); });
    await p.route(url => PUT_AREA.test(url.pathname), async route => { // given before the server is asked
      if (route.request().method() !== "PUT") return route.fallback();
      const answer = answers.shift();
      puts.push({ body: route.request().postData() ?? "", answered: answer?.status ?? "server" });
      if (!answer) return route.fallback();
      await route.fulfill({ status: answer.status, headers: { "content-type": answer.type ?? "application/json" }, body: answer.body });
    });
    const fromList = async () => {
      if (p.url() !== LIST) await p.goto(LIST);
      const link = await there("Spring in the list", visible(p, `a[href*="/quotes/${id}/edit"]`));
      await settled(p);
      await shot("funnel-list", p, "body");
      await Promise.all([p.waitForURL(u => u.pathname.endsWith(`/quotes/${id}/edit`), { waitUntil: "load" }), link.click()]);
    };
    const good = async () => {
      const [res] = await Promise.all([p.waitForResponse(r => r.request().method() === "PUT" && PUT_AREA.test(new URL(r.url()).pathname)),
        (await there("Save below", saveAt(p, "Save"))).click()]);
      check(res.ok(), "The set-up's Save was refused", res.status());
      await there("Saved below", visible(p, "[data-l11-status]").filter({ hasText: /^\s*Saved\.?\s*$/i }));
    };

    await fromList();
    await there("The tabs of the funnel editor", visible(p, ".lg-qgroups > [role=tab]"));
    await settled(p);
    await shot("screens-funnel", p, "body");
    await dataTab(p);
    await settled(p);
    await shot("data-connections", p, "body");
    await (await there("+ Connection", visible(p, "[data-l11-add]"))).click();
    const amplitude = await there("Amplitude to add", button(visible(p, "[data-l11-picker]"), /^\s*Amplitude\s*$/));
    await settled(p);
    await shot("connections-add", p, "body");
    await amplitude.click();
    const editor = visible(p, "[data-l11-editor]");
    await (await there("Name of the connection", visible(editor, "input[name=name]"))).fill("Pine");
    await settled(p);
    await shot("data-amplitude", p, "body");
    await button(editor, /^\s*Done\s*$/).click();
    await editor.waitFor({ state: "hidden" });
    await good();
    await showGrid(p);
    const row = visible(grid(p), "tr, [role=row]").filter({ hasText: /^\s*Funnel started\b/ }).first();
    await (await there("+ at Funnel started × Pine", button(row, /^\s*\+\s*$/))).click();
    await (await there("Event name", nameBox(p))).fill("Start");
    await choose(cellOf(p), /^\s*Event\s*$/i);
    await saveCell(p);
    await good();
    const first = await stored(), cells = first.plan.flatMap(r => r.cells.map(c => [r.moment, c.event, c.op, c.fields.length, c.connector_id === first.connectors[0]?.id]));
    check(first.connectors.length === 1 && first.connectors[0]!.name === "Pine" && JSON.stringify(cells) === '[["quote_started","Start","event",0,true]]', "The set-up stored something else", first);
    await fromList();
    await showGrid(p);
    await there("Event Start", start(p));
    await shot("data-grid", p, "[data-t142-plan]");
    puts.length = 0; asked.length = 0;
    return { stage, p, id, details, width, asked, puts, answers, stored, first, async close() {
      await stage.close();
      check(!stage.partner.length, "A partner was asked", stage.partner.map(l => l.split(" ")[0]));
    } };
  } catch (error) { await stage.close(); throw error; }
}
export type World = Awaited<ReturnType<typeof spring>>;
