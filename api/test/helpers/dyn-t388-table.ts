// T388: the settings of the text, divider, legal and layout parts. A test holds at most four settings; a row with more is
// split into several tests, each with the row key in its name. (P03:B089 and P03:U103 belong to crew C.)
import { afterAll, beforeAll, describe, it } from "vitest";
import { world, type World } from "./dyn-t226-page";
import { exercise, start, type Choices, type Session, type Setting } from "./dyn-t388-settings";

const cases: readonly (readonly [number,string,string])[] = [
  [1, "T388.1-1 P09:U438", "part-text"],
  [2, "T388.1-2 P03:U435", "part-text"],
  [3, "T388.1-3 P05:CAT-56", "part-text"],
  [4, "T388.2-4 P04:B536", "part-subheadline"],
  [5, "T388.2-5 P04:B537", "part-subheadline"],
  [6, "T388.2-6 P05:CAT-54", "part-subheadline"],
  [7, "T388.3-7 P05:CAT-19", "part-divider"],
  [8, "T388.3-8 P04:U125", "part-divider"],
  [9, "T388.3-9 P05:U115", "part-divider"],
  [10, "T388.4-10 P05:CAT-32", "part-legal"],
  [11, "T388.4-11 P05:B282", "part-legal"],
  [12, "T388.5-12 P05:CAT-10", "part-card"],
  [14, "T388.6-14 P05:CAT-13", "part-columns"],
  [16, "T388.7-16 P04:B235", "part-headline"],
  [17, "T388.7-17 P05:CAT-28", "part-headline"],
  [18, "T388.8-18 P05:CAT-27", "part-group"],
  [19, "T388.9-19 P05:CAT-26", "part-grid"],
];

export const rows: Setting[] = [];
const dyn = "props.dyn.", text = dyn+"text_look.", count = dyn+"count_up";
const titles = {Left:"start", Centre:"center", Right:"end"};
const gaps = {"Extra small":"xs", Small:"s", Medium:"m", Large:"l", "Extra large":"xl"};
const toggle = {On:true, Off:false};
const order = {"Count one after another":true, "Count together":false};
const colours = {Accent:"accent", Brand:"brand_primary", Automatic:null};
const softBox:[string,string]=["style/background","Soft box in a theme colour"];
const counting:[string,string]=["animation/count-up-when-shown","On"];
const add = (n:number, id:string, path:string, measure:string, choices:Choices, by:[string,string][]=[], popup=false) => {
  const [,name,part]=cases.find(c=>c[0]===n)!;
  const control=part+"/"+(id.startsWith("animation/")?id:"style/"+id);
  rows.push({n,name,part,control,path,measure,choices,by,popup});
};
const enable = (n:number) => add(n,"animation/count-up-when-shown",count,"count",toggle);
const duration = (n:number) => add(n,"animation/count-up-time",count+".seconds","seconds",{"0.6":0.6,"1.2":1.2},[counting]);

add(1,"font",text+"font","font",{"System sans":"system_sans",Theme:null});
add(2,"size",text+"size","size",{Small:"small",Medium:"medium",Large:"large",Role:null});
add(3,"exact-size",text+"size_px","px",{"18.5":18.5,"24":24,"":null});
add(3,"weight",text+"weight","weight",{Light:"light",Regular:"regular","Semi-bold":"semi_bold",Bold:"bold","Extra bold":"extra_bold",Black:"black",Role:null});
add(3,"background",text+"background","fill",{"Soft box in a theme colour":"soft_box_theme_colour",None:"none",Role:null});
add(3,"box-colour",text+"box_colour","boxColour",colours,[softBox,["style/box-strength","Solid"]]);
add(3,"box-strength",text+"box_strength","strength",{Solid:"solid","Light tint":null},[softBox]);
add(3,"box-width",text+"box_width","hug",{"Hug the words":"fit_content","Part width":null},[softBox]);
add(3,"box-shape",text+"box_shape","pill",{Pill:"pill",Box:null},[softBox]);
enable(3);
duration(3);
add(3,"animation/count-up-from",count+".from","from",{"20":20,"55":55},[counting]);
add(3,"animation/several-numbers",count+".in_turn","turn",order,[counting]);
add(3,"animation/speed",count+".speed","speed",{Steady:"steady","Slows at the end":"slows_end"},[counting]);
add(3,"animation/words-appear",dyn+"text_motion.words_appear","words",{"Typed out":"typed_out","All at once":"all_once"});

