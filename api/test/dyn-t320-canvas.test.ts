// T320 only. Printing probe, in memory throughout. No save, reload or forced
// settlement in a measurement window. All reported times are milliseconds.
import { it } from "vitest";
import type { CDPSession } from "playwright";
import { expandStyle, js, N, openEditor, panel, phone, quiet, style, world,
  type Ed, type Obj, type One, type World } from "./helpers/dyn-t308-page";
import { stored } from "./helpers/t41-stage";

// Pure measurements
type Span = { start: number; length: number };
const ms = (n: number) => Math.round(n * 1000) / 1000;
function gaps(frames: number[]) {
  let longest: Span | null = null;
  const over100: Span[] = [];
  for (let i = 1; i < frames.length; i++) {
    const start = frames[i - 1]!, length = ms(frames[i]! - start);
    const gap = { start: ms(start), length };
    if (!longest || length > longest.length) longest = gap;
    if (length > 100) over100.push(gap);
  }
  return { longest, over100 };
}

type Place = { functionName: string; scriptId: string; url: string; lineNumber: number; columnNumber: number };
type CpuNode = { id: number; children?: number[]; callFrame: Place };
type Profile = { nodes: CpuNode[]; samples: number[]; timeDeltas: number[]; startTime: number; endTime: number };
type Cost = { place: Place; own: number; total: number };
function summarize(profile: Profile) {
  // CDP nodes are *call paths*. A function can appear in many of them.
  const nodes = new Map(profile.nodes.map(n => [n.id, n]));
  const parent = new Map<number, number>(), subtree = new Map<number, number>();
  const functions = new Map<string, Cost>(), byNode = new Map<number, Cost>();
  for (const n of profile.nodes) {
    for (const child of n.children ?? []) parent.set(child, n.id);
    const f = n.callFrame;
    const key = JSON.stringify([f.scriptId, f.lineNumber, f.columnNumber, f.functionName]);
    const cost = functions.get(key) ?? { place: f, own: 0, total: 0 };
    functions.set(key, cost);
    byNode.set(n.id, cost);
  }
  let sampled = 0;
  profile.samples.forEach((id, i) => {
    const us = profile.timeDeltas[i]!;
    sampled += us;
    byNode.get(id)!.own += us;
    // Count inclusive time once per function per sample, even with recursion.
    const seen = new Set<Cost>();
    for (let at: number | undefined = id; at !== undefined; at = parent.get(at)) {
      subtree.set(at, (subtree.get(at) ?? 0) + us);
      const f = byNode.get(at)!;
      if (!seen.has(f)) f.total += us;
      seen.add(f);
    }
  });
  const top = (key: "own" | "total") => [...functions.values()]
    .filter(f => f.place.functionName !== "(root)" && f[key] > 0)
    .sort((a, b) => b[key] - a[key]).slice(0, 25);
  function path(skipIdle: boolean) {
    const result: Cost[] = [];
    let ids = profile.nodes.filter(n => !parent.has(n.id)).map(n => n.id);
    while (ids.length && result.length < 25) {
      const id = ids.filter(i => !skipIdle || nodes.get(i)!.callFrame.functionName !== "(idle)")
        .sort((a, b) => (subtree.get(b) ?? 0) - (subtree.get(a) ?? 0))[0];
      if (id === undefined || !subtree.get(id)) break;
      const node = nodes.get(id)!;
      result.push({ place: node.callFrame, own: 0, total: subtree.get(id)! });
      ids = node.children ?? [];
    }
    return result;
  }
  const heaviest = path(false);
  return { sampledMs: sampled / 1000, own: top("own"), total: top("total"), heaviest,
    busyPath: heaviest.some(c => c.place.functionName === "(idle)") ? path(true) : [] };
}
// End pure measurements

type Print = (data: Obj) => void;
function printer(section: string, width: number, press: string): Print {
  return data => {
    const line = "PRESS " + N({ section, width, press, ...data }).replace(/[\u2028\u2029]/g, " ");
    process.stdout.write((line.length < 6000 ? line : "PRESS " + N({ section, width, press, omitted: "oversize record" })) + "\n");
  };
}

