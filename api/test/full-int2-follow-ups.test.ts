// FULL-INT2 follow-ups (integration brief steps 26-28) on the merged full editor.
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { MiniNode, miniDocument } from "./helpers/mini-dom";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
afterAll(() => vi.unstubAllGlobals());

ensureDynamicRegistered();
const bindings = Object.assign({}, ...SPEC_FILES.map(file => file.bindings)) as Record<string, any>;
const unexpected = () => { throw new Error("Unexpected read of an untouched control"); };

describe("step 28: Reviews › Pull up over the part above", () => {
  const id = "part-reviews/style/more-style/pull-up-over-the-part-above";
  const reviews = {
    type: "Reviews", question_id: "reviews_a",
    props: { reviews: [{ stars: 5, text: "Lost 6 kg in two months", name: "Dana" }, { stars: 4, text: "Easy to follow", name: "Avi" }] },
  };
  const above = { type: "TextBlock", question_id: "intro", props: { role: "body", text: "What people say" } };
  const errors = (node: unknown) => validateSectionContent({ components: [above, node] } as never).errors;

  it("Medium then None removes the whole pull_up group and the section still saves", () => {
    const binding = bindings[id];
    expect(binding).toMatchObject({ kind: "scalar", path: "props.dyn.pull_up.step", clears: { None: ["props.dyn.pull_up"] } });
    const panel = { [id]: binding };
    expect(errors(reviews)).toEqual([]);
    const state = load(reviews, { live: false });
    touch(state, id);
    const medium = collect(state, panel, () => "Medium", unexpected);
    expect((medium.record as any).props.dyn.pull_up).toEqual({ step: "md" });
    expect(errors(medium.record)).toEqual([]);
    const reopened = load(medium.record, { live: false });
    touch(reopened, id);
    const none = collect(reopened, panel, () => "None", unexpected);
    expect((none.record as any).props.dyn?.pull_up).toBeUndefined();
    expect(errors(none.record)).toEqual([]);
    expect(collect(load(reviews, { live: false }), panel, unexpected, unexpected)).toEqual({ record: reviews, changed: false, paths: [] });
  });
});

// The r6-FG-finish / r6-M06-destinations harness: the real inspector client with the real After an answer editor;
// the browser's CustomEvent / dispatchEvent are given to the mini DOM. Section 84 (prod-snapshot-3, Walk 01) choice.
describe("step 28: M07 message rows follow an M06 pick at once", () => {
  const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
  const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(snapshot, "utf8"));
  const walk84 = rows.find(row => row.id === 84)!;
  const choiceQid = "q_mxdwxekv_9b73";
  const stored84 = () => JSON.parse(walk84.content_json).components.find((node: any) => node.question_id === choiceQid);
  const PER_ANSWER = "part-choice/action/message-after-an-answer/message-per-answer";
  const POPUP = "part-choice/action/pop-up-to-open";
  let script: Script;
  beforeAll(() => {
    const groups = dynInspectorGroups().filter(group => group.key === "after_answer");
    script = new Script(`${groups.map(group => `(function () { ${group.script} }());`).join("\n")}
${engine.inspectorClientScript()}\nwindow.__LG_INSPECTOR__`);
  });
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
  class Ev { type: string; detail: unknown; constructor(type: string, init?: { detail?: unknown }) { this.type = type; this.detail = init?.detail; } }
  async function open(node: any) {
    const section = "lgs_01M99E1RJ2A2A406MGG7TPTZ4Z";
    const html = engine.renderInspectorV2({ sectionPublicId: section, quoteId: null, live: false }, { entries: ["part-choice"] });
    const document = miniDocument(`<html><body><div id="lg-section-editor" data-section-public-id="${section}">${html}</div></body></html>`);
    const proto = MiniNode.prototype as any;
    if (!proto.dispatchEvent) proto.dispatchEvent = function (this: MiniNode, ev: Ev) { return this.fire(ev.type, { detail: ev.detail } as any); };
    // The mini document forwards listeners to its root node; the browser's document.dispatchEvent does the same here.
    Object.assign(document, { dispatchEvent: (ev: Ev) => (document as any).root.fire(ev.type, { detail: ev.detail }) });
    const state = { public_id: section, content: { components: [node] }, continue_mode: "auto_advance" };
    const groups: Record<string, unknown> = {};
    const reply = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
    const context = {
      document, selectedNode: () => node, state, setContinueMode: (mode: string) => { state.continue_mode = mode; },
      fetch: (url: string) => /usage$/.test(url)
        ? reply({ usage: { variants: [{ quote_public_id: "16", quote_name: "Walk" }], rules: [] } })
        : reply({ screens: [{ id: "lgs_next", name: "Next screen", popup: false }, { id: "lgs_gift", name: "Gift", popup: true }] }),
      window: { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, editor: unknown) => { groups[key] = editor; } } },
      setTimeout, clearTimeout, Promise, CustomEvent: Ev, Event: Ev,
      IntersectionObserver: class { constructor(private readonly cb: (e: { isIntersecting: boolean }[]) => void) {} observe() { this.cb([{ isIntersecting: true }]); } },
    };
    const inspector = script.runInNewContext(context);
    inspector.select(node);
    await settle();
    const panel = document.querySelector('[data-insp-entry="part-choice"]')!;
    const row = (id: string) => panel.querySelector(`[data-insp-control="${id}"]`)!;
    const messages = () => row(PER_ANSWER).querySelectorAll("[data-m07-rows] textarea");
    return { row, messages, settle, after: () => inspector.collect(node).record.props?.dyn?.after_answer };
  }

  it("picking a pop-up in Pop-up to open turns the per-answer messages off at once; the stored message mode had them on", async () => {
    const node = stored84();
    expect(["message_move", "message_stay"]).toContain(node.props.dyn.after_answer.then);
    const ui = await open(node);
    expect(ui.messages().length).toBeGreaterThan(0);
    expect(ui.messages().map(el => el.disabled), "on open").not.toContain(true);
    const pick = ui.row(POPUP).querySelector("[data-m06-pick]")!;
    expect(pick.querySelectorAll("option").map(option => option.value)).toContain("lgs_gift");
    pick.value = "lgs_gift";
    pick.fire("change");
    await ui.settle();
    expect(ui.after()).toMatchObject({ then: "popup", popup: "lgs_gift" });
    expect(ui.messages().map(el => el.disabled), "after the pick").not.toContain(false);
  });
});

