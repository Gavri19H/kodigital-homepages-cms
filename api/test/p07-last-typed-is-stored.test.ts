// P07 M2 (review of ce41df0a): one value of the section has several homes in the Studio, and what was typed LAST is stored.
// The title stands in the Headline part, in the Pop-up and Exit offer panels and in the picked Section; Activity and Vertical
// stand in ⋯ › Funnel screens › Screen settings and in the picked Section. A refused Save leads to the Section's field, and what
// a person types there must count. The real Studio in Chromium over a fresh in-memory database; keys and mouse as a person.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { openCatalogue } from "./helpers/catalogue-store";

type Ui = Awaited<ReturnType<typeof adminBrowser>>;
type Stored = Record<string, unknown>;
type Home = "Headline part" | "Pop-up panel" | "Exit offer panel";
const START: Stored = { section_name: "Sample screen", headline_text: "Old title", subheadline_text: "Old subtitle", activity: "quote_funnel", vertical: "finance" };
const CONTROL: Record<Home, string> = { "Headline part": "part-headline/content/headline", "Pop-up panel": "part-popup/content/question", "Exit offer panel": "part-exit-offer/content/headline" };
const HOMES = Object.keys(CONTROL) as Home[], TIMEOUT = 120_000;

let db: CatalogueDb, ui: Ui, quote = "", sections: Record<Home, string>;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = await openCatalogue();
  // More to choose from: a second vertical of the sections' activity, and an activity that has their vertical too.
  for (const activity of ["quote_funnel", "Insurance"]) await db.request("POST", "/quotes", { quote_name: "Sample " + activity, activity, verticals: ["finance", "travel"], status: "active" });
}, TIMEOUT);
afterAll(() => vi.unstubAllGlobals());