// Never print URLs, dynamic routes, request data, editor content or exceptions.
// Only code locations and the first 60 characters of unnamed functions leave CDP.
const safeCode = (s: string) => s
  .replace(/(?:[\w.+-]+@|(?:https?:)?\/\/|www\.)[^\s"'\x60]+/gi, "…")
  .replace(/\b(?:localhost|[\w.-]+\.(?:test|com|net|org|io|dev|local)|(?:\d+\.){3}\d+)(?::\d+)?\b/gi, "…")
  .replace(/\b(?:[\da-f]{8}-[\da-f-]{24,}|[\w-]{24,}\d[\w-]*|(?:sec|section|q_allparts)_[\w-]+)\b/gi, "…");

async function printProfile(cdp: CDPSession, profile: Profile, print: Print) {
  const { sampledMs, own, total, heaviest, busyPath } = summarize(profile);
  print({ profileMs: ms((profile.endTime - profile.startTime) / 1000), samples: profile.samples.length,
    sampledMs, intervalUs: 1000, locations: "one-based line and column" });
  // Enable Debugger only once the entire 15 s window is over. Inline frames
  // use document coordinates, getScriptSource starts at the opening script.
  const scripts = new Map<string, { startLine: number; startColumn: number }>();
  cdp.on("Debugger.scriptParsed", s => scripts.set(s.scriptId, s));
  await cdp.send("Debugger.enable");
  const sources = new Map<string, string[]>();
  async function location(f: Place) {
    const id = f.scriptId, meta = scripts.get(id);
    const file = URL.canParse(f.url) && new URL(f.url).pathname.split("/").pop();
    const external = file && /^[a-zA-Z_-]+(?:\.min)?\.[cm]?js$/.test(file);
    const source = external ? file : id === "0" ? "native" : "script-" + id;
    const at = source + ":" + (f.lineNumber + 1) + ":" + (f.columnNumber + 1);
    if (f.functionName) return { fn: safeCode(f.functionName).slice(0, 160), at };
    if (!sources.has(id)) {
      const src = await cdp.send("Debugger.getScriptSource", { scriptId: id }).catch(() => null);
      sources.set(id, src?.scriptSource.split(/\r?\n/) ?? []);
    }
    const lines = sources.get(id)!;
    const offset = meta && f.lineNumber >= meta.startLine ? meta.startLine : 0;
    const line = f.lineNumber - offset;
    const column = Math.max(0, f.columnNumber - (line === 0 ? meta?.startColumn ?? 0 : 0));
    const code = (lines[line] ?? "").slice(column, column + 180) + "\n" + lines.slice(line + 1, line + 61).join("\n");
    return { fn: "(anonymous)", at, text: safeCode(code.trimStart()).slice(0, 60) || "(source unavailable)" };
  }
  for (const [table, costs] of Object.entries({ own, total, heaviest, busyPath })) {
    for (const [i, c] of costs.entries()) {
      print({ table, rank: i + 1, ...await location(c.place), ms: (table === "own" ? c.own : c.total) / 1000 });
    }
  }
}

const routes = new Set(("api admin leadgen sections preview looks plan funnels theme themes engine variants quotes frame " +
  "settings versions media assets studio design dyn canvas render validate fonts runtime lg parts content").split(" "));
function network(cdp: CDPSession) {
  type Request = { method: string; path: string; start: number; response?: number; end?: number; failed?: boolean };
  const requests: Request[] = [], pending = new Map<string, Request>();
  cdp.on("Network.requestWillBeSent", ({ requestId, request, timestamp }) => {
    const previous = pending.get(requestId);
    if (previous) previous.end = timestamp;
    const path = new URL(request.url).pathname.split("/").filter(w => routes.has(w)).join("/") || "other";
    const item = { method: request.method, path, start: timestamp };
    requests.push(item);
    pending.set(requestId, item);
  });
  cdp.on("Network.responseReceived", e => {
    const item = pending.get(e.requestId);
    if (item) item.response = e.timestamp;
  });
  function finish(id: string, end: number, failed: boolean) {
    const item = pending.get(id);
    if (item) { item.end = end; item.failed = failed; }
    pending.delete(id);
  }
  cdp.on("Network.loadingFinished", e => finish(e.requestId, e.timestamp, false));
  cdp.on("Network.loadingFailed", e => finish(e.requestId, e.timestamp, true));
  return (origin: number, frames: number[], print: Print) => {
    const relative = (t: number) => ms((t - origin) * 1000);
    let count = 0;
    for (const r of requests) {
      const start = relative(r.start);
      if (start > 15000 || (r.end !== undefined && relative(r.end) < 0)) continue;
      count++;
      const end = r.end === undefined ? null : relative(r.end);
      print({ request: count, method: r.method, path: r.path, start, length: end === null ? null : ms(end - start),
        headers: r.response === undefined ? null : relative(r.response), end, failed: r.failed });
      if (r.path.endsWith("looks/plan") && end !== null && !r.failed) {
        print({ planAnswer: count, ms: end, afterFrame: frames.filter(t => t <= end).length - 1 });
      }
    }
    print({ requests: count });
  };
}

async function metrics(cdp: CDPSession) {
  const { metrics } = await cdp.send("Performance.getMetrics");
  const m = Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
  return { navigation: m.NavigationStart!, timestamp: m.Timestamp!, values: {
    scriptMs: ms(m.ScriptDuration! * 1000), layoutMs: ms(m.LayoutDuration! * 1000),
    styleRecalcMs: ms(m.RecalcStyleDuration! * 1000), nodes: m.Nodes,
    layouts: m.LayoutCount, styleRecalcs: m.RecalcStyleCount,
  } };
}

const button = { entry: "part-button", role: "button", key: "box.fill.colour", target: "button.lg-continue" };
const email = { entry: "part-email", role: "input", target: "input:not([type=hidden]),.lg-field-box" };
const headline = { entry: "part-text", role: "headline", target: "h1.lg-headline,.lg-text-body,.lg-text-heading,p" };
// Reuse the settled result of d for a. Keep adjacent presses on the same part together.
const presses = [
  { ...button, name: "d Button fill own colour", action: "colour" },
  { ...button, name: "a Reset Button fill", action: "reset" },
  { name: "b Reset Yes/No card colour", action: "reset", entry: "part-yes-no", role: "answer_card",
    key: "box.fill.colour", target: "button.lg-btn-answer" },
  { ...headline, name: "e Headline Text weight", action: "weight", key: "text.weight" },
  { ...headline, name: "f Headline Alignment", action: "alignment", key: "alignment" },
  { ...email, name: "c Reset Email border colour", action: "reset", key: "box.border.colour" },
  { ...email, name: "g Reset Email field height 150", action: "reset", key: "size.height" },
  { name: "h Reset Space between questions Extra large", action: "reset", entry: "part-question-group",
    role: "group_box", key: "place.gap", target: ".lg-qgrid" },
  // S0: does one change of a height ask for the plan once or twice? Compare the requests before and after the height repair.
  { name: "i Set Multi-select card height 150", action: "height", entry: "part-multi-select", role: "answer_card",
    key: "size.height", target: "button,[role=checkbox],label" },
] as const;
type Press = typeof presses[number];

// Re-resolve on every read. The inspector can replace the complete row, turn
// chips into a list or replace a list with a button bar between two frames.
const controls = String.raw`
  const visible = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
    e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().height > 1;
  const all = (r,s) => [...(r?.querySelectorAll(s) ?? [])].filter(visible);
  const first = (r,s) => all(r,s)[0];
  const selector = c.action === "alignment" ? '[data-insp-control="'+c.entry+'/style/alignment"]'
    : c.key === "place.gap" ? '[data-look-preset="part-question-group/style/space-between-questions"]'
    : '[data-look-key="'+c.key+'"]';
  const row = () => first(document, root+' [data-insp-tab="Style"] '+selector);
  const reset = r => first(r,'[data-look-reset]:not([hidden])');
  const colour = r => first(r,'[data-look-control=colour] input[type=text]');
  const number = r => first(r,'[data-look-input] input[type=number]');
  const picked = e => e.getAttribute("aria-pressed")==="true" || e.getAttribute("aria-checked")==="true";
  const change = e => e.dispatchEvent(new Event("change",{bubbles:true}));
  function choose(r, want) {
    const b = all(r,'button:not([disabled],[data-look-reset],[data-look-desktop]),[role=radio]')
      .find(e => !picked(e) && want(e.textContent.trim()));
    if (b) return () => b.click();
    for (const s of all(r,"select:not([disabled])")) {
      const opt = [...s.options].find(o => !o.selected && !o.disabled && want(o.label.trim()));
      if (opt) return () => { s.selectedIndex=opt.index; change(s); };
    }
  }
  function edit(el, value) {
    if (!el || el.disabled) return;
    return () => {
      el.value=value;
      el.dispatchEvent(new Event("input",{bubbles:true}));
      change(el);
    };
  }
  function action(r) {
    if (c.action==="reset") {
      const b=reset(r);
      if (b && !b.disabled) return () => b.click();
    }
    if (c.action==="colour") return edit(colour(r),"#C2185B");
    if (c.action==="weight") return edit(number(r),number(r)?.value==="700"?"600":"700");
    if (c.action==="height") return number(r) ? edit(number(r),"150") : undefined;
    if (c.action==="alignment") return choose(r, s=>["Left","Centre","Right"].includes(s));
  }
  function prepare(r) {
    if (c.key==="place.gap") return choose(r,s=>s==="Extra large");
    if (c.key==="size.height") {
      if (!number(r)) choose(r,s=>s==="px")?.();
      return edit(number(row()),"150");
    }
    return edit(colour(r),"#C2185B");
  }
  function face() {
    const r=row();
    if (!r) return {word:null,dot:false,reset:false,visible:false};
    const hex=colour(r), n=number(r), option=first(r,"select")?.selectedOptions[0]?.label;
    const active=all(r,'button[aria-pressed=true]:not([data-look-desktop]),[aria-checked=true]')
      .map(e=>e.textContent.trim()).join("+");
    const note=first(r,"[data-look-note]")?.textContent;
    // The colour select's label is transparent. The text input is the caption.
    const word=hex ? hex.value || hex.placeholder : active || note || n?.value || option || n?.placeholder || "";
    const box=r.getBoundingClientRect();
    return {word,option,number:n?.value,dot:!!first(r,"[data-here-dot]"),reset:!!reset(r),
      visible:box.bottom>0 && box.top<innerHeight && box.right>0 && box.left<innerWidth};
  }
  function canvas() {
    const d=document.querySelector(frameSelector)?.contentDocument;
    const part=first(d,'[data-question-id="'+qid+'"],[data-lg-dyn-id="'+qid+'"]');
    if (!part) return [];
    const items=part.matches(c.target) ? [part] : all(part,c.target).filter(e=>
      !e.closest("[data-selection-chrome],[data-studio-handle],[data-canvas-name]"));
    return (items.length ? items : [part]).map(e=>{
      const s=d.defaultView.getComputedStyle(e);
      const paint={element:e.localName,fill:s.backgroundColor,ink:s.color};
      if (c.role==="input") return {...paint,top:s.borderTop,bottom:s.borderBottom,height:s.height};
      if (c.role==="headline") return {...paint,weight:s.fontWeight,align:s.textAlign};
      if (c.role==="group_box") return {...paint,gap:s.rowGap};
      return paint;
    });
  }
  const settled = () => !window.__LG_INSPECTOR__.studio.waiting().some(h=>h.qid===qid);
`;

const observe = String.raw`
  const wait = ms => new Promise(done=>setTimeout(done,ms));
  const frame = () => new Promise(done=>requestAnimationFrame(()=>done(performance.now())));
  const events=[], frames=[], tasks=[];
  const observer=new PerformanceObserver(list=>tasks.push(...list.getEntries()));
  observer.observe({type:"longtask"});
  const isReset=c.action==="reset";
  const before={...face(),canvas:canvas()};
  const dispatch=action(row());
  if (!dispatch) throw Error("no action");
  // Start in a separate task just after a known frame. Counting from the
  // first callback after the press would lose the very stall under study.
  const prior=await frame();
  await wait(0);
  const start=performance.now(), elapsed=()=>performance.now()-start;
  frames.push(prior-start);
  const push=(phase,state,frame,at=elapsed())=>events.push({phase,ms:at,frame,...state});
  let previousFrame, previousTick=JSON.stringify(before), checkpoint=false;
  const afterMicrotasks=()=>{
    if (checkpoint) return;
    checkpoint=true;
    const t=elapsed();
    push("after microtasks",face(),undefined,t);
  };
  function onFrame() {
    const t=elapsed();
    const index=frames.push(t)-1;
    if (isReset && (t<=5000 || index===1)) {
      afterMicrotasks();
      const state=face(), key=JSON.stringify(state);
      if (key!==previousFrame) push("frame",state,index,t);
      previousFrame=key;
    }
    if (t<15000) requestAnimationFrame(onFrame);
    else resolveFrames();
  }
  let resolveFrames;
  const finished=new Promise(done=>resolveFrames=done);
  window.t320Clock(String(performance.timeOrigin+start));
  const handlerStart=performance.now();
  dispatch();
  const handlerMs=performance.now()-handlerStart;
  if (isReset) {
    push("same turn",face(),undefined,handlerStart+handlerMs-start);
    // A single microtask can precede a chained mutation observer. Also read
    // at the first task or rendering opportunity after the checkpoint.
    queueMicrotask(()=>{
      const t=elapsed(), state=face();
      const {phase,ms,frame,...same}=events[0];
      if (JSON.stringify(state)!==JSON.stringify(same)) push("microtask",state,undefined,t);
    });
    setTimeout(afterMicrotasks,0);
  }
  requestAnimationFrame(onFrame);
  for (let due=100; ; ) {
    await wait(Math.max(0,due-elapsed()));
    const state={...face(),canvas:canvas()}, key=JSON.stringify(state);
    if (key!==previousTick) push("tick",state);
    previousTick=key;
    if (elapsed()>=15000) break;
    due=Math.min(15000,Math.max(due+100,(1+Math.floor(elapsed()/100))*100));
  }
  await finished;
  await wait(0);
  tasks.push(...observer.takeRecords());
  observer.disconnect();
  const longtasks=tasks.map(e=>({start:e.startTime-start,length:e.duration}))
    .filter(t=>t.start<15000 && t.start+t.length>0);
  return {start,handlerMs,before,events,frames,longtasks};
`;

type Observation = { start: number; handlerMs: number; before: Obj; events: Obj[]; frames: number[]; longtasks: Span[] };
const yardstick = { liveParts: 2, width: 1280, listChipNumberMs: [12,25], choosePartMs: [65,74],
  longTasks: 1, maxLongTaskMs: 69 };

function report(result: Observation, print: Print) {
  const { frames, longtasks } = result;
  const { longest, over100 } = gaps(frames);
  print({ handlerMs: ms(result.handlerMs), longestFrameGap: longest, yardstick, frames: frames.length-1,
    firstFrameMs: ms(frames[1]!), framesIn5s: frames.filter(t=>t>=0 && t<=5000).length,
    gapsOver100: over100.length, longTasks: longtasks.length,
    longestLongTask: [...longtasks].sort((a,b)=>b.length-a.length)[0] ?? null });
  for (const gap of over100) print({ frameGap: gap });
  for (const t of longtasks) print({ longTask: { start: ms(t.start), length: ms(t.length) } });
  print({ phase: "before", ...result.before });
  for (const e of result.events) print({ ...e, ms: ms(e.ms) });
}

async function measure(p: Ed, read: string, print: Print) {
  const cdp = await p.context().newCDPSession(p);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const requests = network(cdp);
    await cdp.send("Network.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Runtime.addBinding", { name: "t320Clock" });
    await cdp.send("Performance.enable");
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 1000 });
    const before = await metrics(cdp);
    // Use a Node timer. A page timer cannot stop the sampler while the
    // renderer is blocked. Timestamp and NavigationStart use CDP timeTicks.
    const stop = async () => {
      const [after, { profile }] = await Promise.all([metrics(cdp), cdp.send("Profiler.stop")]);
      return { after, profile };
    };
    await cdp.send("Profiler.start");
    const sampled = new Promise<Awaited<ReturnType<typeof stop>>>((resolve, reject) => {
      const finish = () => stop().then(resolve, reject);
      // A missing binding event must not consume the whole section budget.
      timer = setTimeout(finish, 4100);
      cdp.on("Runtime.bindingCalled", ({ name, payload }) => {
        if (name === "t320Clock") {
          clearTimeout(timer);
          timer = setTimeout(finish, Math.max(0,Number(payload)+4000-Date.now()));
        }
      });
    });
    const [result, { after, profile }] = await Promise.all([
      js<Observation>(p, `(async()=>{${read}\n${observe}})()\n//# sourceURL=t320-probe.js`), sampled,
    ]);
    report(result, print);
    const origin = before.navigation + result.start / 1000;
    requests(origin, result.frames, print);
    print({ metricsBefore: before.values, metricsAfter: after.values, beforeMs: ms((before.timestamp-origin)*1000),
      afterMs: ms((after.timestamp-origin)*1000) });
    await printProfile(cdp, profile as Profile, print);
  } finally {
    clearTimeout(timer);
    await cdp.send("Runtime.removeBinding", { name: "t320Clock" }).catch(() => {});
    await cdp.detach().catch(() => {});
  }
}

