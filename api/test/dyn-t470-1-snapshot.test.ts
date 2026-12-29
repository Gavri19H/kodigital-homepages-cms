import { studioEvents } from "./helpers/mini-dom";
import { existsSync, readFileSync } from "node:fs";
import { setImmediate as nextTurn } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderActivationPanel } from "../src/admin/leadgen/quotes-tabs/activation";
import type { ActivationBody } from "../src/admin/leadgen/quotes-tabs/shared";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { renderScreenHost, screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env as makeEnv } from "./helpers/x06-a2-sqlite";

const directory = new URL("./fixtures/prod-config-fixture/", import.meta.url);
const existing = "existing-funnels/";
const check = "fn-check/";
const locked = existing + "protected/locked-on-live-sections";
const preference = existing + "when-it-opens/show-where-each-setting-comes-from-theme-template-or-the-par";
const waiting = existing + "when-you-save/changes-waiting-to-save";
const controls = [
  locked, existing + "protected/btns-2", existing + "protected/asks-first", preference, waiting,
  check + "blocks/publishing-is-blocked-by", check + "blocks/payment-checks",
  check + "warnings/shown-but-publishing-is-allowed", check + "warnings/also-warned",
  check + "live-funnels/also-shown-before-publishing-a-live-funnel", check + "live-funnels/fix-one-click",
];
const quote = "lgq_01M99DB8M0K7Y53H7NS2S9TE17";
const section = "lgs_01M99DKY7H6JMJFNN00N5V23YD";
const root = { live: true, sectionPublicId: section, quoteId: 16 };
const html = renderInspectorV2(root, { entries: ["existing-funnels", "fn-check"] });

describe("piece 3", () => {
  const db = createDb();
  const env = makeEnv(db);
  const writes: string[] = [];
  function request(url: string, options: RequestInit = {}) {
    if (options.method && options.method !== "GET") writes.push(url);
    return admin.request(url, options, env);
  }
  beforeAll(() => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    (db.exec as (sql: string) => void)(snapshotToSql(fileURLToPath(directory)));
  });
  afterAll(() => { db.close(); vi.unstubAllGlobals(); });


  for(const width of [390,1280]) it(`T470.1-8 P10:R8-177 publish and activation findings only ${width}`, async () => {
    const reply = await request("/api/admin/leadgen/quotes/" + quote + "/activation");
    expect(reply.status).toBe(200);
    const activation = await reply.json() as ActivationBody;
    const document = miniDocument('<div id="lg-quote-editor" data-quote-public-id="' + quote + '">'
      + renderActivationPanel(activation) + '<div data-insp-templates-host>'
      + renderScreenHost(root, ["theme-colours"]) + '</div></div>');
    const window = { innerWidth:width, location: { search: "?inspector=2&screen=fn-check" }, addEventListener() {} } as any;
    const context = { document, window, URLSearchParams, fetch: request, setTimeout, clearTimeout, Promise,
      MutationObserver: class { observe() {} disconnect() {} } };
    const script = themeScreenClientScript("theme");
    runInNewContext(script + "\n;" + screenHostScript(false), context);
    await nextTurn();
    for (const id of ["fn-board", "fn-ab", "fn-values", "fn-check"]) {
      expect(document.querySelector('[data-insp-screen="' + id + '"]'), id).not.toBeNull();
    }
    const panel = document.querySelector('[data-insp-entry="fn-check"]')!;
    expect(panel.hidden).toBe(false);

    const source = document.querySelector("#lg-preflight-panel")!;
    const group = (suffix:string) => panel.querySelector('[data-insp-control="'+check+suffix+'"]')!
      .querySelectorAll("li").map(li=>li.textContent);
    const verify = async (stage:string) => {
      window.__LG_INSPECTOR__.populate("fn-check", {}, { owner:"screen" }, true);
      await nextTurn();
      const expected = {blocks:[] as string[],warnings:[] as string[]};
      for(const row of source.querySelectorAll("[data-preflight-code], [data-problem-severity]")) {
        const block = row.hasAttribute("data-preflight-code") || row.getAttribute("data-problem-severity")==="error";
        expected[block?"blocks":"warnings"].push((row.querySelector(".lg-problem-msg")??row.querySelector("span")??row).textContent);
      }
      for(const [key,path,empty] of [["blocks","blocks/publishing-is-blocked-by","No publishing blocks."],
        ["warnings","warnings/shown-but-publishing-is-allowed","No warnings."]] as const) {
        const actual=group(path), want=expected[key].length?expected[key]:[empty];
        expect(actual.length,stage+" "+key+" "+JSON.stringify({actual,want})).toBe(want.length);
        want.forEach((msg,i)=>expect(actual[i],stage+" "+key).toContain(msg));
      }
    };
    await verify("open Walk");
    source.textContent="";
    source.setAttribute("data-preflight-state","ready");
    for(const [attr,value,msg] of [["data-preflight-code","slug","Slug unavailable"],
      ["data-problem-severity","warning","Unreadable text"],["data-problem-severity","error","No destination"]] as const){
      const li=document.createElement("li");
      li.setAttribute(attr,value); li.textContent=msg; source.appendChild(li);
    }
    await verify("publish block plus two activation findings");
    source.textContent="";
    await verify("both checks cleared");
  });
});

