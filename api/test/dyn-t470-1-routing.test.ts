import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { part } from "../src/admin/leadgen/inspector/spec/questions/part-answers-table";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { SECTION_STUDIO_SCRIPT, renderSectionStudio } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import fallback from "./fixtures/fbc-8a-live-sections.json";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterEach(() => { vi.restoreAllMocks(); });
vi.setConfig({ testTimeout: 180000 });
const table = "part-answers-table";
const details = table + "/content/answer-details-open-a-row/";
const style = details + "this-answer-s-own-style/";
const assigned = ["picture-or-icon", "btns-6", "clears-the-other-answers-multi-select", "value-sent-to-each-offer",
  "date-rule", "how-many", "next-screen-after-this-answer"].map(key => details + key).concat(
  ["size", "colour", "text-colour", "text", "text-alignment", "picked-look", "btns-7"].map(key => style + key),
  table + "/content/row-tools", table + "/action/answers-drive-routing",
);
const source = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const rows: { id: number; public_id: string; content_json: string }[] = existsSync(source) ? JSON.parse(readFileSync(source, "utf8")) : fallback;
const bucketId = "lgab_01M980V820GSQF40Y7R980PE58";
const ruleQuote = "lgq_01KZX86X7XNC6FQQQN1N9376SD";

const render = engine.renderInspectorV2;
function open(width: number, buckets?: Awaited<ReturnType<ReturnType<typeof buckets>>>, id = 13, quote: number | null = null, seed?: (node: LeadgenComponentNode) => void) {
  const row = rows.find(item => item.id === id)!;
  const destination = rows.find(item => item.id === 3)!.public_id;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const node = content.components.find(n => n.choices?.length)!;
  seed?.(node);
  const original = structuredClone(content);
  const entry = engine.entryForNode(node)!;
  const view = { public_id: row.public_id, section_name: "Answers", status: "active", activity: "Insurance", vertical: "Car",
    headline_text: "Choose", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content };
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: [entry, table] }));
  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 1, required_missing_total: 0,
    required_mapped_total: 1 }, "", false, 0, false, [], { live: false, sectionPublicId: row.public_id, quoteId: quote });
  const edge = { offer_id: 5, internal_field: node.internal_field, question_id: node.question_id,
    offer_payload_field_path: "company.business_inception", output_value_map: null, provider_expected_type: "string" };
  const section = { ...view, section_settings_loaded: true, answer_maps: [edge], offer_values: [{ offer_id: 5, offer_name: "Partner" }], selected_offers: [5] };
  const doc = miniDocument(html + '<script id="lg-section-data" type="application/json">' + JSON.stringify(section) + '</script>');
  const panel = doc.querySelector('[data-insp-entry="part-answers-table"]')!;
  Object.assign(panel, { insertBefore(el: MiniNode, before: MiniNode | null) {
    if (!before) return panel.appendChild(el);
    el.parentNode?.removeChild(el);
    panel.childNodes.splice(panel.childNodes.indexOf(before), 0, el);
    el.parentNode = panel;
    return el;
  } });
  const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.endsWith("/usage")) return Response.json({ usage: { variants: [{quote_id:buckets?.quote.id ?? 2,quote_public_id:buckets?.quote.public_id ?? "lgq_a"}], rules: [] } });
    if (url.includes("/dyn/screens?")) return Response.json({ screens: [3,22].map(id=>({id:rows.find(r=>r.id===id)!.public_id,name:"Age"+id,popup:false})) });
    if (url.endsWith("/answer-buckets")) return Response.json(buckets?.reply);
    if (url.endsWith(row.public_id)) return Response.json(section);
    return Response.json({});
  });
  const storage = { getItem: () => null, setItem: vi.fn() };
  const script = SECTION_STUDIO_SCRIPT;
  const firstPaint = script.indexOf("  // --- first paint");
  const api = runInNewContext(script.slice(0, firstPaint) + `
    return { select:selectComponent, current:selectedNode, inspect:inspectorApi, save:collectSection }; }());`,
  { IntersectionObserver: class {
      constructor(private callback: (entries: {isIntersecting:boolean}[])=>void) {}
      observe(){this.callback([{isIntersecting:true}]);}
    }, document: doc, URL, URLSearchParams, fetch, setTimeout: vi.fn(), clearTimeout: vi.fn(),
    window: { innerWidth: width, localStorage: storage, location: { search: "?inspector=2" }, addEventListener() {} } });
  api.select(node.question_id);
  const main = doc.querySelector(`[data-insp-entry="${entry}"]`)!;
  const show = () =>
  doc.querySelector(`[data-insp-entry="${entry}"] [data-insp-view="part-answers-table"]`)!.click();
  show();
  const field = (id: string) => panel.querySelector(`[data-insp-control="${id}"]`)!;
  const pick = (id: string, label: string) => {
    const button = field(id).querySelectorAll("button").find(el => el.textContent === label);
    expect(button, id + " " + label).toBeTruthy();
    button!.click();
  };
  const choose = (index: number) => panel.querySelectorAll("[data-inspector-choices] [data-choice-row]")[index]!.click();
  const saved = (): LeadgenSectionContent => JSON.parse(api.save().content_json);
  const answer = () => saved().components.find(part => part.question_id === node.question_id)!;
  return { main,show,api, panel, field, pick, choose, saved, answer, original, node, fetch, destination, section, doc, storage };
}