function clean(part: Obj) {
  delete part.look;
  delete part.design_overrides?.buttonBackground;
  delete part.design_overrides?.border_color;
  delete part.props?.dyn?.choice_look?.card_colour;
  delete part.props?.dyn?.field_appearance;
  if (part.type === "EmailInputQuestion") delete part.design_overrides?.size?.height;
  if (part.type === "QuestionGrid") delete part.props.gap;
}

// In J, p_long is a body TextBlock with the Headline role selected in
// Different here. Selecting a *heading* TextBlock merges Weight into a list.
const long = "Which of these plans would you like to follow with your whole family during the long winter months, when mornings are dark and evenings are short";
function longest(part: Obj) {
  part.props = { role: "body", text: long };
  delete part.design_overrides;
  delete part.layout;
  return [
    { type: "TextBlock", question_id: "probe_intro", props: { role: "body", text: "A short plan for every day and for each person who lives with you this winter" } },
    { type: "CardPanel", question_id: "probe_card", props: { background: "wash", radius: "md", shadow: "sm",
      dyn: { card_border: "accent", card_colour: { colour: "accent" } } },
      children: [{ type: "TextBlock", question_id: "probe_inside", props: { role: "heading", text: "Overview" } }] },
    { type: "ButtonAnswerGroup", question_id: "probe_choice", internal_field: "goal", props: { label: long.slice(0,118) },
      choices: ["beta","alpha","gamma"].map(value=>({ label: value+" "+long.slice(0,74), value, analytics_id: "a_"+value })) },
    part, { type: "ContinueButton", question_id: "probe_next", props: { label: "Continue" } },
  ];
}

