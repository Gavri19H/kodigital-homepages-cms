import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { dynAdminRoutes } from "../src/public/leadgen/dynamic/registry";
import * as invalidation from "../src/public/leadgen/invalidate";
import { loadSharedPages, resolveActivatedFunnelByVariant } from "../src/public/leadgen/resolver";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quoteId = 17;
const quote = mintPublicId("quote");
const variant = mintPublicId("funnel_variant");
const otherQuote = mintPublicId("quote");
const endpoint = "/api/admin/leadgen/dyn/l7/settings";
const url = (id: string | number = quote) => endpoint + "?quote=" + encodeURIComponent(id);
const section = (name: string) => ({ section_public_id: mintPublicId("section"), name });
const placementWarning = (name: string) => name + " is also placed on a page. Remove it from the page; pop-ups open from these rules.";
const email = section("Email");
const paywall = section("Paywall");
const checkout = section("Checkout");
const welcome = section("Welcome back");
const discount = section("Exit discount");
const ended = section("Sale ended");
const otherPopup = section("Another quote's notice");
const otherScreen = section("Another quote's screen");
const libraryPopup = section("Library notice");
const libraryScreen = section("Unplaced screen");
const archivedPopup = section("Retired notice");
const choices = [{ value: 0, label: "New customer" }, { value: 1, label: "Returning customer" }];
const memberQuestion = { type: "ButtonAnswerGroup", question_id: "email_membership", question_key: "membership", internal_field: "customer_tier",
  answer_type: "enum",
  props: { label: "Have you bought from us before?" }, choices };
const emailRule: PopupRule = { id: "member01", popup: welcome.section_public_id,
  trigger: { kind: "after_answer", question: "membership", value: 0 }, where: [email.section_public_id], once: false };
const exitRule: PopupRule = { id: "discount", popup: discount.section_public_id,
  trigger: { kind: "leave" }, where: [checkout.section_public_id, paywall.section_public_id], once: true };

let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;

async function addSection(item: typeof email, mode: string | null, components: readonly unknown[] = [], status = "active") {
  await bindings.DB.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(item.section_public_id, item.name, "quote_funnel", "life", "Details", JSON.stringify({ components }), mode, status).run();
}

beforeEach(async () => {
  sqlite = createDb("0084");
  bindings = env(sqlite);
  const db = bindings.DB;
  for (const [id, publicId] of [[quoteId, quote], [18, otherQuote]] as const) {
    await db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status) VALUES (?, ?, 'Quote', 'quote_funnel', '[]', 'active')")
      .bind(id, publicId).run();
    await db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (?, ?, ?, 'Funnel', 'active')")
      .bind(id, mintPublicId("funnel"), id).run();
    await db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (?, ?, ?)")
      .bind(id, id === quoteId ? variant : mintPublicId("funnel_variant"), id).run();
  }
  const notesQuestion = { type: "FreeTextQuestion", question_key: "notes", internal_field: "customer_tier", props: { label: "Anything else?" } };
  const popupQuestion = { type: "FreeTextQuestion", question_key: "popup_only", internal_field: "popup_note" };
  for (const [item, mode, components] of [
    [email, null, [{ type: "Stack", question_id: "email_stack", children: [memberQuestion] }]],
    [paywall, "screen", [notesQuestion]], [checkout, null, []],
    [welcome, "popup", [popupQuestion]], [discount, "popup", []], [ended, "popup", []],
    [otherPopup, "popup", []], [otherScreen, "screen", []], [libraryPopup, "popup", []],
    [libraryScreen, "screen", [{ ...popupQuestion, question_key: "library_only", internal_field: "library_field" }]],
  ] as const) {
    await addSection(item, mode, components);
  }
  await addSection(archivedPopup, "popup", [], "archived");

  let nextPage = 1;
  let nextSlot = 1;
  async function placePage(quoteOwner: number | null, variantOwner: number | null, position: number, sections: typeof email[]) {
    const pageId = nextPage++;
    await db.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, variant_id, position) VALUES (?, ?, ?, ?, ?)")
      .bind(pageId, mintPublicId("funnel_page"), quoteOwner, variantOwner, position).run();
    for (const [slotPosition, item] of sections.entries()) {
      const slotId = nextSlot++;
      await db.prepare("INSERT INTO leadgen_funnel_page_slots (id, page_id, position) VALUES (?, ?, ?)")
        .bind(slotId, pageId, slotPosition).run();
      // A rearranged funnel can have placement positions opposite to page and slot order.
      await db.prepare(`INSERT INTO leadgen_funnel_variant_sections (section_id, quote_id, variant_id, page_id, slot_id, position)
        SELECT id, ?, ?, ?, ?, ? FROM leadgen_sections WHERE public_id = ?`)
        .bind(quoteOwner, variantOwner, pageId, slotId, 100 - slotId, item.section_public_id).run();
    }
  }
  await placePage(quoteId, null, 0, [email, welcome]);
  await placePage(null, quoteId, 0, [discount]); // Also placed beside a screen later.
  await placePage(null, quoteId, 1, [paywall, discount]);
  await placePage(null, quoteId, 2, [ended, archivedPopup]);
  await placePage(null, quoteId, 3, [checkout]);
  await placePage(null, 18, 0, [otherScreen, otherPopup]);
});

afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
});

const get = (id: string | number = quote) => call(sqlite, "GET", url(id));
function put(rules: unknown[], id: string | number = quote) {
  return admin.request(url(id), {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rules }),
  }, bindings);
}

it("lists the active library for both quote IDs, flags this quote's placements, and keeps its screens and questions in page order", async () => {
  const expected = {
    rules: [],
    part_popups: [], // contract fn-popups, L10-16
    popups: [
      { ...libraryPopup, placed: false }, { ...otherPopup, placed: false },
      { ...ended, placed: true }, { ...discount, placed: true }, { ...welcome, placed: true },
    ],
    screens: [email, paywall, checkout],
    questions: [
      { question_key: "membership", label: memberQuestion.props.label, choices },
      { question_key: "notes", label: "Anything else?" },
    ],
  };
  expect(await get(quote)).toEqual({ status: 200, json: expected });
  expect(await get(quoteId)).toEqual({ status: 200, json: expected });
});

it("keeps this quote's attached pop-ups ahead of newer library entries at the 200-item limit", async () => {
  const newer = Array.from({ length: 201 }, (_, i) => section(`New notice ${i + 1}`));
  for (const item of newer) await addSection(item, "popup");
  const newestFirst = newer.reverse().map(item => ({ ...item, placed: false }));
  const before = (await get()).json;
  expect(before.popups).toEqual(newestFirst.slice(0, 200));
  const placedNames = [welcome.name, discount.name, ended.name].sort();
  expect((before.otherPlacedPopupNames as string[]).sort()).toEqual(placedNames);

  const manual = { ...emailRule, popup: libraryPopup.section_public_id, trigger: { kind: "manual" } };
  const rules = [emailRule, { ...manual, id: "from-button" }, { ...emailRule, id: "repeat" },
    { ...manual, id: "shared-library", popup: otherPopup.section_public_id }];
  expect((await put([{ ...exitRule, where: [] }], otherQuote)).status).toBe(200);
  expect((await put(rules)).status).toBe(200);
  const { json } = await get();
  expect(json.rules).toEqual(rules);
  expect(json.popups).toEqual([
    { ...libraryPopup, placed: false }, { ...otherPopup, placed: false }, { ...welcome, placed: true },
    ...newestFirst.slice(0, 197),
  ]);
  expect((json.otherPlacedPopupNames as string[]).sort()).toEqual([discount.name, ended.name].sort());
  const ui = await startTab();
  await vi.waitFor(() => expect(ui.document.querySelectorAll("[data-l7-warnings] p").map(line => line.textContent).sort())
    .toEqual(placedNames.map(placementWarning).sort()));
});