beforeEach(async () => {
  const button = (question_id: string, label: string, dyn?: Stored) => ({ type: "ContinueButton", question_id, props: { label, ...(dyn && { dyn }) } });
  const add = async (more: Stored, ...parts: Stored[]): Promise<string> => (await db.request("POST", "/sections", { ...START, status: "active", continue_mode: "button", ...more,
    content_json: { components: [{ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, { type: "Subheadline", question_id: "q_sub", bind: "section_subheadline" }, button("q_next", "Next"), ...parts] } })).public_id;
  sections = { "Headline part": await add({}), "Pop-up panel": await add({ display_mode: "popup" }),
    "Exit offer panel": await add({ display_mode: "popup" }, button("q_claim", "Claim", { button_action: { do: "price_list", list: "sale" } })) };
  const made = await db.request("POST", "/quotes", { quote_name: "Sample", activity: "quote_funnel", verticals: ["finance"], status: "active" });
  quote = made.public_id;
  await db.request("PUT", "/variants/" + made.funnels[0].variants[0].public_id, { pages: [{ slots: [{ kind: "fixed", section_id: sections["Headline part"] }] }] });
  // "Move to the new engine": only there a quote takes pop-up rules, and the Exit offer panel needs one.
  const move = "/dyn/looks-move/" + made.funnels[0].public_id;
  await db.request("POST", move, { token: (await db.request("GET", move + "/compare")).token });
  await db.request("PUT", "/dyn/l7/settings?quote=" + quote, { rules: (["Pop-up panel", "Exit offer panel"] as const).map((home, n) => ({ id: "rule" + n, popup: sections[home], trigger: { kind: "leave" }, where: [sections["Headline part"]] })) });
  ui = await adminBrowser(db);
  ui.page.setDefaultTimeout(5000);
  await ui.page.setViewportSize({ width: 1280, height: 900 });
}, TIMEOUT);
afterEach(() => ui.close());

const row = (kind: string, text: string) => ui.page.locator(`[data-outline-${kind}]:visible`, { hasText: text }).first();
const control = (id: string) => ui.page.locator(`[data-insp-control="${id}"] [data-insp-input]:visible`);
const own = (field: string) => ui.page.locator(`#lg-section-${field}:visible`);
const open = async (section: string) => { await ui.visit(`/sections/${section}/edit?quote_id=${quote}`); await own("headline").waitFor(); };
/** Presses a field, clears it and types, one key after the other; an empty text only clears it. */
async function type(field: ReturnType<typeof own>, text: string) {
  await field.click();
  await ui.page.keyboard.press("ControlOrMeta+a");
  await ui.page.keyboard.press("Backspace");
  if (text) await ui.page.keyboard.type(text);
}
async function typeAt(home: Home, text: string) {
  await (home === "Headline part" ? row("row", "Title") : row("view", home.replace(" panel", ""))).click();
  await type(control(CONTROL[home]), text);
}
const toSection = () => ui.page.locator('[data-outline-row="section"]:visible').first().click();
/** Tab leaves the field: a press on a row right after typing here is lost (another fault, not this file's subject). */
const typeInSection = async (field: string, text: string) => { await toSection(); await type(own(field), text); await ui.page.keyboard.press("Tab"); };
async function toScreenSettings() {
  await ui.page.getByText("⋯", { exact: true }).filter({ visible: true }).first().click();
  await ui.page.getByText("Funnel screens", { exact: true }).filter({ visible: true }).click();
  await ui.page.getByText("Screen settings").filter({ visible: true }).first().click();
  await ui.page.locator('[data-insp-entry="fn-outline"] [data-insp-tab-btn="Section"]').click();
}
/** Presses Save and gives what it sent for this section, one entry per request, once the answers are there. */
async function save(section: string): Promise<{ status: number; sent: Stored }[]> {
  const from = ui.requests.length, path = "/api/admin/leadgen/sections/" + section;
  await ui.page.locator("#lg-section-save").click();
  const sent = () => ui.requests.slice(from).filter(r => r.method === "PATCH" && r.path === path).map(r => ({ status: r.status, sent: JSON.parse(r.body!) as Stored }));
  await vi.waitFor(() => { if (!sent().length) throw new Error("Save sent nothing"); }, { timeout: 5000, interval: 50 });
  await ui.page.waitForTimeout(500); // the page has shown a refusal, or has loaded again
  return sent();
}
const stored = async (section: string): Promise<Stored> => {
  const now = await db.request("GET", "/sections/" + section);
  return Object.fromEntries(Object.keys(START).map(key => [key, now[key]]));
};
/** The field the page put the person in after a refused Save: seen, and with the cursor in it. */
async function ledTo(): Promise<ReturnType<typeof own>> {
  const at = await ui.page.evaluate(`(() => { const e = document.activeElement; return e && /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && e.checkVisibility() && !e.disabled ? e.id || e.closest("[data-insp-control]")?.dataset.inspControl || "?" : ""; })()`) as string;
  expect(at, "a refused Save puts the cursor in a field that can be corrected").not.toBe("");
  return ui.page.locator(":focus");
}

describe("a refused value can be corrected where the page leads", () => {
  it.each(HOMES)("1, 2. the title, emptied in the %s", async home => {
    const id = sections[home];
    await open(id);
    await typeAt(home, "");
    expect(await save(id), "the empty title is refused").toEqual([{ status: 400, sent: { headline_text: "" } }]);
    await type(await ledTo(), "Corrected title");
    expect(await save(id)).toEqual([{ status: 200, sent: { headline_text: "Corrected title" } }]);
    expect(await stored(id)).toEqual({ ...START, headline_text: "Corrected title" });
  }, TIMEOUT);

  it("3. the activity, emptied in Screen settings", async () => {
    const id = sections["Headline part"], want = { activity: "Insurance", vertical: "travel" };
    await open(id);
    await toScreenSettings();
    await control("fn-outline/section/activity").selectOption("");
    expect((await save(id)).map(r => [r.status, r.sent.activity]), "the empty activity is refused").toEqual([[400, ""]]);
    await (await ledTo()).selectOption(want.activity);
    // Another activity has other verticals, so the page asks for one again: in the Section or in Screen settings, wherever it led.
    await own("vertical").or(control("fn-outline/section/vertical")).selectOption(want.vertical);
    expect(await save(id)).toEqual([{ status: 200, sent: want }]);
    expect(await stored(id)).toEqual({ ...START, ...want });
  }, TIMEOUT);

  it("3. the vertical, emptied in Screen settings", async () => {
    const id = sections["Headline part"];
    await open(id);
    await toScreenSettings();
    await control("fn-outline/section/vertical").selectOption("");
    expect(await save(id), "the empty vertical is refused").toEqual([{ status: 400, sent: { vertical: "" } }]);
    await (await ledTo()).selectOption("travel");
    expect(await save(id)).toEqual([{ status: 200, sent: { vertical: "travel" } }]);
    expect(await stored(id)).toEqual({ ...START, vertical: "travel" });
  }, TIMEOUT);
});

describe("the title typed last is stored", () => {
  it.each(HOMES)("4. first in the %s, then in the Section", async home => {
    const id = sections[home];
    await open(id);
    await typeAt(home, "Typed first");
    await typeInSection("headline", "Typed last");
    expect(await save(id)).toEqual([{ status: 200, sent: { headline_text: "Typed last" } }]);
    expect(await stored(id)).toEqual({ ...START, headline_text: "Typed last" });
  }, TIMEOUT);

  it.each(HOMES)("4. first in the Section, then in the %s", async home => {
    const id = sections[home];
    await open(id);
    await typeInSection("headline", "Typed first");
    await typeAt(home, "Typed last");
    expect(await save(id)).toEqual([{ status: 200, sent: { headline_text: "Typed last" } }]);
    expect(await stored(id)).toEqual({ ...START, headline_text: "Typed last" });
  }, TIMEOUT);
});

describe("two fields typed in two homes are both stored, and nothing else is sent", () => {
  it.each(HOMES)("5. the title in the %s, then the subtitle in the Section", async home => {
    const id = sections[home], want = { headline_text: "New title", subheadline_text: "New subtitle" };
    await open(id);
    await typeAt(home, "New title");
    await typeInSection("subheadline", "New subtitle");
    expect(await save(id)).toEqual([{ status: 200, sent: want }]);
    expect(await stored(id)).toEqual({ ...START, ...want });
  }, TIMEOUT);

  it("5. the title in the Section, then the activity in Screen settings", async () => {
    const id = sections["Headline part"], want = { headline_text: "New title", activity: "Insurance" };
    await open(id);
    await typeInSection("headline", "New title");
    await toScreenSettings();
    await control("fn-outline/section/activity").selectOption("Insurance");
    expect(await save(id)).toEqual([{ status: 200, sent: want }]);
    expect(await stored(id)).toEqual({ ...START, ...want });
  }, TIMEOUT);
});
