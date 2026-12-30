// Temporary observations for the numbered T320 reds. Each trial starts fresh.
import { it } from "vitest";
import { setTimeout as sleep } from "node:timers/promises";
import type { Request } from "playwright";
import { row as longRow, text, world as longWorld } from "./helpers/dyn-t304-rows";
import { judge, labels } from "./helpers/cms-design";
import { pairOf, screen, type as typeHeight } from "./helpers/dyn-t320-2-size";
import { openTab, settle } from "./helpers/dyn-t304-pieces";
import { expandStyle, js, N, panel, phone, quiet, style, visit, world, type Ed, type One, type Tab, type World } from "./helpers/dyn-t308-page";
import { again, begin, byId, colourPlace, delta, drop, leaves, onCanvas, onPage, openEditor, part, places,
  press, px, read, resetChoice, row, rows, saved, turn, type Obj, type Pair } from "./helpers/dyn-t320-picks";
import { chooseRole, roleNames, rolePicker } from "./helpers/dyn-t320-visible";

const OWN = "#C2185B";
let end = 0, remaining = 0;
type Trial = {
  r: number; at: string; log: (fact: Obj) => void;
  use: <T extends { close(): Promise<void> }>(stage: Promise<T>) => Promise<T>;
  step: <T>(name: string, action: () => Promise<T>) => Promise<T>;
};
// Never dump Playwright call logs, response bodies or URLs.
function reason(e: unknown) {
  const message = String(e);
  return { error: e instanceof Error ? e.name : "error",
    detail: message.match(/no part|no Reset|no row|no plan reply|no box for an own colour|no number box|no place for an exact number|px picked, but no box|missing control|unfinished folds|missing or ambiguous role|Save stayed disabled|Timeout \d+ms exceeded|budget expired|no join control|no join choice/i)?.[0],
    line: (e as Error)?.stack?.match(/dyn-t\d+[\w.-]*\.ts:\d+/)?.[0] };
}
function trial(letter: string, r: number, run: (t: Trial) => Promise<void>, variant = "") {
  remaining++;
  it.sequential(`TRY ${letter} R${r}${variant && " " + variant}`, { timeout: 90_000 }, async () => {
    const start = Date.now();
    end ||= start + 1_060_000;
    const ms = Math.min(84_000, end - start - 4000 - 25_000 * --remaining);
    const close: (() => Promise<void>)[] = [];
    let stopped = false, timer: ReturnType<typeof setTimeout>;
    const log = (fact: Obj) => process.stdout.write(`TRY ${letter} R${r} | ${N({ ms: Date.now() - start, ...(variant && { variant }), ...fact })}\n`);
    const t: Trial = { r, at: "start", log(fact) { if (!stopped) log(fact); },
      async use(stage) {
        const w = await stage;
        if (stopped) { await w.close(); throw Error("budget expired"); }
        close.push(() => w.close());
        return w;
      },
      async step(name, action) {
        if (stopped) throw Error("budget expired");
        t.at = name;
        const then = Date.now();
        const timed = letter === "G" || letter === "J";
        if (timed) t.log({ start: name });
        try {
          const value = await action();
          if (timed) t.log({ done: name, tookMs: Date.now() - then });
          return value;
        } catch (e) {
          if (timed) t.log({ failed: name, tookMs: Date.now() - then });
          throw e;
        }
      } };
    if (ms <= 0) { log({ stopped: "file budget expired" }); return; }
    try {
      await Promise.race([run(t), new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("budget expired")), ms);
      })]);
    } catch (e) { log({ stopped: t.at, ...reason(e) }); }
    finally {
      stopped = true;
      clearTimeout(timer!);
      if (close.length) try {
        await Promise.race([Promise.all(close.map(fn => fn())), new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error("budget expired")), 3500);
        })]);
      } catch (e) { log({ stopped: "close", ...reason(e) }); } finally { clearTimeout(timer!); }
    }
  });
}

// Same clean start as bare/ready in 1-picks, including the legacy fields.
async function fresh(t: Trial, entry: string, c?: Pair) {
  const w = await t.step("fixture " + entry, () => t.use(world([entry])));
  const one = w.parts.get(entry);
  if (!one) throw Error("no part");
  if (c) await t.step("prepare " + c.id, () => begin(w, one, x => {
    drop(x, c.path); drop(x, c.path + "_px"); delete x.look;
    for (const k of ["title_appearance", "field_appearance", "input_look"])
      if (c.path.includes(k)) drop(x, "props.dyn." + k);
    drop(x, "design_overrides.border_color");
    if (c.id.endsWith("/icon-colour")) drop(x, "design_overrides.iconColor");
  }));
  return { w, one };
}

// Repeat FIND's order, including its fallback to the first matching look key.
const face = String.raw`${rolePicker}
  const root=document.querySelector("${panel}"), studio=window.__LG_INSPECTOR__?.studio,
    visible=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1&&e.getBoundingClientRect().height>1,
    head=e=>[...e.querySelectorAll(":scope > [data-part-caption],:scope > .form-label,:scope > label,:scope > span:first-child,:scope > .lg-insp-label")].find(visible)?.innerText.replace(/\s+/g," ").trim(),
    id=e=>({control:e.closest("[data-insp-control]")?.dataset.inspControl,preset:e.dataset.lookPreset,key:e.dataset.lookKey,caption:head(e)}),
    selected=()=>({question:studio.selected()?.question_id??null,
      tab:[...root.querySelectorAll('[data-insp-tab-btn][aria-selected=true]')].find(visible)?.dataset.inspTabBtn??null,
      role:roles().find(x=>x.selected)?.name??null}),
    find=(c)=>{for(const s of ['[data-insp-control="'+c.id+'"]','[data-look-preset="'+c.id+'"]',...c.look.slice(0,1).map(k=>'[data-look-key="'+k+'"]')])
      for(const e of root.querySelectorAll(s)){
        if(!visible(e)||![...e.querySelectorAll("button:not([data-look-reset]):not([data-look-desktop]),select,input")].some(visible))continue;
        if(s.startsWith("[data-look-key")&&id(e).control&&id(e).control!==c.id)continue;
        return e;
      }};
  const draft=q=>JSON.parse(JSON.stringify(studio.draftSection()?.content?.components?.find(x=>x.question_id===q)??null)),
    pending=q=>studio.waiting().filter(x=>x.qid===q).map(x=>({role:x.role,edits:x.edits}));`;

function changes(t: Trial, phase: string, before: Obj, after: Obj) {
  const { gone, come } = delta(before, after);
  for (const [change, values] of Object.entries({ gone, come })) for (const leaf of values) {
    const i = leaf.indexOf("="), path = leaf.slice(0, i);
    t.log({ phase, change, path, value: /token|secret|password|signature/i.test(path) ? "[redacted]" : JSON.parse(leaf.slice(i + 1)) });
  }
}
async function snapshot(t: Trial, p: Ed, w: World, one: One, c: Pair, phase: string) {
  t.at = phase;
  const seen = await read(p, c);
  const { node, ...info } = await js<Obj>(p, `(()=>{${face}
    const e=find(${N(c)}),q=${N(one.q)};
    return {...selected(),matched:e?id(e):null,node:draft(q),pending:pending(q),
      list:e&&[...e.querySelectorAll("select")].find(visible)?.selectedOptions[0]?.label}
  })()`);
  const stored = part(w, one);
  t.log({ phase, ...info, picked: seen?.picked, active: seen?.active, pressed: seen?.pressed, inherited: seen?.inherited,
    hex: seen?.hex, dot: seen?.dot, reset: seen?.reset, draft: node ? places(node, c) : null, stored: places(stored, c) });
  if (node && phase !== "before press") changes(t, phase + " draft vs stored", stored, node);
}

