// T02: nothing a person made is lost or misreported when saving. Written from the batch page alone.
//   T02.1  R7-193: "The editor never writes a value you did not change"
//   T02.2  P01-REG-SAVE1-UNDO-REPLY: the answer to putting a section back is lost
//   T02.3  X117: what a visitor typed and then skipped is sent to no partner
// Set T02_OUT to a folder to get the pictures.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Frame, Page } from "playwright";
import { applyProposal, lookSaveBuilder } from "../scripts/looks-copy/apply-proposal";
import { saveLooks } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, SEC, proposal, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import offers from "./fixtures/prod-config-fixture/leadgen_dyn_product_offers.json";
import { EDITOR, PARTNER, VISITOR, WIDTHS, openKit, type Obj } from "./helpers/t02-nothing-lost";

// The invented plans of the committed fixture; its id is read, never written here.
const OFFER = String(offers[0]!.public_id);
type Kit = Awaited<ReturnType<typeof openKit>>;
let kit: Kit;
beforeAll(async () => { kit = await openKit(); }, 60_000);
afterAll(async () => { await kit?.close(); });
const picture = async (page: Page, name: string) => { if (process.env.T02_OUT) await page.screenshot({ path: `${process.env.T02_OUT}/${name}.png` }); };

/** Every leaf that differs between two stored records, as "path: before -> after". */
function differences(a: unknown, b: unknown, path = ""): string[] {
  const obj = (v: unknown): v is Obj => v !== null && typeof v === "object";
  if (obj(a) && b === undefined) b = {};
  if (obj(b) && a === undefined) a = {};
  if (!obj(a) || !obj(b)) return JSON.stringify(a) === JSON.stringify(b) ? [] : [`${path}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => differences(a[k], b[k], path ? `${path}.${k}` : k));
}

// ---------------------------------------------------------------------------------------------------------- T02.1

const title = { type: "QuestionHeadline", question_id: "title", bind: "section_headline" };
const PARTS: Record<string, Obj> = {
  words: { type: "TextBlock", question_id: "words", props: { text: "Own words", dyn: { text_look: { size_px: 27, weight: "bold", line_height_pct: 150 }, spacing: { space_above_below: "xs" } } } },
  picture: { type: "ImageBlock", question_id: "picture", props: { source: "media", logoMediaId: "hero.webp", alt: "Sample", dyn: { picture: { desktop_height_px: 120 } } },
    design_overrides: { corners: "rounded", border_color: "accent" } },
  plans: { type: "Checkout", question_id: "plans", props: { mode: "buy", show: { plans: true, summary: false, payment: false, guarantee: false }, plans_look: "cards",
    source: { offer: OFFER }, most_popular: "12_week",
    plan_cards_look: { badge_look: "square_tag", badge_colour: "success", badge_text_colour: "brand_primary", size: "regular" } } },
  next: { type: "ContinueButton", question_id: "next", props: { label: "Continue", dyn: { button_look: { label_weight: 600, max_width_px: 480 }, spacing: { space_above_below: "xs" } } }, design_overrides: { corners: "pill" } },
};
const screen = () => structuredClone([title, ...Object.values(PARTS)]);
const partsOf = (section: string) => kit.stored(section).filter(p => p.question_id !== "title");

/** What the four parts look like in one document: every element's own drawing, the title left out. */
async function drawn(frame: Frame | Page): Promise<string[]> {
  await frame.locator("[data-l9-plan], [data-l9-preview], [role=radiogroup]").first().waitFor({ timeout: 8_000 }).catch(() => {});
  return frame.evaluate(() => {
    const w = globalThis as any, out: string[] = [];
    const root = w.document.querySelector("[data-lg-section]") ?? w.document.body;
    for (const el of root.querySelectorAll("*")) {
      const s = w.getComputedStyle(el), box = el.getBoundingClientRect();
      if (!box.width || !box.height || /^(SCRIPT|STYLE)$/.test(el.tagName) || /^Your plan/.test(el.textContent.trim())) continue;
      const words = el.children.length ? "" : el.textContent.trim();
      out.push([el.tagName, words, s.color, s.backgroundColor, s.borderTopWidth, s.borderTopColor, s.borderTopLeftRadius, s.fontSize, s.fontWeight, s.lineHeight,
        s.paddingTop, s.paddingLeft, s.marginTop, s.marginBottom, Math.round(box.width), Math.round(box.height)].join("|"));
    }
    return out;
  });
}
async function onPage(q: Obj, width: number, name?: string) {
  kit.live(q as { id: string });
  const page = await kit.open(width);
  expect((await page.goto(VISITOR + "/lg"))?.status()).toBe(200);
  await page.locator("[data-l9-plan]").first().waitFor();
  await page.waitForTimeout(500);
  const all = await drawn(page);
  const badge = await page.locator("[data-l9-badge]").first().evaluate((el: any) => { const s = (globalThis as any).getComputedStyle(el); return [s.backgroundColor, s.color].join(" "); });
  if (name) await picture(page, name);
  await page.context().close();
  return { all, badge };
}
async function openEditor(q: Obj, width = 1280) {
  const page = await kit.open(width);
  await page.goto(`${EDITOR}/admin/leadgen/sections/${q.sections[0]}/edit?quote_id=${q.id}`);
  await page.locator("[data-outline-path]").first().waitFor({ state: "attached" });
  await page.waitForTimeout(2_000);
  return page;
}
const canvas = (page: Page) => drawn(page.frame({ name: "lg-studio-canvas-frame" })!);
async function preview(page: Page, name?: string) {
  await page.locator("[data-preview-show]").click();
  await page.waitForTimeout(3_000);
  const frames = page.frames().filter(f => f.name() !== "lg-studio-canvas-frame");
  const out: string[][] = [];
  for (const f of frames) if (await f.locator("[data-l9-plan]").count().catch(() => 0)) out.push(await drawn(f));
  if (name) await picture(page, name);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  return out;
}
/** Save as a person does: the button, and "Save for all" when the editor asks. */
async function save(page: Page) {
  await page.evaluate(() => { (globalThis as any).beforeSave = true; });
  await page.locator("#lg-section-save").click();
  const all = page.getByRole("button", { name: "Save for all", exact: true });
  await all.waitFor({ state: "visible", timeout: 2_500 }).then(() => all.click()).catch(() => {});
  // The editor loads itself again after a save: only the new page counts.
  await expect.poll(() => page.evaluate(() => !(globalThis as any).beforeSave && (globalThis as any).document.readyState === "complete").catch(() => false),
    { timeout: 15_000, message: "the editor has opened the saved section again" }).toBe(true);
  await expect.poll(() => page.locator("#lg-section-save").isDisabled(), { timeout: 10_000, message: "the editor says there is nothing left to save" }).toBe(true);
  await page.waitForTimeout(500);
}
async function panel(page: Page, layer: string, control: string) {
  await page.locator("[data-outline-row=part]", { hasText: layer }).click();
  await page.waitForTimeout(600);
  await page.locator('[data-insp-tab-btn="Style"]:visible').click();
  await page.waitForTimeout(400);
  return page.locator(`[data-insp-control="${control}"]:visible`).first();
}
type Row = ReturnType<Page["locator"]>;
const option = (name: string) => (row: Row) => row.locator(`[data-insp-option="${name}"]`).first().click();
// The part, its row in the panel, what a person does there, and the stored places which belong to that one value.
const CHANGES = [
  { part: "plans", value: "badge colour", layer: "Checkout", control: "part-plan-cards/style/badge-colour", own: /^(props\.plan_cards_look\.badge_colour|look\.\w+\.box\.fill\.\w+):/,
    act: async (row: Row) => { await row.locator("select").first().selectOption("error"); } },
  { part: "next", value: "label weight", layer: "Button", control: "part-button/style/label-weight", own: /^(props\.dyn\.button_look\.label_weight|look\.\w+\.text\.weight):/, act: option("Regular") },
  { part: "words", value: "exact size", layer: "Own words", control: "part-text/style/exact-size", own: /^(props\.dyn\.text_look\.size_px|look\.\w+\.text\.size):/,
    act: async (row: Row) => { const n = row.locator("input").first(); await n.fill("33"); await n.press("Tab"); } },
  { part: "picture", value: "corners", layer: "Picture", control: "part-picture/style/corners", own: /^(design_overrides\.corners|look\.\w+\.box\.corners\.all):/, act: option("Round") },
];

describe("T02.1 a save without a change keeps every value", () => {
  // "request": stored through the save request; "earlier version": the row as an earlier version left it, no save in between.
  describe.each(["request", "earlier version"] as const)("stored by the %s", how => {
    async function fresh(name: string) {
      const first = how === "request" ? screen() : [structuredClone(title), { type: "ContinueButton", question_id: "next", props: { label: "Continue" } }];
      const q = await kit.quote(`T02 ${how} ${name}`, [{ headline: "Your plan", parts: first }]);
      if (how === "earlier version") kit.database.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: screen() }), q.sections[0]!);
      return q;
    }

    it("the same request twice: every value stored and drawn the same", async () => {
      const q = await fresh("twice"), id = q.sections[0]!;
      const before = kit.stored(id), look = await onPage(q, 390);
      if (how === "earlier version") expect(before).toEqual(screen());
      for (const time of ["first", "second"]) {
        await kit.send("PATCH", `/sections/${id}`, { content_json: { components: structuredClone(before) } });
        expect.soft(differences(before, kit.stored(id)), `${time} time, stored`).toEqual([]);
        expect.soft((await onPage(q, 390)).all, `${time} time, drawn`).toEqual(look.all);
      }
      expect.soft(look.badge, "the plan badge wears its own two colours").toBe("rgb(14, 124, 58) rgb(27, 58, 92)");
    }, 90_000);

    it("saved from the editor with the title changed, a word typed and typed back: the parts' values stored and drawn the same on page, preview and canvas", async () => {
      const q = await fresh("title"), id = q.sections[0]!;
      const before = partsOf(id), pages = [await onPage(q, 390), await onPage(q, 1280)];
      const page = await openEditor(q);
      expect(await page.locator("#lg-section-save").isDisabled(), "opened, nothing to save").toBe(true);
      const old = { canvas: await canvas(page), preview: await preview(page) };
      expect(old.preview.length, "the preview draws the phone and the computer").toBe(2);
      expect(old.canvas.length).toBeGreaterThan(5);
      await page.locator("[data-outline-row=section]").click();
      const field = page.locator("#lg-section-headline");
      await field.click(); await page.keyboard.press("End"); await page.keyboard.type("!");
      await save(page);
      expect(JSON.stringify(kit.database.prepare("SELECT headline_text h FROM leadgen_sections WHERE public_id = ?").get(id))).toContain("Your plan!");
      expect.soft(differences(before, partsOf(id)), "stored, only the title sent").toEqual([]);
      // Now the parts themselves go through the save, twice, and end as they were.
      for (const label of ["Continued", "Continue"]) {
        await page.locator("[data-outline-row=part]", { hasText: "Button" }).click();
        await page.locator('[data-insp-tab-btn="Content"]:visible').click();
        const words = page.locator('[data-insp-control="part-button/content/label"]:visible').locator("input, textarea, [contenteditable=true]").first();
        await words.fill(label); await words.press("Tab");
        await page.waitForTimeout(400);
        await save(page);
        expect.soft(partsOf(id).at(-1)!.props.label).toBe(label);
      }
      expect.soft(differences(before, partsOf(id)), "stored, the parts sent").toEqual([]);
      await page.close();
      const again = await openEditor(q);
      expect.soft(await canvas(again), "canvas").toEqual(old.canvas);
      expect.soft(await preview(again), "preview").toEqual(old.preview);
      await again.close();
      for (const [i, w] of WIDTHS.entries()) expect.soft((await onPage(q, w)).all, `page ${w}`).toEqual(pages[i]!.all);
    }, 150_000);

    async function changed(change: (typeof CHANGES)[number]) {
      const q = await fresh(change.part), id = q.sections[0]!, before = partsOf(id);
      const badge = change.part === "plans" ? (await onPage(q, 390)).badge : "";
      const page = await openEditor(q);
      await change.act(await panel(page, change.layer, change.control));
      await page.waitForTimeout(600);
      await save(page);
      const at = before.findIndex(p => p.question_id === change.part);
      return { q, badge, page, id, before, at, now: partsOf(id) };
    }
    it.each(CHANGES)("$value of $part changed: only that one differs in what is stored", async change => {
      const { q, badge, page, before, at, now } = await changed(change);
      const moved = differences(before[at], now[at]);
      expect.soft(moved.length, "the change is stored").toBeGreaterThan(0);
      expect.soft(moved.filter(d => !change.own.test(d)), "other values of the part").toEqual([]);
      expect.soft(before.flatMap((p, i) => i === at ? [] : differences(p, now[i])), "values of the other parts").toEqual([]);
      if (badge) { // the badge's text colour was not touched: it is still drawn, on the new colour
        const [fill, words] = (await onPage(q, 390)).badge.split(/(?<=\)) /), [oldFill, oldWords] = badge.split(/(?<=\)) /);
        expect.soft(fill, "the badge has its new colour").not.toBe(oldFill);
        expect.soft(words, "the badge's text colour is still drawn").toBe(oldWords);
      }
      await page.context().close();
    }, 60_000);

    it.each(CHANGES)("$value of $part changed and saved: Undo gives the earlier value back", async change => {
      const { page, id, before } = await changed(change);
      await page.locator("details.builder-context > summary").first().click(); // the menu that holds Undo
      const undo = page.locator('[data-studio-act="undo"]');
      await undo.waitFor({ state: "visible" });
      await page.waitForTimeout(1_000);
      await picture(page, `T02.1-undo-after-save-${change.part}`);
      expect.soft(await undo.isEnabled(), "Undo can be pressed after the save").toBe(true);
      if (await undo.isEnabled()) await undo.click();
      else { await page.keyboard.press("Escape"); await page.locator("body").press("ControlOrMeta+z"); }
      await page.waitForTimeout(800);
      if (!await page.locator("#lg-section-save").isDisabled()) await save(page);
      expect.soft(differences(before, partsOf(id)), "stored after Undo, against before the change").toEqual([]);
      await page.context().close();
    }, 60_000);
  });
});

// ---------------------------------------------------------------------------------------------------------- T02.2

describe("T02.2 the answer to putting a section back gets lost", () => {
  // Three sections are saved together, the third is refused, the first two are put back. The first section holds a size
  // stored by an earlier version. "Lost": the request ran or not, its answer never comes.
  const KINDS = {
    "normal answer": { ran: true, answered: true, readable: true, a: "put back", b: "put back" },
    "put back, answer lost": { ran: true, answered: false, readable: true, a: "put back", b: "put back" },
    "not put back, answer lost": { ran: false, answered: false, readable: true, a: "still changed", b: "still changed" },
    "answer lost and it can't be read": { ran: true, answered: false, readable: false, a: "unsure", b: "unsure" },
  } as const;
  type Kind = keyof typeof KINDS;

  function rig(kind: Kind, status = 412) {
    const db = seed(), send = routerFetch(db), k = KINDS[kind];
    let refused = false, lost = false;
    const wire = (async (input: any, init?: any) => {
      const url = String(input), id = new URL(url).pathname.split("/").pop(), method = init?.method ?? "GET";
      if (method === "GET") { if (lost && !k.readable) throw new TypeError("connection lost"); return send(url, init); }
      if (id === SEC.c && !refused) { refused = true; return Response.json({ error: "Changed elsewhere" }, { status }); }
      if (!refused || k.answered) return send(url, init);
      lost = true;
      if (k.ran) await send(url, init);
      throw new TypeError("connection lost");
    }) as typeof fetch;
    const size = (id: string) => (JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id) as Obj).content_json).components[0].look?.headline ?? {})["text.size"];
    return { db, wire, size };
  }
  const change = (targetId: string, size: number) => ({ scope: "part" as const, targetId, role: "headline", changes: { "text.size": size }, part: { partType: "QuestionHeadline", partIndex: 0 } });

  it.each([412, 500].flatMap(status => (Object.keys(KINDS) as Kind[]).map(kind => ({ status, kind }))))("$kind (refused with $status): what the save says of each section", async ({ status, kind }) => {
    const { db, wire, size } = rig(kind, status);
    const said = await saveLooks([change(SEC.a, 41), change(SEC.b, 42), change(SEC.c, 43)], { scope: "part", admin: ADMIN, fetch: wire });
    expect(said.ok).toBe(false);
    // The rig itself: what really stands in the rows.
    expect([size(SEC.a), size(SEC.b)], "stored").toEqual(KINDS[kind].ran ? [30, undefined] : [41, 42]);
    // The save's own words: named among the unsaved = put back; kept as written = still changed; written without a status = not known.
    const says = (id: string) => {
      const kept = said.written.find(w => w.url.endsWith(id));
      return kept ? kept.status === 0 ? "unsure" : "still changed" : said.refused.some(r => r.targetId === id) ? "put back" : "not named";
    };
    expect.soft({ first: says(SEC.a), second: says(SEC.b), third: says(SEC.c) }).toEqual({ first: KINDS[kind].a, second: KINDS[kind].b, third: "put back" });
    if (kind === "normal answer") {
      expect.soft(said.refused.map(r => [r.targetId, r.reason])).toEqual([SEC.a, SEC.b, SEC.c].map(id => [id, `Could not save the changes (${status}). Reload and retry.`]));
      expect.soft(said.written).toEqual([]);
    }
    db.close();
  }, 30_000);

  it("the copy tool's lines tell put back, still changed and unsure apart", async () => {
    const lines: Record<string, string> = {};
    for (const kind of Object.keys(KINDS) as Kind[]) {
      const { db, wire } = rig(kind), said: string[] = [];
      const p = proposal();
      await applyProposal({ ...p, theme: {}, parts: p.parts.filter(x => x.role !== "body_text") }, { admin: ADMIN, funnelId: FUNNEL, dryRun: false, build: lookSaveBuilder, fetch: wire,
        log: (line: Obj) => { if (line.message || line.undo_failed) said.push(JSON.stringify(line)); } } as never);
      lines[kind] = said.join("\n").replace(/"message":"[^"]*not copied: /, "").split(/, |\n/).map(l => l.replace(/["{}]/g, "")).filter(l => l.includes(SEC.b)).join("\n"); // the plain second section
      db.close();
    }
    expect.soft(lines["put back, answer lost"], "put back: the same words as with a normal answer").toBe(lines["normal answer"]);
    expect.soft(lines["not put back, answer lost"], "still changed").not.toBe(lines["normal answer"]);
    expect.soft(lines["answer lost and it can't be read"], "unsure is not told as still changed").not.toBe(lines["not put back, answer lost"]);
  }, 30_000);
});

// ---------------------------------------------------------------------------------------------------------- T02.3

const QUESTIONS = {
  text: { part: { type: "FreeTextQuestion", question_id: "q", question_key: "q", internal_field: "q", answer_type: "string", props: { label: "Nickname" } }, typed: "Pebblestone", other: "Riverbank" },
  number: { part: { type: "NumberInputQuestion", question_id: "q", question_key: "q", internal_field: "q", answer_type: "number", props: { label: "How many" } }, typed: "7391", other: "8264" },
  email: { part: { type: "EmailInputQuestion", question_id: "q", question_key: "q", internal_field: "q", answer_type: "string", props: { label: "Email" } }, typed: "pebble@example.com", other: "river@example.com" },
} as const;

describe("T02.3 what a visitor typed and then skipped isn't sent", () => {
  async function visit(kind: keyof typeof QUESTIONS, width: number) {
    const heading = (id: string) => ({ type: "QuestionHeadline", question_id: id, bind: "section_headline" });
    const go = { type: "ContinueButton", question_id: "go", props: { label: "Go on" } };
    const q = await kit.quote(`T02 skip ${kind} ${width}`, [
      { headline: "About you", parts: [heading("t1"), structuredClone(QUESTIONS[kind].part), { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
        { type: "ContinueButton", question_id: "skip", props: { label: "Skip", dyn: { button_action: { do: "skip" } } } }] },
      { headline: "Second screen", parts: [heading("t2"), go] },
      { headline: "Third screen", parts: [heading("t3"), { ...go, props: { label: "Skip", dyn: { button_action: { do: "skip" } } } }] },
      { headline: "Last screen", parts: [heading("t4")] },
    ]);
    kit.live(q);
    const partner = crypto.randomUUID();
    const field = { name: "typed", source: { template: "{{v:s1}}", spans: { s1: { var: "answer:q" } } } };
    await kit.send("PUT", `/dyn/l11/quotes/${q.id}/connectors`, { v: 1,
      connectors: [{ id: partner, name: "Sample partner", kind: "web", web: { method: "POST", url: PARTNER + "/hook", headers: [], body: "json" } }],
      plan: ["screen_seen", "answer", "button_tapped", "quote_completed", ...kind === "email" ? ["email_given"] : []].map(moment => ({ moment, cells: [{ key: crypto.randomUUID(), connector_id: partner, event: moment, fields: [field], rules: {} }] })) });
    const page = await kit.open(width);
    expect((await page.goto(VISITOR + "/lg"))?.status()).toBe(200);
    const on = (headline: string) => page.getByText(headline, { exact: true }).waitFor({ state: "visible" });
    await on("About you");
    await page.waitForTimeout(700);
    kit.partner.length = 0;
    const press = async (name: string) => { await page.getByRole("button", { name, exact: true }).locator("visible=true").first().click(); await page.waitForTimeout(900); };
    const type = async (value: string) => { const i = page.locator("input:visible").first(); await i.click(); await i.press("ControlOrMeta+a"); await i.pressSequentially(value, { delay: 15 }); };
    const finish = async () => { await on("Second screen"); await press("Go on"); await on("Third screen"); await press("Skip"); await on("Last screen"); await page.waitForTimeout(700); };
    /** What the partner got, in plain text whatever way it was written. */
    const got = () => kit.partner.map(line => { try { return decodeURIComponent(line); } catch { return line; } });
    return { page, on, press, type, finish, got };
  }
  const cases = (Object.keys(QUESTIONS) as Array<keyof typeof QUESTIONS>).flatMap(kind => WIDTHS.map(width => ({ kind, width })));

  it.each(cases)("$kind at $width: typed, then Skip: no partner gets it, not then and not later", async ({ kind, width }) => {
    const v = await visit(kind, width), { typed } = QUESTIONS[kind];
    await v.type(typed);
    await picture(v.page, `T02.3-${kind}-typed-${width}`);
    await v.press("Skip");
    await v.on("Second screen");
    expect.soft(v.got().filter(l => l.includes("button_tapped")), "the partner is told of the press").toHaveLength(1);
    expect.soft(v.got().filter(l => l.includes(typed)), "at the press").toEqual([]);
    await v.finish();
    expect.soft(v.got().filter(l => l.includes("button_tapped")).length, "and of the later press").toBeGreaterThan(1);
    expect.soft(v.got().filter(l => l.includes(typed)), "later in the visit").toEqual([]);
    await v.page.reload();
    await v.page.waitForTimeout(1_200);
    await v.page.goto("about:blank");
    await v.page.waitForTimeout(300);
    expect.soft(v.got().filter(l => l.includes(typed)), "after a reload and on leaving").toEqual([]);
    await v.page.context().close();
  }, 60_000);

  // The same press without a mouse: the field is left first, then Skip is pressed.
  it.each([...cases.filter(c => c.width === 1280).map(c => ({ ...c, way: "Tab to Skip and Enter" })), ...cases.filter(c => c.width === 390).map(c => ({ ...c, way: "a tap beside the field, then Skip" }))])("$kind at $width, $way: no partner gets it", async ({ kind, width, way }) => {
    const v = await visit(kind, width), { typed } = QUESTIONS[kind];
    await v.type(typed);
    if (way.startsWith("Tab")) {
      for (let i = 0; i < 6 && !await v.page.evaluate(() => (globalThis as any).document.activeElement?.textContent?.trim() === "Skip"); i++) await v.page.keyboard.press("Tab");
      await v.page.waitForTimeout(300);
      await v.page.keyboard.press("Enter");
    } else {
      await v.page.getByText("About you", { exact: true }).click();
      await v.page.waitForTimeout(300);
      await v.press("Skip");
    }
    await v.finish();
    expect.soft(v.got().filter(l => l.includes("button_tapped")).length, "the partner is told of the presses").toBeGreaterThan(1);
    expect.soft(v.got().filter(l => l.includes(typed)).map(l => l.slice(0, 160)), "what the partner got of the typed value").toEqual([]);
    await v.page.context().close();
  }, 60_000);

  it.each(cases)("$kind at $width: typed, then Continue: the value is sent", async ({ kind, width }) => {
    const v = await visit(kind, width), { typed } = QUESTIONS[kind];
    await v.type(typed);
    await v.press("Continue");
    await v.finish();
    const heard = v.got().filter(l => l.includes(typed));
    expect.soft(heard.some(l => l.includes('"answer"')), "with the answer").toBe(true);
    expect.soft(heard.some(l => l.includes("button_tapped")), "and with the next press").toBe(true);
    await v.page.context().close();
  }, 60_000);

  it.each((Object.keys(QUESTIONS) as Array<keyof typeof QUESTIONS>).map(kind => ({ kind })))("$kind: sent once, then back, typed anew and skipped: neither value goes out any more", async ({ kind }) => {
    const v = await visit(kind, 390), { typed, other } = QUESTIONS[kind];
    await v.type(typed);
    await v.press("Continue");
    await v.on("Second screen");
    await v.page.goBack();
    await v.on("About you");
    await v.page.waitForTimeout(400);
    await v.type(other);
    kit.partner.length = 0;
    await v.press("Skip");
    await v.finish();
    expect.soft(v.got().length, "the partner is still told of the presses").toBeGreaterThan(1);
    expect.soft(v.got().filter(l => l.includes(other)), "typed and skipped").toEqual([]);
    expect.soft(v.got().filter(l => l.includes(typed)), "the earlier answer of the skipped question").toEqual([]);
    await v.page.context().close();
  }, 60_000);
});
