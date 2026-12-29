import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { frame } from "./helpers/dyn-t474-dyn-look-n4-client-p";
import { mount } from "./helpers/dyn-t474-dyn-l6-scale";
import { miniDocument } from "./helpers/mini-dom";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("piece 2", () => {
  for (const width of [390, 1280]) {
    for (const kind of ["dyn_sections", "dyn_counter"] as const) {
      it(`T474.1-10 P10:OL-56 ${kind} reserve and Back ${width}`, async () => {
        for (const look of [{}, { "box.visible": true }, { "box.pad.top": 4 }, { "box.visible": false }]) {
          const p = await frame(kind, look, undefined, "", width);
          const collapsed = look["box.visible"] === false;
          for (const index of [1, 2, 1, 0]) {
            await p.enter(index, index !== 0);
            const fold = p.row.style.display === "none";
            const back = !p.back.hidden && !p.wrapper.hasAttribute("data-lg-screen-hidden") && !fold;
            const wanted = index === 1 && collapsed;
            expect.soft(fold, `enter ${index} with ${JSON.stringify(look)}: folded=${fold}, expected ${wanted}`).toBe(wanted);
            expect.soft(back, `enter ${index}: Back visible=${back}, expected ${index === 2}`).toBe(index === 2);
          }
        }
      });
    }

    it(`T474.1-17 P10:R7-385 BB41 marker and arrows ${width}`, () => {
      vi.useFakeTimers();
      const p = mount(62.49, { width });
      p.enter();
      const samples = [];
      for (let t = 0; t <= 3200; t += 10) {
        if (t) vi.advanceTimersByTime(10);
        const arrows = p.root.querySelectorAll("[data-lg-dyn-scale-arrow]");
        samples.push({ t, at: p.position(), arrows: arrows.length,
          fading: arrows.some(a => Number.parseFloat(a.style.opacity ?? "1") < 1) });
      }
      const start = samples.find(s => s.at > 0)?.t;
      const end = samples.find(s => s.at >= 100)?.t;
      const fade = samples.find(s => s.fading)?.t;
      const label = p.part("pill")!.textContent;
      const seen = `start/end/fade ${start}/${end}/${fade} ms, ${samples[290]!.arrows} arrows, ${label}`;
      expect(Math.abs(Number(start)-1500) <= 50 && Math.abs(Number(end)-2500) <= 50 &&
        Math.abs(Number(end)-Number(start)-1000) <= 50 && Math.abs(Number(fade)-3000) <= 50 &&
        samples[290]!.arrows >= 2 && label === "You - 62.49" && p.labels().length === 4,
        `enter BB41: ${seen}, expected 1500/2500/3000 ±50, arrows and You - 62.49 on four bands`).toBe(true);
    });

    // fb3-inputs-frame P4.09 with every numbered slot and the real WF screen IDs.
    it(`T474.1-9 P10:R7-096 Walk-fit logo and header count ${width}`, async () => {
      const rows: {id:number;public_id:string}[] = JSON.parse(readFileSync(PROD_CONFIG_DIR+"/leadgen_sections.json","utf8"));
      const ids = Array.from({ length: 52 }, (_, i) => {
        const id = new Map([[1,119],[17,127],[35,132],[40,134],[48,136]]).get(i+1);
        return rows.find(r => r.id === id)?.public_id ?? "step-" + (i+1);
      });
      const hidden = [1,17,35,40,48].map(n => ids[n-1]!);
      const counter = { place: "header", format: "number", total: 52, start_offset: 0,
        hide_on: [...hidden, ids[5]], bar_hide_on: [...hidden, ids[6]] };
  const doc = miniDocument('<html><head></head><body><div class="lg-frame-header"><img alt="Logo"><span class="lg-frame-header-counter"></span></div>' +
    '<div data-frame-region="progress"><div data-lg-dyn-progress="dyn_counter"></div></div></body></html>');
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { __LG_DYN__: {} }));
  vi.stubGlobal("matchMedia", () => ({ matches: width < 640 }));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  const module = "../src/public/leadgen/dynamic/l6/client/progress";
  const { progressHooks } = await import(/* @vite-ignore */ module);
  const hooks = progressHooks();
  const config = { sections: ids.map(section_public_id => ({ section_public_id })), dyn: { quote: { progress: { counter } } } };
  const header = doc.querySelector(".lg-frame-header-counter")!;
  const host = doc.querySelector("[data-lg-dyn-progress]")!;
  let current = 0;
  hooks.boot({ config, current: () => current });
  for (const number of [1,5,6,7,6,5,17,35,40,48,5]) {
    current = number - 1;
    hooks.screenEnter(current, config.sections[current], doc.root);
    const logoOnly = [1,17,35,40,48].includes(number);
    const shown = header.style.display === "inline";
    const bar = !host.children[1]!.hidden;
    const observed = [shown,bar,header.getAttribute("aria-valuetext")].join("|");
    const wanted = [!logoOnly && number !== 6,!logoOnly && number !== 7,`Step ${number} of 52`].join("|");
    expect.soft(observed, `jump/back to ${number}: header/bar/count ${observed}, expected ${wanted}`).toBe(wanted);
    if (number === 5) expect(header.textContent.replace(/\s+/g, "")).toBe("5/52");
  }
    });
  }
});

