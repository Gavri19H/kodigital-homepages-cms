import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { ROLES, declareElements } from "../src/public/leadgen/look/roles";
import { MAP_ROWS } from "../src/public/leadgen/look/map";
import { validateLook, type LookValue } from "../src/public/leadgen/look/shape";
import { lookCss } from "../src/public/leadgen/look/index";
import { phaseKeys } from "../scripts/dyn-look/check7";
import { parts as inputs } from "./helpers/dyn-look-check7-inputs";
import { parts as charts } from "./helpers/dyn-look-check7-charts";
import { parts as indicators } from "./helpers/dyn-look-check7-indicators";
import { parts as surfaces } from "./helpers/dyn-look-check7-surfaces";
import { drawPlace, PLACES, saveLook, setup, teardown } from "./helpers/dyn-look-check7-pages";
import { oldFieldOf } from "../src/public/leadgen/look/project";
import { shownField } from "../src/public/leadgen/look/write-through";
import { put } from "./helpers/dyn-look-p01-drawn";

const entries = Object.keys({...inputs,...charts,...indicators,...surfaces});
const failure = (press: string, misses: string[], expected: string) => {
  expect(misses.length, press + " found " + misses.length + " [" + misses.slice(0,5).join(", ") + "], expected " + expected).toBe(0);
};
const panels = () => ROLES.map(role => ({role, tabs:lookPanelRole(role.id, MAP_ROWS, "theme").tabs}));
describe("piece 2", () => {
  it("T434.1-7 P01:OM2-02 write each theme and funnel-theme control through its look and reopen", async () => {
    const missing: string[] = [];
    const rows = MAP_ROWS.filter(r => r.kind === "look" && (r.binding.owner==="theme" || r.binding.owner==="funnel-theme"));
    for (const row of rows) {
      const options = [...Object.keys(row.options), ...row.binding.valueMap.map(v => v.stored), 12, 400, "12px", "own_123456", "brand_primary", "#125678", true];
      let selected: unknown;
      const ok = options.some(value => {
        const record = {};
        put(record,row.binding.path,value);
        const look = oldFieldOf(row,record)?.look;
        if (!look || !Object.keys(look).length || validateLook({[row.role]:look},"funnel").length) return false;
        const shown = shownField(row,{}, {[row.role]:look});
        if (!shown || shown.path !== row.binding.path) return false;
        const reopened = {};
        put(reopened,shown.path,shown.stored);
        selected = shown.stored;
        return JSON.stringify(oldFieldOf(row,reopened)?.look) === JSON.stringify(look);
      });
      if (!ok) missing.push(row.control);
      else {
        const old = {};
        put(old,row.binding.path,selected);
        const expected = oldFieldOf(row,old)!.look;
        const opened = await throughRoute(old, row.role, expected);
        if (!opened.written || JSON.stringify(oldFieldOf(row,opened.view)?.look) !== JSON.stringify(expected))
          missing.push(row.control + (opened.written ? " read" : " write "+opened.status));
      }
    }
    failure("Edit then read the mapped controls",missing,"every theme row to round trip");
    expect(rows.length).toBeGreaterThanOrEqual(25);
  });

  it("T434.2-15 P01:OM-09 classify each element at every applicable state and width", () => {
    const missing: string[] = [];
    for (const {role,tabs} of panels()) {
      const available = [...tabs,...lookPanelRole(role.id).tabs,...lookPanelRole(role.id, MAP_ROWS,"funnel").tabs];
      const offered = new Set(available.flatMap(t => t.keys.map(k => k.key)));
      const presets = MAP_ROWS.filter(r => r.role === role.id && r.look_kind === "preset");
      const keys = phaseKeys(role).keys;
      for (const el of role.elements) {
        for (const key of keys) for (const width of ["phone","desktop"]) {
          const exact = key.replace(/@(phone|desktop)$/, "");
          const capability = offered.has(exact) || offered.has(exact+"@"+width) ? "YES"
            : presets.some(r => r.look.some(k => k === exact)) ? "PRESET" : "NO";
          if (capability === "NO") missing.push([el.part,role.id,exact,width].join("/"));
        }
      }
    }
    failure("Open Check 7 settings",missing,"no unapproved NO cells");
  });

  it("T434.2-16 P01:CRB-097 open former N4 omissions, store the choices and draw each setting", () => {
    const all = panels().flatMap(({role,tabs}) => tabs.flatMap(t => t.keys.map(k => ({role,...k}))));
    const missed: string[] = [];
    for (const pattern of [/^state\.open\./,/\.aspect_ratio$/, /fade/, /^place\.anchor$/, /state\..+\.effect$/, /^place\.variant$/]) {
      const matches = all.filter(k => pattern.test(k.key));
      if (!matches.length) missed.push(pattern.source);
      for (const {role,key,control} of matches) {
        const choices: LookValue[] = control.kind === "select" ? [...control.options] : control.kind === "colour" ? ["accent"]
          : control.kind === "toggle" ? [true] : control.kind === "number" ? [control.max] : ["1:1"];
        if (key.endsWith(".effect") && choices.filter(c => c !== "none").length < 9) missed.push(key+" "+choices.length);
        for (const value of choices) {
          const looks = {[role.id]:{[key]:value}};
          const bp = {desktopMin:"760px",mobileMax:"490px"};
          if (validateLook(looks,"theme").length || lookCss(".root",looks,bp) === lookCss(".root",{},bp))
            missed.push(role.id+" "+key+"="+value);
        }
      }
    }
    failure("Open, write and draw",missed,"all N4 options");
  });

  it("T434.2-17 P01:CP-E10 join frozen and Check 7 elements with no unexplained gaps", () => {
    const missing = entries.filter(entry => !declareElements(entry).length);
    const file = ["roles-closure.tsv","scripts/dyn-look/roles-closure.tsv","test/fixtures/roles-closure.tsv","src/public/leadgen/look/roles-closure.tsv"].find(p => existsSync(p));
    if (!file) missing.push("roles-closure.tsv");
    else {
      const [head,...rows] = readFileSync(file,"utf8").trim().split(/\r?\n/);
      const cols = head!.toLowerCase().split("\t");
      const role = cols.indexOf("role"), reason = cols.findIndex(c => /reason/.test(c));
      for (const line of rows) {
        const cells = line.split("\t");
        if (!ROLES.some(r => r.id === cells[role]) && !cells[reason]?.trim()) missing.push(line);
      }
      if (!rows.length) missing.push("empty inventory");
    }
    failure("Match DOM inventory",missing,"an assigned role or exclusion reason");
  });
  it("T434.2-18 P01:TR-059 every reference kind resolves to an element", () => {
    const missing = ROLES.filter(r => !r.elements.length || !r.elements.every(e => e.selector && e.part)).map(r => String(r.id));
    failure("Resolve SC11 role selectors",missing,"concrete elements for every role");
  });

  it("T434.2-19 P01:OL-49 plant a narrower step without moving either limit in the L1 table", async () => {
    // Capture the existing L1 test registration, execute just its compatibility
    // assertion against the clean file, then against the mutated file.
    const checks: Array<() => void> = [];
    const register = Object.assign((name:string, cb:()=>void) => {
      if (name.startsWith("v2 = v1")) checks.push(cb);
    }, {skipIf:()=>()=>{},each:()=>()=>{}});
    let planted = false;
    vi.doMock("vitest", () => ({expect, it:register, describe:(name:string,cb:()=>void) => {
      if (name === "shape file and constants") cb();
    }}));
    vi.doMock("node:fs",async importOriginal => {
      const fs = await importOriginal<typeof import("node:fs")>();
      return {...fs,readFileSync:(file:string,encoding:"utf8") => {
        const raw = fs.readFileSync(file,encoding);
        if (!planted || !String(file).endsWith("shape.v2.json")) return raw;
        const copy = JSON.parse(raw);
        copy.values["text.weight"].step = 200;
        return JSON.stringify(copy);
      }};
    });
    try {
      await import("./dyn-look-l1-shape.test");
      expect(checks).toHaveLength(1);
      checks[0]!();
      planted = true;
      vi.resetModules();
      await import("./dyn-look-l1-shape.test");
      expect(checks).toHaveLength(2);
      expect(checks[1], "L1 accepted text.weight step 200 with unchanged bounds, expected refusal").toThrow(/text.weight/);
    } finally {vi.doUnmock("node:fs"); vi.doUnmock("vitest");}
  });

  it("T434.2-20 P01:CP-P02 route part style and animation through shared look declarations", () => {
    const unmapped = MAP_ROWS.filter(r => r.entry.startsWith("part-") && /\/(style|animation)\//.test(r.control)
      && !["behaviour","content"].includes(r.kind) && (!r.look.length || !r.role));
    failure("Read part look map", unmapped.map(r=>r.control),"shared look destinations");
  });
});

