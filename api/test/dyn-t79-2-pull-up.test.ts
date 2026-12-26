// T79.2: Pull up over the part above is offered only where it can move the part. Written from the page alone
// (tasks/T79-tester.md), before any product code was read. The real full section editor, canvas and Play in Chromium on T41's
// stage, at 390 and 1280; the quote stands on no site (unpublished).
// Readings: "Try parts singly below Group" = a section of its own per part: Text 'Above', Group with Text 'Inside', the part,
// Continue; so row 3's section never held an addition. "Absent throughout" = on no tab of the part, with every fold opened,
// More style and More placement among them. The gap is measured from the bottom of the word 'Above' to the top of the word
// 'Inside'. Control for rows 1 and 2: the same sweep over Group finds Pull up.
import type { Frame } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hasBrowser } from "./helpers/t07-checkout";
import { canvas, editor, eyes, go_on, openPart, openStage, picture, play, save, text, WIDTHS, type Obj, type Stage, type Tab } from "./helpers/t41-stage";

const LONG = 120_000, CONTROL = /^\s*pull[ -]up\b/i;
const choices = ["One", "Two"].map(one => ({ label: one, value: one.toLowerCase(), analytics_id: "pick_" + one.toLowerCase() }));
const asks = (type: string, answer_type: string, more: Obj = {}): Obj => ({ type, question_id: "part", question_key: "part", internal_field: "part", answer_type, required: false, props: { label: "Your answer" }, ...more });
const PICTURE = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="#1f4e79"/></svg>');
const group: Obj = { type: "Stack", question_id: "group", children: [text("inside", "Inside")] };
const PARTS: Array<[row: 1 | 2, name: string, part: (offer: string, plan: string) => Obj]> = [
  [1, "Button", () => go_on("part", "Another button")],
  [1, "Dropdown", () => asks("DropdownQuestion", "enum", { choices })],
  [1, "Multi-select", () => asks("MultiChoiceCardGroup", "array", { choices })],
  [1, "Picture cards", () => asks("ImageCardAnswerGrid", "enum", { choices: choices.map(one => ({ ...one, imageMediaId: PICTURE, image_alt: one.label })) })],
  [1, "Slider", () => asks("NumberRangeQuestion", "number", { props: { label: "Your answer", min: 0, max: 100, step: 1 } })],
  [1, "Yes / No", () => asks("TwoButtonYesNo", "boolean")],
  [2, "Checkout", (offer, plan) => ({ type: "Checkout", question_id: "part", props: { source: { offer }, mode: "buy", show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total", picked_first: plan } })],
  [2, "Text", () => text("part", "Below")],
];

let stage: Stage;
const place = new Map<string, { section: string; quote: string; funnel: string }>();
beforeAll(async () => {
  stage = await openStage({ seedOffers: false });
  const offer = await stage.send("POST", "/dyn/l8/offers", {
    name: "Four", provider: "paypro", mode: "live", status: "active",
    products: [{ key: "new_1", name: "A", kind: "subscription", addon: false, regular_cents: 2499, interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 }, provider_ref: "99000004", labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false, paypal: false }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 }, currency: { code: "USD", show: "offer", rates: [] } },
    label_settings: { static: { origin: "fixture" } },
    payment_settings: { identity: "email", plan_source: "offer", app_api_base: "https://account.example.com", ltv: { enabled: false }, paypro: { delivery: "iframe" } },
  });
  const plan = String((await stage.send("GET", `/dyn/l8/offers/${offer.id}`)).products[0].key);
  const add = async (name: string, part: Obj[]) => {
    const quote = await stage.quote(name, [{ headline: name, parts: [text("above", "Above"), structuredClone(group), ...part, go_on("go")] }]);
    place.set(name, { section: quote.sections[0]!, quote: quote.id, funnel: quote.funnel });
  };
  for (const [, name, part] of PARTS) await add(name, [part(String(offer.id), plan)]);
  for (const width of WIDTHS) await add(`Group ${width}`, []);
  expect(stage.db.prepare("SELECT COUNT(*) AS n FROM leadgen_site_quotes").get(), "SET-UP: unpublished").toEqual({ n: 0 });
}, LONG);
afterAll(async () => { await stage?.close(); }, 30_000);

/** Every tab of the picked part with every fold opened, as a person would go through it: what is offered there. */
async function sweep(p: Tab) {
  const panel = eyes(p, "[data-insp-entry]"), entry = await panel.getAttribute("data-insp-entry"), names = await p.locator("[data-insp-tab-btn]:visible").evaluateAll((all: any[]) => all.map(one => one.getAttribute("data-insp-tab-btn")));
  const folds = new Set<string>(), found: string[] = [];
  let controls = 0;
  for (const name of names) {
    await eyes(p, `[data-insp-tab-btn="${name}"]`).click(); await p.waitForTimeout(200);
    for (let i = 0; i < 60; i++) {
      const closed = p.locator("[data-insp-entry]:visible details:not([open]) > summary:visible").first();
      if (!await closed.count()) break;
      folds.add((await closed.innerText()).replace(/\s+/g, " ").trim());
      await closed.evaluate((e: any) => { e.parentElement.open = true; }); await p.waitForTimeout(30);
    }
    controls += await p.locator("[data-insp-control]:visible").count();
    const words = (await p.locator("[data-insp-entry]:visible").allInnerTexts()).join("\n").split("\n").map(one => one.trim());
    found.push(...words.filter(one => CONTROL.test(one)).map(one => `${name}: ${one}`));
  }
  return { entry, tabs: names as string[], folds: [...folds], controls, found };
}
/** From the bottom of 'Above' to the top of 'Inside', in px. */
const gap = (frame: Frame) => frame.evaluate(() => {
  const doc = (globalThis as any).document, box = (word: string) => {
    const walk = doc.createTreeWalker(doc.body, 4);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) if (node.data.trim() === word && node.parentElement.checkVisibility()) { const range = doc.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect(); }
    throw new Error(`"${word}" isn't drawn`);
  };
  return Math.round((box("Inside").top - box("Above").bottom) * 10) / 10;
});
const pullUp = (p: Tab) => p.locator("[data-insp-entry]:visible [data-insp-control]").filter({ hasText: CONTROL }).first();
/** Style, and the folds around Pull up opened from the outside in. */
async function toPullUp(p: Tab) {
  for (const name of ["Style", "Placement"]) {
    const tab = p.locator(`[data-insp-tab-btn="${name}"]:visible`).first();
    if (!await tab.count()) continue;
    await tab.click(); await p.waitForTimeout(200);
    for (const fold of ["More style", "More placement"]) {
      const head = p.locator("[data-insp-entry]:visible summary:visible").filter({ hasText: new RegExp(`^\\s*${fold}`, "i") }).first();
      if (await head.count() && !await head.evaluate((e: any) => e.parentElement.open)) { await head.click(); await p.waitForTimeout(200); }
    }
    if (await pullUp(p).isVisible().catch(() => false)) { await pullUp(p).scrollIntoViewIfNeeded(); return; }
  }
  throw new Error("Group doesn't offer Pull up in Style, More style or More placement");
}
const picked = (p: Tab) => pullUp(p).evaluate((e: any) => [...e.querySelectorAll('button[aria-pressed="true"], [aria-checked="true"], option:checked')].map((b: any) => b.textContent.trim()).join(","));
function line(row: string, right: boolean, note: unknown) { console.error(`T79.2 row ${row} | ${right ? "RIGHT" : "WRONG"} | ${typeof note === "string" ? note : JSON.stringify(note)}`); }

describe.runIf(hasBrowser).each(WIDTHS)("T79.2 Pull up over the part above, at %i", width => {
  it.each(PARTS)(`row %i: %s doesn't offer it, at ${width}`, async (row, name) => {
    const { section, quote } = place.get(name)!, p = await editor(stage, width);
    await openPart(p, section, quote, "part");
    const got = await sweep(p);
    // The picture: Style with More style or More placement open, where Group has it.
    await eyes(p, '[data-insp-tab-btn="Style"]').click();
    await p.locator("[data-insp-entry]:visible summary:visible").filter({ hasText: /^\s*More (style|placement)/ }).first().evaluate((e: any) => e.scrollIntoView({ block: "center" }));
    await p.waitForTimeout(200);
    await picture(p, `2-row${row}-${name.replace(/\W+/g, "-")}-${width}`);
    line(`${row} ${name} ${width}`, !got.found.length, got);
    expect(got.controls, "SET-UP: the part's settings stand there").toBeGreaterThan(3);
    expect(got.found).toEqual([]);
    await p.context().close();
  }, LONG);

  it(`rows 1 and 2 (control): the same sweep over Group finds it, at ${width}`, async () => {
    const { section, quote } = place.get(`Group ${width}`)!, p = await editor(stage, width);
    await openPart(p, section, quote, "group");
    const got = await sweep(p);
    line(`1/2 control ${width}`, got.found.length > 0, got);
    expect(got.found.length).toBeGreaterThan(0);
    await p.context().close();
  }, LONG);

  // Rows 3, 4 and 5 are one walk; each stays a case of its own.
  const seen: { canvas?: [number, number]; play?: [number, number]; at?: string; before?: string; stopped?: unknown } = {};
  let walked = false;
  async function walk() {
    if (walked) return;
    walked = true;
    const { section, quote, funnel } = place.get(`Group ${width}`)!;
    let p = await editor(stage, width);
    const inPlay = async (name: string) => { const own = await editor(stage, width), { frame } = await play(own, section, quote, funnel, width); await own.waitForTimeout(1500); const got = await gap(frame); await picture(own, `2-${name}-${width}`); await own.context().close(); return got; };
    const playBefore = await inPlay("play-before");
    await openPart(p, section, quote, "group");
    const canvasBefore = await gap(await canvas(p, width));
    await toPullUp(p);
    seen.before = await picked(p);
    await pullUp(p).getByRole("button", { name: "Medium", exact: true }).first().click();
    await p.waitForTimeout(1500);
    seen.canvas = [canvasBefore, await gap(await canvas(p, width))];
    await picture(p, `2-row3-medium-${width}`);
    await save(p);
    seen.play = [playBefore, await inPlay("row4-play-after")];
    await p.context().close();
    p = await editor(stage, width);
    await openPart(p, section, quote, "group");
    await p.reload(); await p.waitForTimeout(700);
    await openPart(p, section, quote, "group");
    await toPullUp(p);
    seen.at = await picked(p);
    await picture(p, `2-row5-reloaded-${width}`);
    await p.context().close();
  }
  const after = async () => { try { await walk(); } catch (error) { seen.stopped = error; console.error("T79.2 walk stopped: " + String(error).slice(0, 600)); } };
  it(`row 3: Medium pulls Group up in the canvas, at ${width}`, async () => {
    await after();
    line(`3 ${width}`, !!seen.canvas && seen.canvas[1] < seen.canvas[0], seen);
    expect(seen.canvas, String(seen.stopped ?? "")).toBeDefined();
    expect(seen.canvas![1]).toBeLessThan(seen.canvas![0]);
  }, LONG);
  it(`row 4: after Save Play shows it too, at ${width}`, async () => {
    await after();
    line(`4 ${width}`, !!seen.play && seen.play[1] < seen.play[0], seen);
    expect(seen.play, String(seen.stopped ?? "")).toBeDefined();
    expect(seen.play![1]).toBeLessThan(seen.play![0]);
  }, LONG);
  it(`row 5: after a reload Group still says Medium, at ${width}`, async () => {
    await after();
    line(`5 ${width}`, seen.at === "Medium" && seen.before !== "Medium", seen);
    expect(seen.before, String(seen.stopped ?? "")).not.toBe("Medium");
    expect(seen.at, String(seen.stopped ?? "")).toBe("Medium");
  }, LONG);
});