import { page as linePage, curve, dots, texts } from "./helpers/dyn-t474-dyn-l6-line";
import { fixture, inspect } from "./helpers/dyn-t474-fb3-visuals";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";

describe("piece 5", () => {
  for (const width of [390,1280]) {
    it(`T474.1-5 P10:R6B-12 WF 051 start, middle and end ${width}`,()=>{
      vi.useFakeTimers();
      const {line,axis_ticks,start,end,fill}=fixture(126).props;
      const p=linePage({width});
      p.values.set(start.var,89);
      p.values.set(end.var,69);
      const host=p.add("plan",line,{start,end,axis_ticks,fill});
      p.enter();
      const path=curve(host);
      for(const t of [0,0.5,1]){
        if(t) vi.advanceTimersByTime(500);
        const fraction=1-Number(path.getAttribute("stroke-dashoffset"))/Number(path.getAttribute("pathLength"));
        const labels=texts(host);
        expect.soft(fraction,`051 frame ${t}: stroke ${fraction}, expected ${t}`).toBeCloseTo(t,2);
        expect.soft(labels.filter(x=>/^Week/.test(x)).join("|"),"week-only axis").toBe("Week 1|Week 2|Week 3|Week 4");
        expect.soft(labels.filter(x=>!/^Week/.test(x)).join("|"),"endpoint tags without numeric values").toBe("Now|After 4 weeks");
        const points=dots(host);
        expect.soft(points.length,"four weekly points").toBe(4);
        expect.soft(Number(points[0]?.getAttribute("cy"))<Number(points[3]?.getAttribute("cy")),"89 to 69 should descend").toBe(true);
        expect.soft(points[3]?.getAttribute("visibility"),"goal appears only after the last draw").toBe(t===1?"visible":"hidden");
      }
    });
    it(`T474.1-7 P10:R7-387 answer-driven projection ${width}`,()=>{
      vi.useFakeTimers();
      const p=linePage({width,formatText:s=>s.replace("{{v:finish}}","April 18")});
      p.values.set("answer:weight",92);
      p.values.set("answer:goal",74);
      p.values.set("answer:finish",Date.UTC(2027,3,18));
      const host=p.add("projection",{points:5,labels:"every",point_labels:"bubble",point_markers:"dot",
        shape:"straight",callout:{point:"last",text:"Goal {{v:finish}}"} as any},
        {start:{var:"answer:weight"},end:{var:"answer:goal"},axis_ticks:{start_label:"Now",goal_label:"{{v:finish}}",every_month:false},
          fill:{...defaultVisualProps("line").fill,seconds:4.6,curve:"linear"} as any});
      p.enter();
      const path=curve(host);
      for(const t of [0,.25,.5,.75,1]){
        if(t) vi.advanceTimersByTime(1150);
        const drawn=1-Number(path.getAttribute("stroke-dashoffset"))/Number(path.getAttribute("pathLength"));
        expect.soft(drawn,`after ${4600*t}ms saw ${drawn}, expected linear ${t}`).toBeCloseTo(t,2);
        const visible=dots(host).filter(d=>d.getAttribute("visibility")==="visible").length;
        expect.soft(visible,`frame ${t} reached dots`).toBe(1+4*t);
      }
      for (const word of ["Now","92","74","April 18","Goal"]) expect.soft(host.textContent,`after 4600ms expected ${word}`).toContain(word);
      expect.soft(host.querySelectorAll("[data-lg-dyn-line-point-bubble]").length,"expected 5 tooltips").toBe(5);
      expect.soft(host.querySelectorAll("[stroke-dasharray]").some(el=>el!==path),"expected dashed guide beside projection").toBe(true);
    });
    it(`T474.1-16 P10:R8-156 shared BMI thresholds ${width}`,()=>{
      vi.stubGlobal("innerWidth",width);
      const number=fixture(76,"NumberInputQuestion"), scale=fixture(116);
      const original=JSON.stringify(scale.props.scale.zones);
      const n=inspect(number,"part-number-input"),s=inspect(scale,"part-scale");
      const controls=(ui:typeof s)=>Object.keys(ui);
      const fields = (ui:typeof s) => ui.fields().map(e=>e.getAttribute("data-insp-field")??"");
      const nf=fields(n),sf=fields(s);
      expect.soft(nf.some(f=>/bands.*(row|upto|upper|limit)/.test(f)),"Number must not duplicate the Bands table").toBe(false);
      const shared = [nf,sf].map(list=>list.find(key=>/band.*(source|value)|values.*band|bmi-bands/.test(key)));
      expect(shared.every(Boolean),`open Number and Scale: shared Values selectors ${JSON.stringify(shared)}, expected a BMI band binding on both`).toBe(true);
      const records=[n,s].map((ui,i)=>{
        ui.edit(shared[i]!,"BMI bands");
        return ui.save();
      });
      expect(JSON.stringify(records[1]!.props.scale.zones),"binding should preserve stored zones").toBe(original);
      expect(JSON.stringify(records[0]!.props)).toContain("BMI bands");
      expect(JSON.stringify(records[1]!.props)).toContain("BMI bands");
    });
  }
});