import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";
import { isDeepStrictEqual } from "node:util";
// B4's inverse mapping alone passes on START. Exercise the real theme
// projection too, keeping the saved theme fixed across both requests.
async function throughRoute(old: object, role: string, expected: object) {
  const db = seed(), { kv, store } = makeKvStub();
  try {
    Object.assign(kv,{list:async()=>({keys:[],list_complete:true})});
    const sample = {
      id:"sample",name:"Sample",
      roles:{brand_primary:"#123456",accent:"#DD6611",page_bg:"#FFFFFF",card:"#F4F3F0",text:"#112233",success:"#007733",error:"#AA3322"},
      typography:{headline_font:"Inter",body_font:"Inter",base_px:16},
      controls:{field_height:"medium",button_size:"m",corners:"rounded"},
    };
    store.set(LEADGEN_THEMES_KV_KEY,JSON.stringify({sample}));
    const url = "/api/admin/leadgen/funnels/"+FUNNEL+"/theme";
    const set = (own:object) => db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?")
      .run(JSON.stringify({theme_id:"sample",engine:"dyn",...own}),FUNNEL);
    const request = async (init:RequestInit) => {
      const {ctx,promises}=ctxCapture();
      Object.assign(ctx,{exports:{PublicPage:{purgeTags:async()=>({success:true})}}});
      const res=await admin.request(url,init,{...env(db),CACHE:kv},ctx);
      await Promise.all(promises);
      return res;
    };
    set({looks:{body_text:{"text.size":19}}});
    const saved=await request({method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({theme_json:{theme_id:"sample",...old}})});
    const data=JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(FUNNEL) as {theme_json:string}).theme_json);
    const written=saved.ok && Object.entries(expected).every(([key,v])=>isDeepStrictEqual(data.looks?.[role]?.[key],v));
    set({looks:{[role]:expected}});
    const response=await request({});
    const opened=await response.json() as {theme?:object,own?:object};
    return {written,status:saved.status,view:{...opened.theme,...opened.own}};
  } finally {db.close();}
}

