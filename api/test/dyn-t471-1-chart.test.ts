import { beforeAll, afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { loadVariantPages, sectionsFromPages } from "../src/public/leadgen/resolver";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Quote = { id: number; public_id: string; funnels: { variants: { id: number }[] }[] };

let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(() => {
  sqlite = createDb("0084");
  bindings = env(sqlite);
});

afterEach(() => {
  vi.restoreAllMocks();
  sqlite.close();
});

async function request<T>(method: string, path: string, body: unknown, status: number): Promise<T> {
  const response = await admin.request(`/api/admin/leadgen${path}`, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
  const raw = await response.text();
  expect(response.status, response.status === status ? path : raw).toBe(status);
  return JSON.parse(raw) as T;
}

function insertScreen(publicId: string, name: string): number {
  const result = sqlite.prepare(`INSERT INTO leadgen_sections
    (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, ?, 'quote_funnel', 'life', ?, '{"components":[]}')`).run(publicId, name, name);
  return Number(result.lastInsertRowid);
}

async function quoteWithScreens(screenIds: readonly string[]): Promise<Quote> {
  const quote = await request<Quote>("POST", "/quotes", {
    quote_name: "Original", activity: "quote_funnel", verticals: ["life"],
  }, 201);
  const pages = screenIds.map((id, index) => {
    const name = `Screen ${index + 1}`;
    return { name, slots: [{ kind: "fixed", section_id: insertScreen(id, name) }] };
  });
  await request("PUT", `/variants/${quote.funnels[0]!.variants[0]!.id}`, { pages }, 200);
  return quote;
}

function duplicate(quote: Quote, options: { copy_sections?: boolean }) {
  return request<Quote>("POST", `/quotes/${quote.public_id}/duplicate`, options, 201);
}

async function pageScreens(quote: Quote) {
  const pages = await loadVariantPages(bindings.DB, quote.funnels[0]!.variants[0]!.id);
  return sectionsFromPages(pages).map(({ section }) => section.public_id);
}

import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
ensureDynamicRegistered();
let packs: Awaited<ReturnType<typeof buildDynamicRuntime>>["packs"];
beforeAll(async () => { packs = (await buildDynamicRuntime()).packs; }, 120000);
afterAll(() => vi.unstubAllGlobals());

type Part = { type: string; question_id: string; props: Record<string, any>; children?: Part[] };
const sections: { id: number; public_id: string; content_json: string }[] =
  JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));