async function fixture(w: World, host: string, small: boolean) {
  const one = w.parts.get(host)!;
  const content = stored(w.s, one.id);
  const main = content.components.find((e: Obj) => e.question_id === one.q);
  clean(main);
  const parts = new Map<string, One>();
  if (small) {
    // Keep exactly three top-level parts. Only the middle slot changes.
    // Copy the actual headline and continue button, including their bindings.
    const from = w.parts.get("part-button")!;
    const source = stored(w.s, from.id).components;
    const head = source.find((e: Obj) => e.type === "QuestionHeadline");
    const go = source.find((e: Obj) => e.question_id === from.q);
    clean(go);
    content.components = [head, main, go];
    let index = 0;
    function rename(n: Obj) {
      n.question_id = "probe_" + host.split("-")[1] + "_" + (++index);
      if (n.internal_field) n.internal_field = n.question_id + "_field";
      n.children?.forEach(rename);
    }
    content.components.forEach(rename);
    parts.set("part-button", { ...one, entry: "part-button", q: go.question_id });
    parts.set("part-text", { ...one, entry: "part-headline", q: head.question_id });
  } else if (host === "part-text") content.components = longest(main);
  // The sample's own sections hold 2 to 7 parts. Thirty plain texts make one that is really big.
  if (!small) content.components.splice(1, 0, ...Array.from({ length: 30 }, (_, i) => (
    { type: "TextBlock", question_id: "probe_fill_" + i, props: { role: "body", text: "Line " + (i + 1) } })));
  parts.set(host, { ...one, q: main.question_id });
  await w.s.send("PATCH", "/sections/" + one.id, { content_json: content });
  return { one, parts, count: content.components.length };
}

