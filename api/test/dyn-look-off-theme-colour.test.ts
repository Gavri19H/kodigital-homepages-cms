import { runInNewContext, Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import "../src/admin/router";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { kindsSource } from "../src/admin/leadgen/look-panel/kinds/index";
import { lookPanelRole, type LookControl } from "../src/admin/leadgen/look-panel/model";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";
import { hereTabs } from "../src/admin/leadgen/looks-copy/here-panel";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { declareElements } from "../src/public/leadgen/look/roles";
import { PART_ENTRIES } from "../src/public/leadgen/look/save";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { inspectorLayoutScript } from "../src/admin/leadgen/inspector/layout";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { call, type SqliteDb } from "./helpers/x06-a2-sqlite";

const pink = "#C2185B", blue = "#1234AB";
const parts = [
  { entry: "part-email", role: "input", key: "box.border.colour",
    node: { type: "EmailInputQuestion", internal_field: "email", props: { label: "Email" } } },
  { entry: "part-button", role: "button", key: "box.fill.colour",
    node: { type: "ContinueButton", props: { label: "Next" } } },
  { entry: "part-yes-no", role: "answer_card", key: "box.fill.colour",
    node: { type: "TwoButtonYesNo", internal_field: "answer", answer_type: "boolean", props: { label: "Continue?", yesLabel: "Yes", noLabel: "No" } } },
];
const choice = { entry: "part-choice", role: "answer_card", key: "box.border.colour",
  node: { type: "ButtonAnswerGroup", internal_field: "pick", answer_type: "enum",
    choices: [{ label: "One", value: "one", analytics_id: "one" }, { label: "Two", value: "two", analytics_id: "two" }], props: {} } };
type Part = typeof parts[number] | typeof choice;
let db: SqliteDb;
beforeAll(async () => {
  db = seed();
  await markNewerEngine(db, FUNNEL);
});
afterAll(() => db?.close());

// The merged Style panel moves the original rows and reads their data attributes.
Object.defineProperties(MiniNode.prototype, {
  dataset: { get(this: MiniNode) { return new Proxy({}, { get: (_, key: string) =>
    this.getAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase())) ?? undefined }); } },
  parentElement: { get(this: MiniNode) { return this.parentNode; } },
  firstElementChild: { get(this: MiniNode) { return this.children[0] ?? null; } },
  nextElementSibling: { get(this: MiniNode) { const list = this.parentNode?.children ?? []; return list[list.indexOf(this) + 1] ?? null; } },
  before: { value(this: MiniNode, node: MiniNode) { this.parentNode!.insertBefore(node, this); } },
  after: { value(this: MiniNode, node: MiniNode) { const list = this.parentNode!.children; this.parentNode!.insertBefore(node, list[list.indexOf(this) + 1] ?? null); } },
  prepend: { value(this: MiniNode, node: MiniNode) { this.insertBefore(node, this.firstChild); } },
  add: { value(this: MiniNode, option: MiniNode) { this.appendChild(option); } },
  dispatchEvent: { value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; } },
});

// Run the actual layout pass that renames Theme and role options, without geometry or observers.
const layout = new Script(inspectorLayoutScript.slice(inspectorLayoutScript.indexOf("    var roles ="),
  inspectorLayoutScript.indexOf("    var wordsFor =")) + "\ncolourBox");

// In a narrow rail layout mirrors the Border buttons in a second, separate list.
const mirror = new Script(inspectorLayoutScript.slice(inspectorLayoutScript.indexOf("    function mirror("),
  inspectorLayoutScript.indexOf("    function shapeRadios(")) + "\nmirror");

