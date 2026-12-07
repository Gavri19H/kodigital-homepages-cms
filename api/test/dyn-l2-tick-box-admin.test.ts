import { ok } from "node:assert/strict";
import { Script } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { isSafeLinkUrl, splitLinked } from "../src/public/leadgen/dynamic/l2/shared/linked-words";
import type { LinkedWords, TickBox } from "../src/public/leadgen/dynamic/l2/shared/types";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l2]);
});
afterEach(__resetDynamicRegistryForTests);

function group(key: string) {
  const found = dynInspectorGroups().find(g => g.key === key);
  ok(found, key);
  return found;
}

function field(root: MiniNode, name: string) {
  const found = root.querySelector(`[data-l2="${name}"]`);
  ok(found, name);
  return found;
}

function options(select: MiniNode) {
  return select.children.map(option => [option.value, option.textContent]);
}

function edit(control: MiniNode, value: string | boolean) {
  if (typeof value === "boolean") control.checked = value;
  else control.value = value;
  control.fire("input");
  control.fire("change");
}

function question(props?: LeadgenComponentNode["props"]): LeadgenComponentNode {
  return { type: "TwoButtonYesNo", question_id: "q_agreement", question_key: "agreement", internal_field: "field_agreement",
    answer_type: "boolean", ...(props && { props }) };
}

function copy(text: string, linked?: LinkedWords): LeadgenComponentNode {
  return { type: "TextBlock", question_id: "q_copy", props: { role: "body", text, ...(linked && { dyn: { linked_words: linked } }) } };
}

// Use the Studio's actual group wrappers, selection change, input/change listeners and save collector.
function editor() {
  const document = miniDocument(`<body><select data-frame-pick-quote>
    <option value=""></option><option value="first">First</option><option value="second quote">Second</option></select>
    <div id="lg-studio-inspector">${studioDynInspectorPanels().content}</div></body>`);
  document.readyState = "loading";
  const tick = document.querySelector('[data-dyn-group="tick_box"]')!;
  const linked = document.querySelector('[data-dyn-group="linked_words"]')!;
  for (const block of document.querySelectorAll("[data-dyn-group]")) {
    if (block !== tick && block !== linked) block.parentNode!.removeChild(block);
  }
  Object.assign(linked, { dispatchEvent: (event: Event) => linked.fire(event.type) });
  const fetch = vi.fn(async (_path: string) => Response.json({ screens: [] }));
  const studio = new Script(studioDynClient()!.script + "\n({ populateDynGroups, collectDynGroups })").runInNewContext({
    document, fetch, window: {}, URL, Event, state: {}, afterModelChange: vi.fn(), cloneJson: structuredClone,
    cleanupEmpty(node: Record<string, object>, key: string) {
      if (node[key] && !Object.keys(node[key]).length) delete node[key];
    },
    console: { error(...args: unknown[]) { throw new Error(args.join(" ")); } },
  }) as {
    populateDynGroups(node: LeadgenComponentNode, tab: string): void;
    collectDynGroups(node: LeadgenComponentNode): void;
  };
  const rows = () => linked.querySelectorAll('[data-l2="link-row"]');
  return {
    tick, linked, document, fetch, frame: document.querySelector("[data-frame-pick-quote]")!, rows,
    open(node: LeadgenComponentNode) { studio.populateDynGroups(node, "content"); },
    save(node: LeadgenComponentNode) { studio.collectDynGroups(node); },
    add() { field(linked, "link-add").click(); return rows().at(-1)!; },
  };
}

it.each([
  ["tick_box", "Tick box", ["TwoButtonYesNo"]],
  ["linked_words", "Linked words", ["TwoButtonYesNo", "TextBlock"]],
] as const)("registers %s on the Content tab and compiles its Studio handlers", (key, title, forTypes) => {
  const definition = group(key);
  expect(definition).toMatchObject({ lane: "l2", key, title, tab: "content", target: { kind: "component", forTypes } });
  const register = vi.fn();
  new Script(definition.script).runInNewContext({ window: { __LG_STUDIO_DYN__: { group: register } } });
  expect(register).toHaveBeenCalledExactlyOnceWith(key, { populate: expect.any(Function), collect: expect.any(Function) });
});