describe("piece 4",()=>{
  afterAll(async()=>{await teardown();});
  for(const width of [390,1280]) it("T434.1-13 P08:CP-P09 save every role and draw the same value in four documents "+width,async()=>{
    const h=await setup(), missing:string[]=[];
    const suffix=width===390?"@phone":"@desktop";
    for(const {role,tabs} of panels()){
      if(tabs.length!==6) missing.push(role.id+" "+tabs.length+" tabs");
      const keys=tabs.flatMap(t=>t.keys.map(k=>k.key));
      if(role.id==="pinned_bar") for(const phase of ["in","out"]) {
        if(keys.filter(k=>k.startsWith("motion."+phase+".")).length<5) missing.push(role.id+" "+phase);
      }
      const key="box.fill.colour"+suffix, colour="#784B92";
      const record=await saveLook(h,role.id,{[key]:colour});
      if(typeof record==="string"){missing.push(role.id+" "+record);continue;}
      for(const place of PLACES) {
        const html=await drawPlace(h,place,record,role.id);
        if(!html.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi)?.some(css=>css.toLowerCase().includes(colour.toLowerCase())))
          missing.push(role.id+" "+place+" missing "+key);
      }
    }
    failure("Save a width-specific theme look",missing,"six tabs, motion and four drawings per role");
  },120_000);
});

// Enumerate actual entry bindings. A repeated label alone is insufficient:
// compare the shared field and its stored choices, not the translated words.
describe("piece 5",()=>{
  it("T434.2-21 P01:R8-170 share answer, chart and picture abilities across entries",()=>{
    const problems:string[]=[];
    const abilities = {
      picked:/answer_motion\.picked|when-an-answer-is-picked/,
      shake:/answer_motion\.wrong|when-the-answer-is-wrong/,
      shuffle:/shuffle|random.order/,
      earlier:/earlier.answer|previous.answer|answer.source/,
      curve:/fill\.curve|fill.speed.curve/,
      cutout:/cut.?out|remove.background/,
    };
    for(const [name,pattern] of Object.entries(abilities)){
      const rows=MAP_ROWS.filter(r=>r.entry.startsWith("part-") && pattern.test(r.control+" "+r.binding.path));
      const paths=new Set(rows.map(r=>r.binding.path));
      if(new Set(rows.map(r=>r.entry)).size<2 || paths.size!==1 || !rows[0]?.binding.path)
        problems.push(name+" "+rows.length+" entries "+[...paths].join("/"));
      for(const row of rows) {
        const values=(i:number)=>rows[i]!.binding.valueMap.map(v=>v.stored);
        if(!isDeepStrictEqual(values(0),row.binding.valueMap.map(v=>v.stored))) problems.push(name+" "+row.entry+" choices");
      }
    }
    failure("Compare reusable settings on answer cards, charts and images",problems,"one shared binding and value set for each ability");
  });
});
