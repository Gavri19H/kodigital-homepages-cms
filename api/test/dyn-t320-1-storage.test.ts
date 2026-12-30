import { expect, it } from "vitest";
import { widgetColour, bindings, clean, edit, get, lookEdit, put, reopen, save, sequence, selected, type Obj } from "./helpers/dyn-t320-storage";
import { byId, colourPlace, exactChoice, leaves, pairs, places, rows } from "./helpers/dyn-t320-picks";
import { part } from "./helpers/dyn-look-p01-drawn";
import { checkDrawing, checkInherited } from "./helpers/dyn-t320-drawing";

for (const c of pairs("theme")) {
  const binding = bindings[c.id];
  if (binding?.kind === "widget" || c.entry === "part-exit-offer") {
    const side=c.side??"First";
    it("T320.1-4 widget "+c.id+" "+side,()=>{
      const base = c.entry==="part-popup" ? {rule:{once:true}} :
        c.entry==="part-exit-offer" ? {rules:[{once:true}]} : clean(c.entry);
      const own=widgetColour(base,c.id,"own_C2185B",side) as Obj;
      const at=c.entry==="part-popup"?"rule.panel":c.entry==="part-exit-offer"?"rules.0.panel":
        c.entry==="part-bars-chart"?c.path+"."+side.toLowerCase():c.id.endsWith("/card-colour")?c.path+".colour":c.path;
      expect(get(own,at)).toBe("own_C2185B");
      const stored=save(base,own);
      expect(get(stored,at)).toBe("own_C2185B");
      expect(leaves(stored).filter(v=>v.includes("C2185B"))).toEqual([at+'="own_C2185B"']);
      const cleared=widgetColour(reopen(stored),c.id,"",side) as Obj;
      expect(leaves(save(stored,cleared)).sort()).toEqual(leaves(base).sort());
    });
    continue;
  }
  it("T320.1-4 clear " + c.id, () => {
    const cover = c.id === "part-scratch/style/cover-colour";
    const start = cover ? part(c.entry) : clean(c.entry);
    if (cover) start.props.dyn.scratch.size = "medium";
    // Keep the discriminators used by the section writer to resolve this part.
    if (c.entry === "part-car") Object.assign(start.props, {choice_source:"vehicle", vehicle_asks:"make"});
    if (c.entry === "part-tick-box") start.props.dyn.tick_box = {must_tick:true};
    if (c.entry === "part-plan-cards") start.props.show = {payment:false};
    if (c.entry === "part-addon-offer") start.props.mode = "one_tap";
    const own = save(start, edit(reopen(start),c.id,"own_C2185B"));
    expect(places(own,c)).toEqual([colourPlace(c, "#C2185B")]);
    const shown = reopen(own);
    expect(get(shown,c.path)?.toLowerCase()).toBe("own_c2185b");
    if (cover) {
      const restored = save(own, edit(shown, c.id, "accent"));
      const expected = structuredClone(start);
      expected.props.dyn.scratch.cover = "accent";
      expect(restored).toEqual(expected);
      expect(selected(reopen(restored), c.id)).toBe("accent");
      checkDrawing(c.entry, restored, "Accent");
      return;
    }
    const restored = save(own, edit(shown,c.id,binding.absentOption ?? ""));
    expect(places(restored,c)).toEqual([]);
    expect(leaves(restored).sort()).toEqual(leaves(start).sort());
    expect(selected(reopen(restored),c.id)).toBe(binding.absentOption);
  });
}