// The ES5-token twins embedded in the inspector script (widgets/r6/units-es5.ts) return what units-math.ts returns.
describe("ES5 unit twins", () => {
  it("unitLabels / startUnit twins match the shared helpers", async () => {
    const { unitLabelsEs5, startUnitEs5 } = await import("../src/admin/leadgen/inspector/widgets/r6/units-es5");
    const { unitLabels, startUnit } = await import("../src/public/leadgen/dynamic/l2/shared/units-math");
    const labels = new Function("return " + unitLabelsEs5)() as typeof unitLabels;
    const start = new Function("return " + startUnitEs5)() as (units: unknown, country?: unknown) => string;
    for (const units of [{ pair: "kg_lbs" }, { pair: "cm_ftin" }, { pair: "custom", custom: { a: "ml", b: "oz" } }] as const) {
      expect(labels(units as never)).toEqual(unitLabels(units as never));
    }
    for (const [units, country] of [
      [{ start: "a" }, "US"], [{ start: "b" }, "DE"], [{ start: "country" }, "us"], [{ start: "country" }, "DE"],
      [{ start: "country", b_countries: ["DE"] }, "de"], [{ start: "country" }, undefined],
    ] as const) {
      expect(start(units, country)).toBe(startUnit(units as never, country));
    }
  });
});

// Integration brief step 33: Test links › Force a product offer lists the funnel's own offers. The list route keeps,
// for ?quote=<id>, the product offers that quote's Checkouts use (offers-handlers.ts listOfferFunnels).
describe("step 33: the funnel's product offers", () => {
  it("GET /dyn/l8/offers?quote= keeps only the offers a Checkout of that quote uses", async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    const { createDb, call } = await import("./helpers/x06-a2-sqlite");
    const snapshot = JSON.parse(readFileSync(new URL("./fixtures/wc-9b-walk-records.json", import.meta.url), "utf8")) as
      Record<string, Record<string, unknown>[]>;
    const db = createDb();
    try {
      for (const table of ["leadgen_dyn_product_offers", "leadgen_dyn_products", "leadgen_dyn_price_lists", "leadgen_dyn_price_list_items"]) {
        for (const row of snapshot[table] ?? []) {
          const columns = Object.keys(row);
          db.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
            .run(...columns.map(column => row[column] as never));
        }
      }
      const all = (await call(db, "GET", "/api/admin/leadgen/dyn/l8/offers")).json as { items: { id: string }[] };
      expect(all.items.length).toBeGreaterThan(1);
      const used = all.items[0]!.id;
      const quote = (await call(db, "POST", "/api/admin/leadgen/quotes", { quote_name: "Walk", activity: "quote_funnel", verticals: ["health"] }))
        .json as { public_id: string; funnels: { variants: { public_id: string }[] }[] };
      await markNewerEngine(db); // CR-S2-8: Checkout parts are a newer-engine feature
      const checkout = (await call(db, "POST", "/api/admin/leadgen/sections", {
        section_name: "Paywall", headline_text: "Paywall", activity: "quote_funnel", vertical: "health", status: "active",
        content_json: { components: [{ type: "Checkout", question_id: "pay", props: { source: { offer: used } } }] },
      }));
      expect(checkout.status, JSON.stringify(checkout.json)).toBe(201);
      const placed = await call(db, "PUT", "/api/admin/leadgen/variants/" + quote.funnels[0]!.variants[0]!.public_id, {
        pages: [{ slots: [{ kind: "fixed", section_id: (checkout.json as { id: number }).id }] }],
      });
      expect(placed.status, JSON.stringify(placed.json)).toBe(200);
      const mine = (await call(db, "GET", "/api/admin/leadgen/dyn/l8/offers?quote=" + quote.public_id)).json as { items: { id: string }[] };
      expect(mine.items.map(item => item.id)).toEqual([used]);
      const other = (await call(db, "GET", "/api/admin/leadgen/dyn/l8/offers?quote=lgq_none")).json as { items: unknown[] };
      expect(other.items).toEqual([]);
    } finally { db.close(); }
  });
});