function fixture(id: number, type = "Visual") {
  const flat = (list: Part[]): Part[] => list.flatMap(part => [part, ...flat(part.children ?? [])]);
  return flat(JSON.parse(sections.find(s => s.id === id)!.content_json).components).find(n => n.type === type)!;
}
// Execute the projected packs used by Play, the editable canvas and the visitor with a deterministic frame clock.
function draw(node: Part, width: number, answers: Record<string, unknown> = {}, theme: Record<string, string> = {}) {
  const comp = toPublicComponent({ ...node });
  const section = { section_public_id: "s", components: [comp, ...[75, 76].map(id => toPublicComponent({ ...fixture(id, "NumberInputQuestion") }))] };
  const config = { sections: [section] } as unknown as LeadgenPublicConfig;
  const doc = miniDocument(`<html lang="en"><head></head><body><section data-lg-section-id="s">
    <div data-lg-dyn="Visual" data-lg-dyn-id="${comp.dyn_id}">${visualDef.renderServer!({ ...node })}</div></section></body></html>`);
  const screen = doc.querySelector("section")!, host = screen.children[0]!, root = host.querySelector(".lg-dyn-visual")!;
  const computed = (el: MiniNode) => ({ direction: "ltr", getPropertyValue: (key: string) => el.style[key] ?? theme[key] ?? "" });
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  const events: string[] = [];
  Object.assign(host, { dispatchEvent: (event: Event) => events.push(event.type) });
  function element(name: string) {
    const el = doc.createElement(name);
    if (name === "div" && node.props.line?.callout) Object.assign(el, { offsetWidth: 116, offsetHeight: 30 });
    if (name === "svg") Object.assign(el, { getBoundingClientRect: () => ({ width: width - 40 }) });
    if (name === "text") Object.assign(el, { getComputedTextLength: () => el.textContent.length * 6 });
    return el;
  }
  const hooks = new Map<string, {
    boot(engine: object): void; renderComponent(c: unknown, h: MiniNode): boolean;
    screenEnter(i: number, s: object, el: MiniNode): void;
  }>();
  const runtime = { vars: (ref: string) => answers[ref], emit: vi.fn(), register: hooks.set.bind(hooks) };
  let now = 0, frameId = 0;
  const frames = new Map<number, (ms: number) => void>();
  const context = createContext({
    window: Object.assign(new EventTarget(), { __LG_DYN__: runtime }),
    document: { ...doc, createElement: element, createElementNS: (_ns: string, tag: string) => element(tag) },
    getComputedStyle: computed, CustomEvent, Date, performance: { now: () => now }, matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (cb: (ms: number) => void) => { frames.set(++frameId, cb); return frameId; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  });
  for (const name of packsFor(config).first) {
    if (visualDef.packs.includes(name) || name === "r6-p10") runInContext(packs[name]!.js, context);
  }
  const visual = hooks.get(comp.dyn?.chart ? "r6-p10" : "l6")!;
  visual.boot({ config, answers: () => answers });
  expect(visual.renderComponent(comp, host)).toBe(true);
  const enter = () => visual.screenEnter(0, section, screen);
  enter();
  return { root, events, enter, at(ms: number) {
    now = ms;
    for (const [id, cb] of [...frames]) { frames.delete(id); cb(ms); }
  } };
}

// dyn-l6-clone's actual duplicate endpoint, followed by fb3-visuals' client draw.
import { check, report, finish } from "./helpers/dyn-t471-check";
describe("piece 1", () => {
  for (const width of [390,1280]) {
    it(`T471.1-5 P10:R7-289 duplicate with own screens and enter the line chart ${width}`, async () => {
      const id = mintPublicId("section");
      const source = await quoteWithScreens([id]);
      const visual = fixture(107);
      const json = JSON.stringify({components:[visual]});
      sqlite.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(json,id);
      const copy = await duplicate(source,{copy_sections:true});
      const ids = await pageScreens(copy);
      check("duplicate quote with own screens",ids,"one independent screen",ids.length===1 && ids[0]!==id);
      const row = sqlite.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(ids[0]!) as {content_json:string};
      const part = JSON.parse(row.content_json).components[0];
      check("open copied Visual",part?.props?.line,visual.props.line);
      const chart = draw(part,width,{[visual.props.start.var]:80,[visual.props.end.var]:65});
      chart.at(0);
      chart.at(6000);
      const paths = chart.root.querySelectorAll("path").map(x=>x.getAttribute("d"));
      check("enter copied screen and draw chart",paths,"a plotted path with finite coordinates",paths.some(d=>d && /[LCQ]/i.test(d) && !/NaN|undefined/.test(d)));
    });
    it(`T471.1-1 P10:ST-204 read the stored Walk 001 and 017 answer circles and picked dots ${width}`, () => {
      const errors:string[]=[];
      for (const [card,id] of [["001",84],["017",73]] as const) {
        const node=fixture(id,"IconCardAnswerGrid");
        const tick=node.props.looks?.answer_tick ?? node.props.dyn?.looks?.answer_tick ?? {};
        report(errors,()=>check("open Walk "+card+" and pick an answer",tick,"a positioned hollow circle and a filled picked dot",
          ["before","after"].includes(tick["place.order"]) && !!tick["size.width"] && tick["size.width"]===tick["size.height"] &&
          Object.keys(tick).some(k=>/border|stroke/.test(k)) &&
          Object.keys(tick).some(k=>/^state\.picked\..*(fill|dot)/.test(k) && tick[k] && !["none","transparent"].includes(tick[k]))));
      }
      finish(errors);
    });
  }
});
