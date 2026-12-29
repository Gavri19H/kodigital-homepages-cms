import { describe, expect, it, afterEach, beforeEach, afterAll, beforeAll, vi } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { generateCatalogue } from "../scripts/inspector/spec-gen";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { olderMissingIds } from "../src/leadgen/older-missing-ids";

describe("piece 1", () => {
  it("T452.4-20 S0:MISSING-ID-SPEED", () => {
    // T214 twins, scaled up. Count full reads of the stored list, independent of CPU speed.
    const rows = Array.from({length: 200}, (_, i) => ({label: "Yes", value: "v"+i}));
    let firstReads = 0;
    const choices = new Proxy([...rows, {label: "No", value: "no", analytics_id: "b"}], {
      get(target, key, receiver) {
        if (key === "0") firstReads++;
        return Reflect.get(target, key, receiver);
      },
    });
    const question = (answers: unknown[]) => ({type: "Choice", question_id: "colour", choices: answers});
    const check = olderMissingIds({components: [question([...rows].reverse().concat(
      {label: "No", value: "no"}, {label: "New", value: "new"}))]}, {components: [question(choices)]});
    const result = Array.from({length: 202}, (_, i) => check('components[0].choices['+i+'].analytics_id'));
    expect(result).toEqual([...rows.map(() => true), false, false]);
    expect(firstReads, 'Validate 202 missing IDs → read first stored answer '+firstReads+' times, expected one pairing').toBe(1);
  });

  it("T452.4-22 S0:CATALOGUE-SPEC-WORDS", () => {
    const dir = [process.env.CATALOGUE_SPECS, "../catalogue/specs", "../../funnel-cms-plan-s0/catalogue/specs",
      "../../../../funnel-cms-plan-s0/catalogue/specs"].find(d => d && existsSync(resolve(d)));
    if (!dir) throw Error("Generate catalogue → missing external catalogue/specs, expected CATALOGUE_SPECS directory");
    const {entries} = generateCatalogue(resolve(dir));
    const count = (value: unknown) => (JSON.stringify(value).match(/name connectors use/gi) || []).length;
    const stale = entries.filter((entry,i) => JSON.stringify(entry) !== JSON.stringify(CATALOGUE[i]));
    expect([count(entries), count(CATALOGUE), stale.length, entries.length - CATALOGUE.length],
      'Regenerate → old wording in specs '+count(entries)+', checked in '+count(CATALOGUE)+', divergent entries '+stale.length+', expected identical clean catalogue').toEqual([0,0,0,0]);
  });
});
import { createContext, Script } from "node:vm";
import { ratingInspector } from "../src/admin/leadgen/dynamic/l6/rating-inspector";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { RATING_DEFAULTS } from "../src/public/leadgen/dynamic/l6/rating";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Part = { type: string; question_id: string; props?: Record<string, unknown> };
interface Inspector {
  select(node: Part): void;
  collect(node: Part): { record: Part; changed: boolean };
  changes(): { path: string }[];
}
interface ClassicGroup {
  populate(node: Part, root: MiniNode): void;
  collect(node: Part, root: MiniNode): void;
}
const scale = "part-scale";
const rating = "part-rating";
const ratingPart = () => ({ type: "Rating", question_id: "review", props: { ...RATING_DEFAULTS } });
function valid(node: unknown) { expect(validateSectionContent({ components: [node] }).errors).toEqual([]); }

let html: string;
let scripts: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  // Mount just the real Rating group with the Studio's registration and collection scripts.
  const groups = vi.spyOn(slots, "dynInspectorGroups").mockReturnValue([ratingInspector]);
  try {
    const panels = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [scale, rating] });
    html = `<main id="lg-studio-inspector"><aside>${studioDynInspectorPanels().content}</aside>${panels}</main>`;
    scripts = new Script(studioDynClient()!.script + "\n" + inspectorClientScript());
  } finally {
    groups.mockRestore();
  }
});