const targets: Record<number, string> = {
  149: "button,.lg-btn,[role=button]",
  86: "button,[data-lg-choice]",
  100: "circle[stroke-dasharray], [data-lg-ring-grid] svg circle",
  158: "input:not([type=hidden]),.lg-field-box",
};
async function paint(t: Trial, p: Tab, one: One, phase: string, focus?: boolean) {
  const canvas = phase.startsWith("canvas");
  if (canvas) await onCanvas(p as Ed, one, 390);
  const data = await js<Obj[]>(p, `(async()=>{
    const d=${canvas ? `document.querySelector("${phone}").contentDocument` : "document"},w=d.defaultView,
      visible=e=>e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})&&e.getBoundingClientRect().width>0,
      root=[...d.querySelectorAll('[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]')].find(visible);
    if(!root)return [];
    const all=[root,...root.querySelectorAll("*")].filter(e=>!e.closest("[data-canvas-name],[data-selection-chrome],[data-studio-handle]"));
    if(${focus !== undefined}){
      const input=all.find(e=>e.matches("input:not([type=hidden])")&&visible(e));
      if(${!!focus})input?.focus();else d.activeElement?.blur();
      await new Promise(r=>w.setTimeout(r,350));
    }
    const out=[];
    for(const [index,e] of all.entries()){
      if(!visible(e))continue;
      const css=w.getComputedStyle(e), r=${t.r}, variable=k=>css.getPropertyValue(k).trim();
      // Also identify unexpected sources of the own colour, e.g. a marker on a list answer.
      const own=["color","backgroundColor","borderTopColor","stroke","fill"].filter(k=>css[k]?.includes("194, 24, 91"));
      if(!e.matches(${N(targets[t.r])})&&!(r>=120&&r!==158&&own.length))continue;
      const element=e.localName+[...e.classList].map(k=>"."+k).join("");
      const at={element,index,choice:e.closest("[data-lg-choice]")?.dataset.lgChoice};
      if(r===86)out.push({...at,button:e.innerText?.trim().slice(0,20),background:css.backgroundColor,"--lg-answer-bg":variable("--lg-answer-bg")});
      else if(r===100)out.push({...at,arc:e.hasAttribute("stroke-dasharray"),attribute:e.getAttribute("stroke"),stroke:css.stroke,
        "--lg-dyn-visual-line":variable("--lg-dyn-visual-line"),"--lg-dyn-visuals-line":variable("--lg-dyn-visuals-line")});
      else if(r===158)out.push({...at,focused:e===d.activeElement,border:css.borderTop,bottom:css.borderBottom});
      else out.push({...at,own,color:css.color,background:css.backgroundColor,border:css.borderTop});
    }
    return out;
  })()`);
  if (!data.length) t.log({ phase, selector: targets[t.r], element: null });
  for (const fact of data) t.log({ phase, ...fact });
}
async function visitor(t: Trial, w: World, one: One, phase: string) {
  const v = await w.s.open(390, 844);
  try {
    await visit(v, one, 390);
    if (t.r === 158) {
      await paint(t, v, one, "visitor at rest", false);
      await paint(t, v, one, "visitor focused", true);
    } else await paint(t, v, one, phase);
  } finally { await v.context().close(); }
}

for (const [letter, r, id] of [
  ["A", 149, "part-addon-offer/style/button-colour"],
  ["B", 86, "part-yes-no/style/yes-button/colour"], ["B", 100, "part-ring-loader/style/fill-colour"],
  ["C", 158, "part-email/style/border-colour"], ["D", 76, "part-question-group/style/space-between-questions"],
] as const) trial(letter, r, async t => {
  t.at = id;
  const c = byId(id), map = rows.find(m => m.control === id)!;
  const width = letter === "D" ? 1280 : 390;
  t.log({ id, width, role: map.role, path: c.path, look: c.look, owns: map.binding.owns,
    ...(letter === "D" ? { options: map.options, values: map.binding.valueMap } : { colourPlace: colourPlace(c, OWN) }) });
  const { w, one } = await fresh(t, c.entry, c), before = part(w, one);
  const p = await t.step("open editor", () => openEditor(w.s, one, width));
  const select = () => t.step("find " + id, () => row(p, one, c));
  const pick = (name: string) => t.step("press " + name, () => press(p, c, name));
  const show = (phase: string) => snapshot(t, p, w, one, c, phase);
  const save = async (phase: string) => {
    await t.step("Save", () => saved(p, one));
    changes(t, phase, before, part(w, one));
    await show(phase);
  };
  const canvas = (phase: string) => t.step(phase, () => paint(t, p, one, phase));
  await select(); await show("before press");
  if (letter === "D") {
    const first = "Small";
    const reload = async () => { await t.step("reload", () => again(p)); await select(); };
    await pick(first); await show(first); await save(first + " saved"); await reload();
    // R76 resets the last alternative.
    const other = Object.keys(c.options).filter(x => x !== first && x !== c.target).at(-1);
    if (other) {
      await pick(c.target); await pick(other); await show(other); await save(other + " saved"); await reload();
    }
    await show("before Reset");
    // resetChoice reads chips within the click, but waits for quiet before returning.
    await js(p, `(()=>{${face}
      document.addEventListener("click",()=>{window.tryHeld=structuredClone(pending(${N(one.q)}))},{once:true});
    })()`);
    const now = await t.step("Reset", () => resetChoice(p, c));
    t.log({ phase: "Reset click", active: now?.active, dot: now?.dot, inherited: now?.inherited, pending: await js(p, "window.tryHeld") });
    await show("Reset settled"); await save("Reset saved");
    return;
  }
  if (letter === "B") await canvas("canvas baseline");
  await pick(OWN); await show("own"); await canvas("canvas before Save");
  if (letter === "C") {
    await pick("Theme"); await show("Theme unsaved"); await canvas("canvas Theme");
    await pick(OWN); await show("own again");
  }
  if (letter === "B") await t.step("visitor before Save", () => visitor(t, w, one, "visitor before Save"));
  await save("saved");
  await canvas("canvas after Save");
  await t.step("visitor after Save", () => visitor(t, w, one, "visitor after Save"));
});

// 3-longest's neighbours, with its first failing role and longest join choice.
const LONG = "Which of these plans would you like to follow with your whole family during the long winter months, when mornings are dark and evenings are short";
const outline = (q: string) => `[data-outline-qid="${q}"] [data-outline-row]`;
async function longest(t: Trial) {
  const { page } = await t.step("open longest panel", () => t.use(longWorld(390, {}, [
    { type: "CardPanel", question_id: "p_card", props: { background: "wash", radius: "md", shadow: "sm",
      dyn: { card_border: "accent", card_colour: { colour: "accent" } } },
      children: [{ type: "TextBlock", question_id: "p_inside", props: { role: "heading", text: "Overview" } }] },
    { type: "ButtonAnswerGroup", question_id: "p_choice", internal_field: "goal", props: { label: LONG.slice(0, 118) },
      choices: ["beta", "alpha", "gamma"].map(value => ({ label: value + " " + LONG.slice(0, 74), value, analytics_id: "a_" + value })) },
    text("p_long", LONG),
  ])));
  return page;
}
trial("E", 316, async t => {
  const p = await longest(t);
  t.at = "open Card Style";
  await p.locator(outline("p_card")).filter({ visible: true }).first().click();
  await openTab(p, panel + " [role=tab], " + panel + " [data-insp-tab-btn]", "Style");
  t.at = "Chart label";
  await chooseRole(p, "Chart label"); await settle(p);
  const sample = (join: boolean) => js<Obj>(p, `(()=>{${face}
    const state=()=>({...selected(),roles:roles().map(x=>x.name),names:T304.names().map(T304.own)});
    if(!${join})return state();
    const r=[...root.querySelectorAll('[data-insp-control$="/side-by-side-with-the-next-part"]')].find(visible);
    if(!r)throw Error("no join control");
    const chips=[...r.querySelectorAll("button,[role=radio],label")].filter(visible);
    const b=["Keep on phones","Yes"].map(name=>chips.find(e=>e.innerText.trim()===name)).find(Boolean);
    const s=[...r.querySelectorAll("select")].find(visible);
    let choice;
    if(b){choice=b.innerText.trim();b.click()}
    else {
      const o=[...(s?.options??[])].filter(x=>!x.disabled&&!x.hidden&&["Keep on phones","Yes"].includes(x.label.trim())).sort((a,b)=>b.label.length-a.label.length)[0];
      if(!o)throw Error("no join choice");
      choice=o.label;s.focus();s.value=o.value;
      for(const event of ["input","change"])s.dispatchEvent(new Event(event,{bubbles:true}));
      s.blur();
    }
    return {choice,...state()};
  })()`);
  t.at = "expand Style";
  await js(p, `for(const d of T304.side().querySelectorAll("details"))d.open=true`); await settle(p);
  t.log({ phase: "before join", ...await sample(false) });
  t.at = "Beside next part";
  t.log({ phase: "join", ...await sample(true) });
  const start = Date.now();
  for (const delay of [500, 3000]) {
    await sleep(Math.max(0, start + delay - Date.now()));
    t.log({ afterMs: Date.now() - start, ...await sample(false) });
  }
});