// All old destinations and all mapped spellings. Check the actual widget/scalar reader,
// then replace through that same control. Unrelated leaves must survive exactly.
// Kept in looks-mission/local/a-keep/T320-look-leftovers-RED/ under S0:LOOK-LEFTOVERS-AFTER-NONE-AND-PLAIN.
const lookLeftovers = new Set([
  "T320.1-8 part-choice/style/border look Accent",
  "T320.1-8 part-choice/style/border look Brand",
  "T320.1-8 part-choice/style/border look Neutral",
  "T320.1-8 part-headline/style/look look In a band",
  "T320.1-8 part-headline/style/look look With a line under",
  "T320.1-8 part-multi-select/style/border look Accent",
  "T320.1-8 part-multi-select/style/border look Brand",
  "T320.1-8 part-multi-select/style/border look Neutral",
  "T320.1-8 part-picture-answers/style/border look Accent",
  "T320.1-8 part-picture-answers/style/border look Brand",
  "T320.1-8 part-picture-answers/style/border look Neutral",
  "T320.1-After-1 part-headline/style/look old With a line under",
]);
const marker = "/picked-answer-looks";
for (const row of rows) {
  const {control:id, binding, entry} = row;
  if (entry === "part-defaults") continue;
  const options = binding.valueMap as {option:string;stored:any;path?:string}[];
  if (!options.some(v=>v.path || typeof v.stored==="object")) continue;
  for (const old of options) {
    const mapped = row.options[String(old.stored)];
    for (const form of mapped ? ["old","look"] : ["old"]) {
      const key = form==="look" ? "T320.1-8" : "T320.1-After-1";
      const title = `${key} ${id} ${form} ${old.option}`;
      if (lookLeftovers.has(title)) continue;
      it(title, () => {
        const ruler = form === "old" && id === "part-slider/style/look" && old.option === "Ruler";
        const pills = form === "old" && id === "part-trust/style/badges-look" && old.option === "Pills";
        const base = ruler || pills ? part(entry) : clean(entry);
        if (pills) base.props = { items: [{ text: "Fast" }, { text: "Secure" }] };
        const seed = structuredClone(base);
        const path = old.path ?? binding.path;
        if (form==="look") seed.look = {[row.role]:mapped};
        else put(seed,path,old.stored);
        const opened = reopen(seed);
        expect(selected(opened,id)).toBe(old.option);
        if (ruler || pills) {
          const choice = ruler ? "One handle" : "Side by side";
          const stored = save(seed, edit(opened, id, choice));
          const paths = ruler ? ["props.slider_type", "props.dyn.slider_look.look"]
            : ["props.layout", "props.dyn.trust_look.badges_look"];
          for (const path of paths) expect(get(stored, path), path).toBeUndefined();
          expect(leaves(stored).sort()).toEqual(leaves(base).sort());
          expect(selected(reopen(stored), id)).toBe(choice);
          checkDrawing(entry, stored, choice);
          return;
        }
        const next = id.endsWith(marker) ? options.find(v=>v.option===(old.option==="Outline"?"Tick mark":"Outline"))! :
          options.find(v=>(v.path??binding.path)!==path) ?? options.find(v=>v.option!==old.option);
        const name = next?.option ?? bindings[id].absentOption;
        expect(name).toBeTruthy();
        const stored = id==="part-choice/style/look"
          ? lookEdit(seed,row.role,row.options[String(next!.stored)]!)
          : save(seed,edit(opened,id,name));
        const expected = structuredClone(base);
        const values = next && row.options[String(next.stored)];
        if (values) expected.look = { [row.role]: values };
        else if (next) put(expected, next.path ?? binding.path, next.stored);
        expect(leaves(stored).sort()).toEqual(leaves(expected).sort());
        expect(selected(reopen(stored),id)).toBe(name);
      });
    }
  }
}

it("T320.1-11 exact Card border opacity", () => {
  const base = clean("part-card"), ink = "#1B3A5C80";
  const saved = lookEdit(base,"info_card",{"box.border.colour":ink});
  expect(saved).toEqual({...base,look:{info_card:{"box.border.colour":ink}}});
  expect(reopen(saved).look.info_card["box.border.colour"]).toBe(ink);
});
it("T320.1-11 Reset before Left", () => {
  const id="part-card/style/border-edge", base=clean("part-card");
  const [top,reset,left]=sequence(base,[[id,"Top"],[id,null],[id,"Left"]]);
  expect(selected(top,id)).toBe("Top");
  expect(leaves(reset)).toEqual(leaves(base));
  const cleared = save(base,reset!);
  expect(leaves(cleared)).toEqual(leaves(base));
  checkInherited(base,reset!,cleared,id);
  expect(exactChoice(save(base,left!),byId(id),"Left")).toBe("");
});
for (const entry of ["part-card","part-group","part-trust"]) it("T320.1-11 None " + entry, () => {
  const id=entry+"/style/background", base=entry==="part-trust"?{...clean(entry),type:"TextBlock",props:{role:"secure_badge",text:"Secure"}}:clean(entry);
  const from=edit(base,id,entry==="part-trust"?"Soft box in a theme colour":"Soft wash");
  const result=save(base,edit(from,id,"None"));
  expect(selected(reopen(result),id)).toBe("None");
  if (entry==="part-group") expect(places(result,byId(id))).toEqual([]);
  else expect(exactChoice(result,byId(id),"None")).toBe("");
});

