// T44. One database per example, including two simultaneous attempts on the same draft.
// The board, section editor and publication UI run in Chromium over the real admin router.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { operator } from "./helpers/t37-operator";
import { addSite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { openPlace } from "./helpers/quote-tabs";

const screens = ["A", "B", "C"] as const;
const parts = [...screens, "D"] as const;
type Part = typeof parts[number];
type Example = Part | "AD" | "alternative";
const labels = { A: "Goal", B: "Continue", C: "Continue", D: "Terms" };
const missing = /deleted|missing|removed|no longer exists?|doesn['’]t exist|not found|cannot find|can['’]t find|is gone/i;
const screen = /\bscreen\b/i, popup = /\bpop[- ]?up\b/i;
const second = /\bscreen\s*2\b/i;
const stranded = new RegExp(missing.source + "|no way (?:on|forward)|cannot (?:continue|go on)|can['’]t (?:continue|go on)|stuck|stranded", "i");
let kit: Awaited<ReturnType<typeof openKit>>;
let page: Page;
let sent: string[], dialogs: string[];
beforeEach(async () => {
  kit = await openKit({ seedOffers: false });
  kit.database.exec("PRAGMA foreign_keys = ON");
  page = await kit.open(1280, 1000);
  page.setDefaultNavigationTimeout(15_000);
  sent = [];
  dialogs = [];
  // Record at dispatch. A request with no reply yet counts, too.
  page.on("request", r => {
    if (!["GET", "HEAD"].includes(r.method())) sent.push(new URL(r.url()).pathname);
  });
  page.on("dialog", dialog => { if (dialog.type() !== "beforeunload") dialogs.push(dialog.message()); });
}, 30_000);
afterEach(async () => {
  await kit?.close();
  kit?.database.close();
});

describe("T44.1 · first publication", () => {
  for (const which of screens) {
    it(`1 ${which} · Save blocks Screen 2 without sending an enable request`, async () => {
      const f = await fixture(which);
      const check = await saveBlue(f);
      expect.soft(check.blockers, check.warnings.join("\n")).toContainEqual(expect.stringMatching(second));
      for (const block of check.blockers) {
        expect.soft(block).toMatch(second);
        expect.soft(block).toMatch(stranded);
      }
      expect.soft(check.visible).toBe(false);
      expect(enableRequests()).toHaveLength(0);
    }, 30_000);

    for (const count of [1, 2]) {
      it(`${count + 1} ${which} · ${count} direct attempt(s) return the same 409 and leave Blue off`, async () => {
        const f = await fixture(which);
        // Both requests start before we await either response.
        const replies = await Promise.all(Array.from({ length: count }, () => enable(f)));
        const failures = await Promise.all(replies.map(async r => ({ status: r.status, body: await r.json() as Obj })));
        for (const answer of failures) {
          expect.soft(answer.status, JSON.stringify(answer.body)).toBe(409);
          const block = serverBlock(answer.body);
          expect.soft(block).toMatch(second);
          expect.soft(block).toMatch(stranded);
          expect.soft(block).toEqual(serverBlock(failures[0]!.body));
        }
        await checkBlue(f, false);
      }, 30_000);
    }
  }
  for (const which of ["D", "alternative"] as const) {
    const label = which === "D" ? "Read Terms" : "Visit Old";
    it(`${which === "D" ? 4 : 6} · a way forward remains, warn about ${label} and allow override`, async () => {
      const f = await fixture(which);
      const check = await saveBlue(f);
      expect.soft(check.blockers).toEqual([]);
      expect.soft(check.warnings.find(line => line.includes(label)), check.warnings.join("\n")).toMatch(missing);
      expect.soft(check.offered).toBe(true);
      expect(enableRequests()).toHaveLength(0);
    }, 30_000);
  }
  it("5 · Publish anyway puts Blue on after reload", async () => {
    const f = await fixture("D");
    await reviewBlue(f);
    expect(enableRequests()).toHaveLength(0);
    await publishAnyway();
    await checkBlue(f, true);
  }, 30_000);
});

describe("T44.2 · destinations in the editor", () => {
  for (const which of parts) {
    it(`1 ${which} · selected part identifies the lost target`, async () => {
      const f = await fixture(which);
      await openAsk(f);
      expectMissing(await panel(which), which);
    }, 30_000);
    it(`3 ${which} · an unplaced target still exists`, async () => {
      const f = await fixture(which, true);
      await openAsk(f);
      const words = await panel(which);
      expect(words).toContain(labels[which]);
      expect(words).not.toMatch(/deleted|no longer exists|doesn['’]t exist|was removed|has been removed|not found|missing (screen|pop[- ]?up)|(screen|pop[- ]?up) (is )?(missing|gone)/i);
    }, 30_000);
  }
  it("2 · another Old cannot repair Goal's original destination", async () => {
    const f = await fixture("A");
    const replacement = await plain("Old");
    expect(replacement).not.toBe(f.old);
    await place(f.variant, [f.ask, f.finish, replacement]);
    await openAsk(f);
    expectMissing(await panel("A", f.old), "A");
    expect(savedTargets(f)).toEqual([f.old]);
  }, 30_000);

  it("4 · Save asks once for both findings before sending a change", async () => {
    const f = await fixture("AD");
    await editAsk(f);
    await save().click();
    await question(f);
  }, 30_000);
  it("5 · Cancel keeps Ask on disk and Tell us in the editor", async () => {
    const f = await fixture("AD");
    const text = await editAsk(f);
    await save().click();
    await cancel();
    await page.locator("#lg-section-save:focus").waitFor();
    expect(await text.inputValue()).toBe("Tell us");
    expect(writes(f)).toHaveLength(0);
    expect(storedText(f)).toBe("Ask");
  }, 30_000);
  it("6 · double Save with usage outstanding yields one complete question", async () => {
    const f = await fixture("AD");
    await editAsk(f);
    await save().click();
    await cancel();
    await page.goto("about:blank");
    const held = await holdUsage(f);
    try {
      await editAsk(f, held);
      await save().dblclick();
      expect(writes(f)).toHaveLength(0);
      expect(await all().count()).toBe(0);
    } finally { held.release(); }
    await question(f);
  }, 30_000);
  it("7 · Save for all saves the edit once and preserves both destinations", async () => {
    const f = await fixture("AD");
    await editAsk(f);
    await save().click();
    expect(await visibleQuestions()).toHaveLength(1);
    expect(writes(f)).toHaveLength(0);
    await saveForAll(f);
    expect(writes(f)).toHaveLength(1);
    expect(savedTargets(f)).toEqual([f.old, f.terms]);
    await openAsk(f);
    expect(await (await ordinaryText()).inputValue()).toBe("Tell us");
    await panel("A", f.old);
    await panel("D", f.terms);
    expect(savedTargets(f)).toEqual([f.old, f.terms]);
  }, 30_000);
});

function expectMissing(words: string, which: Part) {
  expect.soft(words).toContain(labels[which]);
  expect.soft(words).toMatch(which === "D" ? popup : screen);
  expect.soft(words).toMatch(missing);
}

async function question(f: Fixture) {
  const questions = await visibleQuestions();
  expect.soft(questions).toHaveLength(1);
  const words = questions[0] ?? "";
  expect.soft(words).toContain("Ask");
  expectMissing(words, "A");
  expectMissing(words, "D");
  // Both findings can share a heading such as "Missing destinations".
  const grouped = /(?:screens? and pop[- ]?ups?|destinations|targets|links)\b/i.test(words);
  if (!grouped) expect.soft(words.match(new RegExp(missing.source, "gi"))?.length ?? 0).toBeGreaterThanOrEqual(2);
  expect.soft(writes(f)).toHaveLength(0);
  expect.soft(storedText(f)).toBe("Ask");
}

// Build ordinary, valid sections first. Save the destinations while both targets are
// available to the editor. Only then remove the placements, then the library records.
const title = { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" };
const words = (text: string) => ({ type: "TextBlock", question_id: "t_words", props: { text, role: "body" } });
const next = { type: "ContinueButton", question_id: "b_next", props: { label: "Continue" } };
const slot = (section_id: string) => ({ kind: "fixed", section_id });

async function section(name: string, components: Obj[], isPopup = false): Promise<string> {
  const row = await kit.send("POST", "/sections", {
    section_name: name, headline_text: name, activity: "Test", vertical: "Test", status: "active",
    continue_mode: "button", content_json: { components }, ...(isPopup && { display_mode: "popup" }),
  });
  return row.public_id;
}
const plain = (name: string) => section(name, [title, words(name), next]);
const place = (variant: string, ids: string[]) => kit.send("PUT", `/variants/${variant}`, {
  pages: ids.map((id, i) => ({ name: `Page ${i + 1}`, slots: [slot(id)] })),
});

interface Fixture {
  id: string; funnel: string; variant: string; slug: string;
  ask: string; finish: string; old: string; terms: string;
}
async function fixture(which: Example, retain = false): Promise<Fixture> {
  kit.database.exec("INSERT INTO verticals (slug, name) VALUES ('Test', 'Test')");
  addSite(kit.database as SqliteDb, "blue", "Blue", "Test");
  kit.database.exec("INSERT INTO domains (site_id, hostname, status) VALUES ('blue', 'blue.example', 'active')");
  const welcome = await plain("Welcome"), ask = await plain("Ask"), finish = await plain("Finish"), old = await plain("Old");
  const q = await kit.send("POST", "/quotes", {
    quote_name: "Test quote", funnel_name: "Main", activity: "Test", verticals: ["Test"], status: "active",
  });
  const id: string = q.public_id, funnel: string = q.funnels[0].public_id, variant: string = q.funnels[0].variants[0].public_id;
  const shared = `/quotes/${id}/shared-page`;
  if (!(await kit.send("GET", shared)).shared_page) await kit.send("POST", shared, {});
  await kit.send("PUT", shared, { slots: [slot(welcome)] });
  await place(variant, [ask, finish, old]);
  const move = `/dyn/looks-move/${funnel}`;
  const { token } = await kit.send("GET", move + "/compare");
  await kit.send("POST", move, { token });

  const rules = `/dyn/l7/settings?quote=${id}`;
  const terms = which.includes("D") ? await section("Terms", [words("Conditions")], true) : "";
  if (terms) await kit.send("PUT", rules, { rules: [{ id: "open", trigger: { kind: "manual" }, popup: terms, where: [], once: true }] });
  const slug = "ask-" + (which === "alternative" ? "b" : which[0]!.toLowerCase());
  const f = { id, funnel, variant, ask, finish, old, terms, slug };
  const components: Obj[] = [title, words("Ask")];
  if (which.includes("A")) components.push({
    type: "FreeTextQuestion", question_id: "q_goal", question_key: "goal", internal_field: "goal", answer_type: "string",
    required: true, props: { label: "Goal", dyn: { after_answer: { then: "go_to", go_to: { "*": old } } } },
  });
  if (terms) components.push({
    type: "TextBlock", question_id: "t_link", props: { text: "Read Terms", role: "body",
      dyn: { linked_words: { links: [{ words: "Terms", popup: terms }] } } },
  });
  if (which !== "B" && which !== "C") components.push(next);
  if (which === "B" || which === "C" || which === "alternative") {
    const action = which === "C" ? { do: "link", links: { other: "/help" }, new_tab: true, then_screen: old }
      : { do: "go_to", screen: old };
    components.push({ type: "ContinueButton", question_id: "b_visit",
      props: { label: which === "alternative" ? "Visit Old" : "Continue", dyn: { button_action: action } } });
  }
  await kit.send("PATCH", `/sections/${ask}`, { content_json: { components } });
  const targets = [which === "D" ? "" : old, terms].filter(Boolean);
  expect(savedTargets(f)).toEqual(targets);
  if (which === "AD") {
    const reply = await enable(f);
    expect(reply.status, await reply.text()).toBe(200);
  }
  if (which !== "D") await place(variant, [ask, finish]);
  if (terms) await kit.send("PUT", rules, { rules: [] });
  for (const target of targets) {
    if (!retain) await kit.send("DELETE", `/sections/${target}`);
    const present = kit.database.prepare("SELECT 1 FROM leadgen_sections WHERE public_id = ?").get(target);
    expect(Boolean(present)).toBe(retain);
  }
  expect(savedTargets(f)).toEqual(targets);
  return f;
}

function savedTargets(f: Fixture): string[] {
  return kit.stored(f.ask).flatMap(part => {
    const dyn = part.props?.dyn;
    if (part.question_id === "q_goal") return [dyn?.after_answer?.go_to?.["*"]];
    if (part.question_id === "t_link") return [dyn?.linked_words?.links?.find((link: Obj) => link.words === "Terms")?.popup];
    if (part.question_id === "b_visit") return [dyn?.button_action?.screen ?? dyn?.button_action?.then_screen];
    return [];
  });
}
const storedText = (f: Fixture) => kit.stored(f.ask).find(p => p.question_id === "t_words")?.props.text;

function enable(f: Fixture) {
  return kit.ask(`${API}/quotes/${f.id}/activation/blue`, {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: true, slug: f.slug }),
  });
}
function serverBlock(body: Obj): string {
  return (body.problems ?? []).filter((p: Obj) => p.severity === "error" && second.test(p.message))
    .map((p: Obj) => p.message).sort().join("\n");
}

const enableRequests = () => sent.filter(path => path.endsWith("/activation/blue"));
const writes = (f: Fixture) => sent.filter(path => path === API + "/sections/" + f.ask);
// 4cee1a05b puts each site's On and Address controls inside its own row.
const blueRow = () => page.locator('details[data-site-id="blue"]').filter({
  has: page.locator("[data-site-name]").filter({hasText:/^Blue$/}),
});
const blue = () => blueRow().getByRole("checkbox", { name: "On", exact: true });
const address = () => blueRow().getByLabel("Address", { exact: true });
const anyway = () => page.getByRole("button", { name: "Publish anyway", exact: true });

async function sites(f: Fixture) {
  const op = operator(page, EDITOR);
  await op.board(f.id, f.funnel, f.variant);
  await openPlace(page, "activation");
  if (!await blueRow().isVisible()) await op.tab("Sites");
  if (await blueRow().getAttribute("open") === null) await blueRow().locator("summary").click();
  await blue().waitFor();
}
async function checkBlue(f: Fixture, on: boolean) {
  await sites(f);
  expect.soft(await blue().isChecked()).toBe(on);
  if (on) expect(await address().inputValue()).toBe(f.slug);
  const activation = await kit.send("GET", `/quotes/${f.id}/activation`);
  expect(activation.sites.find((site: Obj) => site.site_id === "blue")?.enabled).toBe(on);
}
async function reviewBlue(f: Fixture) {
  await sites(f);
  expect(await blue().isChecked()).toBe(false);
  await blue().check();
  await address().fill(f.slug);
  await blueRow().locator("[data-save-activation]").click();
  await operator(page, EDITOR).settle();
}
async function saveBlue(f: Fixture) {
  await reviewBlue(f);
  const op = operator(page, EDITOR);
  const visible = await anyway().isVisible();
  const offered = visible && await anyway().isEnabled();
  // Publish review shows the decision. The full list is behind Status > Open check.
  const panel = page.locator("#lg-preflight-panel");
  if (!await panel.isVisible()) {
    await op.tab("Status");
    await op.button(/^Open check/).click();
  }
  await panel.waitFor();
  const rows = (severity: string) => panel.locator(`[data-problem-severity="${severity}"]:visible`).allInnerTexts();
  return { blockers: [...await rows("error"), ...await panel.locator("[data-preflight-code]:visible").allInnerTexts()],
    warnings: await rows("warning"), visible, offered };
}
async function publishAnyway() {
  const [reply] = await Promise.all([
    page.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/activation/blue")),
    anyway().click(),
  ]);
  expect(reply.status(), await reply.text()).toBe(200);
}

// Only read the selected part. A message in the Checks drawer cannot satisfy a panel assertion.
async function openAsk(f: Fixture) {
  const [check] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === API + "/dyn/check/section/" + f.ask, { timeout: 12_000 }),
    page.goto(`${EDITOR}/admin/leadgen/sections/${f.ask}/edit?quote_id=${f.id}&funnel=${f.funnel}`),
  ]);
  expect(check.ok()).toBe(true);
  await check.finished();
  await expect.poll(() => page.locator("[data-check-status]").textContent()).toBe("");
}
async function selectPart(qid: string, kind: string) {
  await operator(page, EDITOR).part(qid);
  const entry = page.locator(`[data-insp-entry="part-${kind}"]:visible`);
  await entry.waitFor();
  const content = entry.locator('[data-insp-tab-btn="Content"]');
  if (await content.getAttribute("aria-selected") !== "true") await content.click();
  return entry;
}
async function panel(which: Part, expectedSelection?: string) {
  const entry = which === "A" ? await selectPart("q_goal", "free-text") :
    which === "D" ? await selectPart("t_link", "text") : await selectPart("b_visit", "button");
  // T115 can put Linked words inside More. Reveal the picker before reading its saved ID.
  const more = entry.locator('details[data-part-fold="More"]:not([open]):has(select[data-l2=link-popup]) > summary:visible');
  if (which === "D" && await more.isVisible()) await more.click();
  const fold = which === "D" ? "linked-words" : "after";
  const summary = entry.locator(`details[data-insp-group$="/${fold}"]:not([open]) > summary:visible`).first();
  if ((which === "A" || which === "D") && await summary.isVisible()) await summary.click();
  await operator(page, EDITOR).settle();
  if (expectedSelection) {
    // An identically named replacement is not the saved destination. Check the visible picker's value too.
    const picks = await entry.locator("select:visible").evaluateAll((els: any[]) => els.map(el => el.value));
    expect.soft(picks, labels[which]).toContain(expectedSelection);
  }
  // innerText alone includes every option of a select and omits the typed words.
  // The panel of a part starts above its tabs: a line there about this part belongs to it.
  return entry.evaluate((root: any) => {
    const out: string[] = [];
    const above = [...root.ownerDocument.querySelectorAll("[data-insp-part-findings]")];
    for (const el of [...above, root, ...root.querySelectorAll("*")]) {
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      if (el.tagName === "SELECT") out.push(el.selectedOptions[0]?.textContent ?? "");
      else if (/^(INPUT|TEXTAREA)$/.test(el.tagName)) out.push(el.value);
      else if (!/^(OPTION|OPTGROUP|SCRIPT|STYLE)$/.test(el.tagName)) {
        for (const n of el.childNodes) if (n.nodeType === 3) out.push(n.data);
      }
    }
    return out.join(" ").replace(/\s+/g, " ").trim();
  });
}

