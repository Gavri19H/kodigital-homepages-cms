import { describe } from "vitest";
import { check, scenario, widths, look } from "./helpers/dyn-t443-cases";
import { panel } from "./helpers/dyn-t356";
import type { Page } from "playwright";
import { parseProviderResponse, parseStaticBidProviderResponse } from "../src/public/leadgen/auction/parse";
import { inWorld, settle, type Here, type World } from "./helpers/dyn-t253";
import { questions, top, wait, wire, type Ask, type Wire } from "./helpers/dyn-t271";
type Obj = Record<string, any>;
const N = JSON.stringify, BID = "cpc, price", LIST = ["cpc", "price"], LEAF = "zq_head";
const ASKS = "Asks partner", FIXED = "Fixed, sends lead";
const SAMPLE = { [LEAF]: "Acme", zq_list: [{ zq_name: "One" }] };
/** The partner's reply: two cards in the list under `matches`. A chip is named by its path. */
const CARDS = { matches: [{ cpc: 4.5, name: "One", url: "https://a.co" }, { cpc: 3, name: "Two", url: "https://b.co" }] };
const CPC = "matches.0.cpc", NAME = "matches.0.name", URL_ = "matches.0.url", GO = "https://x.co/go", GO2 = "https://x.co/go2", REPLY = "{response:matches.0.url}";

/* ---------- own helpers ---------- */
/** Every visible control as a line, for the print when something isn't found. */
const controls = (p: Page): Promise<string> => p.evaluate(`[...document.querySelectorAll("button, summary, select, textarea, [role=tab], [role=radio], input[type=radio]")].filter(e => e.checkVisibility()).map(e => {
  const t = (e.labels && e.labels[0] ? e.labels[0].textContent : e.getAttribute("aria-label") || e.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 45);
  return e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + [...e.attributes].filter(a => a.name.startsWith("data-")).map(a => "[" + a.name + "]").slice(0, 2).join("") + " " + t; }).join(" | ").slice(0, 3500)`);
