// Order 3: the editors show a stored pop-up by name, never by its number: its name, "<name> (archived)", or "Deleted pop-up" only when
// it is really gone. "Not in this list" says none of that, so the server is asked by number. The stored choice is never touched.
import { setImmediate as tick } from "node:timers/promises";
import { runInNewContext, Script } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadCheckModel } from "../src/admin/leadgen/dynamic/check";
import { popupRulesNeverFire } from "../src/admin/leadgen/dynamic/check/popups";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { QUOTE_OFFER_SCREENS_SCRIPT } from "../src/admin/leadgen/inspector/quote-offer-screens";
import { POPUP_NAME_SCRIPT } from "../src/admin/leadgen/popup-name";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const [living, archived, gone] = [mintPublicId("section"), mintPublicId("section"), mintPublicId("section")];
const cases = [["living", living, "Exit offer"], ["archived", archived, "Old offer (archived)"], ["deleted", gone, "Deleted pop-up"]] as const;
const quote = { id: 1, public_id: mintPublicId("quote"), quote_name: "Names" };
let db: SqliteDb;
beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); ensureDynamicRegistered(); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(() => {
  db = createDb();
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Names', 'quote_funnel', '[]')").run(quote.public_id);
  for (const [id, name, status] of [[living, "Exit  offer", "active"], [archived, "Old offer", "archived"]]) {
    db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
      VALUES (?, ?, 'quote_funnel', 'life', 'Q', '{"components":[]}', 'popup', ?)`).run(id!, name!, status!);
  }
});
afterEach(() => { db.close(); });
const request = async (url: string, init?: RequestInit) => admin.request(url, init, env(db));

it.each(cases)("the lookup by number: a %s pop-up", async (_, id, label) => {
  const before = db.prepare("SELECT total_changes() AS n").get();
  const reply = await request(`/api/admin/leadgen/sections/${id}/popup-name`);
  expect(reply.status).toBe(200);
  expect(await reply.json()).toEqual({ label, gone: label === "Deleted pop-up", ...(id === archived && { archived: true }) });
  expect(db.prepare("SELECT total_changes() AS n").get()).toEqual(before);
});

it("the check before publishing names a missing pop-up instead of its number", async () => {
  const rule = (id: string, popup: string) => ({ id, popup, trigger: { kind: "back_press" } });
  const screen = mintPublicId("section");
  db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, 'Now a screen', 'quote_funnel', 'life', 'Q', '{"components":[]}')`).run(screen);
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'popups', ?)")
    .run(JSON.stringify({ rules: [rule("a", archived), rule("b", gone), rule("c", screen)] }));
  const bindings = env(db);
  const found = await popupRulesNeverFire(await loadCheckModel(bindings.DB, quote), { db: bindings.DB });
  expect(found.map(finding => finding.message)).toEqual([
    "Pop-up “Old offer (archived)” never opens: it is archived",
    "Deleted pop-up never opens: the pop-up section is missing",
    "Pop-up “Now a screen” never opens: it is no longer a pop-up",
  ]);
});