async function select(p: Ed, part: One, c: Press, width: number, samePart: boolean) {
  if (!samePart) {
    await style(p, part.q);
    const mode = width === 390 ? "mobile" : "desktop";
    const switcher = p.locator('[data-canvas-switch="'+mode+'"]').filter({visible:true}).first();
    if (await switcher.count()) await switcher.evaluate((b: any) => {
      if (b.getAttribute("aria-pressed") !== "true") b.click();
    });
    await quiet(p);
  }
  const root = panel+' [data-insp-entry="'+part.entry+'"]:not([hidden])';
  const picker = root + " [data-here-role]";
  const ready = `document.querySelector(${N(picker)})?.disabled===false`;
  await p.waitForFunction(ready);
  await p.locator(picker).first().evaluate((el: any, role) => {
    if (el.value === role) return;
    el.value = role;
    el.dispatchEvent(new Event("change", {bubbles:true}));
  }, c.role);
  await p.waitForFunction(ready+` && document.querySelector(${N(picker)}).value===${N(c.role)}`);
  await quiet(p);
  return `const c=${N({...c,entry:part.entry})}, qid=${N(part.q)}, root=${N(root)}, frameSelector=${N(phone)};\n${controls}`;
}

async function prepare(p: Ed, read: string, c: Press, print: Print) {
  const wait = (test: string) => p.waitForFunction(`(()=>{${read}\nreturn ${test}})()`, undefined, {timeout: 9500, polling: 100});
  await expandStyle(p);
  await wait("!!row() && settled()");
  if (c.action === "reset") {
    const initial = await js<Obj>(p,`(()=>{${read}\nreturn face()})()`);
    if (!initial.reset || c.entry !== "part-button") {
      print({ phase: "before own value", ...initial });
      await js(p,`(()=>{${read}\nconst set=prepare(row()); if(!set) throw Error("no own control"); set();})()`);
      await quiet(p);
      await expandStyle(p);
    }
    await wait("!!reset(row()) && settled()");
  }
  if (c.action === "height") {
    await js(p,`(()=>{${read}\nif(!number(row())) choose(row(),s=>s==="px")?.()})()`);
    await quiet(p);
  }
  await wait("!!action(row())");
  await js(p,`(()=>{${read}\nrow().scrollIntoView({block:"center",behavior:"instant"})})()`);
  await quiet(p);
}

