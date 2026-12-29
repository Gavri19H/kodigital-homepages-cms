import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";

import { ROLES, lookCss, LOOK_SCOPE, type LookValues, type Looks } from "../src/public/leadgen/look/index";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

// P01-MOVES. Row 112 = PLAN-P01 S1-10 and RQ-P04-33: a page loads the script a stored movement needs. A funnel
// without a stored look keeps its list (contract I1).

const site = "moves";
const title = (question_id: string, look?: Looks) =>
  ({ type: "QuestionHeadline", question_id, props: { text: question_id }, ...(look && { look }) });
let db: SqliteDb;

beforeEach(() => {
  db = seed();
  addSite(db, site, "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 61, 1)").run(site);
  for (const [name, id] of Object.entries(SEC)) content(id, title(name));
  theme();
});
afterEach(() => db.close());

function content(section: string, ...components: object[]) {
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components }), section);
}
function theme(looks?: Looks) {
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ engine: "dyn", ...(looks && { looks }) }), FUNNEL);
}
async function visitor(): Promise<string[]> {
  const response = await leadgenPublicRouter.request(`https://${site}.example/lg`, { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" });
  expect(response.status).toBe(200);
  const names = new Map(Object.entries(LG_DYN_PACKS).map(([name, pack]) => [pack.file, name]));
  return Array.from((await response.text()).matchAll(/<script src="\/lg\/runtime\/dyn\/([^"]+)"/g), m => names.get(m[1]!) ?? "engine");
}
async function play(section: string, ...components: object[]): Promise<string[]> {
  const reply = await call(db, "POST", "/api/admin/leadgen/sections/preview", {
    section_public_id: section, content_json: { components }, theme_from: { funnel_public_id: FUNNEL },
    viewport, runtime: true, studio_play: true, play_screen: true,
  });
  expect(reply.status).toBe(200);
  const { events_html } = reply.json.preview as { events_html: string };
  return Array.from(events_html.matchAll(/<script data-lg-dyn-pack="([^"]+)"/g), m => m[1]!);
}

import { sheets } from "./helpers/dyn-t436-writers";
import { oldFieldOf } from "../src/public/leadgen/look/project";
import { motionChoices } from "../src/public/leadgen/look/motion-played";
import { readdirSync } from "node:fs";
const directory = new URL("../src/public/leadgen/look/map/", import.meta.url);
const maps = readdirSync(directory).filter(f=>/^part-.*\.json$/.test(f))
  .flatMap(f=>JSON.parse(readFileSync(new URL(f,directory),"utf8"))) as Array<Parameters<typeof oldFieldOf>[0]>;
let viewport: string;
ensureDynamicRegistered();
describe("piece 1", () => {
  for (const width of [390,1280]) {
    const suffix = width===390 ? "@phone" : "@desktop";
    it("T436.1-4 P04:ST-181 legacy entrances project and play "+width, async()=>{
      viewport=width===390?"mobile":"desktop";
      const bad:string[]=[];
      for(const row of maps.filter(r=>r.control.endsWith("/animation/how-it-appears") && !["part-popup","part-exit-offer","part-sticky","part-answer-toast"].includes(r.entry))){
        const got=oldFieldOf(row,{props:{dyn:{motion:{enter:"slide"}}}})?.look;
        if(!row.look.includes("motion.in.type")||got?.["motion.in.type"]!=="slide")bad.push(row.entry);
      }
      const look={headline:{["motion.in.type"+suffix]:"slide"}} as Looks;
      content(SEC.a,title("a",look));
      expect.soft([await visitor(),await play(SEC.a,title("a",look))].every(p=>p.includes("l5")),"Save Slide in, visitor and Play need l5").toBe(true);
      expect(bad.length,"Save legacy Slide in, no motion.in.type=slide for "+bad.join(",")).toBe(0);
    });
    it("T436.1-5 P04:CP-E72 headline X57 and desktop state projection "+width,()=>{
      const rows=maps.filter(r=>r.entry==="part-headline"&&/\/(how-it-appears|extra-wait-before-it-starts)$/.test(r.control));
      const node={props:{dyn:{motion:{enter:"pop",delay_s:1.5}}}};
      const got=Object.assign({},...rows.map(r=>oldFieldOf(r,node)?.look));
      expect.soft(got,"Read old headline Pop + 1.5 s, expected both bindings").toMatchObject({"motion.in.type":"pop","motion.in.delay_ms":1500});
      const part={headline:{"motion.in.type":"pop","motion.in.type@desktop":"slide"}} as Looks;
      for(const [place,css] of Object.entries(sheets({}, {},part))){
        expect.soft(css.includes("--lg-look-play-in-type:"+(width===390?"pop":"slide")),place+" needs responsive motion").toBe(true);
        const picked=lookCss(LOOK_SCOPE,{answer_card:{"state.picked.fill":"#123456","state.picked.fill@desktop":"#654321"}},{desktopMin:"760px",mobileMax:"490px"});
        expect.soft(picked.includes(width===390?"#123456":"#654321"),place+" needs responsive Picked").toBe(true);
      }
    });
    it("T436.1-6 P01:P01-MOVES per-screen scripts, distances and states "+width,async()=>{
      viewport=width===390?"mobile":"desktop";
      for(const [section,other] of [[SEC.a,SEC.b],[SEC.b,SEC.a]] as const){
        const part=title("moving",{headline:{["motion.out.type"+suffix]:"fade"} as LookValues});
        content(other,title("still"));content(section,part);
        const seen=[await visitor(),await play(section,part),await play(other,title("still"))].map(s=>s.filter(x=>x==="l5").length);
        expect.soft(seen,"Exit alone on "+section+" needs one player on page and only its Play").toEqual([1,1,0]);
      }
      for(const phase of ["in","out"]){
        const key="motion."+phase+".distance";
        expect.soft(motionChoices("headline",key,["own","screen"]),key+" offers own and screen").toEqual(["own","screen"]);
      }
      for(const state of ["open","focus","valid","done","busy"]){
        const css=ROLES.map(({id})=>lookCss(LOOK_SCOPE,{[id]:{["state."+state+".fill"+suffix]:"#654321"}} as Looks,{desktopMin:"760px",mobileMax:"490px"}));
        expect.soft(css.some(x=>x.includes("#654321")),state+" fill missing from every shipped role").toBe(true);
      }
    });
    it("T436.2-9 P04:ST-180 old waits survive mapping "+width,()=>{
      for(const entry of ["part-divider","part-dropdown","part-story"]){
        const row=maps.find(r=>r.entry===entry&&r.control.endsWith("/extra-wait-before-it-starts"));
        for(const seconds of [0,1.5]){
          const got=row&&oldFieldOf(row,{props:{dyn:{motion:{delay_s:seconds}}}})?.look;
          expect.soft(got?.["motion.in.delay_ms"],entry+" read "+seconds+" s as milliseconds").toBe(seconds*1000);
        }
      }
    });
  }
});