function open(node: Part) {
  const document = miniDocument(html);
  const window = {} as { __LG_INSPECTOR__: Inspector; __LG_STUDIO_DYN__: { _groups: { l6_rating: ClassicGroup } } };
  scripts.runInNewContext({ document, window, Event });
  const client = window.__LG_INSPECTOR__;
  Object.assign(client, { studio: { selected: () => node, state: () => ({ content: { components: [node] } }), on() {} } });
  client.select(node);
  new Script(document.querySelector("script[data-insp-display]")!.textContent).runInNewContext({ document, window });
  return {
    client,
    field: (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!,
    classic: window.__LG_STUDIO_DYN__._groups.l6_rating,
    classicRoot: document.querySelector("aside [data-dyn-group]")!,
  };
}

// Same mini-DOM inspector as fbc-4-23, with the new explicit-default contract.
describe("piece 2", () => {
  it("T452.4-23 S0:STARS-TAKES-VALUE-OUT", () => {
    const node = {...ratingPart(), props:{show:"avatar", avatar:{letter:"DJ"}, stars:4}};
    valid(node);
    const select = (part: Part) => {
      const {client, field} = open(part);
      return {client, box:field(rating+"/content/stars").querySelector("select")!};
    };
    const {box,client} = select(node);
    for (const n of [2.5,5]) {
      box.value = String(n);
      box.fire("change");
      const {record} = client.collect(node);
      valid(record);
      expect.soft(record.props, 'Pick '+n+' stars → stored '+record.props?.stars+', expected explicit '+n).toEqual({...node.props, stars:n});
      expect.soft(select(structuredClone(record)).box.value, 'Reopen → expected '+n+' stars').toBe(String(n));
    }
    expect(select({...node,props:{show:"avatar",avatar:{letter:"DJ"}}}).box.value,"Older absent Stars draws five").toBe("5");
  });
});
import { saveLooks } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, routerFetch, SEC, seed, storedState } from "./helpers/dyn-look-s6-apply";
const headline = { scope: "funnel", targetId: FUNNEL, role: "headline", changes: { "text.size": 33 } } as const;
const part = { ...headline, scope: "part", targetId: SEC.c, part: { partType: "QuestionHeadline", partIndex: 0 } } as const;

describe("piece 3", () => {
  it("T452.2-14 P01:P01-REG-SAVE1-UNDO-REPLY", async () => {
    const db = seed();
    try {
      const send = routerFetch(db);
      const snapshot = () => storedState(db,{versions:false}).sections;
      const before = snapshot();
      let writes = 0, reads = 0, refused = false;
      const result = await saveLooks([part,{...part,targetId:SEC.b}],{scope:"funnel",admin:ADMIN,async fetch(url,init){
        const path = new URL(url).pathname;
        if (init.method === "PATCH" && path.endsWith(SEC.b)) {
          refused = true;
          return new Response("changed",{status:409});
        }
        if (path.endsWith(SEC.c) && init.method === "GET" && writes === 2) reads++;
        const reply = await send(url,init);
        if (reply.ok && init.method === "PATCH" && path.endsWith(SEC.c)) {
          if (++writes === 2) throw new TypeError("lost undo reply");
        }
        return reply;
      }});
      expect({writes,refused,ok:result.ok}).toEqual({writes:2,refused:true,ok:false});
      expect(snapshot(),"SQLite after lost undo reply").toEqual(before);
      const report = [reads,result.conflict?.restored,result.written.length];
      expect(report,'Lose undo reply → reads/restored/still changed '+report.join('/')+', expected 1/1/0').toEqual([1,1,0]);
    } finally {db.close();}
  });
});

