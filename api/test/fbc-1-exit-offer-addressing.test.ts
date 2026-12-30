import { studioEvents } from "./helpers/mini-dom";
import { createContext, Script } from "node:vm";
import { expect, it, vi } from "vitest";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { miniDocument } from "./helpers/mini-dom";

const exitOffer = "part-exit-offer";
const owner = "quote-area:popups";
const section = "lgs_exit_offer";
const node = { type: "HeaderBar", question_id: "q_header" };
const missing = "This pop-up rule was not found. Open Funnel tools › Pop-ups.";
const funnelUrl = "/api/admin/leadgen/quotes/17/funnels";
const settingsUrl = "/api/admin/leadgen/dyn/l7/settings?quote=17";
// FULL-FD (C-18): an Exit offer opened in a funnel reads that funnel's pop-up look once, to draw it under the rule's own.
const funnelLookUrl = "/api/admin/leadgen/dyn/r6-m02/part-looks?quote=17";
const original = JSON.stringify({ rules: [
  { id: "first", popup: section, trigger: { kind: "leave" } },
  { id: "second", popup: section, trigger: { kind: "back_press" }, once: false },
  { id: "other", popup: "lgs_other", trigger: { kind: "manual" }, where: [section] },
] });

interface Client {
  studio: { state(): { public_id: string }; selected(): typeof node };
  select(part: typeof node): void;
  records(name: string, provider: { read(): unknown; write(): void }): void;
  openPopupRule(id: string): Promise<boolean>;
  populate(entry: string, record: object, target: { owner: string; row: number }): void;
  collect(record: object): { record: object; changed: boolean };
  canSave(): boolean;
  saveOwners(): Promise<{ saved: string[]; failed: unknown[] }>;
}

const markup = renderInspectorV2({ live: false, quoteId: 17, sectionPublicId: section }, { entries: ["part-older", exitOffer] });
const engine = new Script(inspectorClientScript());
const records = new Script(studioRecordsScript());
const afterStartup = () => new Promise<void>(resolve => setImmediate(resolve));

function page(search = "") {
  let stored = original;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === settingsUrl) {
      if (init?.method === "PUT") stored = String(init.body);
      return new Response(stored);
    }
    if (url === funnelUrl) return Response.json({ items: [{ public_id: "lgf_example", quote_id: 17 }] });
    if (url === funnelLookUrl && !init?.method) return Response.json({ funnels: [] });
    throw new Error("Unexpected request " + url);
  });
  const document = miniDocument('<button id="lg-section-save"></button>' + markup);
  // Use native same-target event cancellation for the Studio Save click.
  const save = new EventTarget();
  Object.assign(document.getElementById("lg-section-save")!, { addEventListener: save.addEventListener.bind(save) });
  const window = { addEventListener() {}, location: { search } } as { addEventListener(): void; location: { search: string }; __LG_INSPECTOR__: Client };
  const context = createContext({ document, window, URLSearchParams, fetch, dirty: false });
  engine.runInContext(context);
  const client = window.__LG_INSPECTOR__;
  const populated = vi.spyOn(client, "populate");
  function firstPaint() {
    client.studio = { ...studioEvents, state: () => ({ public_id: section }), selected: () => node };
    client.select(node);
  }
  // The Studio's section Save listener runs after the engine's capture listeners.
  const submitSection = vi.fn();
  save.addEventListener("click", submitSection);
  const clickSave = () => save.dispatchEvent(new Event("click", { cancelable: true }));
  const panels = () => document.querySelectorAll("[data-insp-entry]").filter(panel => !panel.hidden)
    .map(panel => panel.getAttribute("data-insp-entry"));
  const notices = () => document.querySelectorAll("[data-insp-root] p")
    .filter(line => line.textContent === missing && !line.closest("[hidden]"));
  return { client, populated, fetch, firstPaint, register: () => records.runInContext(context),
    clickSave, submitSection, context, panels, notices, stored: () => stored };
}

it("routes a node to the exit offer only with a non-empty rule context", () => {
  expect(entryForNode(node)).toBe("part-older");
  expect(entryForNode(node, { popupRule: "" })).toBe("part-older");
  expect(entryForNode(node, { popupRule: "second" })).toBe(exitOffer);
});

