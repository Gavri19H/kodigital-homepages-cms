import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynReadyVariable, registerDynVariableSource,
} from "../src/public/leadgen/dynamic/registry";
import { fillSpans } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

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

  function section(id: number, components: unknown[]) {
    return db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, 'Details', 'quote_funnel', 'life', 'Details', ?)`)
      .bind(id, mintPublicId("section"), JSON.stringify({ components })).run();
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
    await section(1, [{ type: "DropdownQuestion", internal_field: "plan", props: { label: "Which plan?" },
      choices: [{ value: "basic", label: "Basic cover" }, { value: "full", label: "Full cover" }] }]);
    await section(2, [{ type: "NumberInputQuestion", internal_field: "count", props: { label: "How many?" } },
      { type: "FreeTextQuestion", internal_field: "plan", props: { label: "A second wording" } }]);
    await section(3, [{ type: "DateQuestion", internal_field: "start", props: { label: "When do you start?" } }]);
    await section(4, [{ type: "TwoButtonYesNo", internal_field: "member", props: { label: "Are you a member?", yesLabel: "I am" } }]);
    await section(5, [{ type: "FreeTextQuestion", internal_field: "other", props: { label: "Other quote only" } }]);
    await place(1, null, quoteId);
    await place(2, 11, null);
    await place(2, 12, null);
    await place(3, 12, null, 1);
    await place(4, 21, null);
    await place(5, 31, null);
    await place(5, null, 18);

    const expected = { groups: [{ group: "Answers", items: [
      { id: "answer:plan", label: "Which plan?", valueType: "text", example: "Basic cover" },
      { id: "answer:count", label: "How many?", valueType: "number" },
      { id: "answer:start", label: "When do you start?", valueType: "date" },
      { id: "answer:member", label: "Are you a member?", valueType: "bool", example: "I am" },
    ] }] };
    expect(await groups(publicId)).toEqual(expected);
    expect(await groups(quoteId)).toEqual(expected);
  });

  it("keeps nested monetary answers and both numeric slider answers on a shared page with no variants", async () => {
    await section(1, [{ type: "Stack", children: [
      { type: "CurrencyInputQuestion", internal_field: "deposit", props: { label: "Deposit" } },
      { type: "NumberRangeQuestion", internal_field: "range", props: { label: "Budget", slider_type: "dual_range" } },
    ] }]);
    await place(1, null, quoteId);
    expect(await groups(publicId)).toEqual({ groups: [{ group: "Answers", items: [
      { id: "answer:deposit", label: "Deposit", valueType: "money" },
      { id: "answer:range_min", label: expect.stringContaining("Budget"), valueType: "number" },
      { id: "answer:range_max", label: expect.stringContaining("Budget"), valueType: "number" },
    ] }] });
  });

  it("reports the stored primitive type of choices while keeping the first human-readable example", async () => {
    const choice = (key: string, values: Array<number | boolean | string>) => ({
      type: "ButtonAnswerGroup", internal_field: key, props: { label: key },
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
    const second = vi.fn(async () => [{ ...due, group: "Dates" }]);
    registerDynVariableSource({ lane: "l1", list: first });
    registerDynVariableSource({ lane: "l2", list: second });
    expect(await groups(publicId)).toEqual({ groups: [
      { group: "Answers", items: [] },
      { group: "Dates", items: [today, tomorrow, due] },
      { group: "Customer", items: [member] },
      { group: "Calculations", items: [total] },
    ] });
    for (const source of [first, second]) {
      expect(source).toHaveBeenCalledExactlyOnceWith({ db, quoteId });
    }
  });

  it("returns a JSON 404 for missing and unknown quote IDs before listing any source", async () => {
    const list = vi.fn(async () => []);
    registerDynVariableSource({ lane: "l1", list });
    for (const suffix of ["", "?quote_id=garbage", "?quote_id=1234", "?quote_id=" + mintPublicId("quote")]) {
      const response = await admin.request(endpoint + suffix, {}, bindings);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: expect.any(String) });
    }
    expect(list).not.toHaveBeenCalled();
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
function mountPicker(tag: "input" | "textarea", saved = false) {
  const oldSpans = { s1: { var: timerVariable.id, format: "date" } };
  const attr = saved ? ` data-dyn-spans='${JSON.stringify(oldSpans)}'` : "";
  const document = miniDocument(`<body><div data-quote-id="17"><${tag} id="copy"${attr}>${tag === "textarea" ? "</textarea>" : ""}
    ${renderVarPickerButton("copy")}</div></body>`);
  const field = Object.assign(document.getElementById("copy")!, {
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
  const fetch = vi.fn(async () => new Response(JSON.stringify({ groups: pickerGroups })));
  runInNewContext(VAR_PICKER_SCRIPT, { document, fetch, Event, URLSearchParams, location: { search: "" } });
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
    expect(button.getAttribute("data-dyn-quote-id")).toBe("17");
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

  it.each(["input", "textarea"] as const)("inserts into the selected range of the %s and preserves existing span keys and formats", async tag => {
    const { document, field, button, dialog, search, list, fetch } = mountPicker(tag);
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
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(field.focused).toBe(true);
    field.value = "";
    field.fire("input");
    expect(document.querySelector(".badge")).toBeNull();
  });

  it("restores a saved chip, refreshes its renamed label and closes on Escape without editing the stored span", async () => {
    const { document, field, button, dialog, search, list, fetch } = mountPicker("textarea", true);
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
    const { button, search, list, fetch } = mountPicker("input");
    let finishFirst!: (response: Response) => void;
    fetch.mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }));
    button.click();
    search.fire("keydown", { key: "Escape" });
    const nextQuote = mintPublicId("quote");
    button.setAttribute("data-dyn-quote-id", nextQuote);
    button.click();
    await vi.waitFor(() => expect(list.querySelectorAll("button")).toHaveLength(2));
    expect(fetch.mock.calls).toEqual([[endpoint + "?quote_id=17"], [endpoint + "?quote_id=" + nextQuote]]);
    finishFirst(new Response(JSON.stringify({ groups: [] })));
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(list.querySelectorAll("legend").map(legend => legend.textContent)).toEqual(["Answers", "Timers"]);
  });
});
