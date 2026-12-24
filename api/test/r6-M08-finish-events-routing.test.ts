// R6 M08: Action › When it finishes (9 parts), Action › Events it sends (8 parts) and fn-routing › Redirect and
// eligibility (16 links that follow the funnel's selected auction). Real stored shapes: prod-snapshot-3 walk / walk-fit
// sections (bars, ring, scale, line), the walk quote's Event plan (quote 16, part_seen cell on Walk 38) and a real
// variant → auction pair (variant 14 → auction 1). Library-tile defaults stand in for part types walk does not store.
import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import type { Binding } from "../src/admin/leadgen/inspector/types";
import { flattenComponents, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { dynSectionFields } from "../src/public/leadgen/dynamic/registry";
import { call, createDb } from "./helpers/x06-a2-sqlite";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
vi.setConfig({ testTimeout: 30000 });
beforeAll(ensureDynamicRegistered);
afterAll(() => { vi.unstubAllGlobals(); });

const SNAP = new URL("./fixtures/prod-config-fixture/", import.meta.url);
const hasSnapshot = existsSync(new URL("leadgen_sections.json", SNAP));
function snap<T>(name: string): T[] { return JSON.parse(readFileSync(new URL(name + ".json", SNAP), "utf8")) as T[]; }
type Row = { id: number; public_id: string; content_json: string; continue_timing_json: string | null; continue_mode: string; dyn_json: string | null };
type Section = { public_id: string; continue_mode: string; continue_timing?: Record<string, unknown>; dyn?: Record<string, unknown> };
function sectionOf(id: number): { section: Section; parts: LeadgenComponentNode[] } {
  const row = snap<Row>("leadgen_sections").find(item => item.id === id)!;
  const section: Section = { public_id: row.public_id, continue_mode: row.continue_mode };
  if (row.continue_timing_json) section.continue_timing = JSON.parse(row.continue_timing_json);
  if (row.dyn_json) section.dyn = JSON.parse(row.dyn_json);
  return { section, parts: flattenComponents(JSON.parse(row.content_json).components as LeadgenComponentNode[]) };
}

const ids = JSON.parse(readFileSync(new URL(
  "./fixtures/r6-slice-ids.json", import.meta.url), "utf8")).M08 as string[];
const bindings: Record<string, Binding> = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings));
const FINISH = (entry: string) => entry + "/action/when-it-finishes";
const EVENTS = (entry: string) => entry + "/action/events-it-sends";

