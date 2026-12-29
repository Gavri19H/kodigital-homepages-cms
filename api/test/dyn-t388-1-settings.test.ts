// T388. The queue order is also the index used by the settings table.
import { afterAll, beforeAll, describe, it } from "vitest";
import { world, type World } from "./helpers/dyn-t226-page";

const cases = [
  ["T388.1-1 P09:U438", "part-text"],
  ["T388.1-2 P03:U435", "part-text"],
  ["T388.1-3 P05:CAT-56", "part-text"],
  ["T388.2-4 P04:B536", "part-subheadline"],
  ["T388.2-5 P04:B537", "part-subheadline"],
  ["T388.2-6 P05:CAT-54", "part-subheadline"],
  ["T388.3-7 P05:CAT-19", "part-divider"],
  ["T388.3-8 P04:U125", "part-divider"],
  ["T388.3-9 P05:U115", "part-divider"],
  ["T388.4-10 P05:CAT-32", "part-legal"],
  ["T388.4-11 P05:B282", "part-legal"],
  ["T388.5-12 P05:CAT-10", "part-card"],
  ["T388.5-13 P03:B089", "part-card"],
  ["T388.6-14 P05:CAT-13", "part-columns"],
  ["T388.6-15 P03:U103", "part-columns"],
  ["T388.7-16 P04:B235", "part-headline"],
  ["T388.7-17 P05:CAT-28", "part-headline"],
  ["T388.8-18 P05:CAT-27", "part-group"],
  ["T388.9-19 P05:CAT-26", "part-grid"],
] as const;

import { exercise, type Setting, type Choices, type Session, start } from "./helpers/dyn-t388-settings";
const rows: Setting[] = [];
const dyn = "props.dyn.", text = dyn+"text_look.", count = dyn+"count_up";
const box = {background:"soft_box_theme_colour"};
const counting = {count_up:{}};
const titles = {Left:"start", Centre:"center", Right:"end"};
const gaps = {"Extra small":"xs", Small:"s", Medium:"m", Large:"l", "Extra large":"xl"};
const corners = {"Top right":"top_right","Top left":"top_left","Bottom right":"bottom_right","Bottom left":"bottom_left",No:null};
const toggle = {On:true, Off:false};
const order = {"Count one after another":true, "Count together":false};
const colours = {Accent:"accent", Brand:"brand_primary", Automatic:null};
const add = (n:number, id:string, path:string, measure:string, choices:Choices, preset:Record<string,unknown>={}) => {
  const [name,part]=cases[n-1]!;
  const control=part+"/"+(id.startsWith("animation/")?id:"style/"+id);
  rows.push({n,name,part,control,path,measure,choices,preset});
};
const corner = (n:number) => add(n,"more-placement/sit-on-a-corner-of-the-part-above",dyn+"corner.at","corner",corners);
const enable = (n:number) => add(n,"animation/count-up-when-shown",count,"count",toggle);
const duration = (n:number) => add(n,"animation/count-up-time",count+".seconds","seconds",{"0.6":0.6,"1.2":1.2},counting);

add(1,"font",text+"font","font",{"System sans":"system_sans",Theme:null});
add(2,"size",text+"size","size",{Small:"small",Medium:"medium",Large:"large",Role:null});
add(3,"exact-size",text+"size_px","px",{"18.5":18.5,"24":24,"":null});
add(3,"weight",text+"weight","weight",{Light:"light",Regular:"regular","Semi-bold":"semi_bold",Bold:"bold","Extra bold":"extra_bold",Black:"black",Role:null});
add(3,"background",text+"background","fill",{"Soft box in a theme colour":"soft_box_theme_colour",None:"none",Role:null});
add(3,"box-colour",text+"box_colour","boxColour",colours,{text_look:{...box,box_strength:"solid"}});
add(3,"box-strength",text+"box_strength","strength",{Solid:"solid","Light tint":null},{text_look:box});
add(3,"box-width",text+"box_width","hug",{"Hug the words":"fit_content","Part width":null},{text_look:box});
add(3,"box-shape",text+"box_shape","pill",{Pill:"pill",Box:null},{text_look:box});
enable(3);
duration(3);
add(3,"animation/count-up-from",count+".from","from",{"20":20,"55":55},counting);
add(3,"animation/several-numbers",count+".in_turn","turn",order,counting);
add(3,"animation/speed",count+".speed","speed",{Steady:"steady","Slows at the end":"slows_end"},counting);
add(3,"animation/words-appear",dyn+"text_motion.words_appear","words",{"Typed out":"typed_out","All at once":"all_once"});