/** Chooses `words` by hand: an option of a select, a radio, a tab or a button; closed folds above it are opened first. Says what it was and whether it is on. */
async function choose(p: Page, words: string, tab = false): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const kind = await p.evaluate(`(() => { const words = ${N(words)}, tab = ${tab}; document.querySelectorAll("[data-t276-pick]").forEach(e => e.removeAttribute("data-t276-pick"));
      const tidy = t => (t || "").replace(/\\s+/g, " ").trim(), is = t => tidy(t) === words, begins = t => tidy(t).startsWith(words), put = (e, k) => { e.setAttribute("data-t276-pick", ""); return k; };
      const all = css => [...document.querySelectorAll(css)], one = (list, k) => { const seen = list.find(e => e.checkVisibility()); if (seen) return put(seen, k);
        for (const e of list) { let d = e.closest("details:not([open])"); if (!d) continue; while (d.parentElement.closest("details:not([open])")) d = d.parentElement.closest("details:not([open])"); const s = d.querySelector(":scope > summary"); if (s && s !== e && s.checkVisibility()) return put(s, "fold"); } return ""; };
      const radio = all("input[type=radio]").filter(e => [...(e.labels || [])].some(l => begins(l.textContent))).map(e => e.checkVisibility() && e.getBoundingClientRect().width > 4 ? e : [...e.labels].find(l => begins(l.textContent)));
      const names = "button, [role=radio], [role=option], [role=tab], summary, label";
      return (tab ? one(all("[role=tab]").filter(e => is(e.textContent)), "tab") || one(all("[role=tab]").filter(e => begins(e.textContent)), "tab") : "")
        || one(all("option").filter(o => begins(o.textContent)).map(o => o.closest("select")).filter(Boolean), "select") || one(radio, "radio")
        || one(all(names).filter(e => is(e.textContent)), "button") || (tab ? one(all("a").filter(e => is(e.textContent)), "link") : one(all(names).filter(e => begins(e.textContent)), "button")); })()`) as string;
    check(kind, `set-up: '${words}' is on the page`, kind ? "" : await controls(p));
    const it = p.locator("[data-t276-pick]").first(); await it.scrollIntoViewIfNeeded();
    if (kind === "select") { const label = await it.evaluate((e: any, w) => [...e.options].find((o: any) => o.textContent.replace(/\s+/g, " ").trim().startsWith(w)).value, words); await it.selectOption(label); } else await it.click();
    await settle(p); if (kind === "fold") continue;
    return `${words}: ${kind}, ${await it.evaluate((e: any) => { const r = e.matches("input,select") ? e : e.control; return r?.tagName === "SELECT" ? `shows ${r.selectedOptions[0]?.textContent.trim()}` : r ? `checked ${r.checked}` : `selected ${e.getAttribute("aria-selected") ?? e.getAttribute("aria-checked") ?? e.getAttribute("aria-pressed")}`; }).catch(() => "gone after the press")}`;
  }
  throw new Error(`set-up: '${words}' stays inside closed folds`);
}
const price = async (p: Page, way: string) => `${await choose(p, "Partner", true)}; ${await choose(p, way)}`;
const offer = (w: World) => (w.kit.database.prepare("SELECT calls_provider_api AS calls, bid_source AS bid FROM leadgen_offers WHERE public_id = ?").all(w.id) as Obj[])[0]!;
/** A sample reply into the store where the page keeps one (the column is looked up), the page loaded again; else pasted into the page's own box and saved. Says how. */
async function sample(s: Stage, reply: Obj = SAMPLE, leaf = LEAF): Promise<string> {
  const db = s.w.kit.database, p = s.h.p, chips = () => p.evaluate(chipsJs(leaf)) as Promise<number>;
  const cols = db.prepare("SELECT m.name AS t, c.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type = 'table' AND m.name LIKE 'leadgen_offer%' AND (c.name LIKE '%sample%' OR c.name LIKE '%response%' OR c.name LIKE '%reply%')").all() as Obj[];
  console.log(`COLUMNS ${N(cols.map(x => `${x.t}.${x.c}`))}`); const tried: string[] = [];
  for (const { t, c } of cols.filter(x => /sample/.test(x.c) && !/_at$|_by$|status|hash/.test(x.c))) {
    const where = t === "leadgen_offers" ? "public_id = ?" : t === "leadgen_offer_payload_schemas" ? "id = (SELECT active_payload_schema_id FROM leadgen_offers WHERE public_id = ?)" : ""; if (!where) { tried.push(`${t}.${c} skipped`); continue; }
    const was = (db.prepare(`SELECT ${c} AS v FROM ${t} WHERE ${where}`).all(s.w.id) as Obj[])[0]?.v ?? null;
    try { db.prepare(`UPDATE ${t} SET ${c} = ? WHERE ${where}`).run(N(reply), s.w.id); } catch (e) { tried.push(`${t}.${c} ${String(e).slice(0, 80)}`); continue; }
    await s.h.reload(); await openAll(p); if (await chips()) return `written into ${t}.${c}, reloaded`;
    db.prepare(`UPDATE ${t} SET ${c} = ? WHERE ${where}`).run(was, s.w.id); tried.push(`${t}.${c} gives no chip`);
  }
  await s.h.reload(); await openAll(p);
  const areas = p.locator("textarea").filter({ visible: true }); for (let i = 0; i < await areas.count(); i++) {
    const a = areas.nth(i), about = await a.evaluate((e: any) => [e.id, e.name, e.placeholder, e.getAttribute("aria-label"), ...[...(e.labels || [])].map((l: any) => l.textContent), ...e.getAttributeNames()].join(" ")); if (!/sample|reply|response/i.test(about) || /parse-input/.test(about)) continue;
    await a.fill(N(reply)); await a.blur(); await settle(p); if (await chips()) return `pasted into the page's box (${about.slice(0, 80)}), not saved`;
    const save = p.getByRole("button", { name: /(save|use|read|keep).*(sample|reply|response)/i }).filter({ visible: true }).and(p.locator(":not(#lg-parse-save)")).first();
    if (await save.count()) { await save.click(); await wait(async () => !!await chips().catch(() => 0), 5000); await openAll(p); if (await chips()) return `pasted and saved on the page (${about.slice(0, 80)})`; } tried.push(`box ${about.slice(0, 60)} gives no chip`);
  }
  check(false, "set-up: a sample reply brings chips", { tried, page: await controls(p) }); return "";
}
/** Marks the chip of `leaf`, one inside the field itself first, and counts them. */
const chipsJs = (leaf: string, field = "headline") => `(() => { document.querySelectorAll("[data-t276-chip]").forEach(e => e.removeAttribute("data-t276-chip"));
  const all = [...document.querySelectorAll("button, [role=button]")].filter(e => e.checkVisibility() && (e.textContent.includes("${leaf}") || [...e.attributes].some(a => a.value.includes("${leaf}"))));
  const own = all.find(e => e.closest('[data-parse-field="${field}"]')) || all[0]; if (own) own.setAttribute("data-t276-chip", ""); return all.length; })()`;
