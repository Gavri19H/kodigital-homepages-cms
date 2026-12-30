// SEEN_AS labels the checkout. Both versions get the same part and the same gestures.
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect as screen, type Locator, type Page } from "@playwright/test";
import { afterAll, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { fixture, type Obj } from "./helpers/dyn-look-p05-editor";
import { loadFixture } from "./helpers/dyn-look-p05-fixture-load";
import { saveSection } from "./helpers/dyn-look-section-save";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const origin = "https://studio.test";
const source = process.env.SEEN_AS;
const entry = "part-text", key = "text.letter_spacing", words = "Choose a trail.";
const journeys = ["a mouse", "b keyboard", "c delayed reply", "d undo in field"] as const;
type Journey = typeof journeys[number];

// Use the local admin router for every editor request, including the delayed reply.
// Each round gets its own database. Read the saved part from SQLite by question id.
async function setup(db: SqliteDb, undo = false) {
  const { kv, store } = makeKvStub();
  kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
  const bindings = { ...env(db), CACHE: kv };
  Object.assign(bindings.MEDIA, { get: async () => null });
  const request = async (path: string, init: RequestInit = {}) => {
    const pending: Promise<unknown>[] = [];
    const response = await admin.request(path, init, bindings, {
      waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } },
    } as never);
    await Promise.all(pending);
    return response;
  };
  const ids = await loadFixture(async (method, path, body) => {
    const res = await request("/api/admin/leadgen" + path, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: res.status, text: await res.text() };
  }, fixture(), id => markOlderEngine(db, id));
  const section = ids.sections[entry]!;
  function read() {
    const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(section) as Obj;
    return JSON.parse(row.content_json) as { components: Obj[] };
  }
  const draft = read();
  const index = draft.components.findIndex(p => p.type === "TextBlock");
  const qid = draft.components[index]!.question_id;
  // Unlike text.size, spacing doesn't migrate with Kind. Distinct values identify
  // the rendered rows even when their captions and available controls coincide.
  draft.components[index] = {
    type: "TextBlock", question_id: qid, props: { role: undo ? "helper" : "heading", text: words },
    look: { headline: { [key]: 1 }, helper_text: { [key]: 2 } },
  };
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(draft), section);
  const saved = () => read().components.find(p => p.question_id === qid)!;
  const path = "/admin/leadgen/sections/" + section + "/edit?quote_id=" + ids.quote;
  return { request, path, qid, section, funnelId: ids.funnel, draft, saved };
}
type Site = Awaited<ReturnType<typeof setup>>;

it("loads the Text editor and checks both row markers without a browser", async () => {
  const db = createDb();
  try {
    const site = await setup(db);
    const response = await site.request(site.path);
    expect(response.status).toBe(200);
    expect((await response.text()).includes("part-text/content/role")).toBe(true);
    for (const [role, kind, marker] of [["headline", "heading", 1], ["helper_text", "helper", 2]] as const) {
      const draft = structuredClone(site.draft);
      draft.components.find(p => p.question_id === site.qid)!.props.role = kind;
      const plan = await site.request("/api/admin/leadgen/looks/plan", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: "part", targetId: site.section, funnelId: site.funnelId, role,
          part: { partType: "TextBlock", partIndex: 0, questionId: site.qid }, draft, changes: { [key]: 7 } }),
      });
      const data = await plan.json() as Obj;
      expect(plan.status).toBe(200);
      expect(data.model.tabs.some((t: Obj) => t.keys.some((k: Obj) => k.key === key))).toBe(true);
      expect(data.values[key]).toBe(marker);
      expect(data.node.look[role][key]).toBe(7);
    }
  } finally { db.close(); }
}, 60_000);