import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { newPopupScript } from "../src/admin/leadgen/studio/new-popup";
import admin from "../src/admin/router";
import { resolveQuoteDyn } from "../src/public/leadgen/resolver";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
// R8-044 supplies the real owner conflict on a popup rule.
describe("piece 20", () => {
// The funnel's pop-up rules are one stored list with several writers: the menus (studio/new-popup.ts), the settings of
// the open pop-up (inspector/studio-records.ts) and the Pop-ups tab (l7/popups-tab-script.ts). None of them may remove a
// rule it never saw. Real scripts against the real server, without a browser.













type Obj = Record<string, any>;
const quote = "lgq_00000000000000000000000001", exit = "lgs_00000000000000000000000SCR", other = "lgs_00000000000000000000000THR";
const RULES = "/dyn/l7/settings";
let db: SqliteDb;
/** Stands between a page and the server for one request. "lost": the server took it, the answer never came. */
let between: ((method: string, path: string, take: () => Promise<Response>) => Promise<Response> | null) | null;
let writes: Obj[][];

async function server(path: string, init: Obj = {}) {
  const method = init.method ?? "GET", { ctx, promises } = ctxCapture();
  const take = async () => {
    const res = await admin.request(path, { method, headers: init.headers, body: init.body }, env(db), ctx);
    await Promise.allSettled(promises);
    if (method === "PUT" && path.includes(RULES) && res.ok) writes.push(stored());
    return res;
  };
  return between?.(method, path, take) ?? take();
}
const stored = (): Obj[] => JSON.parse((db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area = 'popups'").get() as Obj | undefined)?.json ?? '{"rules":[]}').rules;
const names = () => stored().map(rule => (db.prepare("SELECT section_name AS n FROM leadgen_sections WHERE public_id = ?").get(rule.popup) as Obj).n);
const put = (rules: Obj[]) => server("/api/admin/leadgen" + RULES + "?quote=" + quote, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rules }) });
/** What a colleague's window stores meanwhile. */
const colleague = (change: (rules: Obj[]) => Obj[]) => db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE area = 'popups'").run(JSON.stringify({ rules: change(stored()) }));
const settle = () => new Promise(resolve => setTimeout(resolve, 60));
const isRulePut = (method: string, path: string) => method === "PUT" && path.includes(RULES);

beforeEach(async () => {
  ensureDynamicRegistered();
  db = createDb();
  between = null;
  writes = [];
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Harbour', 'quote_funnel', '[]')").run(quote);
  db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, 'lgf_00000000000000000000000001', 1, 'Way', 'active')").run();
  for (const [id, name] of [[exit, "Exit offer"], [other, "Other"]]) {
    db.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, display_mode) VALUES (?, ?, 'quote_funnel', 'life', 'Wait', ?, 'popup')").run(id, name, JSON.stringify({ components: buttons() }));
  }
  const rule = (id: string, popup: string) => ({ id, popup, trigger: { kind: "leave" }, where: [], once: true });
  expect((await put([rule("exitrule", exit), rule("otherrule", other)])).status).toBe(200);
  writes = [];
});
afterEach(() => { db.close(); });
const buttons = (): Obj[] => [
  { type: "ContinueButton", question_id: "claim", props: { dyn: { button_action: { do: "price_list", list: "x", close_popup: true } } } },
  { type: "ContinueButton", question_id: "b1", props: {} }, { type: "ContinueButton", question_id: "b2", props: {} }];