import { describe } from "vitest";
import { popupCases } from "./helpers/dyn-t470-popup";
import { buckets } from "./helpers/dyn-t470-buckets";
describe("piece 2", () => {
  describe("overlap", popupCases);
  describe("routing", () => {
    const build = buckets();
    for(const width of [390,1280]) {
      it(`T470.1-1 P10:R8-154 destinations across question and answers ${width}`, async () => {
        const ui = open(width,undefined,13,2);
        const key = String(ui.node.choices![1]!.value);
        const pick = (s:MiniNode,v:string) => { s.value=v; s.fire("change"); };
        const route = (key:string) => ui.main.querySelector(`select[data-m06-key="${key}"]`)!;
        const tablePick = () => ui.field(details+"next-screen-after-this-answer").querySelector("select")!;
        const saved = () => (ui.answer().props!.dyn as any).after_answer;
        ui.api.select(ui.node.question_id);
        await vi.waitFor(()=>expect(route("*")?.querySelectorAll("option").length).toBeGreaterThan(1));
        pick(route("*"),ui.destination);
        expect(saved()).toEqual({then:"go_to",go_to:{"*":ui.destination}});
        ui.show(); ui.choose(1);
        await vi.waitFor(()=>expect(tablePick().value,"Any answer → inherited row").toBe(ui.destination));
        const other = rows.find(r=>r.id===22)!.public_id;
        pick(tablePick(),other);
        const observed=saved().go_to;
        expect(observed, `Table → ${other} for ${key}, saw ${JSON.stringify(observed)}, expected override plus ${ui.destination}`).toEqual({"*":ui.destination,[key]:other});
        ui.api.select(ui.node.question_id);
        await vi.waitFor(()=>expect(route(key)?.value,"table → Next screen per answer").toBe(other));
        pick(route(key),"");
        ui.show(); ui.choose(1);
        await vi.waitFor(()=>expect(tablePick().value,"clear override → inherited row").toBe(ui.destination));
      });
      it(`T470.1-2 P10:R8-092 read-only bucket links from quote and Sections ${width}`, async () => {
        const node = JSON.parse(rows.find(r=>r.id===13)!.content_json).components.find((n:LeadgenComponentNode)=>n.choices?.length);
        const data = await build(node.internal_field,node.choices.map((c:{value:string})=>c.value));
        for (const quote of [data.quote.id,null]) {
          const ui = open(width,data,13,quote);
          const list = ui.field(table+"/action/answers-drive-routing");
          await vi.waitFor(()=>expect(list.querySelectorAll("li").length,"open answer buckets via "+(quote??"Sections")).toBe(data.links.length));
          for (const link of data.links) {
            const row=list.querySelectorAll("li").find(li=>li.textContent.startsWith(link.auction_name+" · "+link.bucket_name+" "))!;
            expect(row.querySelector("a")?.getAttribute("href"),link.bucket_public_id).toBe(link.href);
            expect(row.querySelector("input,button,select")).toBeNull();
          }
          expect(ui.saved()).toEqual(ui.original);
          vi.restoreAllMocks();
        }
      });
    }
  });
});