it("opens the second rule after registration and first paint, then saves without a request", async () => {
  const ui = page("?inspector=2&popup_rule=second");
  expect(ui.fetch).not.toHaveBeenCalled();
  ui.register();
  ui.firstPaint();
  ui.clickSave();
  expect(ui.submitSection).not.toHaveBeenCalled();
  await afterStartup();
  expect(ui.panels()).toEqual([exitOffer]);
  expect(ui.populated).toHaveBeenCalledExactlyOnceWith(exitOffer, JSON.parse(original), { owner, row: 1 });
  expect(ui.fetch.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
    [funnelUrl, "GET"], [settingsUrl, "GET"], [funnelLookUrl, "GET"],
  ]);

  const record = ui.populated.mock.calls[0]![1];
  const collected = ui.client.collect(record);
  expect(collected.changed).toBe(false);
  expect(JSON.stringify(collected.record)).toBe(original);
  expect(ui.client.canSave()).toBe(false);
  ui.clickSave();
  expect(ui.submitSection).not.toHaveBeenCalled();
  expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
  expect(ui.fetch).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(record)).toBe(original);
  expect(ui.stored()).toBe(original);

  // An unrelated section edit still goes through the Studio's ordinary Save.
  ui.context.dirty = true;
  ui.clickSave();
  expect(ui.submitSection).toHaveBeenCalledOnce();
  ui.client.select(node);
  ui.register();
  await afterStartup();
  expect(ui.panels()).toEqual(["part-older"]);
  expect(ui.fetch).toHaveBeenCalledTimes(3);
});

it.each(["unknown", "other", "A_1-".repeat(16)])("shows one message for an unaddressable rule %s", async id => {
  const ui = page("?popup_rule=" + id);
  ui.register();
  ui.firstPaint();
  await afterStartup();
  expect(ui.panels()).toEqual([]);
  expect(ui.notices()).toHaveLength(1);
  expect(await ui.client.openPopupRule(id)).toBe(false);
  expect(ui.notices()).toHaveLength(1);
  ui.clickSave();
  expect(ui.submitSection).not.toHaveBeenCalled();
  expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
  expect(ui.fetch).toHaveBeenCalledTimes(2);
  expect(ui.stored()).toBe(original);

  expect(await ui.client.openPopupRule("first")).toBe(true);
  expect(ui.populated).toHaveBeenLastCalledWith(exitOffer, JSON.parse(original), { owner, row: 0 });
  expect(ui.panels()).toEqual([exitOffer]);
  expect(ui.notices()).toHaveLength(0);
  expect(ui.fetch).toHaveBeenCalledTimes(3);
});

it("refuses a missing provider and failed reads without writing, and can retry", async () => {
  const ui = page();
  ui.firstPaint();
  const read = vi.fn().mockImplementationOnce(() => { throw new Error("unavailable"); })
    .mockRejectedValueOnce(new Error("unavailable")).mockResolvedValue(JSON.parse(original));
  const write = vi.fn();
  async function expectMissing() {
    expect(await ui.client.openPopupRule("second")).toBe(false);
    expect(ui.panels()).toEqual([]);
    expect(ui.notices()).toHaveLength(1);
    expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(write).not.toHaveBeenCalled();
  }
  await expectMissing();
  ui.client.records(owner, { read, write });
  await expectMissing();
  await expectMissing();
  const other = ui.client.openPopupRule("other");
  const second = ui.client.openPopupRule("second");
  expect(await other).toBe(false);
  expect(await second).toBe(true);
  expect(ui.panels()).toEqual([exitOffer]);
  expect(ui.notices()).toHaveLength(0);
  expect(read).toHaveBeenCalledTimes(3);
  expect(write).not.toHaveBeenCalled();
});

it.each(["", "?popup=" + section, "?popup_rule=", "?popup_rule=bad%2Fid", "?popup_rule=" + "a".repeat(65)])(
  "keeps normal selection and lazy reads for %j", async search => {
    const ui = page(search);
    ui.register();
    ui.firstPaint();
    await afterStartup();
    expect(ui.panels()).toEqual(["part-older"]);
    expect(ui.notices()).toHaveLength(0);
    expect(ui.fetch).not.toHaveBeenCalled();
    ui.clickSave();
    expect(ui.submitSection).toHaveBeenCalledOnce();
  },
);
