import { it, beforeAll, afterAll } from "vitest";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
let kit: Awaited<ReturnType<typeof openKit>>;
beforeAll(async()=>{ kit=await openKit(); },60000); afterAll(()=>kit.close());
const shape=`(css=>{ const w=(e,d)=>{ if(e.nodeType===3) return e.data.trim()?"“"+e.data.trim()+"”":""; if(e.nodeType!==1||/^(svg|SCRIPT|STYLE|OPTION)$/i.test(e.tagName)||(!e.checkVisibility()&&e.tagName!=="DETAILS")) return "";
 const a=[...e.attributes].filter(x=>/^(id|class|data-|role|aria-(label|selected|checked)|type|hidden)/.test(x.name)).map(x=>x.name+(x.value?"="+x.value.slice(0,40):"")).join(" "); return "\\n"+" ".repeat(d)+"<"+e.tagName.toLowerCase()+(a?" "+a:"")+">"+(e.value??"")+[...e.childNodes].map(n=>w(n,d+1)).join(""); };
 return [...document.querySelectorAll(css)].filter(e=>e.checkVisibility()).map(e=>w(e,0)).join("\\n--"); })`;
const go=async(url:string)=>{ const p=await kit.open(1280,900); await p.context().route("**/lg/runtime/lgfonts/**",async r=>{ const u=new URL(r.request().url()); const x=await leadgenPublicRouter.request(u.pathname,undefined,{...kit.env,EDGE_INNER:"1"} as any,{waitUntil(){},passThroughOnException(){},props:{}} as any); await r.fulfill({status:x.status,headers:Object.fromEntries(x.headers),body:Buffer.from(await x.arrayBuffer())}); });
 await p.goto(url); await p.locator("[data-outline-row=part]:visible").first().waitFor(); await p.waitForTimeout(1200); return p; };

const T=(s:string)=>({type:"TextBlock",question_id:"x",props:{role:"body",text:s}}), C={type:"ContinueButton",question_id:"y",props:{label:"Continue"}};
const H=[{type:"QuestionHeadline",question_id:"t",bind:"section_headline"},{type:"Subheadline",question_id:"s",bind:"section_subheadline"}];
it("B",async()=>{ const q=await kit.quote("Fu",[{headline:"Title",parts:[H[0]!,T("Own words"),C]}]); const p=await go(`${EDITOR}/admin/leadgen/sections/${q.sections[0]}/edit`);
 p.on("request",r=>{ if(/screen|flow|funnel|usage|quote/.test(r.url())&&r.method()==="GET") console.log("REQ",r.url().slice(20,160)); });
 await p.locator(".builder-menu summary:visible").first().click(); await p.waitForTimeout(300); await p.getByText("Funnel screens",{exact:true}).filter({visible:true}).first().click(); await p.waitForTimeout(500); await p.locator("summary:visible").filter({hasText:"Flow and screens"}).click(); await p.waitForTimeout(300);
 await p.locator("[data-insp-screen=screen-settings]:visible").click(); await p.waitForTimeout(1500);
 for(const t of ["Look","Flow"]){ await p.locator(`[data-insp-entry=screen-settings] [data-insp-tab-btn=${t}]:visible`).click(); await p.waitForTimeout(500);
 console.log(t,await p.evaluate(`[...document.querySelectorAll("[data-insp-entry=screen-settings] [data-insp-control]")].filter(e=>e.checkVisibility()).map(r=>(r.querySelector(".form-label")?.innerText??"?")+": "+[...r.querySelectorAll("button,select,input,textarea,a,summary")].filter(e=>e.checkVisibility()).map(e=>e.tagName.toLowerCase()+"["+(e.getAttribute("aria-label")||e.innerText||e.type)+"]").join(" ")+" | "+r.innerText.replace(/\\s+/g," ").slice(0,90)).join("\\n")`)); }
},60000);
it("D",async()=>{ const q=await kit.quote("Ti",[{headline:"Your plan",parts:[...H,T("Own words"),C]}]); const s=q.sections[0]!; await kit.send("PATCH","/sections/"+s,{subheadline_text:"Made for you"}); const u=`${EDITOR}/admin/leadgen/sections/${s}/edit?quote_id=${q.id}`;
 let p=await go(u); for(const [w,v] of [["headline","Country"],["subheadline","This year"]]){ await p.locator("[data-outline-row=section]:visible").first().click(); await p.waitForTimeout(500);
 await p.locator(`button[data-dyn-var-target=lg-section-${w}][data-l1-value-button]:visible`).click(); await p.waitForTimeout(700); await p.locator("[data-dyn-var-list]:visible button").filter({hasText:v}).first().click(); await p.waitForTimeout(400); }
 await p.locator("#lg-section-save").click(); await p.waitForTimeout(6000); await p.context().close();
 const row=kit.database.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(s) as Obj; for(const [k,v] of Object.entries(row)) if(/s1|country/i.test(String(v))&&k!=="content_html") console.log("COL",k,String(v).slice(0,700));
 for(const t of kit.database.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Obj[]) if(/var|value|dyn/i.test(t.name)) for(const r of kit.database.prepare(`SELECT * FROM "${t.name}"`).all() as Obj[]) if(/country/i.test(JSON.stringify(r))) console.log("TAB",t.name,JSON.stringify(r).slice(0,500));
 p=await go(u); await p.locator("[data-outline-row=section]:visible").first().click(); await p.waitForTimeout(900); console.log("LINE",await p.evaluate(`[...document.querySelectorAll("[data-l1-preview-for]")].map(e=>e.checkVisibility()+e.outerHTML.slice(0,420)).join("\\n")`));
},60000);