describe("the lookup in the editor", () => {
  const names = (fetch: unknown) => runInNewContext(POPUP_NAME_SCRIPT + "\nlgPopupName", { window: {}, fetch }) as
    (id: string, done: (name: string, gone: boolean) => void) => void;
  it("asks once for one pop-up, however often it is drawn", async () => {
    const fetch = vi.fn(request), done = vi.fn(), ask = names(fetch);
    ask(archived, done);
    ask(archived, done);
    await vi.waitFor(() => expect(done).toHaveBeenCalledTimes(2));
    expect(done).toHaveBeenLastCalledWith("Old offer (archived)", false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["a refused request", async () => new Response("no", { status: 500 })], ["a lost connection", async () => { throw new Error("offline"); }],
    ["another answer", async () => Response.json({ screens: [] })],
  ])("%s never says deleted, and the next drawing asks again", async (_, answer) => {
    const fetch = vi.fn<() => Promise<Response>>(answer), done = vi.fn(), ask = names(fetch);
    ask(living, done);
    await tick(); await tick();
    expect(done).not.toHaveBeenCalled();
    fetch.mockImplementation(async () => Response.json({ label: "Exit offer", gone: false }));
    ask(living, done);
    await vi.waitFor(() => expect(done).toHaveBeenCalledWith("Exit offer", false));
  });
});

// The full editor's own scripts, each with a stored pop-up and a list that does not hold it.
const editors: [string, (id: string) => object, string, string][] = [
  ["after_answer", popup => ({ type: "TwoButtonYesNo", question_id: "q", props: { dyn: { after_answer: { then: "popup", popup } } } }), '[data-l2="after-popup"]', ""],
  ["linked_words", popup => ({ type: "TextBlock", question_id: "q", props: { text: "Terms", dyn: { linked_words: { links: [{ words: "Terms", popup }] } } } }), '[data-l2="link-popup"]', ""],
  ["show_as", popup => ({ type: "Stack", question_id: "q", children: [], props: { dyn: { show_as: { mode: "scratch" }, scratch: { popup } } } }), "#lg-l3-scratch_popup", "Open pop-up: "],
  ["button_action", popup => ({ type: "ContinueButton", question_id: "q", props: { dyn: { button_action: { do: "popup_open", popup } } } }), '[data-l4="popup"]', ""],
];
describe.each(editors)("%s", (key, part, selector, prefix) => {
  it.each(cases)("a stored %s pop-up that is not in the list", async (_, id, label) => {
    const document = miniDocument(`<body><select data-frame-pick-quote><option value="x">X</option></select>
      <div id="lg-studio-inspector" data-quote-public-id="${quote.public_id}">${studioDynInspectorPanels(true).content}</div></body>`);
    document.readyState = "loading";
    for (const block of document.querySelectorAll("[data-dyn-group]")) {
      if (block.getAttribute("data-dyn-group") !== key) block.parentNode!.removeChild(block);
    }
    for (const node of document.root.all()) Object.assign(node, { dispatchEvent: (event: Event) => node.fire(event.type) });
    const fetch = vi.fn((url: string) => url.includes("/popup-name") ? request(url) : Promise.resolve(Response.json({ screens: [] })));
    const node = part(id), before = JSON.stringify(node);
    const studio = new Script(studioDynClient(true)!.script + "\n({ populateDynGroups, collectDynGroups })").runInNewContext({
      document, fetch, window: { location: { search: "" } }, MutationObserver: class { observe() {} disconnect() {} }, URL, URLSearchParams, Event, state: {}, afterModelChange: vi.fn(), cloneJson: structuredClone,
      cleanupEmpty() {}, console: { error(...args: unknown[]) { throw new Error(args.join(" ")); } },
    }) as { populateDynGroups(node: object, tab: string): void; collectDynGroups(node: object): void };
    studio.populateDynGroups(node, "content");
    const expected = (label === "Deleted pop-up" ? "" : prefix) + label;
    await vi.waitFor(() => {
      const select = document.querySelector(selector)!;
      expect(select.value).toBe(id);
      expect(select.querySelectorAll("option").find(option => option.value === id)!.textContent).toBe(expected);
    });
    studio.collectDynGroups(node);
    expect(JSON.stringify(node)).toBe(before);
  });
});

// The full editor's part panels and its list of pop-up rules. Some of them draw again once their lists have come: the name must stand
// after that too, and the stored choice must be what it was.
type Part = Record<string, any>;
const kept = (select: MiniNode, id: string) => {
  expect(select.value).toBe(id);
  return select.querySelectorAll("option").find(option => option.value === id)!.textContent;
};
const panels: [string, string, (id: string) => Part, (document: MiniDocument, id: string) => string, Record<string, string>][] = [
  ["m06, Pop-up to open", "part-yes-no", popup => ({ type: "TwoButtonYesNo", question_id: "q", props: { dyn: { after_answer: { then: "popup", popup } } } }),
    (d, id) => kept(d.querySelector('[data-insp-control="part-yes-no/action/pop-up-to-open"] [data-m06-pick]')!, id),
    { living: "Exit offer (not in this funnel)", archived: "Old offer (archived) (not in this funnel)", deleted: "Deleted pop-up" }],
  ["m08, When it finishes", "part-ring-loader", () => ({ type: "Visual", question_id: "q", props: { kind: "ring" } }),
    (d, id) => kept(d.querySelector('[data-insp-control="part-ring-loader/action/when-it-finishes"] [data-m08-dest]')!, id),
    { living: "Exit offer (not in these funnels)", archived: "Old offer (archived) (not in these funnels)", deleted: "Deleted pop-up" }],
  ["p07, Scratch opens", "part-columns", popup => ({ type: "Columns", question_id: "q", children: [], props: { dyn: { scratch: { popup } } } }),
    (d, id) => kept(d.querySelector('[data-insp-control="part-columns/content/settings-for-the-chosen-way/scratch-when-revealed-open"] select')!, id),
    { living: "Exit offer", archived: "Old offer (archived)", deleted: "Deleted pop-up" }],
  ["p12, the timer's rule", "part-timer", () => ({ type: "Timer", question_id: "q", props: { timer_id: "t1" } }),
    d => d.querySelectorAll("a").map(a => a.textContent).find(words => words.startsWith("Pop-up when this timer ends · "))!.slice(30),
    { living: "Exit offer", archived: "Old offer (archived)", deleted: "Deleted pop-up" }],
];
describe.each(panels)("%s", (name, entry, part, read, names) => {
  it.each(cases)("a stored %s pop-up that is not in the list", async (kind, id) => {
    const document = miniDocument(`<html><body><div id="lg-section-editor" data-section-public-id="lgs_here">${
      renderInspectorV2({ sectionPublicId: "lgs_here", quoteId: 16, live: true }, { entries: [entry] })}</div></body></html>`);
    const node = part(id), before = JSON.stringify(node);
    const section = { public_id: "lgs_here", continue_mode: "button", ...(name.startsWith("m08") && { dyn: { finish_then: { part: "q", then: "popup", popup: id } } }) };
    const stored = JSON.stringify(section), write = vi.fn();
    const fetch = vi.fn(async (url: string) => url.endsWith("/popup-name") ? request(url)
      : Response.json({ screens: [], groups: [], prices: [], popups: [], funnels: [], usage: { variants: [], rules: [] },
        rules: [{ popup: id, trigger: { kind: "timer_end", timer: "timer:t1" } }] }));
    const location = { href: "https://editor.invalid/admin/leadgen/sections/lgs_here/edit", origin: "https://editor.invalid", pathname: "/admin/leadgen/sections/lgs_here/edit", search: "" };
    const inspector = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__").runInNewContext({
      document, selectedNode: () => node, fetch, setTimeout, clearTimeout, Promise, URL, URLSearchParams, Event, window: { location }, location,
      state: section, IntersectionObserver: class {
        constructor(private readonly seen: (entries: { isIntersecting: boolean }[]) => void) {}
        observe() { this.seen([{ isIntersecting: true }]); }
        disconnect() {}
      },
    });
    Object.assign(inspector, { studio: { state: () => ({ ...section, content: { components: [node] } }), selected: () => node } });
    inspector.records("section", { label: "Section", read: () => section, write });
    if (name.startsWith("p07")) inspector.populate(entry, node); // a Columns part opened as itself, not as a Scratch card
    else inspector.select(node);
    // A person opens each closed group around the rows.
    for (const box of document.querySelectorAll("details")) { box.setAttribute("open", ""); Object.assign(box, { open: true }); box.fire("toggle"); }
    await vi.waitFor(() => expect(read(document, id)).toBe(names[kind]), 5000);
    for (let i = 0; i < 20; i++) await tick();
    expect(read(document, id), "after the lists have come").toBe(names[kind]);
    expect(inspector.collect(node).changed).toBe(false);
    expect([JSON.stringify(node), JSON.stringify(section)]).toEqual([before, stored]);
    expect(write).not.toHaveBeenCalled();
  });
});