/** The field's box (Headline) is the last one touched, then a real press on the chip. Says which chip and what the box shows. */
async function pressChip(p: Page, field: Field = "headline", leaf = LEAF): Promise<string> {
  const many = await p.evaluate(chipsJs(leaf, field)) as number; check(many, "set-up: a chip to press", await controls(p)); await (await box(p, field)).click();
  const it = p.locator("[data-t276-chip]"), what = await it.evaluate((e: any) => e.cloneNode(false).outerHTML.slice(0, 200) + e.textContent.trim().slice(0, 40)); await it.click(); await settle(p);
  return `${many} chips, pressed ${what}; ${field} shows ${N(await (await box(p, field)).inputValue())}`;
}
interface Stage { w: World; h: Here; ask: Ask; wr: Wire; before: Version[] }
const stored = (s: Stage) => readings(s.w).at(-1)!.reading as Obj;
/** What the visitor gets in this field, by the product's own parser, the way the price is stored now. */
function visitor(s: Stage, field: string): unknown[] {
  const now = stored(s), all = offer(s.w).bid === "response" ? parseProviderResponse(now, CARDS) : parseStaticBidProviderResponse(now, CARDS, { carrier_key: "k", carrier_key_source: "slug", bid: 9 } as never);
  return all.carriers.map(x => (x as unknown as Obj)[field] ?? null);
}
import { box, openAll, pressRead, readings, start, typeIn, writeReading, type Field, type Version } from "./helpers/dyn-t276";
import { tab, visible } from "./helpers/dyn-t356";

const text = "Best, for you";
type Mode = "static"|"response";
function reply(width:390|1280, mode:Mode, body:(s:Stage,p:Page)=>Promise<void>, hold=false) {
  return inWorld(width, async(w,h)=>{
    const p=h.p, ask=questions(p); ask.answer="accept";
    const before=await start(w,h,mode);
    const wr=await wire(p,hold?{hold:["offer"]}:{});
    try { await body({w,h,ask,before,wr},p) } finally { wr.letGo() }
  });
}
async function begin(s:Stage, chips=false){
  writeReading(s.w,{carriers_path:"matches",fields:{provider_id:"name",bid:"cpc",headline:"Acme"}});
  s.w.kit.database.prepare("UPDATE leadgen_offers SET static_bid_value=9 WHERE public_id=?").run(s.w.id);
  await s.h.reload(); await openAll(s.h.p);
  if(chips) await sample(s,CARDS,URL_);
}
async function verify(s:Stage,field:string,expected:string,shown=expected){
  const row=readings(s.w).at(-1)!;
  const seen=visitor(s,field);
  check(row.used && offer(s.w).bid==="static" && stored(s).fields[field]===expected && N(seen)===N([shown]),
    "fixed price, active "+field+" = "+expected+" and visitor sees "+shown,[offer(s.w),row,seen]);
  await s.h.reload(); await openAll(s.h.p);
  const value=await (await box(s.h.p,field as Field)).inputValue();
  check(value===expected,"same value after reload",value);
}
async function read(s:Stage){
  const sent=await pressRead(s.h.p,s.wr);
  check(sent.startsWith("version 201"),"one reading stored",sent);
}