enable(4);
duration(5);
add(6,"look",text+"look","sub",{"Small capitals":"small_caps",Strong:"strong","Muted line":"plain"});
add(6,"alignment","layout.align","align",titles);
add(7,"line-width",dyn+"divider_look.line_width","lineWidth",{"Short, centred":"short_centred",Full:"full"});
add(7,"height","props.size","height",{"Extra small":"xs",Small:"s",Large:"l","Extra large":"xl",Medium:null});
add(8,"animation/line-draws-in",dyn+"motion.line_draws","draw",{"From the left":"left","From the centre":"centre",No:"no"});
add(9,"line",dyn+"divider_look.line","line",{Thick:"thick",Dashed:"dashed",Thin:"thin"});
// S0's ruling: the panel names what is drawn. An ordinary link stands without a line, a link that opens a pop-up with one.
add(10,"link-decoration",dyn+"legal.decoration","underline",{None:"none",Underlined:"underlined"});
add(10,"link-decoration",dyn+"legal.decoration","underline",{None:"none",Underlined:"underlined"},[],true);
add(10,"link-colour",dyn+"legal.link_colour","link",colours);
add(11,"links",dyn+"legal.link_colour","links",{"Underlined, in brand colour":"brand_primary",Underlined:"underlined"});
add(12,"border-edge",dyn+"card_detail.edge","edge",{Left:"left",Right:"right",Top:"top",Bottom:"bottom",All:null});
add(14,"split","props.ratio","split",{"60 / 40":"60/40","40 / 60":"40/60","70 / 30":"70/30","50 / 50":"50/50"});
add(14,"space-between-parts","props.gap","gap",gaps);
enable(16);
add(17,"alignment","layout.align","align",titles);
add(17,"animation/count-up-from",count+".from","from",{"20":20,"55":55},[counting]);
add(17,"animation/several-numbers",count+".in_turn","turn",order,[counting]);
add(18,"direction","props.direction","direction",{"Side by side":"horizontal","Top to bottom":"vertical"});
add(18,"on-phones","props.mobile","mobile",{"Keep side by side":"keep",Stack:"stack"});
add(18,"space-between-parts","props.gap","gap",gaps);
add(18,"background","props.background","background",{Card:"card","Soft wash":"wash",None:null});
add(19,"columns-on-phones","props.columnsMobile","phones",{"1":1,"2":2,"3":3});
add(19,"columns-on-tablets",dyn+"tablet_columns","tablet",{"1":1,"2":2,"3":3,"4":4});
add(19,"columns-on-desktop","props.columnsDesktop","desktop",{"2":2,"3":3,"4":4,"5":5});
add(19,"space-between-tiles","props.gap","gap",gaps);

type Test=[n:number, words:string, measures?:string[]];
/** One file per group and width, each with a world of its own. */
const groups:Record<string,Test[]>={
  text: [[1,"font"],[2,"size"],[8,"line draws in"]],
  letters: [[3,"letters",["px","weight","fill"]]],
  box: [[3,"box",["strength","hug","pill"]],[11,"links"]],
  "box-colour": [[3,"box colour",["boxColour"]]],
  count: [[3,"count up",["count","seconds","from"]]],
  words: [[3,"count and words",["turn","speed","words"]]],
  subheadline: [[5,"time"],[6,"look and alignment"]],
  headline: [[17,"alignment and count up"]],
  switches: [[4,"count up"],[16,"count up"],[12,"border edge"]],
  divider: [[7,"width and height"],[9,"line"]],
  links: [[10,"decoration",["underline"]],[14,"split and space"]],
  "link-colour": [[10,"link colour",["link"]]],
  group: [[18,"direction, phones, space, background"]],
  "grid-small": [[19,"phones and tablets",["phones","tablet"]]],
  "grid-wide": [[19,"desktop and space",["desktop","gap"]]],
};
export const t388 = (group:string, width:390|1280) => describe.sequential(width+"px",()=>{
  const tests=groups[group]!.map(([n,words,measures])=>({words,rows:rows.filter(r=>r.n===n&&(!measures||measures.includes(r.measure)))}));
  let w:World;
  const sessions=new Map<string,Session>();
  beforeAll(async()=>{w=await world([...new Set(tests.map(t=>t.rows[0]!.part))]);},600_000);
  afterAll(async()=>{
    try { await Promise.all([...sessions.values()].map(s=>s.close())); }
    finally { await w?.close(); }
  },60_000);
  for (const t of tests) {
    const {name,part}=t.rows[0]!;
    it(name+" "+t.words+" "+width,async()=>{
      let s=sessions.get(part);
      if (!s) sessions.set(part,s=await start(w,part,width));
      const red:string[]=[];
      for (const r of t.rows) await exercise(s,r,red);
      if (red.length) throw Error(red.join("\n"));
    },600_000);
  }
});