it("recognizes direct placements by their slotless shared page and preserves the screen picker", async () => {
  const db = bindings.DB;
  const before = (await get()).json;
  const page = await db.prepare("INSERT INTO leadgen_funnel_pages (public_id, quote_id, position) VALUES (?, ?, ?)")
    .bind(mintPublicId("funnel_page"), quoteId, 1).run();
  const pageId = page.meta.last_row_id;
  for (const [position, item] of [libraryPopup, libraryScreen].entries()) {
    await db.prepare(`INSERT INTO leadgen_funnel_variant_sections (variant_id, page_id, position, section_id)
      SELECT ?, ?, ?, id FROM leadgen_sections WHERE public_id = ?`)
      .bind(18, pageId, position, item.section_public_id).run();
  }
  const shared = (await loadSharedPages(db, quoteId)).find(candidate => candidate.id === pageId);
  expect(shared?.slots.flatMap(slot => slot.candidates.map(candidate => candidate.section.public_id)))
    .toEqual([libraryPopup.section_public_id, libraryScreen.section_public_id]);
  const direct = (await get()).json;
  expect(direct.popups).toContainEqual({ ...libraryPopup, placed: true });
  expect(direct.screens).toEqual(before.screens);
  expect(direct.questions).toEqual(before.questions);
  const rule = { ...exitRule, popup: libraryPopup.section_public_id, where: [libraryScreen.section_public_id] };
  const ui = await openTab([rule]);
  expect(ui.document.querySelectorAll("[data-l7-warnings] p").map(line => line.textContent))
    .toContain(placementWarning(libraryPopup.name));
  const check = ui.rows()[0]!.querySelector(`[name="where"][value="${libraryScreen.section_public_id}"]`)!;
  expect(check.checked).toBe(true);
  expect(check.parentNode?.textContent.trim()).toBe("Saved screen no longer listed");

  async function expectDirectPlacementsIgnored() {
    expect((await get()).json.popups).toContainEqual({ ...libraryPopup, placed: false });
    const response = await put([rule]);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ issues: [{ path: "rules[0].where[0]", code: "invalid_screen" }] });
  }
  const changeOwner = db.prepare("UPDATE leadgen_funnel_pages SET quote_id = ? WHERE id = ?");
  await changeOwner.bind(18, pageId).run();
  await expectDirectPlacementsIgnored();
  await changeOwner.bind(quoteId, pageId).run();
  await db.prepare("INSERT INTO leadgen_funnel_page_slots (page_id, position) VALUES (?, ?)").bind(pageId, 0).run();
  await expectDirectPlacementsIgnored();
});

it("combines answers from repeated question keys and labels the field keys emitted by older screens", async () => {
  const extraChoices = [{ value: "1", label: "Member code" }, { value: false, label: "Guest" }];
  const components = [
    { ...memberQuestion, question_id: "checkout_membership", internal_field: "order_tier",
      props: { label: "Membership at checkout?" }, choices: [{ value: 0, label: "Guest checkout" }, ...extraChoices] },
    { type: "FreeTextQuestion", question_id: "order_reference", internal_field: "legacy_ref", props: { label: "Order reference" } },
    { type: "NameFieldsGroup", question_id: "billing_name", props: { label: "Billing name", fields: ["opaque_a", "opaque_b"] } },
  ];
  await bindings.DB.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .bind(JSON.stringify({ components }), checkout.section_public_id).run();
  expect((await get()).json.questions).toEqual([
    { question_key: "membership", label: memberQuestion.props.label, choices: [...choices, ...extraChoices] },
    { question_key: "notes", label: "Anything else?" },
    { question_key: "legacy_ref", label: "Order reference" },
    { question_key: "opaque_a", label: "Billing name — First" },
    { question_key: "opaque_b", label: "Billing name — Last" },
  ]);
});

it("rejects missing and unknown quotes without addressing another quote's rules", async () => {
  for (const path of [endpoint, url(""), url(mintPublicId("quote")), url(999)]) {
    for (const method of ["GET", "PUT"]) {
      const response = await call(sqlite, method, path, method === "PUT" ? { rules: [] } : undefined);
      expect(response.status).toBe(404);
    }
  }
});

it.each([
  ["an archived pop-up", { popup: archivedPopup.section_public_id }, "popup", "invalid_popup", "Choose a pop-up section."],
  ["an unknown pop-up", { popup: mintPublicId("section") }, "popup", "invalid_popup", "Choose a pop-up section."],
  ["a screen as the pop-up", { popup: paywall.section_public_id }, "popup", "invalid_popup", "Choose a pop-up section."],
  // contract C28, L10-02
  ["a pop-up as a screen", { where: [ended.section_public_id] }, "where[0]", "invalid_screen", "Choose a screen from this funnel."],
  ["an unplaced screen", { where: [libraryScreen.section_public_id] }, "where[0]", "invalid_screen", "Choose a screen from this funnel."],
  ["another quote's screen", { where: [otherScreen.section_public_id] }, "where[0]", "invalid_screen", "Choose a screen from this funnel."],
  ["an unknown trigger", { trigger: { kind: "unrecognized" } }, "trigger.kind", "invalid_trigger_kind", "Choose one of the eight pop-up triggers."],
] as const)("rejects %s at its rule and preserves the previous settings", async (_name, change, field, code, message) => {
  expect((await put([exitRule])).ok).toBe(true);
  const response = await put([exitRule, { ...emailRule, ...change }]);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: "Check the pop-up rules.", issues: [
    { path: `rules[1].${field}`, code, message: `Rule 2: ${message}` },
  ] });
  expect((await get()).json.rules).toEqual([exitRule]);
});

