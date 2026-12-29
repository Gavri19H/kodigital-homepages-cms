import { describe, it, expect } from "vitest";
import { MAP_ROWS, rowsFor, rowsForKey } from "../src/public/leadgen/look/map/index";
import { effectiveLook, oldFieldOf } from "../src/public/leadgen/look/project";
import { validateLook } from "../src/public/leadgen/look/shape";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";
import { SIGNAL_ICONS, signalSvg } from "../src/public/leadgen/dynamic/l2/shared/signal";
import { part, valuesOf, put } from "./helpers/dyn-look-p05-draw";
import { markupRecord } from "../src/public/leadgen/look/reader";
import type { LeadgenComponentNode as Node } from "../src/public/leadgen/components/content-schema";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { contrastRatioAA, resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
const base = getFunnelDesign("default-funnel");
// A1-report.md, "What was built". Soft fill and border were left at their defaults.
const dark: ThemeRecord = {
  id: "thm_a1_dark", name: "A1 Dark",
  roles: { page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF", brand_primary: "#A00101",
    accent: "#389150", success: "#0E7C3A", error: "#B23A2C" },
  extra_roles: { text_muted: "#8696A6", button_primary_bg: "#A00101" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const light: ThemeRecord = {
  ...dark, id: "thm_a1_light", name: "A1 Light",
  roles: { ...dark.roles, page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36",
    brand_primary: "#1B5FD6", accent: "#E86A10" },
  extra_roles: {},
};

const height = "size.min_height.button", letters = "text.case.button";
const pads = ["top","right","bottom","left"].map(side => "box.pad." + side + ".button");
const entryRow = (entry: string, name: string) => rowsFor(entry).find(r => r.control === entry + "/" + name)!;
const card = "answer_card", variant = "place.variant";
function see(action: string, got: unknown, wanted: unknown) {
  expect.soft(got, action + " saw " + JSON.stringify(got) + " expected " + JSON.stringify(wanted)).toEqual(wanted);
}
function defaults(name: string, value: unknown, role: string) {
  const row = entryRow("part-defaults", "buttons/" + name);
  const theme = {};
  put(theme, row.binding.path, value);
  return effectiveLook(role, {rows:[row], old:{ funnel:{theme} }});
}

// SC19's write, project and reopen cycle, starting with the real old-side presses.
function roundTrip(entry: string, name: string, path: string, value: unknown, role: string, key: string, expected?: unknown) {
  const start = part(entry, 1);
  const draft = structuredClone(start);
  put(draft, path, value);
  const row = entryRow(entry, "style/" + name);
  const action = entry + " " + name + " " + value;
  const field = oldFieldOf(row, draft);
  const target = expected ?? field?.look[key];
  see(action + " maps " + key, [row.kind, row.role, row.look.includes(key), target != null], ["look",role,true,true]);
  if (target == null || row.kind !== "look") return;
  see(action + " legacy", field?.look[key], target);
  const content = (node: unknown) => ({components:[node as Node]});
  // Start with an empty slot even when the fixture already had that choice.
  put(start, path, null);
  const before = content(start), change = content(draft);
  const out = writePartEdits(partWithoutEchoes(before,change), partLookEdits(before, change, MAP_ROWS, true));
  const saved = JSON.parse(JSON.stringify(out));
  see(action + " stored", saved.components[0].look?.[role]?.[key], target);
  const view = partReadBack(saved) as typeof before;
  see(action + " reopened", oldFieldOf(row,view.components[0])?.stored, value);
  see(action + " Save again", partLookEdits(saved,view,MAP_ROWS,true), []);
  expect.soft(partWithoutEchoes(saved,view),action + " remove echoes").toEqual(saved);
}
function options(entry: string, expected: string[]) {
  const row = entryRow(entry, "style/look");
  const choices = valuesOf(row);
  if (typeof choices === "string") throw Error(entry + " Look saw " + choices + " expected captured options");
  see(entry + " Look options", choices.map(c=>c.option).sort(), [...expected].sort());
  const mapped = new Set<unknown>();
  for (const {option,writes} of choices) {
    const write = writes.find(w => w.value != null);
    // Layout presets with no write reset the style. Column buttons use place.columns.
    if (!write) {
      see(entry + " reset " + option, option, "Icon cards");
      continue;
    }
    if (write.path === "design_overrides.columns") {
      roundTrip(entry,"answers-per-row",write.path,write.value,"answer_list","place.columns",write.value);
      continue;
    }
    roundTrip(entry,"look",write.path,write.value,card,variant);
    const old = part(entry,2);
    for (const w of writes) put(old,w.path,w.value);
    const got = oldFieldOf(row,old)?.look[variant];
    if (got != null) mapped.add(got);
  }
  see(entry + " distinct variants", mapped.size, expected.length - (entry === "part-multi-select" ? 3 : 0));
}
const pic = ["Photo with label bar","Round photo rising above","Label on the photo","Label under the photo","Small icon","Picture on the right"];
const car = ["Logo tiles","Buttons","Dropdown","List with circles"];
const yn = ["Side by side","Stacked","Big cards","Pills"];
describe("piece 1", () => {
  it("T429.1-1 P06:R7-128 Signal picker and SVG", () => {
    for (const n of [1,3,5]) {
      const key = "signal-5-" + n, svg = signalSvg(key,48)!;
      see(key, [SIGNAL_ICONS.find(i=>i.value===key)?.label, svg.match(/<rect /g)?.length, svg.match(/opacity="1"/g)?.length],
        ["Signal – " + n + " of 5",5,n]);
    }
    see("old Signal", signalSvg("signal-3",48)?.match(/<rect /g)?.length,3);
  });
  it("T429.1-3 order:83 Exact sizes and Letters project both writers", () => {
    for (const [name,role,keys,v,out] of [
      ["exact-sizes/height",card,[height],62,62], ["exact-sizes/padding",card,pads,13,13],
      ["letters","answer_text",[letters],"upper","upper"], ["letters","answer_text",[letters],"none","none"]
    ] as const) {
      const read = defaults(name,v,role);
      for (const k of keys) {
        see(name + " " + k,read[k],out);
        see(name + " indexed", rowsForKey(role,k).some(r => r.control==="part-defaults/buttons/"+name),true);
      }
      for (const bad of ["unknown",-1,null]) see(name + " refuse " + bad, defaults(name,bad,role),{});
      see(name + " action still mapped",Object.keys(defaults(name,v,role===card?"button":"button_text")).length>0,true);
    }
  });
  it("T429.1-4 order:85 Height steps", () => {
    for (const [n,step] of ["small","medium","large"].entries()) {
      see(step, defaults("height",step[0],card)[height],44+n*8);
      roundTrip("part-choice","answer-height","design_overrides.size.height",step,card,height);
    }
  });
  it("T429.1-5 order:81 button-only minimum, insets and casing", () => {
    const look = {answer_card:{[height]:64,...Object.fromEntries(pads.map(k=>[k,12]))},answer_text:{[letters]:"upper"}};
    for (const scope of ["theme","funnel","part"] as const) {
      see(scope + " answers",validateLook(look,scope),[]);
      for (const k of [height,...pads,letters]) {
        const role = k===letters?"answer_text":card;
        see(scope + " bad " + k,validateLook({[role]:{[k]:k===letters?"other":-1}},scope).length>0,true);
        see(scope + " wrong role " + k,validateLook({headline:{[k]:k===letters?"upper":12}},scope).length>0,true);
      }
    }
  });
  it("T429.1-6 P03:ST-171 Answers per row", () => {
    for(const entry of ["part-choice","part-multi-select","part-picture-answers"])
      for(const n of [1,2,3,4,5]) roundTrip(entry,"answers-per-row","design_overrides.columns",n,"answer_list","place.columns",n);
  });
  it("T429.1-8 P05:CP-A04 Icon cards remain a type, Car and Yes/No retain their choices", () => {
    const row = entryRow("part-choice","style/look");
    see("Icon cards as Look",(row.binding.valueMap ?? []).some(v=>v.option==="Icon cards"),false);
    options("part-car",car);
    options("part-yes-no",yn);
  });
  it("T429.1-9 P05:ST-210 Choice plus desktop and phone positions", () => {
    const row = entryRow("part-choice","style/look");
    see("Choice non-default looks",Object.values(row.options ?? {}).map(o=>o[variant]).sort(),["cards","list","picture_right","pills"]);
    for (const desktop of ["top","under_header","above_unit","in_card"]) for (const phone of ["top","under_header","above_unit","in_card"]) {
      const rows = rowsFor("theme-progress");
      const frame = {progress:{position:desktop},mobile:{progress_position:phone}};
      const desired = {"place.region":desktop,"place.region@phone":phone};
      const look = effectiveLook("progress_row",{rows,old:{funnel:{frame}}});
      see("position " + desktop + "/" + phone,look,desired);
      see("stored position " + desktop + "/" + phone,markupRecord({}, {progress_row:desired},rows),frame);
    }
  });
  it("T429.1-10 P05:OL-46 part-specific Look choices", () => {
    options("part-picture-answers",pic);
    options("part-multi-select",["List with tick boxes","List with circles","Picture on the right","Buttons","Pills","Icon cards","2 per row","3 per row"]);
    options("part-yes-no",yn);
    options("part-car",car);
  });
  it("T429.1-13 P09:TR-117 roundTrip covers all non-default Choice writes",()=>{
    for (const [path,stored,expected] of [
      ["answer_style.look","tall_cards","cards"],["choice_look.look","list_circles","list"],
      ["choice_look.look","picture_right","picture_right"],["choice_look.look","pills","pills"]
    ] as const) roundTrip("part-choice","look","props.dyn."+path,stored,card,variant,expected);
  });
  it("T429.1-11 P05:TR-102 Picture Look write and reopen",()=>options("part-picture-answers",pic));
  for (const record of [light,dark]) it("T429.2-14 P01:R8-187 fbc-l01-theme " + record.name + " twelve role pairs", () => {
    const { design:d, roles:r } = resolveTokens(base,{theme_id:record.id},null,record);
    const f = d.footerBar, page = d.page.backgroundColor, c = d.iconCard;
    for (const [label,ink,bg] of [
      ["headline",d.headline.color,page],["subheadline",d.subheadline.color,page],
      ["body",d.page.textColor,page],["secondary",d.page.textSecondaryColor,page],
      ["answer",c.titleColor,c.background],["picked answer",c.titleColor,c.selectedBackground],
      ["hover answer",c.titleColor,c.hoverBackground],["button",r.button_primary_text,r.button_primary_bg],
      ["footer",f.textColor,f.background],["trust",f.trustColor,f.background],["link",f.linkColor,f.background],
      ["helper",d.validation.helperColor,f.background]
    ] as const) {
      const verdict = contrastRatioAA(ink,bg);
      see(label+" "+ink+" on "+bg+" "+verdict?.ratio+" needs 4.5",verdict?.passes,true);
      see(label+" planted same ink",contrastRatioAA(bg,bg)?.passes,false);
    }
  });
});
