// S8-9 (F8): the editor's "When picked, set" boxes on each answer. Newer-engine funnels only.
import { ok } from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ANSWER_SETS_CLASSIC_NOTE, ANSWER_SETS_UNCHECKED_NOTE, groups } from "../src/admin/leadgen/dynamic/l2/answer-sets";
import { dynInspectorGroupsFor, studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Node = { type: string; choices?: { label: string; value: string }[]; props?: Record<string, any> };
type Inspector = { populate(node: Node, root: MiniNode): void; collect(node: Node, root: MiniNode): void };

const group = groups[0]!;
const yesNo = (): Node => ({ type: "TwoButtonYesNo", props: { yesLabel: "Yes", noLabel: "No" } });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

afterEach(__resetDynamicRegistryForTests);

// engines: funnel id -> dyn_engine answer (or an HTTP status to fail with).
// quotes: quote id -> its funnel ids, for usage rows that are quote-wide (no funnel id: a shared first page).
function editor(engines: Record<string, boolean | number>, sectionId: string | null = "sec_1", quotes: Record<string, string[]> = {}) {
  const document = miniDocument(`<body><div id="block">${group.html()}</div></body>`);
  const root = document.getElementById("block")!;
  const fetch = vi.fn(async (url: string) => {
    if (url === `/api/admin/leadgen/sections/${sectionId}/usage`) {
      const inQuote = Object.values(quotes).flat();
      const placed = Object.keys(engines).filter(id => !inQuote.includes(id)).map(id => ({ quote_public_id: "q_0", funnel_public_id: id }));
      const shared = Object.keys(quotes).map(id => ({ quote_public_id: id, funnel_public_id: null }));
      return Response.json({ usage: { variants: [...placed, ...shared], rules: [] }, live_funnels: 1 });
    }
    const quote = /\/quotes\/([^/]+)\/funnels$/.exec(url)?.[1];
    if (quote !== undefined) return Response.json({ items: (quotes[decodeURIComponent(quote)] ?? []).map(id => ({ public_id: id })) });
    const id = /\/funnels\/([^/]+)\/engine$/.exec(url)?.[1];
    const answer = id === undefined ? undefined : engines[decodeURIComponent(id)];
    if (typeof answer === "boolean") return Response.json({ dyn_engine: answer });
    return Response.json({ error: "Not Found" }, { status: typeof answer === "number" ? answer : 404 });
  });
  const register = vi.fn<(key: string, inspector: Inspector) => void>();
  const console = { error: vi.fn() };
  runInNewContext(group.script, { window: { __LG_STUDIO_DYN__: { group: register } }, document, fetch, state: { public_id: sectionId }, console });
  expect(register).toHaveBeenCalledExactlyOnceWith("answer_sets", { populate: expect.any(Function), collect: expect.any(Function) });
  const inspector = register.mock.calls[0]![1];
  let owner: Node;
  const collect = () => inspector.collect(owner, root);
  root.addEventListener("input", collect);
  root.addEventListener("change", collect);
  async function open(node: Node) {
    owner = node;
    inspector.populate(node, root);
    await flush();
    await flush();
  }
  function box(value: string, ref: string) {
    const input = root.querySelector(`[data-l2="sets-value"][data-value="${value}"][data-var="${ref}"]`);
    ok(input, `${value} ${ref}`);
    return input;
  }
  function type(value: string, ref: string, text: string) {
    const input = box(value, ref);
    input.value = text;
    input.fire("input");
    input.fire("change");
  }
  const note = () => root.querySelector('[data-l2="sets-note"]')!;
  const body = () => root.querySelector('[data-l2="sets-body"]')!;
  return { root, fetch, console, open, box, type, note, body };
}

describe("an older-engine funnel never gets the option", () => {
  it("hides the boxes, says why and writes nothing when one funnel using the screen runs on the older engine", async () => {
    const view = editor({ fn_new: true, fn_old: false });
    const node = yesNo();
    await view.open(node);
    expect(view.fetch.mock.calls.map(call => call[0])).toEqual([
      "/api/admin/leadgen/sections/sec_1/usage",
      "/api/admin/leadgen/funnels/fn_new/engine", "/api/admin/leadgen/funnels/fn_old/engine",
    ]);
    expect(view.body().hidden).toBe(true);
    expect(view.note().hidden).toBe(false);
    expect(view.note().textContent).toBe(ANSWER_SETS_CLASSIC_NOTE);
    // Even a typed value (the boxes are hidden) never reaches the part: no props.dyn, so the engine cannot flip.
    view.type("true", "ready:price_country", "IL");
    expect(node).toEqual(yesNo());
    expect(node.props!.dyn).toBeUndefined();
  });

  // Driven finding (M4): a screen on a quote's shared first page has a usage row with no funnel id.
  it("checks every funnel of a quote that uses the screen on its shared page", async () => {
    const view = editor({ fn_new: true, fn_old: false }, "sec_1", { q_shared: ["fn_new", "fn_old"] });
    await view.open(yesNo());
    expect(view.fetch.mock.calls.map(call => call[0])).toEqual([
      "/api/admin/leadgen/sections/sec_1/usage", "/api/admin/leadgen/quotes/q_shared/funnels",
      "/api/admin/leadgen/funnels/fn_new/engine", "/api/admin/leadgen/funnels/fn_old/engine",
    ]);
    expect(view.body().hidden).toBe(true);
    expect(view.note().textContent).toBe(ANSWER_SETS_CLASSIC_NOTE);
    const dyn = editor({ fn_new: true }, "sec_1", { q_shared: ["fn_new"] });
    await dyn.open(yesNo());
    expect(dyn.body().hidden).toBe(false);
  });

  it("keeps the boxes hidden and writes nothing when the engine check fails", async () => {
    const view = editor({ fn_x: 500 });
    const node = yesNo();
    await view.open(node);
    expect(view.body().hidden).toBe(true);
    expect(view.note().textContent).toBe(ANSWER_SETS_UNCHECKED_NOTE);
    expect(view.console.error).toHaveBeenCalledOnce();
    view.type("true", "ready:price_country", "IL");
    expect(node).toEqual(yesNo());
  });

  it("is drawn only in the full editor, so the classic Studio's bytes do not move", () => {
    ensureDynamicRegistered();
    const before = { client: studioDynClient(false)?.script, panels: JSON.stringify(studioDynInspectorPanels(false)) };
    // Registered by registerL2Admin (CR-S8-10); dyn-x5-flag-off-bytes pins the classic bytes themselves.
    expect(group.v2Only).toBe(true);
    expect(dynInspectorGroupsFor(false).map(g => g.key)).not.toContain("answer_sets");
    expect(dynInspectorGroupsFor(true).map(g => g.key)).toContain("answer_sets");
    expect(studioDynClient(false)?.script).toBe(before.client);
    expect(JSON.stringify(studioDynInspectorPanels(false))).toBe(before.panels);
    expect(studioDynClient(true)!.script).toContain(group.script);
  });
});

describe("the answer row edits round-trip", () => {
  it("sets price country IL on Yes → stored shape exact; clear → key removed", async () => {
    const view = editor({ fn_new: true });
    const node = yesNo();
    await view.open(node);
    expect(view.body().hidden).toBe(false);
    expect(view.note().hidden).toBe(true);
    // One box per settable value on each answer, labelled in plain words.
    expect(view.root.querySelectorAll('[data-l2="sets-rows"] legend').map(l => l.textContent)).toEqual(['"Yes"', '"No"']);
    expect(view.box("true", "ready:price_country").parentNode!.querySelector("span")!.textContent).toBe("Price country");
    expect(view.box("true", "ready:visitor_country").parentNode!.querySelector("span")!.textContent).toBe("Country");
    expect(view.box("false", "ready:price_country").getAttribute("maxlength")).toBe("2");
    const boxes = ["ready:price_country", "ready:visitor_country", "ready:price_currency", "ready:price_plan", "ready:answer_label"];
    expect(view.root.querySelectorAll('[data-l2="sets-value"][data-value="true"]').map(input => input.getAttribute("data-var"))).toEqual(boxes);
    expect(boxes.map(ref => view.box("true", ref).parentNode!.querySelector("span")!.textContent))
      .toEqual(["Price country", "Country", "Currency", "Plan", "Label"]);
    expect(boxes.map(ref => view.box("true", ref).getAttribute("maxlength"))).toEqual(["2", "2", "3", "60", "60"]);

    view.type("true", "ready:price_country", " il ");
    expect(JSON.stringify(node.props!.dyn.answer_sets)).toBe('{"true":[{"var":"ready:price_country","value":"IL"}]}');
    const [option] = dynOptionGroupsFor("answer_sets");
    expect(option!.validate(node.props!.dyn.answer_sets, node as never)).toEqual([]);

    // Currency is upper-cased like a country; plan and label keep what was typed (trimmed).
    view.type("false", "ready:price_currency", "eur");
    view.type("false", "ready:price_plan", "yearly");
    view.type("false", "ready:answer_label", " Not yet ");
    expect(node.props!.dyn.answer_sets.false).toEqual([
      { var: "ready:price_currency", value: "EUR" }, { var: "ready:price_plan", value: "yearly" }, { var: "ready:answer_label", value: "Not yet" },
    ]);
    expect(option!.validate(node.props!.dyn.answer_sets, node as never)).toEqual([]);
    for (const ref of ["ready:price_currency", "ready:price_plan", "ready:answer_label"]) view.type("false", ref, "");
    expect(Object.keys(node.props!.dyn.answer_sets)).toEqual(["true"]);

    // Reopening shows the saved value; clearing it removes the answer's key (and the empty map).
    await view.open(node);
    expect(view.box("true", "ready:price_country").value).toBe("IL");
    view.type("true", "ready:price_country", "");
    expect(node.props!.dyn.answer_sets).toBeUndefined();
    expect(Object.hasOwn(node.props!.dyn, "answer_sets")).toBe(false);
  });

  it("keeps other answers' saved values and their order, and writes nothing when nothing changed", async () => {
    const view = editor({}, null);
    const node: Node = {
      type: "ButtonAnswerGroup", choices: [{ label: "Israel", value: "il" }, { label: "Elsewhere", value: "other" }],
      props: { dyn: { answer_sets: {
        il: [{ var: "ready:visitor_country", value: "IL" }, { var: "ready:price_country", value: "IL" }],
        other: [{ var: "ready:price_country", value: "US" }],
      } } },
    };
    const stored = JSON.stringify(node.props!.dyn.answer_sets);
    await view.open(node);
    expect(view.fetch).not.toHaveBeenCalled(); // a screen on no funnel has no older-engine page
    view.root.querySelector('[data-l2="sets-rows"]')!.fire("change");
    expect(JSON.stringify(node.props!.dyn.answer_sets)).toBe(stored);
    view.type("il", "ready:price_country", "GB");
    expect(JSON.stringify(node.props!.dyn.answer_sets)).toBe(
      '{"il":[{"var":"ready:visitor_country","value":"IL"},{"var":"ready:price_country","value":"GB"}],' +
      '"other":[{"var":"ready:price_country","value":"US"}]}');
  });
});

function dynOptionGroupsFor(key: string) {
  ensureDynamicRegistered();
  const found = dynOptionGroups().filter(g => g.key === key);
  expect(found).toHaveLength(1);
  return found;
}