const section = "/api/admin/leadgen/sections/" + SEC.a;
// Boot the real page with just the inspector entries in use. Plans and Save go
// through the admin router backed by the in-memory synthetic fixture.
async function page(p: Part, node: Record<string, unknown> = { ...p.node, question_id: "q_test" }, early?: (entry: MiniNode) => void,
  extra?: "part-button" | "theme-progress") {
  const view = { public_id: SEC.a, section_name: "Example", status: "draft", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content: { components: [node] } };
  if (extra === "part-button") view.content.components.push({ ...parts[1]!.node, question_id: "q_other" });
  const render = engine.renderInspectorV2;
  const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => render(ctx, { entries: extra ? [p.entry, extra] : [p.entry] }));
  let html: string;
  try {
    html = renderSectionStudio(view as never, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0,
      required_missing_total: 0 }, "", false, 0, false, [], { live: false, sectionPublicId: view.public_id, quoteId: null });
  } finally { spy.mockRestore(); }
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${JSON.stringify(view)}</script></body></html>`);
  Object.assign(document, { createComment: () => new MiniNode("#comment", 8, document) });
  const entry = document.querySelector(`[data-insp-entry="${p.entry}"]`)!;
  const plans: { changes: Record<string, unknown>; node: any }[] = [];
  let hold: { ready(): void; reply: Promise<number> } | undefined;
  async function held(press: () => void) {
    let release!: (status?: number) => void, ready!: () => void;
    const requested = new Promise<void>(resolve => { ready = resolve; });
    hold = { ready, reply: new Promise(resolve => { release = (status = 200) => resolve(status); }) };
    press();
    expect(studio.waiting().length).toBeGreaterThan(0);
    await requested;
    return release;
  }
  const route = routerFetch(db);
  const patches: Response[] = [];
  let resume!: () => void;
  const loading = new Promise<void>(resolve => { resume = resolve; });
  let requests = 0;
  const fetch = async (path: string, init: any) => {
    requests++;
    if (path === section + "/usage") return route(ADMIN + path, init);
    if (path === section && init.method === "PATCH") {
      const response = await route(ADMIN + path, init);
      patches.push(response.clone());
      return response;
    }
    if (!path.endsWith("/looks/plan")) return new Promise(() => {});
    const body = JSON.parse(init.body);
    const { status, json } = await call(db, "POST", path, body);
    if (early && body.role === p.role && !body.changes) await loading;
    if (body.changes) plans.push({ changes: body.changes, node: json.node });
    if (body.changes && hold) {
      const gate = hold;
      hold = undefined;
      gate.ready();
      const result = await gate.reply;
      if (result !== 200) return Response.json({}, { status: result });
    }
    return Response.json(json, { status });
  };
  const window = { location: { search: "?inspector=2" }, addEventListener() {}, fetch, Event,
    setTimeout(fn: () => void, ms: number) { if (!ms) setImmediate(fn); }, clearTimeout() {} };
  const stop = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  const inspector = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, stop) + `
    selectComponent("q_test");
    historyReset();
    inspectorApi.funnelContext = () => ({ public_id: "${FUNNEL}" });
    mountStudioModule("different-here");
    return inspectorApi; }());`, {
    document, window, URL, URLSearchParams, Event, setTimeout() {}, clearTimeout() {}, fetch,
  });
  const studio = inspector.studio;
  const colourBox = layout.runInNewContext({ document, window, root: document.querySelector("[data-insp-root]") });
  const row = () => entry.querySelector(`[data-look-key="${p.key}"]`)!;
  const draft = () => studio.draftSection().content.components[0];
  function read() {
    const box = row().querySelector("[data-look-control=colour]")!;
    colourBox(box, {});
    return state(row());
  }
  async function settle() {
    await vi.waitFor(() => {
      expect(studio.waiting()).toHaveLength(0);
      expect(entry.querySelector("[data-here-role]")?.disabled).toBe(false);
      expect(entry.querySelector("[data-here-role]")?.value).toBe(p.role);
      expect(row()).toBeTruthy();
    }, { interval: 5, timeout: 3000 });
    read();
  }
  if (early) {
    await new Promise(resolve => setImmediate(resolve));
    early(entry);
    resume();
  }
  await settle();
  entry.querySelector('[data-insp-tab-btn="Style"]')!.click();
  function code(value: string) {
    row().closest("details")?.setAttribute("open", "");
    const input = row().querySelector('[data-look-control=colour] input[type=text]')!;
    expect(input.closest("[hidden],[disabled]")).toBeNull();
    input.value = value;
    input.fire("input");
    input.fire("change");
  }
  function pick(label: string) {
    read();
    choose(row(), label);
  }
  async function pressSave() {
    document.getElementById("lg-section-save")!.click();
    await vi.waitFor(() => expect(patches.length, [document.getElementById("lg-section-error")?.textContent,
      document.querySelector("[data-insp-save-status]")?.textContent].join(" ")).toBe(1), { interval: 10 });
    const reply = patches[0]!;
    expect(reply.status, await reply.text()).toBe(200);
    const saved = await call(db, "GET", section + "?look_view=1");
    expect(saved.status).toBe(200);
    const content = saved.json.content_json;
    return (typeof content === "string" ? JSON.parse(content) : content).components;
  }
  const save = async () => (await pressSave())[0];
  return { held, row, draft, code, read, pick, settle, save, pressSave, patches, studio, plans, entry, document, inspector,
    requests: () => requests };
}

function state(row: MiniNode) {
  const box = row.querySelector("[data-look-control=colour]");
  const options = box?.querySelectorAll("option") ?? [];
  return {
    selected: options.find(o => o.selected)?.textContent,
    own: options.filter(o => o.textContent.startsWith("Off theme")).length,
    code: box?.querySelector("input[type=text]")?.value,
    dot: !!row.querySelector("[data-here-dot]"),
    reset: !row.querySelector("[data-look-reset]")!.hidden,
  };
}

// A native list does not fire change when its current option is picked again.
function choose(row: MiniNode, label: string) {
  const list = row.querySelector("[data-look-control=colour] select")!;
  const option = list.querySelectorAll("option").find(o => o.textContent === label)!;
  if (option.selected) return;
  list.value = option.value;
  list.fire("change");
}

const own = (code: string) => ({ selected: "Off theme · " + code, own: 1, code, dot: true, reset: true });
const empty = { selected: "Theme", own: 0, code: "", dot: false, reset: false };
const value = (p: Part, node: any, suffix = "") => node.look?.[p.role]?.[p.key + suffix];
function stored(p: Part, node: any, code?: string) {
  expect(value(p, node)).toBe(code);
  expect(node.design_overrides?.border_color).toBeUndefined();
  const old = p.entry === "part-email" ? node.props.dyn?.field_appearance?.border_colour
    : p.entry === "part-button" ? node.design_overrides?.buttonBackground : node.props.dyn?.choice_look?.card_colour;
  expect(old).toBe(code && "own_" + code.slice(1));
}

describe.each(parts)("$entry $key", p => {
  it("shows the code, dot and Reset on entry and after reopening a save", async () => {
    const a = await page(p);
    a.code(pink.toLowerCase());
    expect.soft(a.read()).toEqual(own(pink));
    await a.settle();
    stored(p, a.draft(), pink);
    const opened = await page(p, await a.save());
    expect(opened.read()).toEqual(own(pink));
    opened.pick("Theme");
    await opened.settle();
    stored(p, await opened.save());
  });

  it("choosing Theme clears immediately and Undo restores the code and entry", async () => {
    const a = await page(p);
    a.code(pink);
    await a.settle();
    a.pick("Theme");
    expect(a.read()).toEqual(empty);
    expect(a.studio.waiting()[0].edits).toEqual({ [p.key]: null });
    await a.settle();
    stored(p, a.draft());
    a.studio.undo();
    await a.settle();
    stored(p, a.draft(), pink);
    expect(a.read()).toEqual(own(pink));
  });

  it.each([["Theme", pink], ["Theme", blue], ["Reset", pink], ["Reset", blue]] as const)(
    "pink → %s → %s survives save", async (action, next) => {
      const a = await page(p);
      a.code(pink);
      await a.settle();
      if (action === "Reset") a.row().querySelector("[data-look-reset]")!.click();
      else a.pick(action);
      expect(a.read()).toEqual(empty);
      await a.settle();
      stored(p, a.draft());
      a.code(next);
      await a.settle();
      stored(p, a.draft(), next);
      stored(p, await a.save(), next);
    });

  it("Accent replaces the code and removes its option", async () => {
    const a = await page(p);
    a.code(pink);
    await a.settle();
    a.pick("Accent");
    expect(a.read()).toEqual({ ...empty, selected: "Accent", dot: true, reset: true });
    await a.settle();
    expect(value(p, a.draft())).toBe("accent");
  });

  it("Desktop Theme leaves the base code intact", async () => {
    const a = await page(p);
    a.code(pink);
    await a.settle();
    const toggle = () => a.row().querySelector("[data-look-desktop]")!.click();
    toggle();
    expect(a.read()).toEqual(empty);
    if (p.entry === "part-email") expect(a.row().querySelectorAll("button").find(b => b.textContent === "Theme")?.hidden).toBe(true);
    a.code(blue);
    await a.settle();
    expect.soft(a.read()).toEqual(own(blue));
    expect(value(p, a.draft(), "@desktop")).toBe(blue);
    a.pick("Theme");
    expect(a.read()).toEqual(empty);
    await a.settle();
    expect(value(p, a.draft(), "@desktop")).toBeUndefined();
    toggle();
    expect(a.read()).toEqual(own(pink));
    stored(p, a.draft(), pink);
  });
});

function borderTheme(a: Page, p: Part) {
  const preset = a.entry.querySelector(`[data-look-preset="${p.entry}/style/border"]`)!;
  preset.closest("details")?.setAttribute("open", "");
  const chip = preset.querySelectorAll("button").find(b => b.textContent === "Theme")!;
  expect(chip.closest("[hidden],[disabled]")).toBeNull();
  return chip;
}

it("Email Border Theme clears pink while its answer is still out", async () => {
  const p = parts[0]!, a = await page(p);
  const release = await a.held(() => a.code(pink));
  expect(a.read()).toEqual(own(pink));
  borderTheme(a, p).click();
  expect(a.read()).toEqual(empty);
  release();
  await new Promise(resolve => setImmediate(resolve));
  await a.settle();
  stored(p, a.draft());
  expect(a.read()).toEqual(empty);
});

it.each(["list", "chip"])("Email Theme %s clears both original border fields on an older part", async via => {
  const p = parts[0]!;
  const a = await page(p, { ...p.node, question_id: "q_test", design_overrides: { border_color: "accent" },
    props: { ...p.node.props, dyn: { field_appearance: { border_colour: "own_C2185B" } } } });
  expect(a.read().code).toBe(pink);
  if (via === "chip") borderTheme(a, p).click();
  else a.pick("Theme");
  expect(a.read()).toEqual(empty);
  await a.settle();
  stored(p, a.draft());
  stored(p, await a.save());
});

it.each([pink, blue])("Email ignores a late Theme reply after picking %s", async next => {
  const p = parts[0]!, a = await page(p);
  a.code(pink);
  await a.settle();
  const release = await a.held(() => a.pick("Theme"));
  expect(a.read()).toEqual(empty);
  await vi.waitFor(() => expect(a.plans.at(-1)?.changes[p.key]).toBeNull());
  a.code(next);
  release();
  await a.settle();
  stored(p, a.draft(), next);
  stored(p, await a.save(), next);
});

describe.each([parts[0]!, choice])("$entry Border shortcut", p => {
  it("keeps Redo and Save unchanged when Theme is already selected", async () => {
    const a = await page(p);
    const fill = a.entry.querySelector('[data-look-key="box.fill.colour"] [data-look-control=colour] input[type=text]')!;
    fill.closest("details")?.setAttribute("open", "");
    fill.value = blue;
    fill.fire("input");
    fill.fire("change");
    await a.settle();
    expect(a.studio.undo()).toBe(true);
    await a.settle();
    const save = a.document.getElementById("lg-section-save")!;
    expect(save.disabled).toBe(true);
    const chip = borderTheme(a, p);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    const before = a.requests();
    chip.click();
    expect.soft(a.studio.waiting()).toHaveLength(0);
    expect.soft(save.disabled).toBe(true);
    await new Promise(resolve => setImmediate(resolve));
    expect.soft(a.requests()).toBe(before);
    expect.soft(a.read()).toEqual(empty);
    expect.soft(save.disabled).toBe(true);
    expect.soft(a.document.querySelector('[data-studio-act="undo"]')!.disabled).toBe(true);
    expect(a.studio.redo()).toBe(true);
    await a.settle();
    expect(a.draft().look[p.role]["box.fill.colour"]).toBe(blue);
  });

  it.each([pink, blue])("the visible Theme button cannot replay its clear over %s", async next => {
    const a = await page(p);
    a.code(pink);
    await a.settle();
    const id = p.entry + "/style/border";
    const original = a.entry.querySelector(`[data-insp-control="${id}"] [data-insp-option=Theme]`)!;
    let forwarded = 0;
    original.addEventListener("click", () => forwarded++);
    expect(original.closest("[hidden]")).toBeTruthy();
    borderTheme(a, p).click();
    expect.soft(forwarded).toBe(0);
    expect.soft(a.read()).toEqual(empty);
    await a.settle();
    expect(value(p, a.draft())).toBeUndefined();
    a.code(next);
    await a.settle();
    expect(value(p, a.plans.at(-1)!.node)).toBe(next);
    expect(value(p, a.draft())).toBe(next);
    expect(value(p, await a.save())).toBe(next);
  });
});

it("the narrow Border preset list dispatches Theme to the same button", async () => {
  const p = parts[0]!, a = await page(p);
  a.code(pink);
  await a.settle();
  const bar = a.row().querySelector("[data-look-control=chips]")!;
  const document = bar.ownerDocument!;
  function Option(label: string, value: string) {
    const opt = document.createElement("option");
    opt.textContent = label;
    opt.value = value;
    return opt;
  }
  mirror.runInNewContext({ document, Option, tidy() {} })(bar, bar.querySelectorAll("button"), true);
  const list = bar.querySelector("[data-insp-list]")!;
  expect(list.value).not.toBe("Theme");
  list.value = "Theme";
  list.fire("change");
  expect(a.read()).toEqual(empty);
  await a.settle();
  a.code(blue);
  await a.settle();
  stored(p, a.draft(), blue);
});

type Page = Awaited<ReturnType<typeof page>>;
const email = parts[0]!;
function typeContent(entry: MiniNode, field: string, text: string) {
  entry.querySelector('[data-insp-tab-btn="Content"]')!.click();
  const input = entry.querySelector(`[data-insp-control="part-email/content/${field}"] [data-insp-input]`)!;
  input.closest("details")?.setAttribute("open", "");
  expect(input.closest("[hidden],[disabled],[inert]")).toBeNull();
  input.focus();
  input.value = text;
  input.fire("input");
  input.fire("change");
  input.blur();
  return input;
}

// Only during the opening request is the original Theme button still visible.
// This leaves a real touched preset and its exact field behind the loaded row.
async function beforeStyle(edit?: (entry: MiniNode) => void, p: Part = email) {
  const first = await page(p);
  first.code(pink);
  await first.settle();
  const opened = await page(p, await first.save(), entry => {
    edit?.(entry);
    entry.querySelector('[data-insp-tab-btn="Style"]')!.click();
    const original = entry.querySelector(`[data-insp-control="${p.entry}/style/border"] [data-insp-option=Theme]`)!;
    expect(entry.querySelector("[data-here-role]")?.disabled).toBe(true);
    expect(entry.querySelector('[data-look-key="box.border.colour"]')).toBeNull();
    original.closest("details")?.setAttribute("open", "");
    expect(original.closest("[hidden],[disabled],[inert]")).toBeNull();
    original.click();
  });
  expect(opened.read()).toEqual(empty);
  return opened;
}

it("Email opened on pink, original Theme while Style loads, then a code in the loaded list", async () => {
  const opened = await beforeStyle(entry => typeContent(entry, "question-label", "Revised label"));
  opened.code(blue);
  await opened.settle();
  expect(value(email, opened.plans.at(-1)!.node)).toBe(blue);
  expect(opened.draft().props.label).toBe("Revised label");
  stored(email, opened.draft(), blue);
  stored(email, await opened.save(), blue);
});

describe("held plan", () => {
  async function colourThenText() {
    const a = await page(email);
    const release = await a.held(() => a.code(pink));
    typeContent(a.entry, "placeholder", "Type here");
    expect(a.draft().props.placeholder).toBe("Type here");
    release();
    await a.settle();
    stored(email, a.draft(), pink);
    expect(a.draft().props.placeholder).toBe("Type here");
    return a;
  }

  it("a) text typed after the request is in the draft and Save", async () => {
    const a = await colourThenText();
    const saved = await a.save();
    stored(email, saved, pink);
    expect(saved.props.placeholder).toBe("Type here");
  });

  it("b) two rows changed before the first plan replies keep both colours", async () => {
    const a = await page(email);
    const release = await a.held(() => a.code(pink));
    const fill = a.entry.querySelector('[data-look-key="box.fill.colour"] [data-look-control=colour] input[type=text]')!;
    fill.closest("details")?.setAttribute("open", "");
    expect(fill.closest("[hidden],[disabled]")).toBeNull();
    fill.value = blue;
    fill.fire("input");
    fill.fire("change");
    expect(a.studio.waiting()[0]?.edits).toMatchObject({ [email.key]: pink, "box.fill.colour": blue });
    release();
    await a.settle();
    for (const node of [a.draft(), await a.save()]) {
      stored(email, node, pink);
      expect(node.look.input["box.fill.colour"]).toBe(blue);
    }
  });

  it("c) selecting a second part and pressing Save waits for the first", async () => {
    const a = await page(email, undefined, undefined, "part-button");
    const release = await a.held(() => a.code(pink));
    a.studio.select("q_other");
    expect(a.studio.selected().question_id).toBe("q_other");
    const saving = a.pressSave();
    expect(a.studio.sectionSaveBusy()).toBe(true);
    expect(a.patches).toHaveLength(0);
    release();
    const [one, two] = await saving;
    stored(email, one, pink);
    expect(two).toMatchObject({ question_id: "q_other", props: { label: "Next" } });
  });

  async function pickPinkAgain(a: Page) {
    const release = await a.held(() => a.code(pink));
    expect(value(email, a.plans.at(-1)!.node)).toBe(pink);
    release();
    await a.settle();
    stored(email, a.draft(), pink);
  }

  async function listTheme() {
    const a = await page(email);
    const release = await a.held(() => a.code(pink));
    release();
    await a.settle();
    a.pick("Theme");
    await a.settle();
    stored(email, a.draft());
    return a;
  }

  it("d) pink → Theme in the list → pink", async () => {
    const a = await listTheme();
    await pickPinkAgain(a);
    stored(email, await a.save(), pink);
  });

  it("d) pink → original Theme during load → pink", async () => {
    // A change alongside the colour keeps Save enabled when back at the opened pink.
    const a = await beforeStyle(entry => typeContent(entry, "placeholder", "Type here"));
    await pickPinkAgain(a);
    stored(email, await a.save(), pink);
  });

  it("d) the original card Border Theme cannot clear a later pink either", async () => {
    const a = await beforeStyle(undefined, choice);
    const release = await a.held(() => a.code(pink));
    release();
    await a.settle();
    expect(value(choice, a.draft())).toBe(pink);
  });

  it("e) one Undo after a takes back only the text", async () => {
    const a = await colourThenText();
    expect(a.studio.undo()).toBe(true);
    await a.settle();
    expect(a.draft().props.placeholder).toBeUndefined();
    stored(email, a.draft(), pink);
  });

  it("e) one Undo after d returns to Theme", async () => {
    const a = await beforeStyle();
    await pickPinkAgain(a);
    expect(a.studio.undo()).toBe(true);
    await a.settle();
    stored(email, a.draft());
    expect(a.read()).toEqual(empty);
    expect(a.studio.undo()).toBe(true);
    await a.settle();
    stored(email, a.draft(), pink);
  });

  it("e) one Undo of the last pink in the list leaves Theme even after its reply", async () => {
    const a = await listTheme();
    const release = await a.held(() => a.code(pink));
    expect(a.studio.undo()).toBe(true);
    release();
    await a.settle();
    stored(email, a.draft());
    expect(a.read()).toEqual(empty);
  });

  it.each(["missing", "error"])("f) %s answer leaves the picked value in the row and pending", async outcome => {
    const a = await page(email);
    const release = await a.held(() => a.code(pink));
    if (outcome === "error") {
      release(500);
      await vi.waitFor(() => expect(a.document.querySelector("[data-look-retry]")).toBeTruthy());
    }
    if (outcome === "missing") a.document.getElementById("lg-section-save")!.click();
    await new Promise(resolve => setImmediate(resolve));
    expect(a.patches).toHaveLength(0);
    expect(a.studio.waiting()[0].edits).toEqual({ [email.key]: pink });
    expect(a.read()).toEqual(own(pink));
    if (outcome === "error") {
      a.document.querySelector("[data-look-retry]")!.click();
      await a.settle();
      stored(email, a.draft(), pink);
    }
  });

  it("g) a half typed number stays in the same panel until finished", async () => {
    const a = await page(email);
    const release = await a.held(() => a.code(pink));
    const field = a.entry.querySelector('[data-look-key="box.corners.all"] input[type=number]')!;
    field.closest("details")?.setAttribute("open", "");
    expect(field.closest("[hidden],[disabled]")).toBeNull();
    field.focus();
    field.value = "1";
    field.fire("input");
    release();
    await vi.waitFor(() => expect(a.studio.waiting()).toHaveLength(0));
    stored(email, a.draft(), pink);
    expect((a.document as { activeElement?: unknown }).activeElement === field && a.entry.contains(field)).toBe(true);
    expect(field.value).toBe("1");
    field.value = "12";
    field.fire("input");
    field.blur();
    field.fire("change");
    await a.settle();
    const saved = await a.save();
    stored(email, saved, pink);
    expect(saved.look.input["box.corners.all"]).toBe(12);
  });

  it("h) the frame keeps its progress label toggle", async () => {
    const a = await page(email, undefined, undefined, "theme-progress");
    const release = await a.held(() => a.code(pink));
    const frame = { progress: { style: "bar", show_label: true } };
    a.studio.select(null);
    a.inspector.populate("theme-progress", frame, { owner: "frame" });
    const toggle = a.document.querySelector('[data-insp-control="theme-progress/look/show-the-label-e-g-step-2-of-5"] [data-insp-input]')!;
    expect(toggle.checked).toBe(true);
    toggle.checked = false;
    toggle.fire("change");
    release();
    await vi.waitFor(() => expect(a.studio.waiting()).toHaveLength(0));
    expect(a.inspector.collect(frame).record.progress.show_label).toBe(false);
    stored(email, a.draft(), pink);
  });

  it.each(["plain", "after original Theme"])("i) replays the same part's Content text (%s)", async situation => {
    const a = situation === "plain" ? await page(email) : await beforeStyle();
    const release = await a.held(() => a.code(blue));
    const label = typeContent(a.entry, "question-label", "New label");
    // A retry already echoes the text in its reply. Observe the real field as well:
    // select must still collect the touched value before writing the incoming record.
    const select = vi.spyOn(a.inspector, "select");
    const reads = vi.spyOn(label, "value", "get");
    const writes = vi.spyOn(label, "value", "set");
    release();
    await a.settle();
    expect(a.draft().props.label).toBe("New label");
    expect.soft(value(email, a.draft())).toBe(blue);
    const start = select.mock.invocationCallOrder[0]!;
    const end = writes.mock.invocationCallOrder.find(n => n > start)!;
    expect.soft(reads.mock.invocationCallOrder.some(n => start < n && n < end),
      "collect the touched label before repopulating it").toBe(true);
    const saved = await a.save();
    expect(saved.props.label).toBe("New label");
    stored(email, saved, blue);
  });
});

function colourIn(control: LookControl): boolean {
  return control.kind === "colour" || (control.kind === "switch" && control.alts.some(colourIn)) ||
    (control.kind === "object" && Object.values(control.fields).some(colourIn));
}

it("all part colour lists, including the colour inside each custom state shadow", () => {
  const kinds = runInNewContext("(" + kindsSource() + ")");
  const entries = new Set(Object.values(PART_ENTRIES));
  const mapped = new Set<string>(), failures: string[] = [];
  let count = 0, nested = 0, roles = 0;
  for (const entry of entries) for (const role of new Set(declareElements(entry).map(e => e.role))) {
    roles++;
    const rows = rowsFor(entry), model = lookPanelRole(role, rows);
    const document = miniDocument(`<div data-builder-studio><div data-insp-entry="${entry}"><fieldset></fieldset></div></div>`);
    const host = document.querySelector("fieldset")!;
    const colourBox = layout.runInNewContext({ document, window: {}, root: host });
    // Keep the role's presets, but omit unrelated number and text inputs from this sweep.
    for (const tab of model.tabs) tab.keys = tab.keys.filter(k => colourIn(k.control));
    const keys = model.tabs.flatMap(t => t.keys);
    const shadow = { x: 0, y: 1, blur: 2, spread: 0, colour: pink + "80" };
    const values = Object.fromEntries(keys.map(k => [k.key, k.control.kind === "colour" ? pink : shadow]));
    const changes: Record<string, unknown> = {};
    hereTabs(host, { role, model, kinds, view: { values, grey: {}, dots: Object.keys(values) },
      onChange(key, v) { changes[key] = v; } }, lookTabs);
    for (const { key, control } of keys) {
      const row = host.querySelector(`[data-look-key="${key}"]`)!;
      const box = row.querySelector("[data-look-control=colour]")!;
      colourBox(box, {});
      const before = state(row);
      choose(row, "Theme");
      const after = row.querySelector("[data-look-control=colour]");
      if (after) colourBox(after, {});
      const cleared = state(row);
      const code = control.kind === "colour" ? pink : shadow.colour;
      if (before.selected !== own(code).selected || before.own !== 1 || before.code !== code ||
          changes[key] !== null || cleared.own || cleared.code || cleared.dot || cleared.reset ||
          (after && cleared.selected !== "Theme")) failures.push([entry, role, key].join("/"));
      count++;
      if (control.kind !== "colour") nested++;
      for (const r of rows) if (r.kind === "look" && r.role === role && r.look.includes(key)) mapped.add(r.control);
    }
  }
  const catalogue = CATALOGUE.filter(e => e.kind === "part").flatMap(e => e.controls.filter(c => c.t === "color"));
  const outside = catalogue.filter(c => !mapped.has(c.id)).map(c => c.id);
  console.log({ parts: entries.size, roles, count, nested, catalogue: catalogue.length, outside: outside.length });
  console.log("Catalogue colours outside the look list\n" + outside.join("\n"));
  expect({ count, nested }).toEqual({ count: 1502, nested: 76 });
  expect(failures.length, failures.slice(0, 8).join(", ")).toBe(0);
}, 30_000);