trial("F", 278, async t => {
  const { w, one } = await fresh(t, "part-story");
  const p = await t.step("open Story", () => openEditor(w.s, one, 390));
  const size = (x?: Obj) => ({ mark: x?.props?.text_size_drawn ?? null,
    size: leaves(x ?? {}).filter(k => /^(props\.dyn\.story_settings\.text_size=|look\..*text\.(size|scale))/.test(k)) });
  // Capture the first label match like px, alongside the exact key used by 2-story.
  async function sample(phase: string, expand = false) {
    t.at = phase;
    const { node, ...info } = await js<Obj>(p, `(()=>{${face}
      if(${expand})for(const d of root.querySelectorAll("details:not([open])")){
        const h=d.querySelector(":scope>summary");if(h&&visible(h))h.click()}
      const q=${N(one.q)}, matches=[];
      for(const e of root.querySelectorAll("[data-insp-control],[data-look-preset],[data-look-key]")){
        if(!visible(e))continue;
        const box=[...e.querySelectorAll("input")].find(b=>visible(b)&&/^(text|number)$/.test(b.type));
        if(box&&(head(e)==="Text size"||e.dataset.lookKey==="text.size"))
          matches.push({...id(e),key:box.closest("[data-look-key]")?.dataset.lookKey,box:box.value,hint:box.placeholder});
      }
      return {...selected(),node:draft(q),pending:pending(q),matched:matches.find(x=>x.caption==="Text size")??null,matches};
    })()`);
    t.log({ phase, ...info, stored: size(part(w, one)), draft: size(node) });
    return info.matched;
  }
  t.log({ typedBox: await t.step("type 31", () => px(p, one, "Text size", "31")) });
  await sample("typed"); await t.step("canvas", () => onCanvas(p, one, 390));
  async function reopen(phase: string) {
    await t.step("Story Style", () => style(p, one.q));
    if (!await sample(phase, true)) for (const name of await roleNames(p)) {
      await chooseRole(p, name); await quiet(p);
      if (await sample(phase + " " + name, true)) break;
    }
  }
  await t.step("Save", () => saved(p));
  if (!await sample("saved", true)) await reopen("saved reopened");
  await t.step("reload", () => again(p)); await reopen("reload");
  t.at = "settle Story";
  await sleep(1000); await quiet(p);
  await p.waitForFunction("!window.__LG_INSPECTOR__.studio.waiting().length", undefined, { timeout: 4000 })
    .catch(e => t.log({ phase: "waiting for plan", ...reason(e) }));
  await quiet(p); await sample("settled", true);
});

