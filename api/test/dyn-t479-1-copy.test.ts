import { describe, expect, it } from "vitest";
import { partOrder } from "../scripts/looks-copy/copy";
import { locateAll, observePair } from "../scripts/looks-copy/observe";
import { buildProposalV1 } from "../scripts/looks-copy/to-v1";
import type { CaptureCard, Inv, InvRow } from "../scripts/looks-copy/types";
import { locatePart } from "../src/admin/leadgen/looks-copy/save-plan";
import type { LookShape } from "../src/admin/leadgen/looks-copy/types";
import { LOOK_SHAPE } from "../src/public/leadgen/look/shape";
import { renderSectionComponentsVisible } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { parseHtml } from "./helpers/mini-dom";

const textBlock = (question_id: string): LeadgenComponentNode =>
  ({ type: "TextBlock", question_id, props: { role: "body", text: question_id } });

describe("piece 1", () => {
  for (const width of [390, 1280]) {
    const components = [textBlock("intro"), { ...textBlock("early"), conditional: { when: "choice", op: "eq" as const, value: true } }, textBlock("late")];
    const content = { a: { components } };
    const render = (ids: string[]) => parseHtml(renderSectionComponentsVisible(components, getFunnelDesign(), new Set(ids),
      { headline_text: "Title", subheadline_text: null, dynamicVisitor: true }));
    const page = render(["intro", "late"]);
    const card = (r: InvRow, n: string): CaptureCard => ({ n, key: n, inv: {
      rows: [r], iw: width, sw: width, ih: 800, sh: 800, htmlBg: "none", bodyBg: "none",
    } });
    const rows = () => page.querySelectorAll("[data-question-id]").map((p): InvRow => ({
      tag: "p", box: [0,0,80,30], t: "Sample", fs: "14px", anc: "lg-section[data-lg-section-id=a]",
      da: ["data-component-type", "data-lg-part"].map(k => k + "=" + p.getAttribute(k)).join(" "),
    }));

    it(`T479.1-23 P08:HO-006 conditional visitor → inventory ${width}`, () => {
      expect(render(["intro","early","late"]).querySelectorAll("[data-lg-part]").map(p => p.getAttribute("data-lg-part")))
        .toEqual(["TextBlock:0","TextBlock:1","TextBlock:2"]);
      expect(page.querySelectorAll("[data-question-id]").map(p => p.getAttribute("data-question-id"))).toEqual(["intro","late"]);
      expect([...locateAll(card(rows()[1]!, "1").inv).values()].map(l => l.partIndex), "hide early → stored position of late").toEqual([2]);
    });

    it(`T479.1-20 P01:CP-E76 copy exception after hidden text ${width}`, () => {
      const [a,b] = rows();
      const cards = [a!,a!,b!].map((r,i) => card(r, String(i)));
      const observations = cards.flatMap((c,i) => observePair(card({ ...c.inv.rows[0]!, da: "", fs: i === 2 ? "22px" : "16px" }, c.n), c, width))
        .filter(r => r.prop === "text.size");
      const { v1, issues } = buildProposalV1(observations, { funnel: "sample", shape: LOOK_SHAPE as unknown as LookShape, content, visible: () => true });
      expect(issues).toEqual([]);
      expect(v1.parts).toMatchObject([{ section:"a", partIndex:2, partType:"TextBlock", key:"text.size", value:22 }]);
      const pt = v1.parts[0]!;
      expect(locatePart({ content_json:content.a },pt.partType,pt.partIndex)?.node).toEqual(components[2]);
      expect(partOrder(v1,content,[{width,cap:{cards}}]).mismatches).toEqual([]);
    });
  }
});

import { runInNewContext } from "node:vm";
import { copyLookModule } from "../src/admin/leadgen/looks-copy/studio";
import { fakeDocument, one, type FakeNode } from "./helpers/dyn-look-s6-dom";
import { ADMIN, FUNNEL, SEC, proposal, routerFetch, seed, storedState } from "./helpers/dyn-look-s6-apply";
import { toV1 } from "../src/admin/leadgen/looks-copy/adapt";
import { propose } from "../src/admin/leadgen/looks-copy/propose";
import type { Observation } from "../src/admin/leadgen/looks-copy/types";

function row(o: Partial<Observation>): Observation {
  return {
    funnel: "f-demo",
    width: 390,
    origCard: "c01",
    oursCard: "c01",
    part: "part-x",
    el: "el-1",
    role: "part-x › title",
    prop: "type.size",
    orig: "12px",
    ours: "10px",
    ...o,
  };
}