it("replaces the stored rules, deletes an empty list, and resolves the published quote after each write", async () => {
  ensureDynamicRegistered();
  const change = dynAdminRoutes().find(route => route.path === "l7/settings" && route.method === "PUT")!.publicChange!;
  const resolve = vi.spyOn(change, "quoteId");
  const purge = vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockResolvedValue({ site_id: "test-site", cache_keys_deleted: 0 });
  const db = bindings.DB;
  for (const site of ["test-site", "other-site"]) {
    await db.prepare("INSERT INTO sites (id, name, domain, vertical_slug, status) VALUES (?, ?, ?, ?, ?)")
      .bind(site, site, site + ".example", "finance", "active").run();
  }
  await db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, ?, ?), (?, ?, ?)")
    .bind("test-site", quoteId, 1, "other-site", 18, 1).run();
  await db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?), (?, ?, ?)")
    .bind(quoteId, "variables", "{}", 18, "popups", '{"rules":[]}').run();

  async function published() {
    const resolved = await resolveActivatedFunnelByVariant(bindings, "test-site", variant);
    expect(resolved).not.toBeNull();
    return buildPublicConfig(resolved!, getFunnelDesign("default")).dyn?.quote?.popups;
  }
  expect((await put([emailRule, exitRule])).ok).toBe(true);
  expect((await get()).json.rules).toEqual([emailRule, exitRule]);
  expect(await published()).toEqual({ rules: [emailRule, exitRule] });
  expect((await put([exitRule], quoteId)).ok).toBe(true);
  expect((await get()).json.rules).toEqual([exitRule]);
  expect(await published()).toEqual({ rules: [exitRule] });
  expect((await put([])).ok).toBe(true);
  expect((await get()).json.rules).toEqual([]);
  expect(await published()).toBeUndefined();
  const remaining = await db.prepare("SELECT quote_id, area, json FROM leadgen_dyn_quote_settings WHERE quote_id IN (?, ?) ORDER BY quote_id")
    .bind(quoteId, 18).all();
  expect(remaining.results).toEqual([
    { quote_id: quoteId, area: "variables", json: "{}" }, { quote_id: 18, area: "popups", json: '{"rules":[]}' },
  ]);
  expect(await Promise.all(resolve.mock.results.map(result => result.value))).toEqual([quoteId, quoteId, quoteId]);
  expect(purge.mock.calls.map(([, site, id]) => [site, id])).toEqual(Array(3).fill(["test-site", quote]));
});

it("mounts the Pop-ups tab and its controls in the quote editor with the quote's public ID", async () => {
  const document = miniDocument(await page(sqlite, "/admin/leadgen/quotes/" + quote + "/edit"));
  expect(document.querySelector('button[data-tab="dyn-popups"]')?.textContent).toBe("Pop-ups");
  const root = document.querySelector(`[data-panel="dyn-popups"] [data-l7-quote="${quote}"]`)!;
  expect(root.querySelector("[data-l7-warnings]")).not.toBeNull();
  expect(root.querySelector("[data-l7-empty]")?.textContent.trim()).toBeTruthy();
  const headers = root.querySelectorAll("th").map(node => node.textContent);
  for (const [i, label] of ["Open", "When", "Where", "How often"].entries()) expect(headers[i]).toContain(label);
  expect(root.querySelector("[data-l7-add]")?.textContent.trim()).toBe("Add a pop-up rule");
  expect(root.querySelector("[data-l7-save]")?.textContent.trim()).toBe("Save");
  expect(root.querySelector("[data-l7-status]")).not.toBeNull();
  const script = dynQuoteTabs().find(tab => tab.key === "popups")!.script!;
  expect(document.querySelectorAll("script").some(node => node.textContent.includes(script))).toBe(true);
});

async function startTab(request: (path: string, init?: RequestInit) => Response | Promise<Response> =
  (path, init) => admin.request(path, init, bindings)) {
  ensureDynamicRegistered();
  const tab = dynQuoteTabs().find(tab => tab.key === "popups")!;
  const document = miniDocument(await tab.render({ db: bindings.DB, quoteId }));
  const fetch = vi.fn(request);
  runInNewContext(tab.script!, { document, window: { crypto }, crypto, fetch });
  expect(fetch.mock.calls[0]?.[0]).toBe(url());
  return {
    document, rows: () => document.querySelectorAll("[data-l7-rows] tr"), fetch,
    save: document.querySelector("[data-l7-save]")!, status: document.querySelector("[data-l7-status]")!,
  };
}