for (const [section, width] of [["big",390], ["small",390], ["small",1280]] as const) {
  it(`T320 PRESS ${section} ${width}`, { timeout: 480_000 }, async () => {
    const small = section === "small";
    const deadline = Date.now() + 470_000;
    const remaining = new Set(presses);
    let stage: World | undefined, page: Ed | undefined, expired = false;
    let step = "fixture", current: Press | undefined;
    function skip(c: Press, reason: string) {
      if (remaining.delete(c)) printer(section,width,c.name)({ notReached: reason });
    }
    // Also guard an in-flight navigation, protocol call or stuck renderer.
    // Keep ten seconds in reserve for teardown under Vitest's hard timeout.
    let timer: ReturnType<typeof setTimeout>;
    const guard = new Promise<void>(done => {
      timer = setTimeout(() => { expired = true; done(); }, deadline-Date.now());
    });
    async function run() {
      const w = await world([...new Set(presses.map(c=>c.entry))]);
      if (expired) { await w.close(); return; }
      stage = w;
      let active = "", setup: Awaited<ReturnType<typeof fixture>> | undefined;
      let selected = "";
      for (const c of presses) {
        if (expired || deadline-Date.now()<17_000) break;
        current = c;
        const print = printer(section,width,c.name);
        try {
          const host = small && (c.entry==="part-button" || c.entry==="part-text") ? "part-yes-no" : c.entry;
          if (host !== active || !page) {
            step = "fixture";
            await page?.context().close();
            page = undefined;
            setup = await fixture(w,host,small);
            if (expired) return;
            step = "open";
            page = await openEditor(w.s,setup.one,width);
            selected = "";
            active = host;
          }
          if (expired) return;
          step = "select Style and role";
          const part = setup!.parts.get(c.entry)!;
          const read = await select(page,part,c,width,selected===part.q);
          selected = part.q;
          step = "prepare row";
          await prepare(page,read,c,print);
          if (expired || deadline-Date.now()<16_500) break;
          step = "observe";
          print({ parts: setup!.count, role: c.role, key: c.key });
          await measure(page,read, data => { if (!expired) print(data); });
          remaining.delete(c);
        } catch {
          if (expired) return;
          selected = "";
          skip(c,step);
        }
      }
    }
    try {
      await Promise.race([run(), guard]);
    } catch {
      for (const c of remaining) skip(c,step);
    } finally {
      clearTimeout(timer!);
      for (const c of remaining) skip(c,expired && c===current ? "time guard during "+step : "time guard");
      if (stage) {
        let cleanup: ReturnType<typeof setTimeout>;
        await Promise.race([stage.close().catch(()=>printer(section,width,"cleanup")({ stopped: "close" })),
          new Promise<void>(done=>{ cleanup=setTimeout(done,7000); })]);
        clearTimeout(cleanup!);
      }
    }
  });
}