it("renders the labelled tick controls and both destinations in the linked words row template", () => {
  const tick = miniDocument(group("tick_box").html()).root;
  for (const [selector, label] of [
    ['input[type="checkbox"][data-l2="tick-on"]', "Show as a tick box"],
    ['input[type="checkbox"][data-l2="tick-must"]', "Must be ticked to continue"],
    ['input[data-l2="tick-must-text"]', "Message when not ticked"],
  ] as const) {
    expect(tick.querySelector(selector)?.closest("label")?.textContent.trim()).toBe(label);
  }
  expect(field(tick, "tick-must-text").getAttribute("placeholder")).toBe("Please tick the box to continue.");
  expect(tick.querySelectorAll("input")).toHaveLength(3);
  expect(tick.textContent).toContain("The text is the Yes label above. Start ticked by setting the default answer to Yes.");
  const linked = miniDocument(group("linked_words").html()).root;
  expect(linked.querySelector('button[type="button"][data-l2="link-add"]')?.textContent).toBe("Add linked words");
  const row = linked.querySelector("template")?.content?.querySelector('[data-l2="link-row"]');
  ok(row);
  expect(row.querySelector('input[data-l2="link-words"]')?.closest("label")?.textContent.trim()).toBe("Words");
  expect(options(row.querySelector('select[data-l2="link-kind"]')!)).toEqual([["url", "Opens a web address"], ["popup", "Opens a pop-up"]]);
  expect(row.querySelector('input[data-l2="link-url"]')?.closest("label")?.textContent.trim()).toBe("Web address");
  expect(row.querySelector('select[data-l2="link-popup"]')?.closest("label")?.textContent.trim()).toBe("Pop-up");
  expect(row.querySelector('button[type="button"][data-l2="link-remove"]')?.textContent).toBe("Remove linked words");
});

it("enables an optional or required tick without changing the Yes label or the starting answer", () => {
  const ui = editor();
  const node = question({ yesLabel: "I accept the Terms", defaultValue: true });
  const original = JSON.stringify(node);
  ui.open(node);
  ui.save(node);
  expect(JSON.stringify(node)).toBe(original);
  expect(field(ui.linked, "link-editor").hidden).toBe(true);
  expect(field(ui.linked, "link-tick-note").hidden).toBe(false);
  expect(field(ui.linked, "link-tick-note").textContent).toBe("Turn on the tick box to add linked words.");
  edit(field(ui.tick, "tick-on"), true);
  expect(node.props?.dyn).toEqual({ tick_box: { must_tick: false } });
  expect(field(ui.linked, "link-editor").hidden).toBe(false);
  expect(field(ui.linked, "link-tick-note").hidden).toBe(true);
  expect(field(ui.tick, "tick-settings").hidden).toBe(false);
  edit(field(ui.tick, "tick-must"), true);
  expect(field(ui.tick, "tick-message-field").hidden).toBe(false);
  edit(field(ui.tick, "tick-must-text"), "Please accept the Terms.");
  const required: TickBox = { must_tick: true, must_tick_text: "Please accept the Terms." };
  expect(node.props?.dyn).toEqual({ tick_box: required });
  ui.open(copy("Other text"));
  ui.open(node);
  expect(field(ui.tick, "tick-must").checked).toBe(true);
  expect(field(ui.tick, "tick-must-text").value).toBe(required.must_tick_text);
  const row = ui.add();
  edit(field(row, "link-words"), "Terms");
  edit(field(row, "link-url"), "/terms");
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const linked: LinkedWords = { links: [{ words: "Terms", url: "/terms" }] };
  expect(node.props?.dyn).toEqual({ tick_box: required, linked_words: linked });
  edit(field(ui.tick, "tick-on"), false);
  ui.save(node);
  expect(JSON.stringify(node)).toBe(original);
  expect(field(ui.linked, "link-editor").hidden).toBe(true);
  edit(field(ui.tick, "tick-on"), true);
  expect(node.props?.dyn).toEqual({ tick_box: required, linked_words: linked });
  edit(field(ui.tick, "tick-must-text"), "");
  expect(node.props?.dyn).toMatchObject({ tick_box: { must_tick: true } });
  expect(node.props?.dyn).not.toHaveProperty("tick_box.must_tick_text");
});