/** The Studio with the pop-up "Exit offer" open: its settings, its menus and its Save. */
async function studio() {
  const content = { components: buttons() };
  const document = miniDocument(`<button id="lg-section-save"></button><button data-part-id="part-scratch" data-part-seed='{"type":"Stack","defaultProps":{}}'></button>`
    + renderInspectorV2({ live: false, quoteId: 1, sectionPublicId: exit } as any, { entries: ["part-older", "part-exit-offer", "part-popup"] } as any));
  const window: Obj = { location: { search: "" }, addEventListener() {} };
  const context = createContext({ document, window, URLSearchParams, fetch: server, dirty: false, setTimeout, console });
  new Script(inspectorClientScript()).runInContext(context);
  const client = window.__LG_INSPECTOR__, state = { public_id: exit, display_mode: "popup", content };
  let picked = "b1", provider: Obj | undefined;
  client.studio = { state: () => state, selected: () => content.components.find(part => part.question_id === picked), draftSection: () => ({ content, activity: "quote_funnel", vertical: "life" }), on() {} };
  client.records("section", { label: "Section", read: () => ({ public_id: exit, display_mode: "popup", dyn: {} }), write() {} });
  const register = client.records;
  client.records = (owner: string, given: Obj, ...rest: unknown[]) => { if (owner === "quote-area:popups") provider = given; register(owner, given, ...rest); };
  new Script(studioRecordsScript()).runInContext(context);
  const walk = (nodes: Obj[], depth: number, visit: (node: Obj) => void): void => nodes.forEach(node => { visit(node); walk(node.children ?? [], depth + 1, visit); });
  let ids = 0;
  new Function("inspectorApi", "document", "window", "fetch", "state", "walkTree", "makeInspectorNode", "studioSaveButton", "saveBusy", "savedSectionBody", newPopupScript)(
    client, document, window, server, state, walk, (type: string) => ({ type, question_id: "n" + ++ids, props: {} }), {}, () => false, { content_json: JSON.stringify(content) });
  const host = Object.assign(document.createElement("p"), { isConnected: true }) as MiniNode;
  let record: Obj;
  const page = {
    host,
    async open() { expect(await client.openPopupRule(null)).toBeTruthy(); await settle(); record = JSON.parse(JSON.stringify(await provider!.read())); },
    async pick(part = "b1") {
      picked = part;
      const popup = await client.studio.newPopup("scratch", part, quote, host) as Obj | null;
      if (popup) content.components.find(node => node.question_id === part)!.props = { dyn: { button_action: { do: "popup_open", popup: popup.id } } };
      return popup;
    },
    async undoAndRemove(popup: Obj, part = "b1") {
      content.components.find(node => node.question_id === part)!.props = {};
      client.studio.newPopupLeft(popup.id, host);
      host.querySelectorAll("button").find(el => el.textContent === "Remove it")!.click();
      await settle();
    },
    /** Changes one setting of the open pop-up's rule and saves the pop-up settings, as the page's Save does. */
    change(key: string, value: unknown) { record.rules[0][key] = value; return page.save(key); },
    save(...keys: string[]): Promise<string> { return Promise.resolve(provider!.write(JSON.parse(JSON.stringify(record)), keys.map(key => "rules.0." + key))).then(() => "", (error: Error) => error.message); },
    async saveSection() {
      const res = await server("/api/admin/leadgen/sections/" + exit, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ content_json: content }) });
      expect(res.status).toBe(200);
    },
  };
  return page;
}
/** The pop-ups the visitor's page loads for this funnel. */
async function visitorLoads() {
  const settings = (db.prepare("SELECT json_group_object(area, json) AS j FROM leadgen_dyn_quote_settings WHERE quote_id = 1").get() as Obj).j;
  return [...(await resolveQuoteDyn(env(db).DB, settings, { quoteId: 1, funnelId: 1, variantId: 1 } as any)).popupIds];
}


  it("T452.1-1 S0:REFUSAL-NAMES-NOTHING",async()=>{
    const page=await studio();
    await page.open();
    colleague(([mine,...rest])=>[{...mine!,shape:"sheet"},...rest]);
    const message=await page.change("shape","card");
    expect.soft(message,"Save Shape → "+message+" expected Shape, other choice Sheet, recovery").toMatch(/(?=.*shape)(?=.*sheet)(?=.*save again|.*reload)/i);
    expect.soft(message,"Save only conflicting owner → no false section success").not.toMatch(/saved the section|section saved/i);
    expect([stored()[0]!.shape,writes]).toEqual(["sheet",[]]);
    expect(await page.save("shape")).toBe("");
    expect(stored()[0]!.shape).toBe("card");
  });
});
