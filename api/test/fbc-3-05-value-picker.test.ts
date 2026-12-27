import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import { registerL1Source } from "../src/public/leadgen/dynamic/l1/source";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const endpoint = "/api/admin/leadgen/dyn/variables";
let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(() => {
  sqlite = createDb("0084");
  bindings = env(sqlite);
  __resetDynamicRegistryForTests();
  registerDynamicLanes([foundation]);
});
afterEach(() => {
  sqlite.close();
  __resetDynamicRegistryForTests();
});

function addQuote() {
  return Number(sqlite.prepare(`INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json)
    VALUES (?, 'Walking', 'quote_funnel', '[]')`).run(mintPublicId("quote")).lastInsertRowid);
}

function addVariant(quote: number) {
  const funnel = sqlite.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name) VALUES (?, ?, 'Plan')")
    .run(mintPublicId("funnel"), quote);
  return Number(sqlite.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id, variant_label) VALUES (?, ?, 'A')")
    .run(mintPublicId("funnel_variant"), funnel.lastInsertRowid).lastInsertRowid);
}

function addSection(name: string, components: object[]) {
  const public_id = mintPublicId("section");
  const content = { components };
  const result = sqlite.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, 'quote_funnel', 'life', '', ?)`)
    .run(public_id, name, JSON.stringify(content));
  return { id: Number(result.lastInsertRowid), public_id, content };
}

function place(section: { id: number }, owner: { quote?: number; variant?: number }, position: number) {
  sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id, quote_id, variant_id, position) VALUES (?, ?, ?, ?)")
    .run(section.id, owner.quote ?? null, owner.variant ?? null, position);
}

function question(key: string, label: string) {
  return { type: "NumberInputQuestion", question_id: key, question_key: key, internal_field: key, props: { label } };
}

function mountPicker(quote: number, section?: ReturnType<typeof addSection>, part?: { question_id: string }, savedRef?: string) {
  const document = miniDocument(`<html><head></head><body><select data-frame-pick-quote>
    <option value="">No funnel</option><option value="${quote}">Walking</option></select>
    <input id="copy">${renderVarPickerButton("copy")}</body></html>`);
  const field = document.getElementById("copy")!;
  if (savedRef) {
    field.value = "{{v:s1}}";
    field.setAttribute("data-dyn-spans", JSON.stringify({ s1: { var: savedRef } }));
  }
  Object.assign(field, {
    selectionStart: null, selectionEnd: null,
    insertAdjacentElement: (_where: string, row: MiniNode) => field.parentNode!.appendChild(row),
    dispatchEvent: (event: Event) => field.fire(event.type),
  });
  const fetch = vi.fn(async (url: string, init?: RequestInit) => admin.request(url, init, bindings));
  const requests = () => fetch.mock.calls.map(([url, init]) => {
    expect({ method: "GET", ...init }).toEqual({ method: "GET" });
    return url;
  });
  const studio = section && { state: () => section, selected: () => part ?? null };
  const context = { document, window: { __LG_INSPECTOR__: studio && { studio } }, fetch, Event };
  runInNewContext(VAR_PICKER_SCRIPT, context);
  const dialog = document.getElementById("lg-dyn-var-picker")!;
  Object.assign(dialog, {
    showModal: () => dialog.setAttribute("open", ""),
    close: () => dialog.removeAttribute("open"),
  });
  const button = document.querySelector("[data-dyn-var-target]")!;
  const list = dialog.querySelector("[data-dyn-var-list]")!;
  return {
    document, dialog, field, fetch, requests, frame: document.querySelector("[data-frame-pick-quote]")!,
    initAgain: () => runInNewContext(VAR_PICKER_SCRIPT, context),
    async open() {
      button.click();
      expect(dialog.hasAttribute("open")).toBe(true);
      const status = dialog.querySelector('[role="status"]')!;
      await vi.waitFor(() => expect(["", "No matching variables."]).toContain(status.textContent));
    },
    close: () => dialog.querySelector("[data-dyn-var-close]")!.click(),
    answerRows() {
      const answers = list.querySelectorAll("fieldset").find(group => group.querySelector("legend")!.textContent === (section ? "Earlier answers" : "Answers"));
      return answers?.querySelectorAll("button") ?? [];
    },
  };
}

it("offers the same earlier answers with and without a preview funnel, then inserts the chosen answer ID", async () => {
  registerL1Source();
  const quote = addQuote();
  const variant = addVariant(quote);
  const first = addSection("Profile", [question("age", "Age")]);
  const copy = { type: "TextBlock", question_id: "plan::copy / 2", props: { text: "Your plan" } };
  const current = addSection("Your plan", [{ type: "Stack", question_id: "details", children: [
    { type: "NumberInputQuestion", question_id: "weight", internal_field: "current_kg", props: { label: "Weight" } },
    copy, question("pace", "Desired pace"),
  ] }]);
  const last = addSection("Goal", [question("steps", "Step goal")]);
  place(first, { quote }, 9); // The shared page precedes variant position zero.
  place(current, { variant }, 0);
  place(last, { variant }, 1);

  const samples = await (await admin.request(endpoint + "?quote_id=" + quote, {}, bindings)).json();
  expect(samples).toMatchObject({ groups: expect.arrayContaining([{ group: "Answers", items: expect.arrayContaining([
    expect.objectContaining({ id: "answer:steps", example: "1" }),
  ]) }]) });
  const ui = mountPicker(quote, current, copy);
  const scope = "section_id=" + current.public_id + "&before=" + encodeURIComponent(copy.question_id);
  for (const preview of ["", String(quote)]) {
    ui.frame.value = preview;
    await ui.open();
    const url = endpoint + "?" + (preview ? "quote_id=" + quote + "&" : "") + scope + "&picker=1";
    expect(ui.requests().at(-1)).toBe(url);
    expect(ui.dialog.querySelector("[data-dyn-var-note]")!.hidden).toBe(true);
    expect(ui.dialog.querySelector("legend")!.textContent).toBe("Earlier answers");
    expect(ui.answerRows().map(row => [row.firstChild!.textContent, row.querySelector(".var-screen")!.textContent]))
      .toEqual([["Age", "Profile"], ["Weight", "Your plan"]]);
    const response = await (await admin.request(url, {}, bindings)).json() as { groups: {group:string;items:{label:string;screen:string}[]}[] };
    expect(response.groups.find(group=>group.group==="Answers")!.items.map(item=>[item.label,item.screen]))
      .toEqual([["Age", "Profile"], ["Weight", "Your plan"]]);
    if (!preview) ui.close();
  }
  ui.answerRows()[1]!.click();
  expect(ui.field.value).toBe("{{v:s1}}");
  expect(JSON.parse(ui.field.getAttribute("data-dyn-spans")!)).toEqual({ s1: { var: "answer:q_weight" } });
});

it("installs one scoped Studio panel and preserves the exact non-Studio URLs and JSON", async () => {
  const quote = addQuote();
  place(addSection("Profile", [question("age", "Age")]), { quote }, 0);
  const ui = mountPicker(quote);
  ui.initAgain();
  expect(ui.document.querySelectorAll("dialog")).toHaveLength(1);
  const styles = ui.document.querySelectorAll("style");
  expect(styles).toHaveLength(1);
  const css = styles[0]!.textContent;
  for (const rule of css.matchAll(/([^{}]+)\{[^{}]*\}/g)) expect(rule[1]!.trim()).toMatch(/^#lg-dyn-var-picker\b/);
  const panel = css.match(/#lg-dyn-var-picker\s*\{([^}]+)\}/)![1]!;
  for (const property of ["background:", "border:", "border-radius:", "max-width:", "max-height:", "overflow:auto"]) {
    expect(panel).toContain(property);
  }
  expect(css).toMatch(/#lg-dyn-var-picker::backdrop\s*\{[^}]*background:rgba\(/);

  await ui.open();
  expect(ui.requests()).toEqual([endpoint]);
  expect(await (await admin.request(endpoint, {}, bindings)).text()).toBe('{"groups":[]}');
  ui.close();
  ui.frame.value = String(quote);
  await ui.open();
  const url = endpoint + "?quote_id=" + quote;
  expect(ui.requests()).toEqual([endpoint, url]);
  expect(ui.answerRows().map(row => row.textContent)).toEqual(["Age"]);
  expect(await (await admin.request(url, {}, bindings)).text())
    .toBe('{"groups":[{"group":"Answers","items":[{"id":"answer:age","label":"Age","valueType":"number"}]}]}');
});

async function answerIds(section: { public_id: string }, before?: string, quote?: number) {
  const query = new URLSearchParams({ section_id: section.public_id });
  if (before) query.set("before", before);
  if (quote) query.set("quote_id", String(quote));
  const reply = await admin.request(endpoint + "?" + query, {}, bindings);
  expect(reply.status).toBe(200);
  const { groups } = await reply.json() as { groups: { group: string; items: { id: string }[] }[] };
  return groups.find(group => group.group === "Answers")!.items.map(item => item.id);
}

it("offers an unplaced section's own catalogue and cuts off at the selected part when supplied", async () => {
  const current = addSection("Draft", [
    question("age", "Age"), { type: "Stack", question_id: "stack", children: [question("pace", "Pace"), question("goal", "Goal")] },
  ]);
  expect(await answerIds(current)).toEqual(["answer:age", "answer:pace", "answer:goal"]);
  expect(await answerIds(current, "stack")).toEqual(["answer:age"]);
  expect(await answerIds(current, "goal")).toEqual(["answer:age", "answer:pace"]);
  expect(await answerIds(current, "unsaved-part")).toEqual([]);
});

it("restores a previously inserted later answer as a kept chip without offering it or modifying the field", async () => {
  const quote = addQuote();
  const copy = { type: "TextBlock", question_id: "copy", props: { text: "Plan" } };
  const current = addSection("Plan", [question("age", "Age"), copy, question("goal", "Goal")]);
  place(current, { quote }, 0);
  const ui = mountPicker(quote, current, copy, "answer:goal");
  await vi.waitFor(() => expect(ui.document.querySelector(".badge")?.textContent).toBe("Custom (kept)"));
  expect(ui.requests()).toEqual([endpoint + "?section_id=" + current.public_id + "&before=copy&picker=1"]);
  await ui.open();
  expect(ui.answerRows().map(row => row.firstChild!.textContent)).toEqual(["Age"]);
  ui.close();
  expect(ui.field.value).toBe("{{v:s1}}");
  expect(ui.field.getAttribute("data-dyn-spans")).toBe('{"s1":{"var":"answer:goal"}}');
});

it("uses only paths that place the section and excludes a screen that follows it on another applicable path", async () => {
  const quoteA = addQuote(), quoteB = addQuote();
  const variantA = addVariant(quoteA), variantB = addVariant(quoteB), sibling = addVariant(quoteA);
  const shared = addSection("Introduction", [question("age", "Age")]);
  const current = addSection("Plan", [question("goal", "Goal")]);
  const moves = addSection("Activity", [question("pace", "Pace")]);
  const other = addSection("Profile", [question("weight", "Weight")]);
  const siblingOnly = addSection("Other path", [question("height", "Height")]);
  place(shared, { quote: quoteA }, 0);
  place(moves, { variant: variantA }, 0);
  place(current, { variant: variantA }, 1);
  place(other, { variant: variantB }, 0);
  place(current, { variant: variantB }, 1);
  place(moves, { variant: variantB }, 2);
  place(siblingOnly, { variant: sibling }, 0);

  expect(await answerIds(current, "goal", quoteA)).toEqual(["answer:age", "answer:pace"]);
  expect(await answerIds(current, "goal", quoteB)).toEqual(["answer:weight"]);
  expect(await answerIds(current, "goal")).toEqual(["answer:age", "answer:weight"]);
  expect(await answerIds(current)).toEqual(["answer:age", "answer:weight"]);
  expect(await answerIds(shared, "age")).toEqual([]);
});

it("keeps a later analytics key reserved when an earlier question would generate the same answer ID", async () => {
  const quote = addQuote();
  const earlier = addSection("Earlier", [
    { type: "NumberInputQuestion", question_id: "count", internal_field: "size", props: { label: "Size" } },
  ]);
  const current = addSection("Current", [question("selected", "Selected")]);
  const later = addSection("Later", [question("q_count", "Limit")]);
  place(earlier, { quote }, 0);
  place(current, { quote }, 1);
  place(later, { quote }, 2);
  expect(await answerIds(current, "selected", quote)).toEqual([]);
  expect(await answerIds(current, "selected")).toEqual([]);
});

it("excludes alternative sections in the same slot even when their placement number is lower", async () => {
  const quote = addQuote();
  const variant = addVariant(quote);
  const page = sqlite.prepare("INSERT INTO leadgen_funnel_pages (variant_id, public_id, position) VALUES (?, ?, 0)")
    .run(variant, mintPublicId("funnel_page")).lastInsertRowid;
  const slot = sqlite.prepare("INSERT INTO leadgen_funnel_page_slots (page_id, position) VALUES (?, 0)").run(page).lastInsertRowid;
  const alternate = addSection("Alternative", [question("pace", "Pace")]);
  const current = addSection("Plan", [question("age", "Age")]);
  for (const [position, section] of [alternate, current].entries()) {
    sqlite.prepare(`INSERT INTO leadgen_funnel_variant_sections (variant_id, page_id, slot_id, section_id, position)
      VALUES (?, ?, ?, ?, ?)`).run(variant, page, slot, section.id, position);
  }
  expect(await answerIds(current, "age", quote)).toEqual([]);
  expect(await answerIds(current, "age")).toEqual([]);
});