it("the list of pop-up rules in Funnel tools", async () => {
  const document = miniDocument(`<html><head></head><body><div id="lg-quote-editor" data-quote-id="1" data-quote-public-id="${quote.public_id}">
    <div data-insp-screens><button data-insp-screen="fn-popups">Pop-ups</button></div>
    ${renderInspectorV2({ sectionPublicId: null, quoteId: 1, live: true }, { entries: ["fn-popups"] })}</div></body></html>`);
  for (const node of document.root.all()) {
    Object.assign(node, { insertBefore(child: MiniNode, next: MiniNode) {
      child.parentNode = node;
      node.childNodes.splice(node.childNodes.indexOf(next), 0, child);
      return child;
    } });
  }
  const inspector = { records() {}, readonly() {}, action() {}, widget() {}, on() {}, populate: vi.fn(), screens: { record: {}, current: () => "fn-popups" } };
  const fetch = async (url: string) => url.endsWith("/popup-name") ? request(url)
    : Response.json({ rules: [living, archived, gone].map(popup => ({ popup, trigger: { kind: "manual" } })), popups: [], groups: [], items: [] });
  runInNewContext(QUOTE_OFFER_SCREENS_SCRIPT, { document, fetch, setTimeout: () => 1, clearTimeout() {}, URLSearchParams, Event, navigator: {},
    MutationObserver: class { observe() {} disconnect() {} },
    window: { __LG_INSPECTOR__: inspector, location: { hash: "", search: "" }, addEventListener() {}, setTimeout: () => 1 } });
  document.querySelector('[data-insp-screen="fn-popups"]')!.click();
  await vi.waitFor(() => expect(document.querySelectorAll("[data-x4-popup-rule] option").map(option => option.textContent))
    .toEqual(["Rule 1 · Exit offer", "Rule 2 · Old offer (archived)", "Rule 3 · Deleted pop-up"]), 5000);
});

it("the classic Studio's scripts do not ask", () => {
  for (const group of dynInspectorGroups()) expect(group.script, group.key).not.toContain("lgPopupName");
});