it("checks the current Yes label or Text on populate and on row edits, preserving complete rows for save validation", () => {
  const ui = editor();
  const linked = { links: [{ words: "Yes", url: "/yes" }] };
  const node = question({ noLabel: "No", text: "Decoy", dyn: { tick_box: { must_tick: false }, linked_words: linked } });
  ui.open(node);
  let row = ui.rows()[0]!;
  expect(field(row, "link-words-warning").hidden).toBe(true);
  node.props!.yesLabel = "New wording";
  edit(field(row, "link-url"), "/new");
  expect(field(row, "link-words-warning").hidden).toBe(false);
  edit(field(row, "link-words"), "Decoy");
  expect(field(row, "link-words-warning").hidden).toBe(false);
  expect(validateSectionContent({ components: [node] }).errors.map(e => e.message)).toContain('The words "Decoy" are not in the text.');
  edit(field(row, "link-words"), "wording");
  expect(field(row, "link-words-warning").hidden).toBe(true);
  const part = copy("Read the Terms", { links: [{ words: "terms", url: "/terms" }] });
  part.props!.yesLabel = "terms";
  ui.open(part);
  row = ui.rows()[0]!;
  expect(ui.tick.hidden).toBe(true);
  expect(field(ui.linked, "link-editor").hidden).toBe(false);
  expect(field(row, "link-words-warning").hidden).toBe(false);
  edit(field(row, "link-words"), "Terms");
  expect(field(row, "link-words-warning").hidden).toBe(true);
  expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
});

it("collects complete rows in authored order and removes the key with the last link", () => {
  const ui = editor();
  const part = copy("Privacy and Terms");
  ui.open(part);
  const terms = ui.add(), privacy = ui.add(), draft = ui.add();
  edit(field(terms, "link-words"), "Terms");
  edit(field(privacy, "link-url"), "/privacy");
  edit(field(draft, "link-words"), "Privacy");
  edit(field(draft, "link-kind"), "popup");
  expect(part.props?.dyn).toBeUndefined();
  expect(field(draft, "link-url-field").hidden).toBe(true);
  expect(field(draft, "link-popup-field").hidden).toBe(false);
  edit(field(terms, "link-url"), "https://example.com/legal");
  edit(field(privacy, "link-words"), "Privacy");
  ui.save(part);
  const saved = { links: [{ words: "Terms", url: "https://example.com/legal" }, { words: "Privacy", url: "/privacy" }] };
  expect(part.props?.dyn).toEqual({ linked_words: saved });
  expect(splitLinked("Privacy and Terms", saved.links).filter(segment => segment.link).map(segment => segment.text)).toEqual(["Privacy", "Terms"]);
  ui.open(part);
  expect(ui.rows().map(row => field(row, "link-words").value)).toEqual(["Terms", "Privacy"]);
  field(ui.rows()[0]!, "link-remove").click();
  expect(part.props?.dyn).toEqual({ linked_words: { links: [saved.links[1]] } });
  field(ui.rows()[0]!, "link-remove").click();
  expect(part.props?.dyn).toBeUndefined();
});

it("checks web addresses immediately with the worker's HTTPS and site-path rule", () => {
  const ui = editor();
  const part = copy("Terms");
  ui.open(part);
  const row = ui.add();
  edit(field(row, "link-words"), "Terms");
  for (const url of [
    "/", "/legal?a=1#terms", "HTTPS://example.com/legal", "http://example.com", "//example.com", "/\\example.com",
    " https://example.com", "https://example.com ", "https:///example.com", "https://bad host", "/path\u007f", "#terms",
  ]) {
    edit(field(row, "link-url"), url);
    expect(field(row, "link-url-warning").hidden, url).toBe(isSafeLinkUrl(url));
    expect(validateSectionContent({ components: [part] }).ok, url).toBe(isSafeLinkUrl(url));
  }
  edit(field(row, "link-kind"), "popup");
  expect(field(row, "link-url-warning").hidden).toBe(true);
  expect(part.props?.dyn).toBeUndefined();
});

it("keeps existing values byte-identical through an untouched save and limits the editor to ten rows", () => {
  const ui = editor();
  const node = question({ yesLabel: "Terms", dyn: {
    linked_words: { links: [{ url: "/terms", words: "Terms" }] },
    tick_box: { must_tick_text: "", must_tick: false }, vars: { spans: {} },
  } });
  const original = JSON.stringify(node);
  ui.open(node);
  ui.save(node);
  expect(JSON.stringify(node)).toBe(original);
  for (let i = 1; i < 10; i++) ui.add();
  const add = field(ui.linked, "link-add");
  expect(add.disabled).toBe(true);
  add.click();
  expect(ui.rows()).toHaveLength(10);
  field(ui.rows()[1]!, "link-remove").click();
  expect(add.disabled).toBe(false);
  edit(field(ui.tick, "tick-on"), false);
  expect(node.props?.dyn).toEqual({ vars: { spans: {} } });
  const plain = question();
  ui.open(plain);
  ui.save(plain);
  expect(plain).not.toHaveProperty("props");
});