async function openTab(rules: PopupRule[]) {
  expect((await put(rules)).ok).toBe(true);
  const ui = await startTab();
  await vi.waitFor(() => expect(ui.rows()).toHaveLength(rules.length));
  return ui;
}

function changeField(row: MiniNode, name: string, value: string) {
  const field = row.querySelector(`[name="${name}"]`)!;
  field.value = value;
  field.fire("input");
  field.fire("change");
}

it("reads the eight trigger choices, warns once per placed pop-up, and saves the displayed rules intact", async () => {
  const rules: PopupRule[] = [
    emailRule, exitRule,
    { ...exitRule, id: "timer", popup: ended.section_public_id, where: [], trigger: { kind: "timer_end", timer: "timer:offer" } },
    { ...exitRule, id: "condition", where: [], trigger: { kind: "condition", condition: { when: "customer_tier", op: "eq", value: 0 } } },
  ];
  const ui = await openTab(rules);
  const first = ui.rows()[0]!;
  expect(first.querySelectorAll("[data-l7-cell-label]").map(node => node.textContent.trim())).toEqual([
    "Open", "When", "Where", "How often",
  ]);
  expect(first.querySelector('[name="popup"]')!.value).toBe(emailRule.popup);
  const kind = first.querySelector('[name="kind"]')!;
  expect(kind.querySelectorAll("option").map(option => [option.value, option.textContent])).toEqual([
    ["after_answer", "After an answer"], ["leave", "Tries to leave or presses back"],
    ["leave_pointer", "Tries to leave (desktop pointer)"], ["back_press", "Presses back"], ["time_on_screen", "Time on a screen"],
    ["timer_end", "A timer ends"], ["condition", "A condition becomes true"], ["manual", "Only from a button or a linked word"],
  ]);
  const question = first.querySelector('[name="question"]')!;
  expect(question.value).toBe("membership");
  expect(question.querySelector("option")!.textContent).toBe("Any answer");
  const answer = first.querySelector('[name="value"]')!;
  expect(answer.querySelectorAll("option").map(option => option.textContent)).toEqual(["Any value", "New customer", "Returning customer"]);
  expect(answer.querySelectorAll("option").find(option => option.value === answer.value)?.textContent).toBe("New customer");
  expect(first.querySelector(`input[type="checkbox"][value="${email.section_public_id}"]`)!.checked).toBe(true);
  expect(first.querySelector('[name="once"]')!.value).toBe("always");
  expect(ui.rows()[1]!.querySelector('[name="once"]')!.value).toBe("visitor");
  expect(first.querySelector('[name="shape"]')!.value).toBe("");
  for (const row of ui.rows().slice(2)) {
    expect(row.textContent).toContain("Every screen");
    // R7-295: this page has no rules builder. The row says what is wrong and what to do, never a promise of an update.
    expect(row.textContent).toContain("This setting could not load. Reload the page to change it.");
    expect(row.textContent).not.toContain("next update");
    expect(row.querySelectorAll("button").some(button => button.disabled)).toBe(true);
  }
  const warnings = ui.document.querySelector("[data-l7-warnings]")!;
  expect(warnings.children.map(line => line.textContent)).toEqual([
    "Sale ended", "Exit discount", "Welcome back",
  ].map(placementWarning));
  // INT-F10 ruling: no-op save writes nothing — an untouched Save stays off, sends nothing, and the rules stay intact.
  expect(ui.save.disabled).toBe(true);
  ui.save.click();
  await Promise.resolve();
  expect(ui.fetch.mock.calls.some(([, request]) => request?.method === "PUT")).toBe(false);
  expect((await get()).json.rules).toEqual(rules);
  // A real edit still sends the displayed rules intact, apart from that edit.
  changeField(ui.rows()[1]!, "once", "always");
  ui.save.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved"));
  const [path, init] = ui.fetch.mock.calls.find(([, request]) => request?.method === "PUT")!;
  expect(path).toBe(url());
  const edited = rules.map((rule, i) => i === 1 ? { ...rule, once: false } : rule);
  expect(JSON.parse(String(init!.body))).toEqual({ rules: edited });
  expect((await get()).json.rules).toEqual(edited);
});