async function serve(page: Page, site: Site, slow: boolean, first: number) {
  const trace = { held: 0, released: 0, edits: [] as string[], pending: 0, lastPlan: 0 };
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.startsWith("/media/")) return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"/>' });
    if (url.origin !== origin || !url.pathname.includes("/admin/leadgen/")) return route.abort();
    const body = url.pathname.endsWith("/looks/plan") ? req.postDataJSON() : undefined;
    const plan = body?.part?.questionId === site.qid;
    if (plan) trace.pending++;
    const value = plan ? body.changes?.[key] : undefined;
    if (value != null) trace.edits.push(body.role + "=" + value);
    try {
      const res = await site.request(url.pathname + url.search, {
        method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
      });
      const buffer = Buffer.from(await res.arrayBuffer());
      if (slow && !trace.held && value === first && body.role === "headline") {
        trace.held = Date.now();
        await delay(1500);
        trace.released = Date.now();
      }
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: buffer });
    } finally {
      if (plan) { trace.pending--; trace.lastPlan = Date.now(); }
    }
  });
  return trace;
}

class Unreachable extends Error {}
const focused = (target: Locator) => target.and(target.page().locator(":focus")).count();
async function tabTo(target: Locator, backwards = false) {
  const key = backwards ? "Shift+Tab" : "Tab";
  for (let i = 0; i < 180; i++) {
    if (await focused(target)) return;
    await target.page().keyboard.press(key);
  }
  throw new Unreachable(key + " did not reach " + target);
}

function controls(page: Page) {
  const panel = page.locator('[data-insp-entry="part-text"]:visible').first();
  const kind = panel.locator('[data-insp-control="part-text/content/role"]');
  const style = panel.locator('[data-insp-tab="Style"]');
  const picker = style.locator("select[data-here-role]");
  const row = style.locator('[data-look-key="' + key + '"]');
  const field = row.locator('[data-look-input] input[type="number"]');
  const tab = (name: string) => panel.locator('[data-insp-tab-btn="' + name + '"]');
  const selectedKind = () => kind.locator('[data-insp-option][aria-pressed="true"]').getAttribute("data-insp-option");

  async function activate(target: Locator, keyboard: boolean, backwards = false) {
    if (!keyboard) return target.click();
    await tabTo(target, backwards);
    await page.keyboard.press("Enter");
  }
  async function openStyle(keyboard: boolean) {
    if (!await style.isVisible()) await activate(tab("Style"), keyboard, keyboard);
    await style.waitFor();
    await style.locator("select[data-here-role]:enabled").waitFor({ state: "attached" });
    // Live has a Text group in the look panel. Release moves the rows into folds.
    const opener = row.locator("xpath=ancestor::details[not(@open)]/summary")
      .or(row.locator("xpath=ancestor::*[@data-look-tab]/*[@data-look-tab-toggle][@aria-expanded='false']"))
      .filter({ visible: true }).first();
    if (!await field.isVisible() && await opener.isVisible()) await activate(opener, keyboard);
    await field.waitFor();
  }
  async function chooseKind(want: "Helper" | "Heading", keyboard: boolean) {
    await activate(tab("Content"), keyboard, true);
    await kind.waitFor();
    const contentFocused = !!await focused(tab("Content"));
    const list = kind.locator("select[data-insp-list]");
    if (await list.isVisible()) {
      // The native popup isn't a set of DOM buttons. Open it by mouse in
      // the mouse journeys, then use the list's own type-ahead and Enter.
      if (keyboard) await tabTo(list);
      else await list.click();
      for (const k of want.slice(0, 3).toLowerCase()) await page.keyboard.press(k);
      if (!keyboard) await page.keyboard.press("Enter");
      return { contentFocused, list: await list.inputValue(), picked: await selectedKind() };
    } else {
      await activate(kind.locator('[data-insp-option="' + want + '"]:visible'), keyboard);
      return { contentFocused, picked: await selectedKind() };
    }
  }
  async function type(value: number, keyboard: boolean) {
    if (keyboard) await tabTo(field);
    else await field.click();
    if (!await focused(field)) throw new Unreachable("Letter spacing lost focus before typing");
    await page.keyboard.press("ControlOrMeta+a");
    for (const digit of String(value)) await page.keyboard.press(digit);
    if (await field.inputValue() !== String(value)) throw new Unreachable("Letter spacing did not take " + value);
  }
  async function selection() {
    return { selected: await picker.inputValue(), disabled: await picker.isDisabled(), fieldFocused: !!await focused(field) };
  }
  async function observe(first: number) {
    const current = await selection();
    const label = await picker.locator("option:checked").textContent();
    const offers = await picker.locator("option").allTextContents();
    const value = await field.inputValue();
    const rows = value === "2" ? "helper_text" : value === "1" || value === String(first) ? "headline" : "unknown";
    return { kind: await selectedKind(), ...current, label, offers, rows, value };
  }
  return { panel, field, selectedKind, chooseKind, openStyle, type, observe, selection };
}