import { publishCases } from "./helpers/dyn-t470-publish";
describe("piece 4", publishCases);

import "./helpers/dyn-t470-frame";
import { fork } from "./helpers/dyn-t470-fork";
import { seed, routerFetch, ADMIN, FUNNEL } from "./helpers/dyn-look-s6-apply";
describe("piece 6", () => {
  for(const width of [390,1280]) it(`T470.1-21 P10:R8-063 saved, inline, variant themes and fork ${width}`, async () => {
    await fork(width);
    const db=seed();
    try {
      const send=routerFetch(db);
      async function request(method:string,path:string,data?:unknown) {
        const res=await send(ADMIN+"/api/admin/leadgen"+path,{method,headers:{"content-type":"application/json"},body:JSON.stringify(data)});
        const raw=await res.text();
        expect(res.ok,method+" "+path+" saw "+res.status+" "+raw.slice(0,150)).toBe(true);
        return JSON.parse(raw);
      }
      const record={
        name:"Winter",
        roles:{brand_primary:"#1B3A5C",accent:"#F5C518",page_bg:"#F4F6F9",card:"#FFFFFF",text:"#1A1F36",success:"#0E7C3A",error:"#B23A2C"},
        typography:{headline_font:"Inter",body_font:"Inter",base_px:15},
        controls:{field_height:"medium",button_size:"m",corners:"rounded"}
      };
      const created=(await request("POST","/themes",record)).item;
      const path="/themes/"+created.id;
      const read=async()=> {
        const list=await request("GET","/themes");
        const match=list.items.find((item:{id:string})=>item.id===created.id);
        expect(match,"reopen theme list → Winter").toBeDefined();
        return match;
      };
      const saved=await read();
      expect(saved).toMatchObject(record);
      await request("PATCH",path,record);
      const {updated_at, ...keys}=saved;
      expect(await read()).toMatchObject(keys);
      const target="/funnels/"+FUNNEL+"/theme";
      const inline={scales:{shadow:"high"}};
      await request("PUT",target,{theme_json:inline});
      const reopened=(await request("GET",target)).theme;
      expect(reopened).toEqual(inline);
      await request("PUT",target,{theme_json:reopened});
      const variant=(db.prepare("SELECT public_id FROM leadgen_funnel_variants WHERE funnel_id=61").get() as {public_id:string}).public_id;
      const override={theme_id:created.id};
      const storedOverride=()=>{
        const row=db.prepare("SELECT frame_overrides_json FROM leadgen_funnel_variants WHERE public_id=?").get(variant) as {frame_overrides_json:string};
        return JSON.parse(row.frame_overrides_json??"null");
      };
      for(const edit of [override,structuredClone(override)]){
        await request("PUT","/variants/"+variant,{frame_overrides_json:edit});
        expect(storedOverride(),"variant Save → read override").toEqual(edit);
      }
      expect((await request("GET",target)).theme).toEqual(inline);
    } finally {db.close();}
  });
});