it("uses the chosen question's own answer values and clears filters when the operator picks Any", async () => {
  const ui = await openTab([emailRule]);
  const row = () => ui.rows()[0]!;
  async function saveTrigger(trigger: PopupRule["trigger"]) {
    ui.save.click();
    await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved"));
    expect((await get()).json.rules).toEqual([{ ...emailRule, trigger }]);
  }
  changeField(row(), "question", "notes");
  expect(row().querySelector('[name="value"]')).toBeNull();
  await saveTrigger({ kind: "after_answer", question: "notes" });

  changeField(row(), "question", "membership");
  const answer = row().querySelector('[name="value"]')!;
  const picked = answer.querySelectorAll("option").find(option => option.textContent === "Returning customer")!;
  changeField(row(), "value", picked.value);
  await saveTrigger({ kind: "after_answer", question: "membership", value: 1 });
  changeField(row(), "value", "");
  await saveTrigger({ kind: "after_answer", question: "membership" });
  changeField(row(), "question", "");
  await saveTrigger({ kind: "after_answer" });
});

it("keeps Save disabled when the initial GET fails", async () => {
  const ui = await startTab(async () => new Response(null, { status: 503 }));
  await vi.waitFor(() => expect(ui.status.textContent).toContain("Could not load"));
  expect(ui.save.disabled).toBe(true);
  ui.save.click();
  expect(ui.fetch).toHaveBeenCalledTimes(1);
});

it("keeps a saved rule editable after its library pop-up is archived", async () => {
  const rule = { ...emailRule, popup: libraryPopup.section_public_id };
  expect((await put([rule])).status).toBe(200);
  await bindings.DB.prepare("UPDATE leadgen_sections SET status = ? WHERE public_id = ?")
    .bind("archived", rule.popup).run();
  const ui = await startTab();
  await vi.waitFor(() => expect(ui.rows()).toHaveLength(1));
  const row = ui.rows()[0]!;
  const picker = row.querySelector('[name="popup"]')!;
  expect(picker.value).toBe(rule.popup);
  expect(picker.querySelectorAll("option").find(option => option.value === rule.popup))
    .toMatchObject({ disabled: true, textContent: "Pop-up no longer available" });
  changeField(row, "popup", otherPopup.section_public_id);
  ui.save.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved"));
  expect((await get()).json.rules).toEqual([{ ...rule, popup: otherPopup.section_public_id }]);
});

it("adds an unplaced library pop-up, shows a failed save beside its row and saves edits and removal", async () => {
  const ui = await openTab([exitRule]);
  ui.document.querySelector("[data-l7-add]")!.click();
  const added = () => ui.rows()[1]!;
  expect(added().querySelector('[name="once"]')!.value).toBe("visitor");
  const options = added().querySelectorAll('[name="popup"] option');
  expect(options.find(option => option.value === libraryPopup.section_public_id)?.textContent).toBe(libraryPopup.name);
  changeField(added(), "popup", libraryPopup.section_public_id);
  changeField(added(), "kind", "time_on_screen");
  changeField(added(), "seconds", "0");
  ui.save.click();
  await vi.waitFor(() => expect(added().querySelector("[data-l7-issues]")!.textContent).toContain("between 1 and 600 seconds"));
  expect(ui.rows()[0]!.querySelector("[data-l7-issues]")!.textContent.trim()).toBe("");
  expect((await get()).json.rules).toEqual([exitRule]);

  changeField(added(), "seconds", "13");
  const screen = added().querySelector(`input[type="checkbox"][value="${checkout.section_public_id}"]`)!;
  screen.checked = true;
  screen.fire("change");
  changeField(added(), "once", "always");
  ui.save.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved"));
  expect((await get()).json.rules).toEqual([exitRule, {
    id: expect.stringMatching(/^[a-z0-9]{8}$/), popup: libraryPopup.section_public_id,
    trigger: { kind: "time_on_screen", seconds: 13 }, where: [checkout.section_public_id], once: false,
  }]);

  added().querySelector("[data-l7-remove]")!.click();
  ui.rows()[0]!.querySelector("[data-l7-remove]")!.click();
  expect(ui.rows()).toHaveLength(0);
  expect(ui.document.querySelector("[data-l7-empty]")!.hidden).toBe(false);
  ui.save.click();
  await vi.waitFor(async () => expect((await get()).json.rules).toEqual([]));
});