async function preview(page: Page, expected: number) {
  await page.locator("[data-preview-show]:visible").first().click();
  const frame = page.frameLocator('[data-overlay-page="phone"] iframe');
  const text = frame.locator("p.lg-helper, h2.lg-text-heading").filter({ hasText: words }).first();
  await frame.locator("body").waitFor({ state: "attached" });
  if (!await text.waitFor({ timeout: 5000 }).then(() => true, () => false))
    return { kind: null, text: "No visible heading or helper containing " + words, spacing: null };
  const kind = await text.getAttribute("class");
  let spacing = expected + "px";
  try { await screen(text).toHaveCSS("letter-spacing", spacing, { timeout: 1500 }); }
  catch (e) {
    const actual = (e as Obj).matcherResult?.actual;
    if (typeof actual !== "string") throw e;
    spacing = actual;
  }
  return { kind, text: await text.innerText(), spacing };
}

const reason = (e: unknown) => String(e).split("\n").slice(0, 3).join(" ").slice(0, 350);
function report(journey: Journey, round: number, verdict: string, why: string, saved: Obj | undefined, facts: Obj) {
  process.stdout.write([source + " " + journey, round, verdict, why || "-", JSON.stringify(saved?.look ?? {}),
    JSON.stringify(facts)].join(" | ") + "\n");
}

