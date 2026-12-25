import { runInNewContext, Script } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { registerDynInspectorGroup } from "../src/admin/leadgen/dynamic/slots";
import { renderVarPickerButton, CLASSIC_VAR_PICKER_SCRIPT, VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynReadyVariable, registerDynVariableSource,
} from "../src/public/leadgen/dynamic/registry";
import { fillSpans } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const endpoint = "/api/admin/leadgen/dyn/variables";

describe("GET dynamic variables", () => {
  let sqlite: SqliteDb;
  let bindings: ReturnType<typeof env>;
  let db: D1Database;
  const quoteId = 17;
  const publicId = mintPublicId("quote");

  beforeEach(async () => {
    sqlite = createDb("0084");
    bindings = env(sqlite);
    db = bindings.DB;
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation]);
    await db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Quote', 'quote_funnel', '[]')")
      .bind(quoteId, publicId).run();
  });
  afterEach(() => {
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  function section(id: number, components: unknown[], name = "Details") {
    return db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, ?, 'quote_funnel', 'life', 'Details', ?)`)
      .bind(id, mintPublicId("section"), name, JSON.stringify({ components })).run();
  }

  function place(sectionId: number, variantId: number | null, ownerQuoteId: number | null, position = 0) {
    return db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, quote_id, section_id, position) VALUES (?, ?, ?, ?)")
      .bind(variantId, ownerQuoteId, sectionId, position).run();
  }

  async function groups(id: number | string) {
    const response = await admin.request(endpoint + "?quote_id=" + encodeURIComponent(id), {}, bindings);
    expect(response.status).toBe(200);
    return response.json();
  }

  it("resolves both quote IDs and lists each question once across shared sections, funnels and sibling variants", async () => {
    await db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Other', 'quote_funnel', '[]')")
      .bind(18, mintPublicId("quote")).run();
    for (const [id, owner] of [[1, quoteId], [2, quoteId], [3, 18]]) {
      await db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (?, ?, ?, 'Funnel')")
        .bind(id, mintPublicId("funnel"), owner).run();
    }
    for (const [id, funnel, label] of [[11, 1, "A"], [12, 1, "B"], [21, 2, "A"], [31, 3, "A"]] as const) {
      await db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label) VALUES (?, ?, ?, ?)")
        .bind(id, mintPublicId("funnel_variant"), funnel, label).run();
    }
    await section(1, [{ type: "DropdownQuestion", question_key: "dyn_pick", internal_field: "picked_choice", props: { label: "Which plan?" },
      choices: [{ value: "basic", label: "Basic cover" }, { value: "full", label: "Full cover" }] }]);
    await section(2, [{ type: "NumberInputQuestion", question_key: "count", internal_field: "stored_count", props: { label: "How many?" } },
      { type: "FreeTextQuestion", question_key: "dyn_pick", internal_field: "other_plan", props: { label: "A second wording" } },
      { type: "FreeTextQuestion", internal_field: "unkeyed", props: { label: "No question key" } },
      { type: "FreeTextQuestion", question_key: " ", internal_field: "blank", props: { label: "Blank question key" } }]);
    await section(3, [{ type: "DateQuestion", question_key: "start", internal_field: "stored_start", props: { label: "When do you start?" } }]);
    await section(4, [{ type: "TwoButtonYesNo", question_key: "member", internal_field: "picked_choice", props: { label: "Are you a member?", yesLabel: "I am" } }]);
    await section(5, [{ type: "FreeTextQuestion", question_key: "other", internal_field: "other", props: { label: "Other quote only" } }]);
    await place(1, null, quoteId);
    await place(2, 11, null);
    await place(2, 12, null);
    await place(3, 12, null, 1);
    await place(4, 21, null);
    await place(5, 31, null);
    await place(5, null, 18);

    const expected = { groups: [{ group: "Answers", items: [
      { id: "answer:dyn_pick", label: "Which plan?", valueType: "text", example: "Basic cover" },
      { id: "answer:count", label: "How many?", valueType: "number" },
      { id: "answer:start", label: "When do you start?", valueType: "date" },
      { id: "answer:member", label: "Are you a member?", valueType: "bool", example: "I am" },
    ] }] };
    expect(await groups(publicId)).toEqual(expected);
    expect(await groups(quoteId)).toEqual(expected);
  });

  it("keeps section-qualified labels and the keyed question's own example after an unkeyed use of its field", async () => {
    await section(1, [
      { type: "FreeTextQuestion", question_key: "applicant_name", internal_field: "name_a", props: { label: "Name" } },
      { type: "NumberInputQuestion", internal_field: "member", props: { label: "Household size" } },
    ], "Applicant");
    await section(2, [
      { type: "FreeTextQuestion", question_key: "partner_name", internal_field: "name_b", props: { label: "Name" } },
      { type: "TwoButtonYesNo", question_key: "has_cover", internal_field: "member", props: { label: "Covered?", yesLabel: "Covered" } },
    ], "Partner");
    await place(1, null, quoteId);
    await place(2, null, quoteId, 1);
    expect(await groups(publicId)).toEqual({ groups: [{ group: "Answers", items: [
      { id: "answer:applicant_name", label: "Name (Applicant)", valueType: "text" },
      { id: "answer:partner_name", label: "Name (Partner)", valueType: "text" },
      { id: "answer:has_cover", label: "Covered?", valueType: "bool", example: "Covered" },
    ] }] });
  });

  it.each([
    ["q_ma1_8b", "answer:q_q_ma1_8b"],
    ["m6grid::homeowner", "answer:q_m6grid__homeowner_39aa48"],
  ])("picks keyless question %s by label and stores a valid variable ID in the span", async (questionId, variableId) => {
    const components = [{ type: "QuestionGrid", question_id: "grid", children: [
      { type: "NumberInputQuestion", question_id: questionId, internal_field: "field_ma1_8b", props: { label: "Weight" } },
      { type: "FreeTextQuestion", question_id: "q_ma2_9c", question_key: "first_name", internal_field: "given", props: { label: "First name" } },
    ] }, { type: "ValidationError", question_id: "hint", internal_field: "field_ma1_8b" }];
    await section(1, components);
    await place(1, null, quoteId);

    const { button, field, list, fetch } = mountPicker("textarea");
    fetch.mockImplementation(async url => admin.request(url, {}, bindings));
    button.click();
    await vi.waitFor(() => expect(list.querySelectorAll("button").map(option => option.textContent)).toEqual(["Weight", "First name"]));
    list.querySelector("button")!.click();
    expect(field.value).toBe("{{v:s1}}");
    expect(JSON.parse(field.getAttribute("data-dyn-spans")!)).toEqual({ s1: { var: variableId } });
    expect(await groups(publicId)).toEqual({ groups: [{ group: "Answers", items: [
      { id: variableId, label: "Weight", valueType: "number" },
      { id: "answer:first_name", label: "First name", valueType: "text" },
    ] }] });
    expect(await db.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").bind(1).first())
      .toEqual({ content_json: JSON.stringify({ components }) });
  });

  it("lists a nested monetary question and a two-bound slider once each by question key", async () => {
    await section(1, [{ type: "Stack", children: [
      { type: "CurrencyInputQuestion", question_key: "deposit", internal_field: "deposit_amount", props: { label: "Deposit" } },
      { type: "NumberRangeQuestion", question_key: "budget", internal_field: "range", props: { label: "Budget", slider_type: "dual_range" } },
    ] }]);
    await place(1, null, quoteId);
    expect(await groups(publicId)).toEqual({ groups: [{ group: "Answers", items: [
      { id: "answer:deposit", label: "Deposit", valueType: "money" },
      { id: "answer:budget", label: "Budget", valueType: "number" },
    ] }] });
  });

  it("reports the stored primitive type of choices while keeping the first human-readable example", async () => {
    const choice = (key: string, values: Array<number | boolean | string>) => ({
      type: "ButtonAnswerGroup", question_key: key, internal_field: "stored_" + key, props: { label: key },
      choices: values.map((value, i) => ({ value, label: i === 0 ? "First option" : "Second option" })),
    });
    await section(1, [choice("score", [0, 1]), choice("eligible", [false, true]), choice("code", ["01", "02"]), choice("mixed", [0, "other"])]);
    await place(1, null, quoteId);
    expect(await groups(publicId)).toEqual({ groups: [{ group: "Answers", items: [
      { id: "answer:score", label: "score", valueType: "number", example: "First option" },
      { id: "answer:eligible", label: "eligible", valueType: "bool", example: "First option" },
      { id: "answer:code", label: "code", valueType: "text", example: "First option" },
      { id: "answer:mixed", label: "mixed", valueType: "text", example: "First option" },
    ] }] });
  });

  it("merges visitor samples by answer ID and keeps the derived example when a source omits it", async () => {
    await section(1, [
      { type: "DropdownQuestion", question_key: "walker", internal_field: "walker_type", props: { label: "Walking experience" },
        choices: [{ value: "young", label: "Young walker" }, { value: "seasoned", label: "Seasoned walker" }] },
      { type: "TwoButtonYesNo", question_key: "member", internal_field: "is_member", props: { label: "Club member?", yesLabel: "Member" } },
      { type: "NumberInputQuestion", question_key: "walks", internal_field: "walk_count", props: { label: "Walks per week" } },
    ]);
    await place(1, null, quoteId);
    registerDynVariableSource({
      lane: "l1",
      list: async () => [
        { group: "Answers", id: "answer:walks", label: "Walk count", valueType: "text", example: "0" },
        { group: "Visitor sample", id: "answer:walker", label: "Walker", valueType: "text", example: "Seasoned walker" },
        { group: "Answers", id: "answer:member", label: "Membership", valueType: "bool" },
      ],
    });
    expect(await groups(publicId)).toEqual({ groups: [{ group: "Answers", items: [
      { id: "answer:walker", label: "Walking experience", valueType: "text", example: "Seasoned walker" },
      { id: "answer:member", label: "Club member?", valueType: "bool", example: "Member" },
      { id: "answer:walks", label: "Walks per week", valueType: "number", example: "0" },
    ] }] });
  });

  it("groups ready variables and every source in registration order, passing the resolved quote to each source", async () => {
    const today = { id: "ready:today", label: "Today", valueType: "date" } as const;
    const member = { id: "ready:member", label: "Customer", valueType: "bool" } as const;
    const tomorrow = { id: "ready:tomorrow", label: "Tomorrow", valueType: "date" } as const;
    const total = { id: "calc:total", label: "Total payment", valueType: "money", example: "$95" } as const;
    const due = { id: "timer:due", label: "Deadline", valueType: "date" } as const;
    registerDynReadyVariable({ ...today, lane: "l1", group: "Dates" });
    registerDynReadyVariable({ ...member, lane: "l2", group: "Customer" });
    registerDynReadyVariable({ ...tomorrow, lane: "l1", group: "Dates" });
    const first = vi.fn(async () => [{ ...total, group: "Calculations" }]);
    const second = vi.fn(async () => [
      { ...due, group: "Dates" },
      { ...today, group: "Dates", example: "" },
    ]);
    registerDynVariableSource({ lane: "l1", list: first });
    registerDynVariableSource({ lane: "l2", list: second });
    expect(await groups(publicId)).toEqual({ groups: [
      { group: "Answers", items: [] },
      { group: "Dates", items: [{ ...today, example: "" }, tomorrow, due] },
      { group: "Customer", items: [member] },
      { group: "Calculations", items: [total] },
    ] });
    for (const source of [first, second]) {
      expect(source).toHaveBeenCalledExactlyOnceWith({ db, quoteId });
    }
  });

  it("offers only ready-made variables and explains how to pick answers when the section has no quote", async () => {
    const today = { id: "ready:today", label: "Today", valueType: "date", group: "Dates" } as const;
    registerDynReadyVariable({ lane: "l1", ...today });
    const source = vi.fn(async () => [{ ...today, id: "calc:days", label: "Days remaining" }]);
    registerDynVariableSource({ lane: "l1", list: source });
    await section(1, [{ type: "FreeTextQuestion", question_key: "name", internal_field: "first_name" }]);
    await place(1, null, quoteId);

    const { button, field, dialog, search, list, fetch } = mountPicker("input");
    button.parentNode!.removeAttribute("data-lg-quote-id");
    button.parentNode!.setAttribute("data-quote-id", publicId);
    fetch.mockImplementation(async url => admin.request(url, {}, bindings));
    button.click();
    await vi.waitFor(() => expect(list.querySelectorAll("button").map(option => option.textContent)).toEqual(["Today"]));
    expect(fetch).toHaveBeenCalledExactlyOnceWith(endpoint);
    expect(source).not.toHaveBeenCalled();
    const note = dialog.querySelector("[data-dyn-var-note]")!;
    expect(note.hidden).toBe(false);
    // contract C28, L10-02
    expect(note.textContent).toBe("Open this section from a funnel to pick its answers");
    search.value = "name";
    search.fire("input");
    expect(list.querySelectorAll("button")).toHaveLength(0);
    expect(note.hidden).toBe(false);
    search.value = "";
    search.fire("input");
    list.querySelector("button")!.click();
    expect(field.value).toBe("{{v:s1}}");
    expect(JSON.parse(field.getAttribute("data-dyn-spans")!)).toEqual({ s1: { var: today.id } });
  });

  it("returns a JSON 404 for invalid and unknown quote IDs before listing any source", async () => {
    const list = vi.fn(async () => []);
    registerDynVariableSource({ lane: "l1", list });
    for (const suffix of ["?quote_id=garbage", "?quote_id=1234", "?quote_id=" + mintPublicId("quote")]) {
      const response = await admin.request(endpoint + suffix, {}, bindings);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: expect.any(String) });
    }
    expect(list).not.toHaveBeenCalled();
  });

  it("passes the Section Studio ES5 check with the picker included in a registered inspector group", async () => {
    registerDynInspectorGroup({
      lane: "f", key: "copy", target: { kind: "section" }, tab: "content", title: "Copy",
      html: () => '<input id="copy">' + renderVarPickerButton("copy"), script: CLASSIC_VAR_PICKER_SCRIPT,
    });
    const html = await page(sqlite, "/admin/leadgen/sections/new?inspector=1");
    const scripts = Array.from(html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi))
      .filter(match => !match[0].includes('type="application/json"')).map(match => match[1]!);
    expect(scripts.some(script => script.includes(CLASSIC_VAR_PICKER_SCRIPT))).toBe(true);
    for (const script of scripts) {
      expect(script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
      expect(() => new Script(script)).not.toThrow();
    }
  });
});

const planVariable = { id: "answer:plan", label: "Which plan?", valueType: "text", example: "Basic cover" };
const timerVariable = { id: "timer:offer", label: "Offer deadline", valueType: "date" };
const pickerGroups = [
  { group: "Answers", items: [planVariable] },
  { group: "Timers", items: [timerVariable] },
];

// mini-dom supplies markup, events and form values. Supply the native dialog
// and text-selection methods that the picker calls on those elements.
function mountPicker(tag: "input" | "textarea", { saved = false, attributes = "" } = {}) {
  const oldSpans = { s1: { var: timerVariable.id, format: "date" } };
  const attr = saved ? ` data-dyn-spans='${JSON.stringify(oldSpans)}'` : "";
  const document = miniDocument(`<body><div data-lg-quote-id="17"><${tag} id="copy" ${attributes}${attr}>${tag === "textarea" ? "</textarea>" : ""}
    ${renderVarPickerButton("copy")}</div></body>`);
  const element = document.getElementById("copy")!;
  const field = Object.assign(element, {
    readOnly: element.hasAttribute("readonly"),
    disabled: element.hasAttribute("disabled"),
    selectionStart: 0,
    selectionEnd: 0,
    setRangeText: vi.fn((token: string, start: number, end: number, mode: string) => {
      expect(mode).toBe("end");
      field.value = field.value.slice(0, start) + token + field.value.slice(end);
      field.selectionStart = field.selectionEnd = start + token.length;
    }),
    insertAdjacentElement: (position: string, row: MiniNode) => {
      expect(position).toBe("afterend");
      const parent = field.parentNode!;
      row.parentNode = parent;
      parent.childNodes.splice(parent.childNodes.indexOf(field) + 1, 0, row);
    },
    dispatchEvent: (event: Event) => field.fire(event.type),
  });
  if (saved) field.value = "{{v:s1}}";
  const create = document.createElement;
  document.createElement = tagName => {
    const el = create(tagName);
    if (tagName === "dialog") Object.assign(el, {
      showModal: () => el.setAttribute("open", ""),
      close: () => el.removeAttribute("open"),
    });
    return el;
  };
  const fetch = vi.fn(async (_url: string) => new Response(JSON.stringify({ groups: pickerGroups })));
  runInNewContext(VAR_PICKER_SCRIPT, { document, fetch, Event });
  const button = document.querySelector("[data-dyn-var-target]")!;
  const dialog = document.getElementById(button.getAttribute("aria-controls")!)!;
  return { document, field, button, dialog, search: dialog.querySelector("input")!, list: dialog.querySelector("[data-dyn-var-list]")!, fetch };
}

describe("shared variable picker", () => {
  it("renders a small non-submit button with a labelled dialog relationship and an escaped target", () => {
    const target = 'field-"<&';
    const button = miniDocument(renderVarPickerButton(target, "17")).querySelector("button")!;
    expect(button.textContent).toBe("+ Variable");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.getAttribute("data-dyn-var-target")).toBe(target);
    expect(button.getAttribute("data-quote-id")).toBe("17");
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.getAttribute("aria-controls")).toBeTruthy();
  });

  it("takes the inserted ID only from a picked item and inserts at the saved selection", () => {
    expect(VAR_PICKER_SCRIPT).toContain("field.selectionStart");
    expect(VAR_PICKER_SCRIPT).toContain("field.selectionEnd");
    expect(VAR_PICKER_SCRIPT).toContain("field.setRangeText(token, start, end, 'end')");
    expect(VAR_PICKER_SCRIPT).toContain("spans[key] = { var: item.id }");
    expect(VAR_PICKER_SCRIPT).not.toMatch(/\bprompt\s*\(|\beval\s*\(|new Function\s*\(|var:\s*(?:search|field)\.value/);
  });

  it("uses the button quote, then the enclosing quote, then the current frame selection", () => {
    const { document, button, search, fetch } = mountPicker("input");
    const quoteId = mintPublicId("quote");
    const frameQuote = document.createElement("select");
    frameQuote.setAttribute("data-frame-pick-quote", "");
    frameQuote.innerHTML = `<option value="">Unit only</option><option value="${quoteId}">Frame quote</option>`;
    document.body!.appendChild(frameQuote);
    frameQuote.value = quoteId;

    function openAndClosePicker() {
      button.click();
      search.fire("keydown", { key: "Escape" });
    }
    button.setAttribute("data-quote-id", "23");
    openAndClosePicker();
    button.removeAttribute("data-quote-id");
    openAndClosePicker();
    button.parentNode!.removeAttribute("data-lg-quote-id");
    openAndClosePicker();
    frameQuote.value = "";
    openAndClosePicker();

    expect(fetch.mock.calls).toEqual([
      [endpoint + "?quote_id=23"], [endpoint + "?quote_id=17"], [endpoint + "?quote_id=" + quoteId], [endpoint],
    ]);
  });

  it.each([
    ["input", ""], ["textarea", ""], ["input", "data-dyn-pick-only"],
  ] as const)("inserts into the selected range of an editable %s (%s) and preserves span keys and formats", async (tag, attributes) => {
    const { document, field, button, dialog, search, list, fetch } = mountPicker(tag, { attributes });
    field.value = "Hi NAME {{v:s2}}.";
    field.setAttribute("data-dyn-spans", JSON.stringify({ s1: { var: timerVariable.id, format: "date" } }));
    field.selectionStart = 3;
    field.selectionEnd = 7;
    const observed = vi.fn(() => field.getAttribute("data-dyn-spans"));
    field.addEventListener("input", observed);
    expect(fetch).not.toHaveBeenCalled();
    button.click();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await vi.waitFor(() => expect(list.querySelectorAll("legend").map(node => node.textContent)).toEqual(["Answers", "Timers"]));
    expect(fetch).toHaveBeenCalledWith(endpoint + "?quote_id=17");
    search.value = "answer:made_up";
    search.fire("input");
    search.fire("keydown", { key: "Enter" });
    expect(list.querySelectorAll("button")).toHaveLength(0);
    expect(observed).not.toHaveBeenCalled();
    expect(field.value).toBe("Hi NAME {{v:s2}}.");
    search.value = "plAN";
    search.fire("input");
    const option = list.querySelector("button")!;
    expect(option.textContent).toContain(planVariable.label);
    search.fire("keydown", { key: "ArrowDown" });
    expect(option.focused).toBe(true);
    field.selectionStart = field.selectionEnd = 0;
    option.click();
    const spans = { s1: { var: timerVariable.id, format: "date" }, s3: { var: planVariable.id } };
    expect(field.value).toBe("Hi {{v:s3}} {{v:s2}}.");
    expect(field.selectionStart).toBe("Hi {{v:s3}}".length);
    expect(field.selectionEnd).toBe(field.selectionStart);
    expect(observed.mock.results[0]?.value).toBe(JSON.stringify(spans));
    expect(fillSpans(field.value, spans, id => id === "answer:plan" ? "Premium" : undefined)).toBe("Hi Premium .");
    expect(document.querySelector(".badge")?.textContent).toBe(planVariable.label);
    expect(document.querySelector("[data-dyn-var-clear]")).toBeNull();
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(field.focused).toBe(true);
    field.value = "";
    field.fire("input");
    expect(document.querySelector(".badge")).toBeNull();
  });

  it("replaces a pick-only field and its spans, then clears both through the × button", async () => {
    const { document, field, button, dialog, list } = mountPicker("input", { attributes: "readonly data-dyn-pick-only" });
    field.value = "From {{v:old}} to {{v:end}}";
    field.setAttribute("data-dyn-spans", JSON.stringify({ old: { var: timerVariable.id, format: "date" }, end: { var: planVariable.id } }));
    field.selectionStart = 5;
    field.selectionEnd = 8;
    const edits = vi.fn(() => [field.value, JSON.parse(field.getAttribute("data-dyn-spans")!)]);
    field.parentNode!.addEventListener("input", edits);

    button.click();
    expect(dialog.hasAttribute("open")).toBe(true);
    await vi.waitFor(() => expect(list.querySelectorAll("button")).toHaveLength(2));
    list.querySelector("button")!.click();
    expect(edits.mock.results.map(result => result.value)).toEqual([["{{v:s1}}", { s1: { var: planVariable.id } }]]);
    expect(field.readOnly).toBe(true);
    expect(field.setRangeText).not.toHaveBeenCalled();
    expect(document.querySelector(".badge")?.textContent).toBe(planVariable.label);
    expect(dialog.hasAttribute("open")).toBe(false);

    const clear = document.querySelector("button[data-dyn-var-clear]")!;
    expect(clear.textContent).toBe("×");
    expect(clear.getAttribute("aria-label")).toBe("Clear variable");
    expect(clear.getAttribute("type")).toBe("button");
    clear.click();
    expect(edits).toHaveBeenCalledTimes(2);
    expect(edits.mock.results[1]?.value).toEqual(["", {}]);
    expect(document.querySelector(".badge")).toBeNull();
  });

  it("shows a clear control for a saved pick-only value before its label loads", async () => {
    const { document, field, dialog } = mountPicker("textarea", { saved: true, attributes: "readonly data-dyn-pick-only" });
    expect(document.querySelector("[data-dyn-var-clear]")?.textContent).toBe("×");
    await vi.waitFor(() => expect(document.querySelector(".badge")?.textContent).toBe(timerVariable.label));
    expect(document.querySelectorAll("[data-dyn-var-clear]")).toHaveLength(1);
    document.querySelector("[data-dyn-var-clear]")!.click();
    expect(field.value).toBe("");
    expect(JSON.parse(field.getAttribute("data-dyn-spans")!)).toEqual({});
    expect(dialog.hasAttribute("open")).toBe(false);
  });

  it.each(["readonly", "readonly disabled data-dyn-pick-only"])("keeps the picker closed for a target with %s", attributes => {
    const { document, field, button, dialog, fetch } = mountPicker("input", { attributes });
    field.value = "Locked";
    button.click();
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(fetch).not.toHaveBeenCalled();
    expect(document.querySelector("[data-dyn-var-clear]")).toBeNull();
    expect(field.value).toBe("Locked");
  });

  it("restores a saved chip, refreshes its renamed label and closes on Escape without editing the stored span", async () => {
    const { document, field, button, dialog, search, list, fetch } = mountPicker("textarea", { saved: true });
    await vi.waitFor(() => expect(document.querySelector(".badge")?.textContent).toBe(timerVariable.label));
    const original = field.getAttribute("data-dyn-spans");
    fetch.mockResolvedValueOnce(new Response(JSON.stringify({ groups: [
      { group: "Timers", items: [{ ...timerVariable, label: "New deadline" }] },
    ] })));
    button.click();
    await vi.waitFor(() => expect(list.querySelector("button")?.textContent).toBe("New deadline"));
    search.fire("keydown", { key: "Escape" });
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.focused).toBe(true);
    expect(field.value).toBe("{{v:s1}}");
    expect(field.getAttribute("data-dyn-spans")).toBe(original);
    expect(document.querySelector(".badge")?.textContent).toBe("New deadline");
  });

  it("ignores a late response after the picker closes and reopens for another quote", async () => {
    const { document, dialog, button, search, list, fetch } = mountPicker("input");
    document.body!.setAttribute("data-lg-quote-id", "99");
    let finishFirst!: (response: Response) => void;
    fetch.mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }));
    button.click();
    search.fire("keydown", { key: "Escape" });
    const nextQuote = mintPublicId("quote");
    button.setAttribute("data-quote-id", nextQuote);
    button.click();
    await vi.waitFor(() => expect(list.querySelectorAll("button")).toHaveLength(2));
    expect(fetch.mock.calls).toEqual([[endpoint + "?quote_id=17"], [endpoint + "?quote_id=" + nextQuote]]);
    expect(dialog.querySelector("[data-dyn-var-note]")!.hidden).toBe(true);
    finishFirst(new Response(JSON.stringify({ groups: [] })));
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(list.querySelectorAll("legend").map(legend => legend.textContent)).toEqual(["Answers", "Timers"]);
  });
});