it("G-E picks a rule's shape, the split leave triggers and once per screen visit, and saves them", async () => {
  const ui = await openTab([exitRule]);
  const row = () => ui.rows()[0]!;
  const shape = row().querySelector('[name="shape"]')!;
  expect(shape.querySelectorAll("option").map(option => [option.value, option.textContent])).toEqual([
    ["", "Theme default"], ["sheet", "Bottom sheet"], ["card", "Centre card"], ["toast", "Small toast"],
    ["sheet_card", "Sheet on phones, centre card on wider screens"],
  ]);
  expect(row().querySelector('[name="once"]')!.querySelectorAll("option").map(option => [option.value, option.textContent])).toEqual([
    ["visitor", "Once per visitor"], ["screen_visit", "Once per screen visit"], ["always", "Every time"],
  ]);
  changeField(row(), "shape", "sheet");
  changeField(row(), "kind", "leave_pointer");
  changeField(row(), "once", "screen_visit");
  ui.save.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved"));
  expect((await get()).json.rules).toEqual([{ ...exitRule, trigger: { kind: "leave_pointer" }, once: "screen_visit", shape: "sheet" }]);

  changeField(row(), "shape", "");
  changeField(row(), "kind", "back_press");
  changeField(row(), "once", "always");
  ui.save.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved"));
  const saved = (await get()).json.rules as PopupRule[];
  expect(saved).toEqual([{ ...exitRule, trigger: { kind: "back_press" }, once: false }]);
  expect(saved[0]).not.toHaveProperty("shape");
});

// T12 GAP-W5 (walk-fit white checkout sheet over a dark page): the rule picks a
// theme colour for the pop-up panel; empty keeps the theme card colour.
it("T12 picks a rule's panel colour from the theme colours and saves it, and Card colour removes it", async () => {
  const ui = await openTab([exitRule]);
  const row = () => ui.rows()[0]!;
  const panel = row().querySelector('[name="panel"]')!;
  expect(panel.getAttribute("aria-label")).toBe("Panel colour");
  expect(panel.querySelectorAll("option").map(option => [option.value, option.textContent])).toEqual([
    ["", "Card colour (default)"], ["page_background", "Page background"], ["text_primary", "Text"],
    ["button_primary_bg", "Button"], ["button_primary_text", "Button text"],
  ]);
  expect(panel.value).toBe("");
  changeField(row(), "panel", "text_primary");
  ui.save.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved"));
  expect((await get()).json.rules).toEqual([{ ...exitRule, panel: "text_primary" }]);

  changeField(row(), "panel", "");
  ui.save.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved"));
  const saved = (await get()).json.rules as PopupRule[];
  expect(saved).toEqual([exitRule]);
  expect(saved[0]).not.toHaveProperty("panel");
});

it("requires a version before confirming the rules and guarding the next save", async () => {
  expect((await put([exitRule])).ok).toBe(true);
  let strip = false;
  const tab = dynQuoteTabs().find(tab => tab.key === "popups")!;
  const document = miniDocument(await tab.render({ db: bindings.DB, quoteId }));
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const reply = await admin.request(path, init, bindings);
    if (!strip) return reply;
    const copy = new Response(reply.body, reply);
    copy.headers.delete("ETag");
    return copy;
  });
  runInNewContext(tab.script!, { document, window: { crypto, __studio: { messages: { panelNote() {} } } }, crypto, fetch });
  const ui = { rows: () => document.querySelectorAll("[data-l7-rows] tr"), fetch,
    save: document.querySelector("[data-l7-save]")!, status: document.querySelector("[data-l7-status]")! };
  await vi.waitFor(() => expect(ui.rows()).toHaveLength(1));
  strip = true;
  changeField(ui.rows()[0]!, "once", "always");
  ui.save.click();
  await vi.waitFor(() => expect(ui.save.ariaBusy).toBe("false"));
  expect(ui.status.textContent).toContain("not confirmed");
  strip = false;
  ui.save.click();
  await vi.waitFor(() => expect(ui.status.textContent).toBe("Saved"));
  expect(ui.fetch.mock.calls.filter(([, opts]) => opts?.method === "PUT")).toHaveLength(1);
});

it("rejects a PATCH naming another funnel before writing a popup section", async () => {
  const path = "/api/admin/leadgen/sections/" + discount.section_public_id;
  const reply = await call(sqlite, "PATCH", path, { funnel_id: 18, section_name: "Wrong funnel" });
  expect(reply.status).toBe(409);
  expect((await call(sqlite, "GET", path)).json.section_name).toBe(discount.name);
});