// dyn-look-s6-copy mountPanel with the actual S6 admin router and seed.
function panel() {
  const db = seed();
  const send = routerFetch(db);
  const calls: {url:string; method:string; status:number; body:any}[] = [];
  const fetch = async (url:string, init:RequestInit) => {
    const response = await send(ADMIN+url,init);
    calls.push({url, method:init.method!, status:response.status, body:JSON.parse(String(init.body || "null"))});
    return response;
  };
  const read = () => JSON.parse(String(storedState(db).sections[0]!.content_json));
  const content = read();
  content.components.push({type:"ContinueButton",question_id:"go",props:{label:"Next",dyn:{stick:{to:"bottom"}}}});
  db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=61").run(JSON.stringify(content));
  const registered: Record<string, { mount(root: unknown, studio: unknown): void }> = {};
  const doc = fakeDocument();
  const window = { fetch, __LG_INSPECTOR__: {
    module: (key: string, impl: never) => { registered[key] = impl; },
    funnelContext: async () => ({ public_id: FUNNEL }),
  } };
  runInNewContext(copyLookModule.script, { window, document: doc, console });
  const root = doc.createElement("div");
  registered["copy-look"]!.mount(root, { state: () => ({ public_id: SEC.a, content }), draftSection: () => ({ content }) });
  const file = proposal();
  file.parts = [file.parts[2]!];
  file.theme = { headline: { "text.size": 28 } };
  file.counts = {rules:1,themeKeys:1,partKeys:1,exceptions:1,unmapped:0};
  return {root,file,read,calls,db};
}
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
async function load(root: FakeNode, file: unknown) {
  const input = one(root, "data-copy-file") as FakeNode & { files: unknown[] };
  input.files = [{ name: "proposal.json", text: async () => (typeof file === "string" ? file : JSON.stringify(file)) }];
  input.fire("change");
  await settle();
}

describe("piece 2", () => {
  for (const width of [390,1280]) {
    it(`T479.1-19 order:200 box distance stays off button and info text ${width}`, () => {
      const obs:Observation[] = [];
      for (const id of ["1","2","3"]) {
        for (const [role,prop,orig,ours] of [
          ["part-button › button+text","space.above","78px","8px"],
          ["part-button › button+text","box.height","62px","44px"],
          ["part-button › button+text","text.size","17px","14px"],
          ["part-info › info card","space.above","78px","8px"],
          ["part-info › info card text","text.size","16px","16px"],
        ] as const) obs.push(row({origCard:id,oursCard:id,role,prop,orig,ours,width}));
      }
      const v = toV1(propose(obs,{visible:()=>true}),obs,{funnel:FUNNEL,shape:LOOK_SHAPE as unknown as LookShape});
      expect(v.theme.button,JSON.stringify(v)).toMatchObject({"place.above":78,"size.height":"62px"});
      expect(v.theme.button_text).toMatchObject({"text.size":17});
      expect(v.theme.button_text).not.toHaveProperty(["place.above"]);
      expect(v.theme.info_card_text?.["text.size"]).toBe(16);
      expect(v.parts.filter(p=>p.role.endsWith("_text"))).toEqual([]);
    });

    it(`T479.1-21 P08:OL-54 import pin and Save ${width}`, async () => {
      const {root,file,read,calls} = panel();
      const button_look = {max_width_px:448,inset_px:20,fade:true};
      await load(root,{...file,buttonSettings:[{section:SEC.a,card:"c01",partType:"ContinueButton",partIndex:0,button_look}]});
      one(root,"data-copy-save").fire("click");
      await settle();
      const value = read().components[2].props.dyn.button_look;
      expect(value,`Save pin → ${JSON.stringify(value)} expected ${JSON.stringify(button_look)} HTTP ${calls.map(c=>c.status)}`).toMatchObject(button_look);
      expect(calls.some(c=>c.method==="PATCH" && c.status===200 && c.body.content_json.components[2].props.dyn.button_look)).toBe(true);
    });

    it(`T479.1-22 P08:TR-140 clone exception and unknown target ${width}`, async () => {
      const {root,file,read,calls} = panel();
      const part = file.parts[0]!;
      // The source has the same two headlines. Its public id is not a section in the destination.
      const source = SEC.a.replace(/61$/, "91");
      const copy = {...file,funnel:FUNNEL.replace(/61$/,"91"),parts:[{...part,section:source}]};
      await load(root,copy);
      one(root,"data-copy-preview","after").fire("click");
      await settle();
      one(root,"data-copy-save").fire("click");
      await settle();
      const planned = calls.filter(c=>c.body?.scope==="part").map(c=>c.body.targetId);
      expect.soft(planned,`Save copied headline → planned ${planned} expected clone ${SEC.a}`).toEqual([SEC.a]);
      expect.soft(read().components[1].look?.headline?.["text.size"],"Save clone → second headline should be 20").toBe(20);
      expect.soft(calls.some(c=>c.method==="PATCH" && c.url.endsWith(SEC.a) && c.status===200)).toBe(true);
      calls.length=0;
      await load(root,{...copy,parts:[{...copy.parts[0],partIndex:99}]});
      const save = one(root,"data-copy-save");
      if (!save.disabled) save.fire("click");
      await settle();
      expect(calls.filter(c=>c.body?.changes || /PATCH|PUT/.test(c.method)).map(c=>c.url),"unmatched part should stop before planning writes").toEqual([]);
      expect(one(root,"data-copy-message").textContent).toMatch(/missing|match|find|unknown|no |cannot/i);
    });
  }
});
