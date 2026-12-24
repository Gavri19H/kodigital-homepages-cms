// Order 3: the editors show a stored pop-up by name, never by its number: its name, "<name> (archived)", or "Deleted pop-up" only when
// it is really gone. "Not in this list" says none of that, so the server is asked by number. The stored choice is never touched.
import { setImmediate as tick } from "node:timers/promises";
import { runInNewContext, Script } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadCheckModel } from "../src/admin/leadgen/dynamic/check";
import { popupRulesNeverFire } from "../src/admin/leadgen/dynamic/check/popups";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { POPUP_NAME_SCRIPT } from "../src/admin/leadgen/popup-name";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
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
  expect(await reply.json()).toEqual({ label, gone: label === "Deleted pop-up" });
  expect(db.prepare("SELECT total_changes() AS n").get()).toEqual(before);
});

it("the check before publishing names a missing pop-up instead of its number", async () => {
  const rule = (id: string, popup: string) => ({ id, popup, trigger: { kind: "back_press" } });
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'popups', ?)")
    .run(JSON.stringify({ rules: [rule("a", archived), rule("b", gone)] }));
  const bindings = env(db);
  const found = await popupRulesNeverFire(await loadCheckModel(bindings.DB, quote), { db: bindings.DB });
  expect(found.map(finding => finding.message)).toEqual([
    "Pop-up “Old offer (archived)” never opens: the pop-up section is missing",
    "Deleted pop-up never opens: the pop-up section is missing",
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

it("the classic Studio's scripts do not ask", () => {
  for (const group of dynInspectorGroups()) expect(group.script, group.key).not.toContain("lgPopupName");
});