const save = () => page.locator("#lg-section-save");
const all = () => page.locator("[data-insp-save-all]:visible");
async function ordinaryText() {
  const entry = await selectPart("t_words", "text");
  return entry.locator('[data-insp-control="part-text/content/text"] :is(textarea, input):visible').first();
}
async function editAsk(f: Fixture, held?: { waiting(): boolean }) {
  await openAsk(f);
  if (held) await expect.poll(held.waiting).toBe(true);
  else await page.locator("[data-insp-live-text]:visible").waitFor();
  const text = await ordinaryText();
  expect(await text.inputValue()).toBe("Ask");
  await text.fill("Tell us");
  await text.press("Tab");
  await page.locator('#lg-section-save[aria-disabled="false"]').waitFor();
  return text;
}
async function holdUsage(f: Fixture) {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let waiting = false;
  await page.route(url => url.pathname === API + "/sections/" + f.ask + "/usage", async route => {
    const res = await kit.ask(route.request().url().slice(EDITOR.length), { method: "GET", headers: route.request().headers() });
    const body = Buffer.from(await res.arrayBuffer());
    waiting = true;
    await gate;
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
  });
  return { waiting: () => waiting, release };
}
async function visibleQuestions() {
  await all().first().waitFor();
  expect.soft(await all().count()).toBe(1);
  expect.soft(dialogs).toEqual([]);
  // T343.1 moves the live findings into the confirmation dialog until the decision.
  return page.locator("dialog.studio-confirm[open]:visible:has([data-insp-save-all]:visible)").allInnerTexts();
}
async function cancel() {
  await page.locator("[data-insp-save-cancel]:visible").click();
  await all().waitFor({ state: "hidden" });
  await page.locator("[data-insp-live-notice] [data-insp-live-text]:visible").waitFor();
}
async function saveForAll(f: Fixture) {
  const [reply] = await Promise.all([
    page.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === API + "/sections/" + f.ask),
    all().click(),
  ]);
  expect(reply.status(), reply.ok() ? "" : await reply.text()).toBe(200);
  await all().waitFor({ state: "hidden" });
  await operator(page, EDITOR).settle();
  expect(await all().count()).toBe(0);
  expect(dialogs).toEqual([]);
}
