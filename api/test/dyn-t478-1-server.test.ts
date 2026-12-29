import { describe, it, expect, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { LOOK_VERSION } from "../src/admin/leadgen/record-etag";
import { ADMIN, FUNNEL, routerFetch, seed } from "./helpers/dyn-look-s6-apply";

describe("piece 2", () => {
  it("T478.1-13 order:23 keep deleted references only in identical Flow rows", async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    const db = createDb(), environment = env(db);
    try {
const api = "/api/admin/leadgen";
const routes = { flow: api + "/dyn/l12/flow?quote_id=1", progress: api + "/dyn/l6/progress?quote=1" };
const funnel = mintPublicId("funnel");
const intro = mintPublicId("section"), details = mintPublicId("section"), summary = mintPublicId("section");
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Screen settings', 'quote_funnel', '[]')")
      .run(mintPublicId("quote"));
    db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, ?, 1, 'Walk', 'active')")
      .run(funnel);
    await markNewerEngine(db); // CR-S2-8: the Flow and progress areas (quote settings) are newer-engine features
    db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)").run(mintPublicId("funnel_variant"));
    const sections = [[intro, "Intro"], [details, "Details"], [summary, "Summary"]] as const;
    for (const [index, [publicId, name]] of sections.entries()) {
      const field = ["goal", "pace", "later"][index]!;
      const question = { type: "ButtonAnswerGroup", question_id: "q_" + field, question_key: field, internal_field: field,
        answer_type: "enum", props: { label: name + " question" },
        choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }] };
      db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
        VALUES (?, ?, ?, 'quote_funnel', 'life', ?, ?)`).run(index + 1, publicId, name, name, JSON.stringify({ components: [question] }));
      db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, ?, ?)").run(index + 1, index);
    }
    const problems: string[] = [];
    const put = (row: object) => admin.request(routes.flow, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(row),
    }, environment);
    const saved = () => JSON.parse((db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=1 AND area='flow'").get() as {json:string}).json);
    for (const kind of ["prefill", "screens"]) {
      const missing = kind === "prefill" ? "unknown_prefill_question" : "unknown_screen_rule_field";
      const settings = (edited: boolean, days: number) => ({ v: 1, remember: { days }, ...(kind === "prefill"
        ? { prefill: [{ param: edited ? "other" : "mail", question: "answer:deleted" }] }
        : { screens: [{ section: details, show_when: { match: "all", conditions: [
          { when: "answer:deleted", op: "eq", value: edited ? "no" : "yes" },
        ] } }] }) });
      db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id,area,json) VALUES (1,'flow',?)")
        .run(JSON.stringify(settings(false,5)));
      for (const [edited, days] of [[false,5],[false,6],[false,6],[true,7]] as const) {
        const before = saved(), row = settings(edited, days);
        const res = await put(row), body = await res.text();
        if (edited ? res.status !== 400 || !body.includes(missing) : res.status !== 200)
          problems.push(`${kind} ${edited?"edited":"unchanged"} days=${days} got ${res.status} ${body.slice(0,150)}, expected ${edited?"400 "+missing:"200"}`);
        expect.soft(saved(), kind+" after "+(edited?"refused edit":"Save "+days)).toEqual(edited ? before : row);
      }
    }
    expect(problems.length, problems.join(" | ")).toBe(0);
    } finally { db.close(); vi.unstubAllGlobals(); }
  });

  it("T478.1-23 fault:B168 restore names every invalid text and writes neither column", async () => {
    const db = seed(), send = routerFetch(db);
    try {
      const url = ADMIN + "/api/admin/leadgen/funnels/" + FUNNEL + "/frame";
      const read = () => db.prepare("SELECT frame_config_json,theme_json,updated_at FROM leadgen_funnels WHERE public_id=?").get(FUNNEL);
      const before = read();
      const tag = (await send(url,{headers:LOOK_VERSION})).headers.get("etag")!;
      const frame = {version:1, template:"header-footer", header:{brand_name:"b".repeat(81),logo_alt:"x".repeat(501)},
        redirect:{headline:"<b>bad</b>", countdown_line:"no seconds"}};
      const restore = { frame_config_json:JSON.stringify(frame), theme_json:JSON.stringify({theme_id:""}) };
      const response = await send(url,{method:"PUT", headers:{...LOOK_VERSION,"Content-Type":"application/json","If-Match":tag},
        body: JSON.stringify({restore})});
      const body = await response.text();
      const paths = ["theme.theme_id","header.brand_name","header.logo_alt","redirect.headline","redirect.countdown_line"];
      const absent = paths.filter(path => !body.includes(path));
      expect.soft(read(),"Restore changed the funnel despite invalid texts").toEqual(before);
      expect(response.status === 400 && !absent.length, `Restore got ${response.status} ${body.slice(0,250)}, expected 400 naming ${absent.join(", ")}`).toBe(true);
    } finally { db.close(); }
  });
});

import { pictures } from "./helpers/dyn-t478-check";
describe("piece 7",()=>{
  it("T478.1-9 P07:R7-459 Publish Check picture Fix destinations and a repeated later screen",async()=>{
    const {gallery,feedback,rows,place,later,db}=await pictures();
    try {
      for(const [rule,part,level] of [["smaller_than_box","photo","warning"],["first_screen_heavy","tiles","warning"],["too_heavy","tiles","block"]] as const){
        const line=feedback.row(rule), link=line.querySelector("a");
        expect.soft(line.getAttribute("data-level"),rule+" severity").toBe(level);
        expect.soft(link?.textContent,rule+" action").toMatch(/Fix/i);
        const href=link?.getAttribute("href")||"";
        expect.soft(href,rule+" Fix must open the right part").toContain("q="+part+"&tab=content");
        expect.soft(href,rule+" Fix must open the right screen").toContain(gallery.public_id);
      }
      await place([later,gallery]);
      const found=(await rows(gallery)).filter(r=>r.rule==="section_overlap" || /duplicate|repeated|twice/i.test(r.message));
      expect(found.some(r=>r.level!=="ok" && !!r.fix_url),"Placed Pictures on shared page and again on page 2, expected duplicate finding with Fix").toBe(true);
    } finally {db.close();vi.restoreAllMocks();vi.unstubAllGlobals();}
  });
});