enable(4);
duration(5);
add(6,"look",text+"look","sub",{"Small capitals":"small_caps",Strong:"strong","Muted line":"plain"});
add(6,"alignment","layout.align","align",titles);
add(7,"line-width",dyn+"divider_look.line_width","lineWidth",{"Short, centred":"short_centred",Full:"full"});
add(7,"height","props.size","height",{"Extra small":"xs",Small:"s",Large:"l","Extra large":"xl",Medium:null});
add(8,"animation/line-draws-in",dyn+"motion.line_draws","draw",{"From the left":"left","From the centre":"centre",No:"no"});
add(9,"line",dyn+"divider_look.line","line",{Thick:"thick",Dashed:"dashed",Thin:"thin"});
add(10,"link-decoration",dyn+"legal.decoration","underline",{None:"none",Underlined:null});
add(10,"link-colour",dyn+"legal.link_colour","link",colours);
add(11,"links",dyn+"legal.link_colour","links",{"Underlined, in brand colour":"brand_primary",Underlined:null});
add(12,"border-edge",dyn+"card_detail.edge","edge",{Left:"left",Right:"right",Top:"top",Bottom:"bottom",All:null});
corner(13);
add(14,"split","props.ratio","split",{"60 / 40":"60/40","40 / 60":"40/60","70 / 30":"70/30","50 / 50":"50/50"});
add(14,"space-between-parts","props.gap","gap",gaps);
corner(15);
enable(16);
add(17,"alignment","layout.align","align",titles);
add(17,"animation/count-up-from",count+".from","from",{"20":20,"55":55},counting);
add(17,"animation/several-numbers",count+".in_turn","turn",order,counting);
add(18,"direction","props.direction","direction",{"Side by side":"horizontal","Top to bottom":"vertical"});
add(18,"on-phones","props.mobile","mobile",{"Keep side by side":"keep",Stack:"stack"});
add(18,"space-between-parts","props.gap","gap",gaps);
add(18,"background","props.background","background",{Card:"card","Soft wash":"wash",None:null});
add(19,"columns-on-phones","props.columnsMobile","phones",{"1":1,"2":2,"3":3});
add(19,"columns-on-tablets",dyn+"tablet_columns","tablet",{"1":1,"2":2,"3":3,"4":4});
add(19,"columns-on-desktop","props.columnsDesktop","desktop",{"2":2,"3":3,"4":4,"5":5});
add(19,"space-between-tiles","props.gap","gap",gaps);

// Each piece owns its server, database and editor. Both widths run against
// the same fixture, with a clean section restored before switching widths.
const pieces = [[1,2],[3],[4,5,6],[7,8,9],[10,11],[12,13],[14,15],[16,17],[18,19]];
for (const [i,ids] of pieces.entries()) describe("piece "+(i+1),()=>{
  let w:World;
  const parts=[...new Set(ids.map(n=>cases[n-1]![1]))];
  const sessions=new Map<string,Session>();
  beforeAll(async()=>{w=await world(parts);},240_000);
  afterAll(async()=>{
    try { await Promise.all([...sessions.values()].map(s=>s.close())); }
    finally { await w?.close(); }
  },60_000);
  for (const width of [390,1280]) for (const n of ids) {
    const [name,part]=cases[n-1]!;
    it(name+" "+width,async()=>{
      const key=part+width;
      let s=sessions.get(key);
      if (!s) {
        s=await start(w,part,width);
        sessions.set(key,s);
      }
      const red:string[]=[];
      for (const r of rows.filter(r=>r.n===n)) await exercise(s,r,red);
      if (red.length) throw Error(red.join("\n"));
    }, 600_000);
  }
});