async function run(page: Page, site: Site, journey: Journey, round: number, facts: Obj) {
  const keyboard = journey === "b keyboard", slow = journey === "c delayed reply", undo = journey === "d undo in field";
  const first = 2 + round, next = 5 + round;
  const trace = await serve(page, site, slow, first);
  facts.edits = trace.edits;
  const wrong: string[] = [];
  let cannot = "";
  const ui = controls(page);
  await page.goto(origin + site.path);
  const outline = page.locator('[data-outline-qid="' + site.qid + '"] [data-outline-row]:visible').first();
  const layers = page.locator('[data-rail-tab="layers"]:visible').first();
  if (!await outline.isVisible() && await layers.isVisible()) await layers.click();
  for (let attempt = 0; attempt < 20 && !await ui.panel.isVisible(); attempt++) {
    await outline.click();
    if (!await ui.panel.isVisible()) await delay(150);
  }
  await ui.panel.waitFor();
  await ui.openStyle(false);
  const start = await ui.observe(first);
  if (start.kind !== (undo ? "Helper" : "Heading") || start.selected !== (undo ? "helper_text" : "headline")
    || start.value !== (undo ? "2" : "1"))
    throw new Error("Unexpected starting panel " + JSON.stringify(start));

  // From the open Style group through the second Tab, b uses only the keyboard.
  if (!undo) {
    await ui.type(first, keyboard);
    await page.keyboard.press("Tab");
    if (slow) {
      const end = Date.now() + 5000;
      while (!trace.held && Date.now() < end) await delay(10);
      if (!trace.held) throw new Unreachable("No reply for the first Headline spacing edit to hold");
    }
  }
  // Undo should make the same Heading -> Helper transition as a, b and c.
  const want = undo ? "Heading" : "Helper";
  const choice = facts.choice = await ui.chooseKind(want, keyboard);
  if (choice.picked !== want || (choice.list && choice.list !== want))
    throw new Unreachable("Choosing " + want + " left " + JSON.stringify(choice));
  if (slow) {
    facts.changedAfterMs = Date.now() - trace.held;
    if (trace.released) cannot = "The 1500 ms reply arrived before the Helper choice was observed";
  }
  facts.atKindChange = await ui.selection();
  await ui.openStyle(keyboard);
  if (undo) {
    // Make the Kind change the last history step. No character has been
    // typed in this input, so native text undo cannot undo a Style edit.
    await ui.field.click();
    if (!await focused(ui.field)) throw new Unreachable("Could not place the caret for Undo");
    await page.keyboard.press("ControlOrMeta+z");
    facts.undoKind = await ui.selectedKind();
    if (facts.undoKind === "Heading") cannot = "Ctrl+Z in the number input left Heading selected (native field undo)";
    await page.keyboard.press("Tab");
  }
  // Let the held reply, any retry with the new draft, and the resulting
  // panel load finish. Do not reselect the part or change the element.
  const until = Date.now() + 15_000;
  do {
    await delay(100);
  } while ((trace.pending || Date.now() - trace.lastPlan < 400) && Date.now() < until);
  if (slow) facts.heldMs = trace.released - trace.held;
  await ui.openStyle(keyboard);
  const state = facts["Which element"] = await ui.observe(first);
  const heading = undo && facts.undoKind === "Heading";
  const expected = heading ? "headline" : "helper_text";
  if (state.kind !== (heading ? "Heading" : "Helper")) wrong.push("Kind changed to " + state.kind);
  if (state.selected !== expected || state.label !== (heading ? "Headline" : "Helper text"))
    wrong.push("Which element shows " + state.label);
  if (!state.offers.includes("Helper text") || !state.offers.includes("Headline")) wrong.push("missing element option");
  if (state.rows !== expected) wrong.push("rows belong to " + state.rows);

  await ui.type(next, keyboard);
  const during = facts.whileTyping = await ui.selection();
  if (during.selected !== expected) wrong.push("typing targets " + during.selected);
  await page.keyboard.press("Tab");
  await saveSection(page);
  await page.reload();
  const stored = site.saved();
  facts.savedKind = stored.props.role;
  if (stored.props.role !== (heading ? "heading" : "helper")) wrong.push("stored kind " + stored.props.role);
  const destinations = Object.keys(stored.look ?? {}).filter(role => stored.look[role][key] === next);
  facts.writtenTo = destinations;
  if (destinations.length !== 1 || destinations[0] !== expected) wrong.push(next + "px saved to " + (destinations.join(",") || "no element"));
  if (!undo && stored.look?.headline?.[key] !== first) wrong.push("first Headline value missing");
  const shown = facts.preview = await preview(page, next);
  if (!shown.kind?.split(" ").includes(heading ? "lg-text-heading" : "lg-helper") || shown.spacing !== next + "px")
    wrong.push("preview shows " + shown.kind + " at " + shown.spacing);
  report(journey, round, cannot ? "CAN'T BE MADE" : wrong.length ? "WRONG" : "RIGHT",
    [cannot, ...wrong].filter(Boolean).join(", "), stored, facts);
}

for (const journey of journeys) for (const round of [1, 2, 3]) {
  it.skipIf(source !== "live" && source !== "release")(journey + " round " + round, async () => {
    const db = createDb();
    try {
      const site = await setup(db, journey === "d undo in field");
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
        page.setDefaultNavigationTimeout(60_000);
        page.setDefaultTimeout(20_000);
        const facts: Obj = {};
        try { await run(page, site, journey, round, facts); }
        catch (e) {
          // Missing or inaccessible controls can prevent a gesture. Keep
          // infrastructure and unexpected test failures visible to CI.
          if (!(e instanceof Unreachable) && !(e instanceof Error && e.name === "TimeoutError" && /locator\./.test(e.message))) throw e;
          report(journey, round, "CAN'T BE MADE", reason(e), site.saved(), facts);
        }
      } finally { await browser.close(); }
    } finally { db.close(); }
  }, 180_000);
}