for (const width of widths) {
  describe(width===390?"piece 2":"piece 3",()=>{
    scenario(21,width,"Save fixed, switch to asks before the offer answers",()=>reply(width,"response",async(s,p)=>{
      await begin(s); await price(p,FIXED); await openAll(p); await typeIn(p,"headline",text);
      await p.locator("[data-insp-host-save]:visible").first().click();
      check(await wait(()=>s.wr.held("offer")===1,2000),"offer sent",s.wr.story);
      try { await price(p,ASKS) } finally { s.wr.letGo() }
      await wait(()=>s.wr.of("version").some(e=>e.status>0),9000);
      check(!s.wr.late() && offer(s.w).bid==="static" && stored(s).fields.headline===text,
        "price and literal headline captured at Save",[s.wr.story,offer(s.w),stored(s)]);
    },true));
    scenario(22,width,"Pick URL into an empty Click link with different prices",async r=>{
      for(const mode of ["static","response"] as const) await r.try(mode==="static"?"asks then READ":"fixed then TOP",()=>reply(width,mode,async(s,p)=>{
        await begin(s,true); await price(p,mode==="static"?ASKS:FIXED); await openAll(p);
        const field="click_url" as Field;
        check(await (await box(p,field)).inputValue()==="","empty click link",stored(s));
        await pressChip(p,field,URL_);
        if(mode==="static") await read(s); else await top(s.h,s.wr);
        await verify(s,field,REPLY,"https://a.co");
      }));
    });
    scenario(23,width,"Pick fixed, type Best, for you, READ then TOP",()=>reply(width,"response",async(s,p)=>{
      await begin(s); await price(p,FIXED); await openAll(p); await typeIn(p,"headline",text);
      await read(s); await top(s.h,s.wr); await verify(s,"headline",text);
    }));
    scenario(24,width,"Delete final path, leave comma and space, READ",()=>reply(width,"static",async(s,p)=>{
      await begin(s); await typeIn(p,"click_url" as Field,GO+", "); await read(s);
      await verify(s,"click_url",GO);
    }));
  });
  describe(width===390?"piece 4":"piece 5",()=>{
    scenario(13,width,"Read the instructions and all twelve placeholders",r=>reply(width,"response",async(_s,p)=>{
      const hint=await p.locator("#lg-parse-rows").locator("..").locator(":scope > .form-help:visible").first().textContent();
      const values=await p.locator("#lg-parse-carriers-path,[data-parse-input]").evaluateAll(es=>es.map(e=>e.getAttribute("placeholder")));
      await r.try("open Reading the reply",async()=>check(hint?.trim()==="Where each value stands in the reply. First match wins." &&
        N(values)===N(["Optional",...Array(11).fill("Path in the reply")]),"short first hint, Optional and eleven Path in the reply",[hint,values]));
      await look(r,panel(p),"asks-reading");
    }));
    scenario(12,width,"Read fixed instructions, send test, lose Save the reading",r=>reply(width,"static",async(s,p)=>{
      await r.try("fixed reply instructions",async()=>{
        const words=await panel(p).innerText();
        check(/\{response:[^}]+\}/.test(words),"how to write a reply field with {response:…}",words.slice(-350));
      });
      await r.try("Send a test",async()=>{
        await sendTest(p);
        await openAll(p);
        const paths=await p.locator("#lg-parse-chips button").allInnerTexts();
        check(["target","quote.amount"].every(path=>paths.includes(path)),"new reply fields without reloading",paths);
      });
      await openAll(p); await typeIn(p,"headline",text);
      await p.route("**/payload-schemas*",route=>route.abort());
      await p.locator("#lg-parse-save").click();
      const alert=p.locator('#lg-parse-errors:visible,[role=alert]:visible').filter({hasText:/saved|confirmed|network/i}).first();
      await wait(()=>alert.isVisible(),5000);
      const msg=await alert.count()?await alert.evaluate((e:any)=>[e.innerText.trim(),!!e.closest('[role=alert]')||!!e.querySelector('[role=alert]'),(globalThis as any).getComputedStyle(e.querySelector(".form-error")||e).fontSize]):[];
      check(msg[0]==="Save not confirmed. Try again." && msg[1] && parseFloat(msg[2])>=14,
        "14px alert Save not confirmed. Try again.",msg);
    }));
  });
}

// The recorded T356 test result only drives local rendering. No partner is contacted.
async function sendTest(p:Page){
  await tab(p,"Test");
  await p.route("**/api/admin/leadgen/offers/*/test",route=>route.fulfill({json:{
    environment:"staging",method:"POST",endpoint:"https://sample.example/test",
    response:{status:200,body:{target:"https://sample.example/visit",quote:{amount:17}},latency_ms:15},
    request:{payload:{},headers:{}},response_field_paths:["target","quote.amount"],test_status_saved:true}}));
  await visible(panel(p),"button").filter({hasText:/^\s*Send a test\s*$/}).click();
  await wait(async()=> (await panel(p).innerText()).includes("quote.amount"),5000);
  await settle(p);
}