// Observe the real click in parallel. A stuck renderer must not hide the request clock.
async function watch(t: Trial, p: Tab, q: string, work: () => Promise<void>, c?: Pair) {
  const running = new Set<Request>();
  p.on("request", r => running.add(r));
  p.on("requestfinished", r => running.delete(r));
  p.on("requestfailed", r => running.delete(r));
  for (const r of await p.requests()) if (r.timing().responseEnd < 0 && !r.failure()) running.add(r);
  const request = (r: Request) => {
    const path = new URL(r.url()).pathname.split("/").filter(Boolean).map(s =>
      /^(api|admin|leadgen|sections?|dyn|looks?|plan|preview|check-save|double-count-check|settings|funnels?|quotes?|theme|editor|lg|runtime|media|assets)$/.test(s) ? s : "*");
    return { method: r.method(), path: path.join("/"), type: r.resourceType(), ageMs: Math.round(Date.now() - r.timing().startTime) };
  };
  if (c) p.on("requestfinished", r => {
    if (/\/(plan|preview|check-save)\b/.test(new URL(r.url()).pathname) || r.method() === "PATCH")
      t.log({ at: t.at, finished: request(r) });
  });
  const inspect = `(async()=>{${face}
    const row=()=>{const es=[...document.querySelectorAll('${outline(q)}')];return es.find(visible)||es[0]},
      targets=()=>({outline:row(),${c ? `setting:find(${N(c)}),save:document.querySelector("#lg-section-save")` : ""}}),
      rect=e=>{const {x,y,width,height}=e.getBoundingClientRect();return [x,y,width,height]},
      before=Object.fromEntries(Object.entries(targets()).map(([k,e])=>[k,e&&rect(e)]));
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const state=(k,e)=>{
      if(!e)return {visible:false,moving:null,covered:null,enabled:null};
      const box=rect(e),[x,y,w,h]=box,hit=document.elementFromPoint(x+w/2,y+h/2);
      const covered=hit?!e.contains(hit):null;
      return {visible:visible(e),box,moving:before[k]?JSON.stringify(before[k])!==JSON.stringify(box):null,
        enabled:!e.closest(':disabled,[aria-disabled=true],[inert]'),covered,
        by:covered?hit.localName+(hit.id?"#"+hit.id:"")+[...hit.classList].map(v=>"."+v).join(""):null};
    };
    return Object.fromEntries(Object.entries(targets()).map(([k,e])=>[k,state(k,e)]));
  })()`;
  const sample = async (second: number) => {
    const at = t.at, active = [...running].map(request);
    const state = await Promise.race([js<Obj>(p, inspect).catch(reason), sleep(700, { probe: "pending" })]);
    t.log({ second, at, ...state, requests: active });
  };
  await sample(0);
  const start = Date.now();
  const action = work().catch(e => {
    const waits = String(e).match(/waiting for locator|locator resolved|waiting for element to be visible, enabled and stable|not stable|not enabled|not visible|intercepts pointer events|scrolling into view|done scrolling|performing click action|click action done|waiting for scheduled navigations/g);
    t.log({ stopped: t.at, ...reason(e), waits: waits?.slice(-6) });
    t.at = "stopped";
  });
  for (let second = 1; second <= 20; second++) {
    await sleep(Math.max(0, start + second * 1000 - Date.now()));
    await sample(second);
  }
  await action;
}
trial("G", 322, async t => {
  const p = await longest(t);
  await watch(t, p, "p_go", async () => {
    await t.step("outline click", () => p.locator(outline("p_go")).filter({ visible: true }).first().click({ timeout: 6000 }));
    t.at = "clicked";
  });
});
trial("G", 162, async t => {
  const c = byId("part-car/style/picked-answer-colour");
  const { w, one } = await fresh(t, c.entry, c);
  const queued = Date.now();
  t.log({ queued: c.id });
  await turn("T320.1-4 390 part-car", async () => {
    t.log({ queueMs: Date.now() - queued });
    const p = await t.step("open Car", () => openEditor(w.s, one, 390));
    await watch(t, p, one.q, async () => {
      const select = () => t.step("find row", () => row(p, one, c));
      const pick = (name: string) => t.step("press " + name, () => press(p, c, name));
      const canvas = () => t.step("canvas", () => onCanvas(p, one, 390));
      const page = () => t.step("visitor", () => onPage(w, one, 390));
      const keep = async () => {
        await t.step("Save", () => saved(p, one));
        await t.step("reload", () => again(p)); await select(); await page();
      };
      const seen = await select();
      const other = seen.names.includes("Error") ? "Error" : seen.names.find(n => !/^(Theme|#)/.test(n));
      await page(); await canvas(); await select();
      await pick(OWN); await canvas(); await keep();
      await pick("Theme"); await canvas(); await keep(); await canvas();
      await select(); await pick(OWN); await t.step("Reset", () => resetChoice(p, c));
      if (other) { await pick(other); await keep(); await canvas(); }
      t.at = "finished";
    }, c);
  });
});

// Compare two independent drafts. Nothing in the reference editor is pressed after opening the row.
for (const [r, width, id] of [
  // The request calls the phone case R262. REDS.txt numbers this Yes / No row R112.
  [262, 390, "part-yes-no/style/card-colour"], [203, 1280, "part-yes-no/style/card-colour"],
  [106, 390, "part-button/style/colour"],
] as const) trial("H", r, async t => {
  const c = byId(id);
  t.log({ id, width, redsIndex: r === 262 ? 112 : r, path: colourPlace(c, OWN) });
  async function open(which: string) {
    const { w, one } = await fresh(t, c.entry, c);
    const p = await t.step("open " + which, () => openEditor(w.s, one, width));
    await t.step("select " + which, () => row(p, one, c));
    await t.step("canvas " + which, () => onCanvas(p, one, width));
    await t.step("locate " + which, () => row(p, one, c));
    return { p, one, stored: places(part(w, one), c) };
  }
  const reference = await open("untouched"), edited = await open("edited");
  await t.step("own colour", () => press(edited.p, c, OWN));

  // Re-find the row on each paint. The narrow, transparent select can have a
  // different caption from the text or placeholder that is actually visible.
  const pairs = new Map<string, Obj>();
  async function probe({ p, one, stored }: Awaited<ReturnType<typeof open>>, reset: boolean) {
    await p.exposeFunction("tryColour", ({ node, ...info }: Obj) => {
      const pair = pairs.get(info.phase) ?? {};
      pair[reset ? "edited" : "untouched"] = { ...info, draft: node ? places(node, c) : null, stored };
      pairs.set(info.phase, pair);
      if (pair.edited && pair.untouched) t.log(pair);
    });
    return js<boolean>(p, `(async()=>{${face}
      const q=${N(one.q)}, current=()=>find(${N(c)}),
        scope=e=>e?.closest("[data-insp-control]")??e,
        all=(e,s)=>[...(e?.querySelectorAll(s)??[])].filter(visible),
        button=()=>all(scope(current()),"[data-look-reset]")[0],
        label=e=>(e.innerText||e.getAttribute("aria-label")||"").trim();
      const canvas=()=>{
        const d=document.querySelector("${phone}")?.contentDocument,
          part=all(d,'[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]')[0];
        if(!part)return null;
        return [part,...all(part,"button,[data-lg-choice],.lg-btn,.lg-card,.lg-btn-answer")]
          .filter(e=>!e.closest("[data-selection-chrome],[data-studio-handle],[data-canvas-name]"))
          .map(e=>{const s=d.defaultView.getComputedStyle(e);return {element:e.localName+"."+[...e.classList].join("."),
            ink:s.color,background:s.backgroundColor,border:s.borderTopColor}});
      };
      let start=performance.now();
      const take=phase=>{
        const afterMs=Math.round(performance.now()-start), e=current(), box=scope(e),
          h=all(e,"input[type=text]")[0], s=all(e,"select")[0],
          spot=all(e,"input[type=color],[data-look-spot],[data-colour-swatch]")[0],
          option=s?.selectedOptions[0]?.label??null,
          shown=s&&s.getBoundingClientRect().width>=24&&getComputedStyle(s).color!=="rgba(0, 0, 0, 0)",
          active=all(e,'[aria-pressed=true],[aria-checked=true],input:checked').filter(b=>!b.hasAttribute("data-look-desktop")).map(label);
        if(s?.value&&option&&!/^(Theme|Funnel default)/.test(option))active.push(option);
        return {phase,afterMs,...selected(),matched:e?id(e):null,
          heading:all(e,"[data-part-caption],.form-label,.lg-insp-label")[0]?.innerText??null,
          caption:shown?option:(h?.value||h?.placeholder||null),option,selectValue:s?.value??null,
          hex:h?.value??null,hint:h?.placeholder??null,ink:spot?(spot.type==="color"?spot.value:getComputedStyle(spot).backgroundColor):null,
          dot:!!all(box,"[data-here-dot]").length,reset:!!button(),active,canvas:canvas(),
          pending:structuredClone(pending(q)),node:draft(q)};
      };
      await window.tryColour(take("before Reset"));
      const b=button();
      if(${reset}&&(!b||b.disabled))return false;
      start=performance.now();
      if(${reset})b.click();
      const now=window.tryColour(take("same turn"));
      const later=ms=>new Promise(done=>setTimeout(done,Math.max(0,start+ms-performance.now())))
        .then(()=>window.tryColour(take(ms+" ms")));
      const frame=new Promise(done=>requestAnimationFrame(done)).then(()=>window.tryColour(take("next frame")));
      await Promise.all([now,frame,later(500),later(3000)]);
      return true;
    })()`);
  }
  const [clicked] = await t.step("Reset and compare", () =>
    Promise.all([probe(edited, true), probe(reference, false)]));
  if (!clicked) t.log({ stopped: "no Reset" });
});

// Keep the widget, preset and exact box distinct, even if Auto occurs in two of them.
for (const [r, name] of [
  [282, "Choice card height"], [288, "Picture cards card height"], [310, "Email box height"],
] as const) trial("I", r, async t => {
  const x = pairOf(name), w = await t.step("fixture " + name, () => t.use(world([x.entry])));
  const one = await t.step("clean height", () => screen(w, x, "clean"));
  const p = await t.step("open " + name, () => openEditor(w.s, one, 390));
  const open = () => t.step("open Style", () => style(p, one.q));
  const fields = (node: Obj) => leaves(node).filter(v => x.owner.test(v) ||
    /^look\.[^.]+\.(box\.pad\.(top|bottom)|size\.(pad_y|box_sizing))(@desktop)?=/.test(v));
  const sample = async (phase: string, reset = false) => {
    t.at = phase;
    const { node, ...info } = await js<Obj>(p, `(()=>{${face}
      const q=${N(one.q)}, ids=${N(x.named.map(s => x.entry + "/style" + s))},
        locate=()=>[...root.querySelectorAll("[data-insp-control],[data-look-preset],[data-look-key]")].filter(e=>
          visible(e)&&(ids.includes(e.dataset.inspControl)||ids.includes(e.dataset.lookPreset)||
          e.dataset.lookKey===${N(x.key)}||e.dataset.inspControl?.endsWith(${N(x.exact)}))),
        inside=(es,s)=>[...new Set(es.flatMap(e=>[...e.querySelectorAll(s)]))].filter(visible),
        resetOf=es=>inside(es,"button").find(b=>!b.disabled&&(b.hasAttribute("data-look-reset")||
          /^(↺|reset)/i.test((b.getAttribute("aria-label")||b.textContent).trim())));
      const before=resetOf(locate());
      if(${reset})before?.click();
      const es=locate(), selects=inside(es,"select"), boxes=inside(es,"input[type=number]"),
        choices=inside(es,'[aria-pressed=true],[aria-checked=true]').filter(e=>!e.hasAttribute("data-look-desktop")),
        unit=selects.find(s=>[...s.options].some(o=>o.label.trim()==="px")),
        listed=selects.map(s=>({label:s.selectedOptions[0]?.label??null,value:s.value})),
        picked=choices.map(e=>(e.innerText||e.getAttribute("aria-label")||"").trim());
      for(const o of listed)if(/^(Auto|Theme|Small|Medium|Large|Extra large)$/.test(o.label))picked.push(o.label);
      return {...selected(),matched:es.map(id),picked,listed,unit:unit?.selectedOptions[0]?.label??null,
        number:boxes[0]?.value??null,boxes:boxes.map(b=>({value:b.value,hint:b.placeholder})),
        dot:!!inside(es,"[data-here-dot]").length,reset:!!resetOf(es),clicked:${reset}&&!!before,
        pending:structuredClone(pending(q)),node:draft(q)};
    })()`);
    t.log({ name, phase, ...info, draft: node ? fields(node) : null, stored: fields(part(w, one)) });
    return info.clicked;
  };
  const save = async (phase: string) => {
    await t.step("Save " + phase, () => saved(p, one));
    t.log({ phase: phase + " saved", stored: fields(part(w, one)) });
  };
  await open(); await sample("opening");
  await t.step("type 150", () => typeHeight(p, x, 150));
  await sample("typed"); await save("typed"); await open(); await sample("before Reset");
  if (!await sample("Reset click", true)) { t.log({ stopped: "no Reset" }); return; }
  await quiet(p); await sample("Reset settled"); await save("Reset");
});

// The non-exported settings, fold and geometry readers from 3-longest.
// Keep its layout work in the clock, discarding the findings.
const foldReaders = String.raw`window.T320 = (() => { const T = T304, seen = T.seen, own = T.own, side = T.side, box = T.box, refs = [null], ref = e => { const i = refs.indexOf(e); return i >= 0 ? i : refs.push(e) - 1; }; // references, no marks in the page: a mark between two measures makes the browser lay everything out again
  const said = e => (T.text(e) || e.getAttribute("aria-label") || e.placeholder || e.value || e.tagName.toLowerCase()).slice(0, 44);
  const white = c => { const m = c.match(/[\d.]+/g).map(Number); return m[0] > 235 && m[1] > 235 && m[2] > 235; };
  const hexBox = e => e.matches("input[type=text]") && !!e.closest("[data-studio-colour], [data-look-control=colour]") || /^#/.test(e.value || e.placeholder || "");
  const settings = () => { const times = {}, kept = new Map(), box = e => { let b = kept.get(e); if (!b) kept.set(e, b = e.getBoundingClientRect()); return b; }; const shown = [...side().querySelectorAll("select, input:not([type=hidden]), textarea, button, [role=radio]")].filter(x => seen(x) && !x.disabled); const all = T.names(), heads = T.heads(), stops = [...all, ...heads];
    return all.map(e => { const name = own(e), key = name + "#" + (times[name] = (times[name] ?? 0) + 1), b = box(e);
      const low = Math.min(...stops.filter(o => o !== e && !o.contains(e) && !e.contains(o)).map(o => box(o).top).filter(t => t >= b.bottom - 1), Infinity);
      const frame="[data-insp-control],[data-look-key],[data-look-preset]";
      const here = x => {
        if(x.matches("[data-here-role]")||x.closest("[data-here-role]+[data-choice-bar]"))return false;
        const container=e.closest(frame);
        if(container && !container.contains(x))return false;
        const r = box(x), y = (r.top + r.bottom) / 2; return y > b.top - 6 && y < low; };
      const inside = shown.filter(here);
      const lists = inside.filter(x => x.matches("select")).map(x => ({ id: ref(x), now: x.selectedOptions[0]?.label.trim() ?? "", offered: [...x.options].filter(o => !o.disabled && !o.hidden).map(o => o.label.trim()) }));
      const bars = new Map(); for (const x of inside.filter(x => x.matches("button:not([data-look-reset],[data-look-desktop]), [role=radio]") || x.matches("input[type=radio]"))) { const at = x.matches("input") ? x.closest("label") ?? x : x, p = at.parentElement; if (!bars.has(p)) bars.set(p, []); if (!bars.get(p).includes(at)) bars.get(p).push(at); }
      const choices = [...bars.values()].map(bs => bs.map(x => ({ id: ref(x), says: T.text(x), can: x.hasAttribute("aria-pressed") || x.hasAttribute("aria-checked"), on: x.getAttribute("aria-pressed") === "true" || x.getAttribute("aria-checked") === "true" || !!x.querySelector("input:checked") || (!x.hasAttribute("aria-pressed")&&!x.hasAttribute("aria-checked")&&!x.querySelector("input")&&white(getComputedStyle(x).color)) }))).filter(bs => bs.length > 1 && bs.every(x => x.says) && bs.some(x => x.on || x.can));
      const boxes = inside.filter(x => x.matches("textarea, input:not([type=radio]):not([type=checkbox]):not([type=file]):not([type=color])") && !x.readOnly ).map(x => ({ id: ref(x), hex:hexBox(x),type: x.matches("textarea") ? "area" : x.type, mode: x.inputMode || "", max: x.max || "", length: x.maxLength || 0, value: x.value, unit: /^(px|%|×|x|s|ms|°)$/.test(own(x.nextElementSibling ?? x)) }));
      const ticks = inside.filter(x => x.matches("input[type=checkbox]")).map(x => ({ id: ref(x), type:"checkbox",on: x.checked }));
      return { key, name, lists, choices, boxes, ticks }; }); };
  const loose = () => { const got = new Set(settings().flatMap(s => [...s.boxes, ...s.ticks].map(b => b.id))); return [...side().querySelectorAll("textarea, input[type=text], input:not([type]), input[type=url], input[type=number], input[type=checkbox]")].filter(e => seen(e) && !e.disabled && !e.readOnly  && !got.has(ref(e))).map(e => ({ id: ref(e), hex:hexBox(e),type: e.matches("textarea") ? "area" : e.type, mode: e.inputMode || "", max: e.max || "", length: e.maxLength || 0, value: e.value, on: e.checked, unit: false })); };
  const tried=new Set();
  const heads=()=>{
    const count=new Map();
    return T.heads().flatMap(e=>{
      if(!e.matches("summary")&&(e.matches("[aria-haspopup],select,input")||box(e).width<=box(side()).width*.6))return [];
      const name=own(e)||T.text(e);
      if(!name)return [];
      const n=(count.get(name)||0)+1;count.set(name,n);
      const key=name+"#"+n;
      return [{key,e,open:e.matches("summary")?e.closest("details").open:e.getAttribute("aria-expanded")==="true"}];
    });
  };
  const shut=()=>{
    const all=heads();
    const h=all.find(h=>!h.open&&!tried.has(h.key));
    if(h){tried.add(h.key);return ref(h.e)}
  };
  const nameOf = e => { const b = box(e), before = T.names().filter(n => box(n).top <= b.top + 4); return before.length ? own(before.at(-1)) : ""; };
  const where = e => { const n = nameOf(e); return "‘" + said(e) + "’" + (n && n !== said(e) ? " under ‘" + n + "’" : ""); };
  const pen = document.createElement("canvas").getContext("2d");
  const spans = () => { const out = []; for (const e of [side(), ...side().querySelectorAll("*")]) { if (!seen(e) || e.closest("svg, option, script, style, textarea, select")) continue;
    for (const n of e.childNodes) { if (n.nodeType !== 3 || !n.data.trim()) continue; const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); if (b.width > 1 && b.height > 1) out.push({ e, b }); } } return out; };
  const look = () => { const out = [], add = s => { if (!out.includes(s)) out.push(s); }, S = side(), panel = box(S), right = Math.min(panel.right, innerWidth), r1 = v => Math.round(v * 10) / 10;
    const texts = spans(), controls = [...S.querySelectorAll("button, input:not([type=hidden]), select, textarea, [role=radio], [role=tab]")].filter(seen);
    for (const { e, b } of texts) { const s = getComputedStyle(e);
      let held = false; for (let up = e; up && up !== S; up = up.parentElement) { const u = getComputedStyle(up), c = box(up); if (u.overflowX !== "visible" && !/auto|scroll/.test(u.overflowX) && (b.right > c.right + 1 || b.left < c.left - 1)) { held = true; add((u.textOverflow === "ellipsis" && e.matches("[data-t320-own]") ? "shortened: " : "cut: ") + where(e) + " is " + r1(Math.max(b.right - c.right, c.left - b.left)) + " px wider than its place of " + r1(c.width)); break; }
        if (u.overflowY !== "visible" && !/auto|scroll/.test(u.overflowY) && (b.bottom > c.bottom + 2 || b.top < c.top - 2)) { add("cut: " + where(e) + " is " + r1(Math.max(b.bottom - c.bottom, c.top - b.top)) + " px higher than its place of " + r1(c.height)); break; } }
      if (!held && (b.right > right + 1 || b.left < panel.left - 1)) add("cut: " + where(e) + " leaves the panel by " + r1(Math.max(b.right - right, panel.left - b.left)) + " px"); }
    for (const e of controls) { const b = box(e), s = getComputedStyle(e);
      if(e.matches("textarea") && (e.scrollHeight>e.clientHeight+1||e.scrollWidth>e.clientWidth+1))add("cut: "+where(e));
      for(let parent=e.parentElement;parent&&parent!==S;parent=parent.parentElement){
        const c=box(parent),p=getComputedStyle(parent);
        if(/hidden|clip/.test(p.overflowX)&&(b.left<c.left-1||b.right>c.right+1)||/hidden|clip/.test(p.overflowY)&&(b.top<c.top-1||b.bottom>c.bottom+1))add("cut: "+where(e));
      } if (b.right > right + 1 || b.left < panel.left - 1) add("cut: the control " + where(e) + " leaves the panel by " + r1(Math.max(b.right - right, panel.left - b.left)) + " px");
      if (e.matches("select,input[type=text],input[type=url],input:not([type]),input[type=number],input[inputmode=numeric],input[inputmode=decimal]") && parseFloat(s.opacity) > 0 && !/0\)$/.test(s.color.startsWith("rgba") ? s.color : "")) { pen.font = s.font || s.fontWeight + " " + s.fontSize + " " + s.fontFamily; const t = e.matches("select") ? e.selectedOptions[0]?.text.trim() ?? "" : e.value, w = pen.measureText(t).width, room = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); if (t && w > room + 1) add("cut: " + t + " in the box under ‘" + nameOf(e) + "’ needs " + r1(w) + " px and has " + r1(room)); } }
    const still = e => { for (let up = e; up && up !== S; up = up.parentElement) if (/sticky|fixed/.test(getComputedStyle(up).position)) return false; return true; };
    const items = [...texts.filter(t => !t.e.closest("button, [role=radio], [role=tab]")).map(t => ({ e: t.e, b: t.b })), ...controls.map(e => ({ e, b: box(e) }))].filter(i => still(i.e));
    for (let i = 0; i < items.length; i++) for (let k = i + 1; k < items.length; k++) { const a = items[i], z = items[k]; if (a.e.contains(z.e) || z.e.contains(a.e)) continue; const same = a.e.closest("[data-studio-colour], [data-look-control=colour]"); if (same && same.contains(z.e)) continue;
      const x = Math.min(a.b.right, z.b.right) - Math.max(a.b.left, z.b.left), y = Math.min(a.b.bottom, z.b.bottom) - Math.max(a.b.top, z.b.top); if (x > 1.5 && y > 1.5) add("overlap: " + where(a.e) + " and " + where(z.e) + " by " + r1(x) + " x " + r1(y) + " px"); }
    for (const e of [S, ...S.querySelectorAll("*")]) { if (!seen(e) || e.closest("svg")) continue; const s = getComputedStyle(e), kids = [...e.children].filter(k => seen(k) && !/absolute|fixed/.test(getComputedStyle(k).position)), wraps = /flex/.test(s.display) && s.flexWrap !== "nowrap" && /^row/.test(s.flexDirection) || /grid/.test(s.display) && s.gridTemplateColumns.split(" ").length > 1 || s.display === "block" && kids.length > 2 && kids.every(k => /^inline/.test(getComputedStyle(k).display));
      if (!wraps || kids.length < 2) continue; const rows = []; for (const k of kids) { const b = box(k), r = rows.find(r => b.top < r.bottom - 2 && b.bottom > r.top + 2); if (r) { r.kids.push(k); r.top = Math.min(r.top, b.top); r.bottom = Math.max(r.bottom, b.bottom); } else rows.push({ top: b.top, bottom: b.bottom, kids: [k] }); }
      if (rows.length < 2) continue; const wide = e.clientWidth; for (const r of rows) if (r.kids.length === 1 && box(r.kids[0]).width < wide * .6 && (rows.some(o => o.kids.length > 1) || r === rows.at(-1))) add("alone on its row: " + where(r.kids[0]) + ", " + r1(box(r.kids[0]).width) + " px of " + r1(wide)); }
    return out; };
  return { refs, settings, loose, shut, look }; })()`;

// Same order and values as FILL for p_long. Stream each interval before the next
// edit so even a panel that never finishes leaves the last operation in the log.
const fillFolds = String.raw`(async LONG=>{
  const P=T320, done=new Set(), clock=()=>performance.now(), round=x=>Math.round(x*10)/10;
  let scanMs=0, scans=0;
  const scan=read=>{
    const start=clock();
    try{return read()}finally{scanMs+=clock()-start;scans++}
  };
  const timed=async(key,edit)=>{
    await window.tryTime({start:key});
    const start=clock();
    let dispatched,changed=false;
    try{
      changed=edit();
      dispatched=clock();
      if(changed)await new Promise(r=>setTimeout(r,60));
    }finally{
      const end=clock();
      await window.tryTime({done:key,changed,dispatchMs:round((dispatched??end)-start),
        waitMs:round(end-(dispatched??end)),tookMs:round(end-start)});
    }
  };
  const get=id=>{
    const e=P.refs[id];
    if(!e?.isConnected||!T304.seen(e)||e.disabled)throw Error("missing control");
    return e;
  };
  const put=(e,v)=>{
    e.focus();
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),"value").set.call(e,v);
    for(const event of ["input","change"])e.dispatchEvent(new Event(event,{bubbles:true}));
    e.blur();return true;
  };
  const unfold=async()=>{
    for(let i=0;i<40;i++){
      const id=scan(P.shut);if(!id)return;
      const e=get(id);
      await timed("open fold "+T304.text(e).slice(0,44),()=>{e.click();return true});
    }
    throw Error("unfinished folds");
  };
  const nothing=/^(none|no|not set|off|theme|default|auto|inherit|automatic|funnel default)$/i;
  const longest=xs=>xs.filter(x=>x&&!nothing.test(x)).sort((a,b)=>b.length-a.length)[0]??xs.slice().sort((a,b)=>b.length-a.length)[0];
  const write=(b,key)=>timed(key,()=>{
    const e=get(b.id);
    if(b.type==="checkbox"){if(b.on)return false;e.click();return true}
    const text=b.type==="url"?"https://example.com/"+"a-long-address/".repeat(8):LONG;
    const want=b.hex?"#C2185B":b.type==="number"||/numeric|decimal/.test(b.mode)||b.unit?b.max||"999":
      b.length>0?text.slice(0,b.length):text;
    return b.value!==want&&put(e,want);
  });
  const state=()=>scan(P.settings).filter(s=>s.name!=="Different here");
  const report=async key=>{
    await window.tryTime({measured:key,scans,tookMs:round(scanMs)});
    scanMs=0;scans=0;
  };
  for(let i=0;i<200;i++){
    await unfold();
    const s=state().find(x=>!done.has(x.key));
    if(!s)break;
    done.add(s.key);
    await window.tryTime({start:"locate controls "+s.key});
    const now=()=>state().find(x=>x.key===s.key);
    for(let j=0;j<s.ticks.length;j++)await write(now().ticks[j],s.key+"/tick/"+j);
    for(let j=0;j<now().choices.length;j++){
      const choices=now().choices[j],want=longest(choices.map(x=>x.says)),choice=choices.find(x=>x.says===want);
      await timed(s.key+"/choice/"+j,()=>{if(choice.on)return false;get(choice.id).click();return true});
    }
    for(let j=0;j<now().lists.length;j++){
      const list=now().lists[j],e=get(list.id),want=longest(list.offered);
      await timed(s.key+"/list/"+j,()=>list.now!==want&&put(e,[...e.options].find(o=>!o.disabled&&!o.hidden&&o.label.trim()===want).value));
    }
    for(let j=0;j<now().boxes.length;j++)await write(now().boxes[j],s.key+"/box/"+j);
    await report("locate controls "+s.key);
  }
  await unfold();
  const loose=scan(P.loose);
  for(let i=0;i<loose.length;i++)await write(scan(P.loose)[i],"loose/"+i);
  await unfold();await report("remaining controls");
})(${N(LONG)})`;

trial("J", 320, async t => {
  const p = await longest(t);
  await t.step("open p_long", () => p.locator(outline("p_long")).filter({ visible: true }).first().click());
  await t.step("open Style", async () => {
    await openTab(p, panel + " [role=tab], " + panel + " [data-insp-tab-btn]", "Style");
    await settle(p);
  });
  const [role] = await t.step("read roles", () => roleNames(p));
  t.log({ width: 390, role: role ?? null });
  if (role) await t.step("open " + role, async () => { await chooseRole(p, role); await settle(p); });
  await t.step("prepare measurements", async () => {
    await longRow(p, "No such setting");
    await js(p, foldReaders + ";void 0");
    await p.exposeFunction("tryTime", (fact: Obj) => {
      if (fact.start) t.at = fact.start;
      t.log(fact);
    });
  });
  try { await t.step("fill folds", () => js(p, fillFolds)); }
  catch (e) { t.log({ stopped: t.at, ...reason(e) }); }
  await t.step("settle panel", async () => {
    await p.mouse.move(2, 2); await settle(p);
    await js(p, `T304.side().querySelectorAll("*").forEach(e=>e.toggleAttribute("data-t320-own",
      !e.matches("script,style,option")&&T304.own(e).includes(${N(LONG.slice(0, 24))})))`);
  });
  await t.step("measure final controls", () => js(p, "[T320.settings().length,T320.loose().length]"));
  await t.step("measure geometry", () => js(p, "T320.look().length"));
  await t.step("measure design rules", () => judge(p, { root: panel, panelSpacing: true, content: "[data-t320-own]" }));
  await t.step("measure labels", () => labels(p, panel));
});

// R149 already prints the same leaves in A, with both drawings.
for (const [r, width, id] of [
  [146, 390, "part-plan-cards/style/badge-colour"], [239, 1280, "part-plan-cards/style/badge-colour"],
  [242, 1280, "part-addon-offer/style/button-colour"],
] as const) trial("K", r, async t => {
  const c = byId(id), map = rows.find(m => m.control === id)!;
  t.log({ id, width, role: map.role, path: c.path, colourPlace: colourPlace(c, OWN) });
  const { w, one } = await fresh(t, c.entry, c), before = part(w, one);
  const p = await t.step("open editor", () => openEditor(w.s, one, width));
  await t.step("find " + id, () => row(p, one, c));
  await snapshot(t, p, w, one, c, "before press");
  await t.step("press " + OWN, () => press(p, c, OWN));
  await snapshot(t, p, w, one, c, "own");
  await t.step("Save", () => saved(p, one));
  const after = part(w, one);
  t.log({ phase: "saved", before: places(before, c), after: places(after, c) });
  changes(t, "saved", before, after);
});

// The frame can draw two different overlays. The visitor's scratch cover is
// paint inside a canvas, whose CSS background alone is usually transparent.
function surface(one: One, canvas: boolean) {
  return `const d=${canvas ? `document.querySelector("${phone}").contentDocument` : "document"},
    css=e=>d.defaultView.getComputedStyle(e), rect=e=>{
      const {x,y,width,height}=e.getBoundingClientRect();return {x,y,width,height};
    },
    shown=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&rect(e).width>0&&rect(e).height>0,
    name=e=>e.localName+[...e.classList].map(k=>"."+k).join(""),
    part=[...d.querySelectorAll('[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]')].find(shown);`;
}
async function colourSurface(t: Trial, p: Tab, one: One, phase: string) {
  const canvas = phase.startsWith("canvas");
  if (canvas) await onCanvas(p as Ed, one, 390);
  const reading = await js<Obj>(p, `(()=>{${surface(one, canvas)}
    const popup=${one.entry === "part-popup"}, host=popup
      ? ${canvas ? 'part?.closest("[data-lg-section],section,.lg-content")' :
        `d.querySelector('.lg-dyn-popup-host>[data-lg-section-id="${one.id}"]')`} : part;
    if(!host)return {host:null};
    const layers=popup?[...new Set([host,part?.closest("[data-lg-section],section"),
      part?.closest(".lg-content")].filter(Boolean))]:
      [...host.querySelectorAll("[data-studio-layout-cover],[data-lg-scratch-preview],[data-lg-scratch-cover]")];
    return {host:name(host),box:rect(host),content:!!host.innerText.trim(),
      layers:layers.map(e=>{
        const kind=["data-studio-layout-cover","data-lg-scratch-preview","data-lg-scratch-cover",
          "data-lg-dyn-panel","data-lg-section"].find(k=>e.hasAttribute(k));
        const s=css(e), pixel=e.localName==="canvas"&&e.width&&e.height
          ? Array.from(e.getContext("2d").getImageData(2,2,1,1).data) : null;
        return {element:name(e),kind,visible:shown(e),box:rect(e),z:s.zIndex,background:s.backgroundColor,
          pixel,colour:pixel?"rgb("+pixel.slice(0,3).join(", ")+")":s.backgroundColor};
      })};
  })()`);
  t.log({ phase, ...reading });
}

for (const [r, id] of [
  [173, "part-scratch/style/cover-colour"], [174, "part-popup/style/panel-colour"],
] as const) trial("L", r, async t => {
  const c = byId(id), { w, one } = await fresh(t, c.entry);
  t.log({ id, width: 390, own: OWN });
  if (r === 173) await t.step("prepare covered text and height", () => begin(w, one, x => {
    x.design_overrides = { size: { height: { custom_px: 180, exact: true } } };
    x.props.dyn.scratch = { cover: "accent", cover_pattern: "plain", text: "Reveal your gift" };
    x.children = [text("gift", "Your gift is ready")];
  }));
  else await t.step("clear sample panel colour", async () => {
    // The sample popup already has a headline, subheadline, body and button.
    const url = "/dyn/l7/settings?quote=" + new URL(one.edit).searchParams.get("quote_id");
    const settings = await w.s.send("GET", url), rules = settings.rules ?? settings.settings.rules;
    for (const rule of rules) if (rule.popup === one.id) delete rule.panel;
    await w.s.send("PUT", url, { rules });
  });
  const p = await t.step("open editor", () => openEditor(w.s, one, 390));
  await t.step("find " + id, async () => {
    if (r === 174) {
      await style(p, "part-popup");
      const colours = p.locator(panel + ' [data-insp-tab-btn="Colours"]').filter({ visible: true }).first();
      if (await colours.count()) { await colours.click(); await quiet(p); }
      t.log({ coloursTab: !!await colours.count() });
    }
    await row(p, one, c);
    t.log(await js<Obj>(p, `(()=>{${face}const e=find(${N(c)});
      return {...selected(),matched:e&&id(e),fold:e?.closest("details")?.querySelector("summary")?.innerText??null}
    })()`));
  });
  await t.step("press " + OWN, () => press(p, c, OWN));
  t.log({ phase: "own", hex: (await read(p, c))?.hex, stored: places(part(w, one), c) });
  const canvas = (phase: string) => t.step(phase, () => colourSurface(t, p, one, phase))
    .catch(e => t.log({ stopped: phase, ...reason(e) }));
  await canvas("canvas before Save");
  await t.step("Save", () => saved(p, one));
  t.log({ phase: "saved", stored: places(part(w, one), c) });
  await canvas("canvas after Save");
  await t.step("visitor after Save", async () => {
    const v = await w.s.open(390, 844);
    try { await visit(v, one, 390); await colourSurface(t, v, one, "visitor after Save"); }
    finally { await v.context().close(); }
  });
});

// Compare CSS pixels in each viewport and offsets within the container.
// A border across a slot and a freestanding connector are separate facts.
async function stepLines(p: Tab, one: One, canvas: boolean, children: string[]) {
  return js<Obj>(p, `(()=>{${surface(one, canvas)}
    if(!part)return {host:null};
    const host=rect(part), position=e=>{
      const b=rect(e);return {...b,left:b.x-host.x,top:b.y-host.y};
    };
    const slots=${N(children)}.map(q=>{
      const e=part.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
      if(!e)return {q,element:null};
      let slot=e;
      while(slot.parentElement!==part)slot=slot.parentElement;
      const b=position(slot),s=css(slot),h=parseFloat(s.borderTopWidth);
      return {q,element:name(e),box:position(e),slot:name(slot),slotBox:b,
        border:h?{...b,height:h,colour:s.borderTopColor,style:s.borderTopStyle}:null};
    });
    const lines=[...part.querySelectorAll("[data-lg-step-line]")].map(e=>({
      element:name(e),visible:shown(e),box:position(e),colour:css(e).backgroundColor
    }));
    return {width:d.defaultView.innerWidth,host,tracks:css(part).gridTemplateColumns,
      slots,lineElement:lines.length>0,lines};
  })()`);
}
for (const [r, width, layout] of [
  [168, 390, "side by side"], [265, 1280, "side by side"],
  [168, 390, "below"], [265, 1280, "below"], [264, 1280, "vertical Group"],
] as const) trial("M", r, async t => {
  const entry = r === 264 ? "part-group" : "part-columns";
  const c = byId(entry + "/content/settings-for-the-chosen-way/steps-line-between-the-steps");
  const { w, one } = await fresh(t, entry);
  // Columns only honours mobile=stack on phones. On desktop positions
  // one and three are in the left track. Also run a plain two-item Stack
  // so the spacer cannot be mistaken for one of the two steps.
  const spacer = width === 1280 && layout === "below";
  await t.step("prepare steps", () => begin(w, one, x => {
    delete x.look; delete x.design_overrides;
    x.props = { dyn: { steps: {} }, gap: "xl", align: "start",
      ...(entry === "part-group" ? { direction: "vertical" } :
        { ratio: "50/50", mobile: layout === "below" ? "stack" : "keep" }) };
    x.children = [text("step_one", "First step"), text("step_two", "Second step")];
    if (spacer) x.children.splice(1, 0, { type: "Spacer", question_id: "empty_right", props: { size: "xs" } });
  }));
  const p = await t.step("open editor", () => openEditor(w.s, one, width));
  await t.step("find line colour", () => row(p, one, c));
  await t.step("press " + OWN, () => press(p, c, OWN));
  await t.step("Save", () => saved(p, one));
  const node = part(w, one), children = node.children.map((x: Obj) => x.question_id);
  t.log({ phase: "saved", width, entry, spacer, children, stored: places(node, c) });
  const canvas = await t.step("canvas after Save", async () => {
    await onCanvas(p, one, width);
    return stepLines(p, one, true, children);
  }).catch(e => ({ stopped: t.at, ...reason(e) }));
  const visitor = await t.step("visitor after Save", async () => {
    const v = await w.s.open(width, width === 390 ? 844 : 900);
    try { await visit(v, one, width); return await stepLines(v, one, false, children); }
    finally { await v.context().close(); }
  }).catch(e => ({ stopped: t.at, ...reason(e) }));
  t.log({ width, layout, canvas, visitor });
}, layout);

// Wait for the selected part's plan to be applied. A 200 for the timing
// panel or another question can precede the Style panel's own redraw.
const picker = (one: One) => `document.querySelector('${panel} [data-insp-entry="${one.entry}"]:not([hidden]) select[data-here-role]')`;
async function loaded(t: Trial, p: Ed, one: One, role?: string) {
  await t.step("apply looks/plan", async () => {
    await p.waitForFunction(`(()=>{const s=${picker(one)};
      return s&&!s.disabled&&!s.parentElement.hidden&&(!${N(role ?? "")}||s.value===${N(role ?? "")})&&
        window.__LG_INSPECTOR__.studio.selected()?.question_id===${N(one.q)};
    })()`, undefined, { timeout: 9500 });
    await quiet(p); await expandStyle(p); await settle(p);
  });
  const current = await js<string>(p, `${picker(one)}.value`);
  const replies = p.sent.filter(x => x.path.endsWith("/looks/plan") && x.method === "POST").filter(x => {
    const body = JSON.parse(x.body);
    return body.part?.questionId === one.q && body.role === current && !body.changes;
  });
  t.log({ plan: "applied", role: current, status: replies.at(-1)?.status ?? null });
  return current;
}

const heightFace = String.raw`${face}
  const controls="[data-insp-control],[data-look-preset],[data-look-key]",
    all=(el,selector)=>[...(el?.querySelectorAll(selector)??[])].filter(visible),
    fields=all(root,controls).filter(e=>e.closest('[data-insp-tab="Style"]')&&
      (/height/i.test([e.dataset.inspControl,e.dataset.lookPreset,e.dataset.lookKey,head(e)].join(" "))&&
        !/line[_ -]height/i.test([head(e),e.dataset.lookKey].join(" ")))),
    boxes=e=>all(e,'input[type=number],input[inputmode=numeric],input[inputmode=decimal]').filter(b=>b.closest(controls)===e),
    enabled=e=>!e.readOnly&&!e.closest(':disabled,[aria-disabled=true],[inert]'),
    info=b=>({enabled:enabled(b),value:b.value,placeholder:b.placeholder,label:b.getAttribute("aria-label")}),
    describe=e=>({...id(e),fold:e.closest("details")?.querySelector("summary")?.innerText??null,
      editing:e.dataset.lookEditing,boxes:boxes(e).map(info),lists:all(e,"select").map(s=>s.selectedOptions[0]?.label),
      marked:all(e,'[aria-pressed=true],[aria-checked=true]').map(b=>b.innerText.trim())}),
    named=(suffix,label)=>fields.find(e=>e.dataset.inspControl?.endsWith("/"+suffix)||head(e)===label);
`;
const heights = [
  ["minimum-answer-height", "Minimum answer height", "size.min_height"],
  ["exact-card-height", "Exact card height", "size.height"],
] as const;

// A typed value in one field must never be the starting value in the other.
// Hold the real fixture reply until after Save for the pre-plan writers.
// For the other writers take both inventories on the same untouched editor.
for (const [entry, minimum, exact] of [
  ["part-picture-answers", 290, 287], ["part-multi-select", 297, 294],
] as const) for (const [suffix, label, key] of heights) for (const hold of [true, false]) {
  trial("N", key === "size.height" ? exact : minimum, async t => {
    const c = byId(entry + "/style/answer-height"), { w, one } = await fresh(t, entry, c);
    const before = part(w, one);
    t.log({ width: 390, entry, label, requested: 120 });
    let release!: () => void, arrived!: () => void;
    const gate = new Promise<void>(done => { release = done; });
    const ready = new Promise<void>(done => { arrived = done; });
    const resume = () => { delete w.s.hook.beforeReply; release(); };
    w.s.hook.beforeReply = async request => {
      // Once the fixture has stored the edit, the delayed read can finish
      // without keeping the Save helper waiting for a quiet network.
      if (request.method === "PATCH" && request.path.endsWith("/sections/" + one.id)) return resume();
      if (!request.path.endsWith("/looks/plan") || request.method !== "POST") return;
      const body = JSON.parse(request.body);
      if (body.part?.questionId !== one.q || body.changes) return;
      t.log({ plan: "held", role: body.role, status: request.status });
      arrived();
      await gate;
    };
    try {
      const p = await t.step("open editor", () => openEditor(w.s, one, 390));
      p.once("close", resume);
      await t.step("open Style", () => style(p, one.q));
      await t.step("hold looks/plan", () => Promise.race([ready, sleep(9000, null, { ref: false }).then(() => { throw Error("no plan reply"); })]));
      const list = async (phase: string) => {
        await expandStyle(p); await settle(p);
        const { rows, namedRows, ...selection } = await js<Obj>(p, `(()=>{${heightFace}
          const namedRows=${N(heights)}.map(([suffix,label])=>{
            const e=named(suffix,label),b=e&&boxes(e)[0];
            return {label,visible:!!e,boxVisible:!!b,enabled:b?enabled(b):false,value:b?.value??null};
          });
          return {...selected(),loading:${picker(one)}?.disabled,rows:fields.map(describe),namedRows};
        })()`);
        t.log({ phase, ...selection, rows: rows.length });
        for (const row of rows) t.log({ phase, row });
        for (const field of namedRows) t.log({ phase, ...field });
      };
      await list("before plan");
      if (!hold) {
        resume();
        const current = await loaded(t, p, one);
        if (current !== "answer_card") {
          await list("after plan opening role");
          await chooseRole(p, "Answer card"); await loaded(t, p, one, "answer_card");
        }
        await list("after plan");
      }
      // A shared row editing two keys may have only ONE exact field.
      // Do not type into size.height on behalf of size.min_height.
      const target = `${heightFace}
        const original=named(${N(suffix)},${N(label)}),
          e=original??fields.find(r=>r.dataset.lookKey===${N(key)}),
          box=e&&boxes(e)[0], unit=all(e,"select").find(s=>[...s.options].some(o=>o.label.trim()==="px"));`;
      const locate = () => js<Obj>(p, `(()=>{${target}
        return {matched:e?describe(e):null,named:!!original,box:!!box,px:!!unit};
      })()`);
      let match = await locate();
      t.log({ phase: "target", label, ...match });
      // The original number control can reappear under Answer text.
      // Only use the named field there, never that role's own height.
      if (!hold && !match.matched && (await roleNames(p)).includes("Answer text")) {
        await chooseRole(p, "Answer text"); await loaded(t, p, one, "answer_text");
        await list("after plan Answer text");
        match = await locate();
        t.log({ phase: "Answer text target", label, ...match });
        if (!match.named) { t.log({ label, typed: false, reason: "no named row" }); return; }
      }
      if (!match.matched) { t.log({ label, typed: false, reason: "no visible row" }); return; }
      if (!match.box && match.px) await t.step("choose px", async () => {
        const unit = (await p.evaluateHandle(`(()=>{${target}return unit})()`)).asElement()!;
        await unit.selectOption({ label: "px" }); await quiet(p); await expandStyle(p);
      });
      const box = (await p.evaluateHandle(`(()=>{${target}return box})()`)).asElement();
      if (!box || !await box.isEditable()) { t.log({ label, typed: false, reason: "no enabled number box" }); return; }
      await t.step("type 120 in " + label, async () => {
        await box.fill("120"); await p.keyboard.press("Tab");
        if (!hold) await quiet(p);
        await settle(p);
      });
      const { node, ...state } = await js<Obj>(p, `(()=>{${target}
        const q=${N(one.q)};return {node:draft(q),pending:pending(q),row:e?describe(e):null};
      })()`);
      t.log({ phase: "typed 120", ...state });
      if (node) changes(t, "typed draft", before, node);
      await t.step("Save 120", () => saved(p, one));
      const after = part(w, one);
      t.log({ phase: "saved 120", label, written: delta(before, after).come.filter(v => /=(120|"120(px)?")$/.test(v)) });
      changes(t, "saved 120", before, after);
    } finally { resume(); }
  }, hold ? "type before plan" : "type after plan");
}

// Read the row itself. read() normalises Table's pressed default and
// discards placeholders such as "Not set", both useful evidence here.
for (const [r, control] of [
  [16, "part-in-page-progress/style/size"], [21, "part-card/style/inner-space"],
  [24, "part-number/style/box-height"], [7, "part-table/style/text-size"],
] as const) trial("O", r, async t => {
  const c = byId(control), { w, one } = await fresh(t, c.entry, c);
  t.log({ width: 390, control, stored: places(part(w, one), c) });
  const p = await t.step("open editor", () => openEditor(w.s, one, 390));
  await t.step("open Style", () => style(p, one.q));
  await loaded(t, p, one);
  // Match the entire preset by id. One of Card's four padding fields
  // would have its own Reset and would give a different answer.
  const exact = { id: control, look: [] };
  const sample = async (phase: string, click = false) => {
    t.at = phase;
    const { node, ...info } = await js<Obj>(p, `(()=>{${face}
      const q=${N(one.q)}, current=()=>find(${N(exact)})${r === 24 ? '??find({id:"part-number/style/more-style/height",look:[]})' : ""},
        all=(e,s)=>[...(e?.querySelectorAll(s)??[])].filter(visible),
        words=e=>(e.innerText||e.getAttribute("aria-label")||"").trim(),
        resetOf=e=>all(e,"button").find(b=>b.hasAttribute("data-look-reset")||words(b)==="Reset"),
        button=resetOf(current()), clicked=${click}&&!!button&&!button.disabled;
      if(clicked)button.click();
      const e=current(), reset=resetOf(e), lists=all(e,"select").map(s=>s.selectedOptions[0]?.label??null);
      const marked=all(e,'[aria-pressed=true],[aria-checked=true],input:checked')
        .filter(b=>!b.hasAttribute("data-look-desktop")).map(words);
      const hints=[...new Set([e,...all(e,"[placeholder],[title],[data-inherited],[aria-label],[aria-description],[aria-describedby],[data-look-note]")]
        .filter(Boolean).flatMap(b=>[b.placeholder,b.title,b.dataset.inherited,b.getAttribute("aria-label"),
          b.getAttribute("aria-description"),b.hasAttribute("data-look-note")&&words(b),
          ...(b.getAttribute("aria-describedby")||"").split(" ").map(k=>k&&document.getElementById(k)?.innerText)]).filter(Boolean))];
      const fold=e?.closest("details")?.querySelector("summary")?.innerText.trim()??null,
        caption=e?.querySelector(":scope > [data-part-caption],:scope > .form-label"),
        text=[];
      if(e){
        const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
        for(let n;n=walker.nextNode();)if(n.data.trim()&&!n.parentElement.closest("select,svg,style,script")&&visible(n.parentElement))text.push(n.data.trim());
      }
      return {...selected(),matched:e?id(e):null,fold,caption:caption&&visible(caption)?words(caption):caption?.hasAttribute("data-fold-repeat")?fold:e?head(e)??null:null,
        marked,lists,dot:!!all(e,"[data-here-dot]").length,reset:!!reset,resetEnabled:!!reset&&!reset.disabled,clicked,
        words:text,hints,inputs:all(e,"input").map(b=>({value:b.value,placeholder:b.placeholder})),
        pending:structuredClone(pending(q)),node:draft(q)};
    })()`);
    t.log({ phase, ...info, draft: node ? places(node, c) : null });
    return info;
  };
  await sample("opened");
  await t.step("press Small", () => press(p, exact, "Small"));
  await expandStyle(p); await settle(p);
  const small = await sample("Small");
  if (!small.resetEnabled) return;
  if ((await sample("Reset click", true)).clicked) {
    await quiet(p); await expandStyle(p); await settle(p);
    await sample("Reset settled");
  }
});