it("retains a saved pop-up without a quote and after a failed request, then offers only that quote's pop-ups", async () => {
  const ui = editor();
  const part = copy("Terms and Privacy", { links: [{ words: "Terms", popup: "terms" }, { words: "Privacy", popup: "privacy" }] });
  const original = JSON.stringify(part);
  ui.open(part);
  const note = field(ui.linked, "link-popup-note");
  const [terms, privacy] = ui.rows().map(row => field(row, "link-popup"));
  ok(terms && privacy);
  expect(ui.fetch).not.toHaveBeenCalled();
  expect(note.hidden).toBe(false);
  expect(note.textContent).toBe("Pick the quote in the preview bar to list its pop-ups.");
  expect(options(terms)).toEqual([["", "Choose a pop-up"], ["terms", "Saved pop-up"]]);
  expect(terms.children[1]?.disabled).toBe(true);
  expect(privacy.value).toBe("privacy");
  ui.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  edit(ui.frame, "first");
  await vi.waitFor(() => expect(note.hidden).toBe(false));
  expect(note.textContent).toBe("Could not load pop-ups for this quote.");
  ui.save(part);
  expect(JSON.stringify(part)).toBe(original);
  ui.fetch.mockResolvedValueOnce(Response.json({ screens: [
    { id: "screen", name: "Regular screen", popup: false }, { id: "terms", name: "<Terms>", popup: true },
    { id: "policy", name: "", headline: "Privacy policy", popup: true },
  ] }));
  edit(ui.frame, "second quote");
  await vi.waitFor(() => expect(options(terms)).toEqual([["", "Choose a pop-up"], ["terms", "<Terms>"], ["policy", "Privacy policy"]]));
  expect(terms.value).toBe("terms");
  expect(terms.children[1]?.children).toHaveLength(0);
  expect(note.hidden).toBe(true);
  expect(options(privacy)).toContainEqual(["privacy", "Saved pop-up"]);
  edit(privacy, "policy");
  expect(ui.fetch.mock.calls.map(([url]) => url)).toEqual([
    "/api/admin/leadgen/dyn/screens?quote_id=first", "/api/admin/leadgen/dyn/screens?quote_id=second%20quote",
  ]);
  expect(part.props?.dyn).toEqual({ linked_words: { links: [{ words: "Terms", popup: "terms" }, { words: "Privacy", popup: "policy" }] } });
  expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
});

it("uses picker quote precedence and ignores a late list after the block changes owner", async () => {
  const ui = editor();
  let resolveFirst!: (response: Response) => void;
  ui.fetch.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }));
  ui.frame.value = "first";
  ui.document.body!.setAttribute("data-lg-quote-id", "enclosing");
  ui.linked.setAttribute("data-quote-id", "explicit/id");
  ui.open(copy("Terms", { links: [{ words: "Terms", popup: "old" }] }));
  expect(ui.fetch).toHaveBeenCalledExactlyOnceWith("/api/admin/leadgen/dyn/screens?quote_id=explicit%2Fid");
  ui.linked.removeAttribute("data-quote-id");
  ui.fetch.mockResolvedValueOnce(Response.json({ screens: [{ id: "current", name: "New terms", popup: true }] }));
  const part = copy("Read");
  ui.open(part);
  const row = ui.add();
  edit(field(row, "link-words"), "Read");
  edit(field(row, "link-url"), "/old-path");
  edit(field(row, "link-kind"), "popup");
  const popup = field(row, "link-popup");
  await vi.waitFor(() => expect(options(popup)).toContainEqual(["current", "New terms"]));
  expect(ui.fetch).toHaveBeenCalledTimes(2);
  expect(ui.fetch).toHaveBeenLastCalledWith("/api/admin/leadgen/dyn/screens?quote_id=enclosing");
  edit(popup, "current");
  resolveFirst(Response.json({ screens: [{ id: "old", name: "Old terms", popup: true }] }));
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(options(popup)).toEqual([["", "Choose a pop-up"], ["current", "New terms"]]);
  expect(popup.value).toBe("current");
  expect(part.props?.dyn).toEqual({ linked_words: { links: [{ words: "Read", popup: "current" }] } });
  edit(field(row, "link-kind"), "url");
  expect(part.props?.dyn).toEqual({ linked_words: { links: [{ words: "Read", url: "/old-path" }] } });
});