describe("bindings", () => {
  it("binds all 33 M08 controls with no pending reason and no Not-available-yet option", () => {
    expect(ids).toHaveLength(33);
    for (const id of ids) {
      const binding = bindings[id];
      expect(binding, id).toBeDefined();
      expect(PENDING_CONTROLS[id], id).toBeUndefined();
      for (const file of SPEC_FILES) {
        expect(file.pending, id).not.toContain(id);
        expect(file.pendingReasons?.[id], id).toBeUndefined();
      }
      expect((binding as { unavailable?: unknown }).unavailable, id).toBeUndefined();
    }
  });

  it("stores When it finishes in the section's own timing plus the new key KR6-M08-01, absent by default", () => {
    const key = ALL_KEYS.find(item => item.id === "KR6-M08-01")!;
    expect(key).toMatchObject({ record: "section", path: "finish_then", status: "new" });
    expect(key.drawnStart).toBeUndefined();
    const finish = ids.filter(id => id.endsWith("/when-it-finishes"));
    expect([...key.backs].sort()).toEqual([...finish].sort());
    for (const id of finish) {
      expect(bindings[id]).toMatchObject({ kind: "widget", widget: "r6-m08-2", owner: "section",
        owns: ["continue_timing", "continue_mode", "dyn.finish_then"] });
    }
    for (const id of ids.filter(item => item.endsWith("/events-it-sends"))) {
      expect(bindings[id]).toMatchObject({ kind: "widget", widget: "r6-m08", owns: [] });
    }
    for (const id of ids.filter(item => item.startsWith("fn-routing/"))) {
      expect(bindings[id]).toEqual({ kind: "link", to: "follow:auction-rules" });
    }
  });

  it("validates the stored finish setting server-side and rejects bad values", () => {
    const field = dynSectionFields().find(item => item.key === "finish_then")!;
    expect(field.packs).toEqual(["r6-m08"]);
    expect(field.validate({ part: "q_mxdxbxtn_48sk", then: "screen", screen: "lgs_01M99H687FYVVG9S2C2EXZNAE2" })).toEqual([]);
    expect(field.validate({ part: "q", then: "popup", popup: "lgs_x" })).toEqual([]);
    expect(field.validate({ part: "q", then: "unlock" })).toEqual([]);
    for (const bad of [null, "screen", {}, { part: "q", then: "jump" }, { part: "q", then: "screen" },
      { part: "q", then: "next", screen: "lgs_x" }, { part: "q", then: "popup", popup: "has space" },
      { part: "", then: "next" }, { part: "q", then: "next", extra: 1 }]) {
      expect(field.validate(bad).length, JSON.stringify(bad)).toBeGreaterThan(0);
    }
    expect(field.project({ part: "q", then: "next", extra: 1 })).toBeUndefined();
  });

  it("saves and rejects through the real section PATCH (dyn.finish_then)", async () => {
    const db = createDb();
    try {
      const created = await call(db, "POST", "/api/admin/leadgen/sections", {
        section_name: "Finish", headline_text: "Finish", activity: "quote_funnel", vertical: "life",
        content_json: { components: [{ type: "TextBlock", question_id: "plain", props: { role: "body", text: "Hi" } }] },
      });
      expect(created.status, JSON.stringify(created.json)).toBe(201);
      const id = created.json.public_id as string;
      // The screen it goes to has to exist (dyn-look-b6-destinations).
      db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
        VALUES ('lgs_00000000000000000000000001', 'Next', 'quote_funnel', 'life', 'Next', '{"components":[]}')`).run();
      const ok = await call(db, "PATCH", "/api/admin/leadgen/sections/" + id,
        { dyn: { finish_then: { part: "plain", then: "screen", screen: "lgs_00000000000000000000000001" } } });
      expect(ok.status, JSON.stringify(ok.json)).toBe(200);
      const bad = await call(db, "PATCH", "/api/admin/leadgen/sections/" + id, { dyn: { finish_then: { part: "plain", then: "fly" } } });
      expect(bad.status).toBe(400);
    } finally {
      db.close();
    }
  });
});

interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  collectOwners(): { owner: string; record: Section; paths: string[] }[];
  saveOwners(): Promise<{ saved: string[]; failed: unknown[] }>;
  records(owner: string, provider: { label: string; read(): Section; write(record: Section, paths: string[]): void }): void;
}
const partEntries = ["part-bars-chart", "part-cycle", "part-highlight", "part-line-chart", "part-loading-steps",
  "part-plan-stages", "part-ring-loader", "part-scale", "part-story", "part-scratch", "part-timer"];
const html = renderInspectorV2({ sectionPublicId: null, quoteId: 16, live: true }, { entries: partEntries });
const htmlNoQuote = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: partEntries });
const script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");

function fetchStub(routes: Record<string, unknown>, requests: string[]) {
  return (url: string) => {
    requests.push(url);
    const body = routes[url];
    return Promise.resolve({ ok: body !== undefined, json: () => Promise.resolve(body) });
  };
}
// Requests this slice's widgets make (other widgets, e.g. the values picker, read their own data).
const m08Request = (url: string) => /\/usage$|\/quotes\/[^/]+$|\/connectors$|\/dyn\/screens|\/auctions\//.test(url);
async function settle(): Promise<void> { for (let i = 0; i < 20; i++) await new Promise(resolve => setTimeout(resolve, 0)); }

function open(node: LeadgenComponentNode, section: Section, opts: { routes?: Record<string, unknown>; quote?: boolean; path?: string } = {}) {
  const document = miniDocument((opts.quote === false ? htmlNoQuote : html));
  const requests: string[] = [];
  const inspector: Inspector = script.runInNewContext({
    document, window: {}, selectedNode: () => node, fetch: fetchStub(opts.routes ?? {}, requests),
    location: { pathname: opts.path ?? "/admin/leadgen/sections/" + section.public_id + "/edit", search: "" },
    walkTree(nodes: LeadgenComponentNode[], _d: number, visit: (part: LeadgenComponentNode) => void) { flattenComponents(nodes).forEach(visit); },
  });
  Object.assign(inspector, { studio: { state: () => ({ content: { components: [node] } }), selected: () => node } });
  const write = vi.fn<(record: Section, paths: string[]) => void>();
  inspector.records("section", { label: "Section", read: () => section, write });
  inspector.select(node);
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const chip = (id: string, option: string) => field(id).querySelectorAll("[data-insp-option]")
    .find(candidate => candidate.getAttribute("data-insp-option") === option)!;
  const pressed = (id: string) => field(id).querySelectorAll("[data-insp-option]")
    .filter(button => button.getAttribute("aria-pressed") === "true").map(button => button.getAttribute("data-insp-option"));
  // The row stands in Content, in the closed group "After": a person opens the tab, then each closed group around the row.
  const reveal = (id: string) => {
    field(id).closest("[data-insp-entry]")!.querySelectorAll("[data-insp-tab-btn]")
      .find(button => button.getAttribute("data-insp-tab-btn") === "Content")!.click();
    for (let at = field(id).parentNode; at; at = at.parentNode) if (at.tagName === "DETAILS") { at.setAttribute("open", ""); Object.assign(at, { open: true }); at.click(); }
  };
  return { inspector, write, field, chip, pressed, reveal, requests, document };
}

function tileNode(type: string, kind?: string): LeadgenComponentNode {
  const tile = dynLibraryTiles().find(item => item.defaultType === type && (!kind || (item.defaultProps as { kind?: string } | undefined)?.kind === kind))
    ?? dynLibraryTiles().find(item => item.defaultType === type)!;
  return { type, question_id: "q_new_" + type.toLowerCase(), props: structuredClone(tile.defaultProps ?? {}) } as LeadgenComponentNode;
}

describe.skipIf(!hasSnapshot)("When it finishes on real walk / walk-fit screens", () => {
  const cases = [
    { id: 88, type: "bars", entry: "part-bars-chart", shown: "Move on to the next screen" },
    { id: 132, type: "bars", entry: "part-bars-chart", shown: "Turn on the Continue button" },
    { id: 136, type: "ring", entry: "part-ring-loader", shown: "Move on to the next screen" },
    { id: 116, type: "scale", entry: "part-scale", shown: "Nothing" },
    { id: 82, type: "line", entry: "part-line-chart", shown: "Nothing" },
    { id: 87, type: "cycle", entry: "part-cycle", shown: "Nothing" },
  ];
  it.each(cases)("section $id ($type) shows \"$shown\" and an untouched save writes nothing", async ({ id, type, entry, shown }) => {
    const { section, parts } = sectionOf(id);
    const node = parts.find(part => (part.type as string) === "Visual" && (part.props as { kind?: string }).kind === type)!;
    const before = JSON.stringify({ node, section });
    const ui = open(node, section);
    expect(ui.pressed(FINISH(entry))).toEqual([shown]);
    expect(ui.inspector.collect(node)).toEqual({ record: node, changed: false });
    expect(ui.inspector.collectOwners()).toEqual([]);
    expect(await ui.inspector.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(ui.write).not.toHaveBeenCalled();
    expect(JSON.stringify({ node, section })).toBe(before);
    expect(ui.requests.filter(m08Request)).toEqual([]);
  });

  it("Scale (Walk 26): Move on writes only the section's continue_timing for this part", () => {
    const { section, parts } = sectionOf(116);
    const node = parts.find(part => (part.type as string) === "Visual")!;
    const ui = open(node, section);
    ui.chip(FINISH("part-scale"), "Move on to the next screen").click();
    const [owner] = ui.inspector.collectOwners();
    expect(owner!.owner).toBe("section");
    expect(owner!.paths).toEqual(["continue_timing"]);
    expect(owner!.record.continue_timing).toEqual({ mode: "visual", part: node.question_id });
    expect(owner!.record.dyn).toEqual(section.dyn);
    expect(ui.inspector.collect(node).changed).toBe(false);
  });

  it("Bars (Walk 33): Turn on the Continue button adds after: unlock for this part", () => {
    const { section, parts } = sectionOf(88);
    const node = parts.find(part => (part.type as string) === "Visual")!;
    const ui = open(node, section);
    ui.chip(FINISH("part-bars-chart"), "Turn on the Continue button").click();
    const [owner] = ui.inspector.collectOwners();
    expect(owner!.paths).toEqual(["continue_timing"]);
    expect(owner!.record.continue_timing).toEqual({ mode: "visual", after: "unlock", part: node.question_id });
  });

  it("Ring (WF 09): Go to a chosen screen lists the funnel's screens, stores dyn.finish_then and clears the visual timing", async () => {
    const { section, parts } = sectionOf(136);
    const node = parts.find(part => (part.type as string) === "Visual")!;
    const screens = { screens: [
      { id: section.public_id, name: "WF 09 plan_ring", headline: "", popup: false },
      { id: "lgs_01M9AXZJ9JHPHTR3GG147P9QNE", name: "WF 12 plan_ready", headline: "", popup: false },
      { id: "lgs_popup_x", name: "Exit pop-up", headline: "", popup: true },
    ] };
    const ui = open(node, section, { routes: {
      "/api/admin/leadgen/quotes/16": { id: 17, public_id: "lgq_01M9AX1KXYHGXDQWSVBRFYKE31", quote_name: "Walk-fit style (CMS build)", funnels: [] },
      "/api/admin/leadgen/dyn/screens?quote_id=17": screens,
    } });
    ui.chip(FINISH("part-ring-loader"), "Go to a chosen screen").click();
    expect(ui.inspector.collectOwners()).toEqual([]); // no destination yet: nothing to write
    await settle();
    const select = ui.field(FINISH("part-ring-loader")).querySelector("[data-m08-dest]")!;
    expect(select.querySelectorAll("option").map(option => option.textContent)).toEqual(["Choose a screen", "WF 12 plan_ready"]);
    select.value = "lgs_01M9AXZJ9JHPHTR3GG147P9QNE";
    select.fire("change");
    const [owner] = ui.inspector.collectOwners();
    expect([...owner!.paths].sort()).toEqual(["continue_timing", "dyn.finish_then"]);
    expect(owner!.record.continue_timing).toBeUndefined();
    expect(owner!.record.dyn).toEqual({ finish_then: { part: node.question_id, then: "screen", screen: "lgs_01M9AXZJ9JHPHTR3GG147P9QNE" } });
    expect(dynSectionFields().find(item => item.key === "finish_then")!.validate(owner!.record.dyn!.finish_then)).toEqual([]);
    const reopened = open(node, owner!.record);
    expect(reopened.pressed(FINISH("part-ring-loader"))).toEqual(["Go to a chosen screen"]);
  });

  it("Nothing removes only this part's timing", () => {
    const { section, parts } = sectionOf(132);
    const node = parts.find(part => (part.type as string) === "Visual")!;
    const ui = open(node, section);
    ui.chip(FINISH("part-bars-chart"), "Nothing").click();
    const [owner] = ui.inspector.collectOwners();
    expect(owner!.paths).toEqual(["continue_timing"]);
    expect(owner!.record.continue_timing).toBeUndefined();
  });
});

describe("When it finishes on parts walk does not store (library tiles)", () => {
  it.each([
    ["BigNumber", "part-highlight", "Open a pop-up"],
    ["PlanStages", "part-plan-stages", "Turn on the Continue button"],
    ["Story", "part-story", "Turn on the Continue button"],
    ["LoadingSteps", "part-loading-steps", "Move on to the next screen"],
  ])("%s: new part has no key; an edit writes only the section setting", async (type, entry, option) => {
    const node = tileNode(type);
    const section: Section = { public_id: "lgs_new", continue_mode: "button" };
    const ui = open(node, section, { routes: {
      "/api/admin/leadgen/quotes/16": { id: 16, public_id: "lgq_01M99DB8M0K7Y53H7NS2S9TE17", quote_name: "Walk", funnels: [] },
      "/api/admin/leadgen/dyn/screens?quote_id=16": { screens: [{ id: "lgs_pop", name: "Offer pop-up", headline: "", popup: true }] },
    } });
    expect(ui.pressed(FINISH(entry))).toEqual([CATALOGUE.find(e => e.id === entry)!.controls.find(c => c.id === FINISH(entry))!.options![0]!.label]);
    expect(ui.inspector.collectOwners()).toEqual([]);
    expect(JSON.stringify(ui.inspector.collect(node).record)).not.toContain("finish");
    ui.chip(FINISH(entry), option).click();
    if (option === "Open a pop-up") {
      await settle();
      const select = ui.field(FINISH(entry)).querySelector("[data-m08-dest]")!;
      select.value = "lgs_pop";
      select.fire("change");
    }
    const [owner] = ui.inspector.collectOwners();
    // RULING C-24 (follows C-20): a Story's Turn on the Continue button writes the screen's one slides setting.
    const expected = type === "Story" && option === "Turn on the Continue button"
      ? { continue_timing: { mode: "slides", after: "unlock" } }
      : {
        "Open a pop-up": { dyn: { finish_then: { part: node.question_id, then: "popup", popup: "lgs_pop" } } },
        "Turn on the Continue button": { dyn: { finish_then: { part: node.question_id, then: "unlock" } } },
        "Move on to the next screen": { continue_timing: { mode: "visual", part: node.question_id } },
      }[option]!;
    expect(owner!.record).toEqual({ ...section, ...expected });
    expect(ui.inspector.collect(node).changed).toBe(false);
  });
});

describe.skipIf(!hasSnapshot)("Events it sends (walk Event plan, quote 16)", () => {
  const area = JSON.parse((snap<{ quote_id: number; area: string; json: string }>("leadgen_dyn_quote_settings")
    .find(row => row.quote_id === 16 && row.area === "connectors"))?.json ?? "{}");
  const quote = { id: 16, public_id: "lgq_01M99DB8M0K7Y53H7NS2S9TE17", quote_name: "Walk challenge (CMS build)", funnels: [] };
  const routes = { "/api/admin/leadgen/quotes/16": quote, "/api/admin/leadgen/dyn/l11/quotes/lgq_01M99DB8M0K7Y53H7NS2S9TE17/connectors": area };

  it("Line chart on Walk 38: lists the paywall_section_viewed cell and links to this funnel's Event plan, only once its group opens", async () => {
    const { section, parts } = sectionOf(82);
    const node = parts.find(part => (part.type as string) === "Visual")!;
    const ui = open(node, section, { routes });
    await settle();
    expect(ui.requests.filter(m08Request)).toEqual([]);
    ui.reveal(EVENTS("part-line-chart"));
    await settle();
    const row = ui.field(EVENTS("part-line-chart"));
    expect(row.querySelectorAll("[data-m08-event]").map(li => li.textContent)).toEqual(["paywall_section_viewed · Amplitude"]);
    expect(row.querySelectorAll("[data-m08-plan-link]").map(a => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Event plan ›", "/admin/leadgen/quotes/lgq_01M99DB8M0K7Y53H7NS2S9TE17/edit#tab=dyn-connectors"],
      ["+ Add event", "/admin/leadgen/quotes/lgq_01M99DB8M0K7Y53H7NS2S9TE17/edit#tab=dyn-connectors"],
    ]);
    expect(ui.inspector.collect(node)).toEqual({ record: node, changed: false });
    expect(ui.inspector.collectOwners()).toEqual([]);
  });

  it("Scale on Walk 26 (no cell for it): says so, still links the Event plan; Sections list path uses the funnels that use the section", async () => {
    const { section, parts } = sectionOf(116);
    const node = parts.find(part => (part.type as string) === "Visual")!;
    const usage = { usage: { variants: [{ quote_id: 16, quote_public_id: quote.public_id, quote_name: quote.quote_name,
      funnel_public_id: "lgf_01M99DB8M0ZESNZDQ0RWRCEPP4", variant_public_id: "lgn_01M99DB8M0R6TJ3R8Q7C8YP40A" }], rules: [] } };
    const ui = open(node, section, { quote: false, routes: {
      ["/api/admin/leadgen/sections/" + section.public_id + "/usage"]: usage,
      ["/api/admin/leadgen/quotes/" + quote.public_id]: quote,
      "/api/admin/leadgen/dyn/l11/quotes/lgq_01M99DB8M0K7Y53H7NS2S9TE17/connectors": area,
    } });
    ui.reveal(EVENTS("part-scale"));
    await settle();
    const row = ui.field(EVENTS("part-scale"));
    expect(row.querySelectorAll("[data-m08-event]")).toHaveLength(0);
    expect(row.querySelector("[data-m08-event-note]")!.textContent).toBe("This part sends no events yet.");
    expect(row.querySelector("[data-m08-plan-link]")!.getAttribute("href")).toBe("/admin/leadgen/quotes/" + quote.public_id + "/edit#tab=dyn-connectors");
  });
});

describe.skipIf(!hasSnapshot)("fn-routing › Redirect and eligibility follows the funnel's selected auction", () => {
  const routing = CATALOGUE.find(entry => entry.id === "fn-routing")!;
  const redirectIds = routing.controls.filter(control => control.tab === "Redirect and eligibility" && control.t !== "note").map(c => c.id);
  const auction = snap<{ id: number; public_id: string; auction_name: string }>("leadgen_auctions").find(row => row.id === 1)!;
  const variant = snap<{ id: number; public_id: string; funnel_id: number; auction_id: number }>("leadgen_funnel_variants").find(row => row.id === 14)!;
  const funnel = snap<{ id: number; public_id: string; funnel_name: string; quote_id: number }>("leadgen_funnels").find(row => row.id === variant.funnel_id)!;
  const quote = snap<{ id: number; public_id: string; quote_name: string }>("leadgen_quotes").find(row => row.id === funnel.quote_id)!;

  it("draws 16 rows as links with a working fallback, then points every one at the auction's rules", async () => {
    expect(redirectIds).toHaveLength(16);
    const page = renderInspectorV2({ sectionPublicId: null, quoteId: quote.id, live: true }, { entries: ["fn-routing"] });
    const document = miniDocument(page);
    for (const id of redirectIds) {
      const row = document.querySelector(`[data-insp-control="${id}"]`)!;
      expect(row.hasAttribute("data-insp-pending"), id).toBe(false);
      const links = row.querySelectorAll("a[data-insp-follow]");
      expect(links.length, id).toBeGreaterThan(0);
      for (const a of links) expect(a.getAttribute("href")).toBe("/admin/leadgen/auction");
    }
    expect(page).not.toContain("Not available yet");
    const requests: string[] = [];
    const inspector = script.runInNewContext({
      document, window: {}, location: { pathname: "/admin/leadgen/quotes/" + quote.public_id + "/edit", search: "" },
      fetch: fetchStub({
        ["/api/admin/leadgen/quotes/" + quote.id]: { ...quote, funnels: [{ ...funnel, variants: [variant] }] },
        ["/api/admin/leadgen/auctions/" + auction.id]: auction,
      }, requests),
    }) as { m08: { followLinks(): Promise<unknown> } };
    await inspector.m08.followLinks();
    await settle();
    // #11: the split editor has no Rules tab; the funnel's redirect and eligibility rules are their own screen.
    const href = "/admin/leadgen/auction/" + auction.public_id + "/edit?tab=rules&screen=scr-funnel-offer-rules";
    for (const id of redirectIds) {
      for (const a of document.querySelector(`[data-insp-control="${id}"]`)!.querySelectorAll("a[data-insp-follow]")) {
        expect(a.getAttribute("href"), id).toBe(href);
        expect(a.getAttribute("title")).toBe(funnel.funnel_name + ": " + auction.auction_name);
      }
    }
  });

  it("a funnel with no auction links to its Funnel settings to choose one (never a dead link)", async () => {
    const page = renderInspectorV2({ sectionPublicId: null, quoteId: quote.id, live: true }, { entries: ["fn-routing"] });
    const document = miniDocument(page);
    const inspector = script.runInNewContext({
      document, window: {}, location: { pathname: "/x", search: "" },
      fetch: fetchStub({ ["/api/admin/leadgen/quotes/" + quote.id]: { ...quote, funnels: [{ ...funnel, variants: [{ ...variant, auction_id: null }] }] } }, []),
    }) as { m08: { followLinks(): Promise<unknown> } };
    await inspector.m08.followLinks();
    const a = document.querySelector(`[data-insp-control="${redirectIds[0]}"] a[data-insp-follow]`)!;
    expect(a.getAttribute("href")).toBe("/admin/leadgen/quotes/" + quote.public_id + "/edit#tab=builder");
  });
});

describe("Part links and per-part event readouts never edit a screen", () => {
  const quote = { id: 16, public_id: "lgq_local", quote_name: "Local", funnels: [] };
  const routes = { "/api/admin/leadgen/quotes/16": quote,
    "/api/admin/leadgen/dyn/l11/quotes/lgq_local/connectors": { connectors: [], plan: [] } };
  it.each([
    ["part-line-chart","Visual","line"], ["part-bars-chart","Visual","bars"], ["part-cycle","Visual","cycle"],
    ["part-scale","Visual","scale"], ["part-timer","Timer"], ["part-scratch","Stack"],
    ["part-plan-stages","PlanStages"], ["part-story","Story"], ["part-ring-loader","Visual","ring"],
    ["part-loading-steps","LoadingSteps"],
  ] as const)("links %s to this funnel's own panels", async (entry, type, kind = undefined) => {
    const node = type === "Stack" ? { type: "Stack", question_id: "cover", props: { dyn: { scratch: { cover: "brand_primary" } } } } as LeadgenComponentNode
      : tileNode(type, kind);
    if (kind) node.props = { ...node.props, kind };
    const original = structuredClone(node);
    const ui = open(node, { public_id: "lgs_new", continue_mode: "button" }, { routes });
    ui.reveal(EVENTS(entry));
    await settle();
    const field = ui.field(EVENTS(entry));
    expect(field.querySelector("a")?.getAttribute("href")).toBe("/admin/leadgen/quotes/lgq_local/edit#tab=dyn-connectors");
    if (entry === "part-ring-loader" || entry === "part-loading-steps") {
      expect(ui.field(entry + "/action/pause-and-ask").querySelector("a")?.getAttribute("href"))
        .toBe("/admin/leadgen/quotes/lgq_local/edit#tab=dyn-popups");
    } else expect(field.textContent).toContain("This part sends no events yet.");
    expect(ui.inspector.collect(node)).toEqual({ record: original, changed: false });
    expect(ui.inspector.collectOwners()).toEqual([]);
    expect(ui.write).not.toHaveBeenCalled();
  });
});