it("clears only the chosen funnel default with the revision it read", async () => {
  const funnel = (await bindings.DB.prepare("SELECT public_id FROM leadgen_funnels WHERE id=17").first<{public_id:string}>())!.public_id;
  const path = "/api/admin/leadgen/dyn/r6-m02/part-looks?quote=17&funnel=" + funnel;
  const entry = "part-text", previous = { "design_overrides.featureColor": "success" };
  await bindings.DB.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=17").bind(JSON.stringify({part_looks:{[entry]:previous}})).run();
  const current = await call(sqlite, "GET", path);
  const [view] = current.json.funnels as any[];
  const body = {entry, previous, revision:view.revision, look:null};
  const reset = await call(sqlite, "PUT", path, body);
  expect(reset.status, JSON.stringify(reset.json)).toBe(200);
  expect((reset.json.funnels as any[])[0].own).toEqual({});
  expect((await call(sqlite, "PUT", path, body)).status).toBe(412);
});

it("keeps an untagged successful PUT unconfirmed until the next press, even with a tagged GET", async () => {
  expect((await put([exitRule])).ok).toBe(true);
  const tab = dynQuoteTabs().find(tab => tab.key === "popups")!;
  const document = miniDocument(await tab.render({db:bindings.DB,quoteId}));
  const methods:string[] = [];
  const fetch = async (path:string, init?:RequestInit) => {
    methods.push(init?.method || "GET");
    const response = await admin.request(path,init,bindings);
    if (init?.method !== "PUT") return response;
    const copy = new Response(response.body,response);
    copy.headers.delete("ETag");
    return copy;
  };
  runInNewContext(tab.script!, {document,window:{crypto,__studio:{messages:{panelNote(){}}}},crypto,fetch});
  const save = document.querySelector("[data-l7-save]")!;
  const status = document.querySelector("[data-l7-status]")!;
  await vi.waitFor(() => expect(document.querySelector("[data-l7-rows] tr")).toBeTruthy());
  changeField(document.querySelector("[data-l7-rows] tr")!, "once", "always");
  save.click();
  await vi.waitFor(() => expect(save.ariaBusy).toBe("false"));
  expect(status.textContent).toBe("Save not confirmed. Try again.");
  expect(methods).toEqual(["GET","PUT"]);
  save.click();
  await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
  expect(methods).toEqual(["GET","PUT","GET"]);
});

it("queues a new classic Back rule and leaves a saved rule's overlap and frequency alone", async () => {
  expect((await put([exitRule])).ok).toBe(true);
  const tab = dynQuoteTabs().find(tab => tab.key === "popups")!;
  const document = miniDocument(await tab.render({db:bindings.DB,quoteId}));
  const fetch = (path:string, init?:RequestInit) => admin.request(path,init,bindings);
  runInNewContext(tab.classicScript!, {document,window:{crypto},crypto,fetch});
  const rows = () => document.querySelectorAll("[data-l7-rows] tr");
  await vi.waitFor(() => expect(rows()).toHaveLength(1));
  document.querySelector("[data-l7-add]")!.click();
  changeField(rows()[1]!, "popup", libraryPopup.section_public_id);
  changeField(rows()[1]!, "kind", "back_press");
  document.querySelector("[data-l7-save]")!.click();
  await vi.waitFor(() => expect(document.querySelector("[data-l7-status]")!.textContent).toBe("Saved"));
  expect((await get()).json.rules).toEqual([exitRule,expect.objectContaining({once:"screen_visit",if_another_open:"wait_then_open"})]);
});

import { readFileSync } from "node:fs";
it("refuses the ordinary Studio Save of a popup opened with another funnel's ID",async()=>{
  const source=readFileSync("src/admin/leadgen/ui-section-studio.ts","utf8");
  const wrong=(await bindings.DB.prepare("SELECT public_id FROM leadgen_funnels WHERE id=18").first<any>())!.public_id;
  const state={public_id:discount.section_public_id};
  const path="/api/admin/leadgen/sections/"+state.public_id;
  const submit=runInNewContext(source.slice(source.indexOf("function submitInspectorSectionNow("),source.indexOf("function makeInspectorNode("))+"submitInspectorSectionNow",{
    state,window:{location:{search:"?funnel="+wrong}},URLSearchParams,document:miniDocument(""),
    uncertainCreation:false,replayConflict:null,uncertainSection:null,pendingSectionEdit:()=>false,inspectorApi:{},
    collectSection:()=>({section_name:"Wrong funnel"}),savedSectionBody:{},inspectorMapsEdited:()=>false,guardedSave:false,
  });
  const reply=await submit(path,{method:"PATCH",headers:{"Content-Type":"application/json"}},
    (url:string,init:RequestInit)=>admin.request(url,init,bindings));
  expect(reply.status).toBe(409);
  expect((await reply.json()).error).toBe("This section does not belong to the selected funnel.");
  expect((await call(sqlite,"GET",path)).json.section_name).toBe(discount.name);
});