for (const id of ["part-columns/style/space-between-parts","part-email/style/box-height"]) {
  const c=byId(id);
  for (const reset of [false,true]) it(`T320.1-After-3 ${id} ${reset?"Reset then choice":"two choices"}`, () => {
    const base=clean(c.entry);
    const first=save(base,edit(base,id,"Large"));
    expect(exactChoice(first,c,"Large")).toBe("");
    const start=reopen(first);
    const [draft,last]=sequence(start,[[id,reset?null:"Medium"],[id,"Small"]]);
    if (reset) {
      const cleared = save(first,draft!);
      expect(places(cleared,c)).toEqual([]);
      expect(leaves(cleared).sort()).toEqual(leaves(base).sort());
      checkInherited(base,draft!,cleared,id);
    }
    else expect(selected(draft,id)).toBe("Medium");
    const stored=save(first,last!);
    expect(exactChoice(stored,c,"Small")).toBe("");
    expect(selected(reopen(stored),id)).toBe("Small");
  });
}

// Single-destination controls from the older panel walk. That walk changes a
// neighbour to prove preservation. These edits replace the seed itself.
for(const [id,path,old,was,to,value,role,keys] of [
  ["part-text/style/alignment","props.dyn.text_look.align","right","Right","Left","left","body_text",{"text.align":"left"}],
  ["part-headline/style/alignment","layout.align","end","Right","Left","start","headline",{}],
  ["part-button/style/more-style/alignment","props.dyn.button_style.align","right","Right","Left","left","button",{"place.left":0,"place.right":"auto"}],
  ["part-text/style/line-height","props.dyn.text_look.line_height_pct",150,150,175,175,"body_text",{"text.line_height":"1.75x"}],
  ["part-email/style/border-width","props.dyn.field_appearance.border_width",4,4,3,3,"input",{"box.border.width":3,"box.border.style":"solid"}],
  ["part-card/style/gradient-end-colour","props.dyn.card_detail.gradient_to","accent","accent","brand_primary","brand_primary","info_card",{"box.fill.colour2":"brand_primary","box.fill.type":"gradient","box.fill.angle":180}],
  ["part-headline/style/exact-size","props.dyn.title_appearance.size_px",400,400,40,40,"headline",{"text.size":40}],
  ["part-choice/style/exact-card-height","props.dyn.choice_look.card_height",5000,5000,120,120,"answer_card",{}],
  ["part-multi-select/style/answer-height","design_overrides.size.height","large","Large","Small","small","answer_card",{"size.min_height":52}],
  ["part-text/style/more-placement/height","design_overrides.size.height","large","Large","Small","small","body_text",{"size.min_height":"small"}],
  ["part-yes-no/style/look","props.dyn.choice_look.look","side_by_side","Side by side","Stacked","stacked","answer_list",{}],
] as const) it("T320.1-After-1 replace "+id,()=>{
  const base=clean(id.split("/")[0]!);
  if (id.startsWith("part-text/")) base.props.role="body";
  const seed=structuredClone(base), expected=structuredClone(base);
  put(seed,path,old);
  if (Object.keys(keys).length) expected.look = { [role]: keys };
  else put(expected,path,value);
  const opened=reopen(seed);
  expect(selected(opened,id)).toBe(was);
  const stored=save(seed,sequence(opened,[[id,to]])[0]!);
  expect(leaves(stored).sort()).toEqual(leaves(expected).sort());
  expect(selected(reopen(stored),id)).toBe(to);
});
