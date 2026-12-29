import { editSection } from "./t39-stage";// The T309 row already knows how to open these parts, drive the two canvases,
// trigger the toast / exit offer and reuse the visitor tab across Saves.
import { isDeepStrictEqual as same } from "node:util";
import { editor, type Frame, type Page } from "./t41-stage";
import { Row, setup, type View } from "./dyn-t309-table";
import { type World, type Obj } from "./dyn-t226-page";
import { line, pressAndHear, settle } from "./dyn-t247-pieces";
import { studioControl } from "./part-style";
import * as templates from "./dyn-t127-page";
import { pickScreen } from "./dyn-t125-page";
import { checkStand, press, rowStand, shown, type Choice as Value } from "./setting-check";
import { CARS, cars } from "./dyn-t386-settings";

export interface Setting {
  id: string; piece: number; part: string; control: string; choices: string[];
  // Tokens follow choices. A prefix selects another path, '-' is absence.
  paths: string; values: string;
  measure: "paint" | "layout" | "field" | "yes" | "no" | "back" | "toast" | "popup" | "exit";
}
type Fixture = Awaited<ReturnType<typeof setup>>;
const read = (o: Obj, path: string) => path.split(".").reduce((v, k) => v?.[k], o as any);
const component = (o: Obj): Obj => o.content_json.components[1];
function set(o: Obj, path: string, value?: unknown) {
  const keys = path.split("."), key = keys.pop()!;
  for (const k of keys) {
    if (!o[k] && value === undefined) return;
    o = o[k] ??= {};
  }
  if (value === undefined) delete o[key];
  else o[key] = value;
}
function target(s: Setting, index: number) {
  const token = s.values.split(" ")[index]!;
  const [n, v] = token.includes(":") ? token.split(":") : ["0", token];
  const value = v === "true" ? true : /^[23]$/.test(v!) ? Number(v) : v;
  return token === "-" ? {} : { [s.paths.split(" ")[Number(n)]!]: value };
}
function stored(s: Setting, body: Obj) {
  const c = component(body), result: Obj = {};
  for (const path of s.paths.split(" ")) {
    const v = read(c, path);
    // Ruler also needs a single-handle slider as its underlying input.
    if (s.part === "slider" && path === "props.slider_type" && v === "single" && c.props.dyn?.slider_look?.look === "ruler") continue;
    if (v !== undefined) result[path] = v;
  }
  return result;
}
const brief = (v: unknown) => (JSON.stringify(v) ?? "undefined").slice(0, 190);
class Log {
  pressed = "open"; panel: unknown = "?"; store: unknown = "?"; canvas = "?"; visitor = "?";
  errors: string[] = [];
  constructor(readonly s: Setting, readonly width: number) {}
  check(ok: unknown, why: string) {
    if (!ok) this.errors.push(`${this.pressed} panel=${brief(this.panel)} stored=${brief(this.store)} canvas=${this.canvas} visitor=${this.visitor} ${why}`);
  }
  fail(e: unknown) { this.check(false, String(e).split("\n")[0]!); }
  finish() {
    if (this.errors.length) throw new Error([this.s.id, this.width, ...this.errors].join(" | ").replace(/\s+/g, " "));
  }
}

// `saw` is what a person sees of the part, piece by piece: each answer, field, picture and piece of text with its fill, edges, corners and
// letters, and where it stands to the piece before it. The wrappers and marks of the editor are no pieces, so canvas and page compare.
class Look extends Row {
  constructor(w: World, readonly spec: Setting, f: Fixture, p: Awaited<ReturnType<typeof editor>>) {
    super(w, spec.part, { task: spec.id, name: spec.part, parts: [spec.part], slug: spec.control, run: async () => {} }, f, p);
  }
  override get controlId() { return this.spec.control; }
  async offered() {
    if (!await this.control.count()) throw Error("NOT OFFERED " + this.controlId);
  }
  async picked() { return (await shown(this.control.first())).slice(0, 1); }
  override async measure(page: Page | Frame, where: string) {
    const q = this.f.q, spec = this.spec;
    const result = await page.evaluate(async ({q, part, mode}) => {
      const win = globalThis as any, d = win.document;
      await d.fonts.ready;
      for (const a of d.getAnimations()) if (Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish();
      await new Promise(done => win.requestAnimationFrame(() => win.requestAnimationFrame(done)));
      const visible = (e: any) => e?.getBoundingClientRect().height > 0 && e.checkVisibility({checkVisibilityCSS:true});
      const find = (css: string) => [...d.querySelectorAll(css)].find(visible);
      let el = find('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
      if (part === "answer-toast") el = find("[data-r6-toast-preview],[data-l2-toast],[data-r6-toast],[data-lg-answer-toast],.lg-answer-toast,[data-toast]");
      if (mode === "yes" || mode === "no") {
        const buttons = [...el.querySelectorAll("button")].filter(visible);
        el = buttons[mode === "yes" ? 0 : 1];
      }
      if (mode === "popup" || mode === "exit") {
        el = el?.closest(".lg-question-card") ?? el;
        const dialog = el?.closest('[role="dialog"]');
        if (mode === "exit" && dialog) while (el.parentElement !== dialog) el = el.parentElement;
      }
      if (!visible(el)) throw Error(part + " has no visible drawing");
      const box = (e: any) => {
        const {x,y,width:w,height:h} = (e ?? el).getBoundingClientRect();
        return {x,y,w,h};
      };
      const nodes = [el,...el.querySelectorAll("*")].filter(visible);
      const css = nodes.map((e: any) => {
        const st = win.getComputedStyle(e);
        const paint = [st.backgroundColor,st.color,st.borderTop,st.borderBottom,st.borderRadius,
          st.boxShadow,st.textDecorationLine,st.fontWeight,st.fontSize,st.fill,st.stroke];
        const layout = [st.display,st.position,st.flexDirection,st.gridTemplateColumns.split(" ").length,
          st.alignItems,st.justifyContent,st.gap,st.padding,st.margin,st.textAlign,st.objectFit,st.order];
        return [e.tagName,e.getAttribute("type"),...paint,...(mode === "paint" || mode === "yes" || mode === "no" ? [] : layout)].join("|");
      });
      const st = win.getComputedStyle(el);
      const view: View = {part:box(el),above:box(el.previousElementSibling),below:box(el.nextElementSibling),
        inside:nodes.slice(1).map(box),edge:box(el).x,front:visible(el),padding:[parseFloat(st.paddingLeft)],slots:[]};
      const own = (e: any) => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").replace(/\s+/g, " ").trim();
      const kind = (e: any) => e.matches("input,select,textarea") ? "field" : e.matches("button,[data-lg-choice]") ? "button" :
        e.matches("img,video,canvas") || e.matches("svg") ? "picture" : own(e) ? "text" : "";
      const clear = (c: string) => c === "rgba(0, 0, 0, 0)" || c === "transparent";
      const say = (e: any, pseudo?: string) => {
        const c = win.getComputedStyle(e, pseudo), sides = ["Top","Right","Bottom","Left"].filter(k => parseFloat(c["border"+k+"Width"]) > 0 && !clear(c["border"+k+"Color"]));
        return [clear(c.backgroundColor) ? "" : "fill " + c.backgroundColor.replace(/ /g, ""), sides.length === 4 ? "edges" : sides.length ? "edge " + sides.join("+") : "",
          parseFloat(c.borderTopLeftRadius) > 0 && (sides.length || !clear(c.backgroundColor)) ? "round " + c.borderTopLeftRadius : "",
          c.textDecorationLine === "none" ? "" : c.textDecorationLine].filter(Boolean).join(" ");
      };
      // Round is round, however it is written.
      const full = (t: string, h: number) => t.replace(/round ([\d.]+)(px|%)/, (all, n, unit) => unit === "%" ? +n >= 50 ? "round full" : all : +n * 2 >= h ? "round full" : all);
      const pieces: { x: number; y: number; r: any; say: string }[] = [];
      for (const e of nodes as any[]) {
        const k = kind(e), look = say(e);
        if (e.closest("svg") && !e.matches("svg") || e.closest("[data-field-resize-handle],[data-resize-handle],[data-m04-height-handle],[data-account-height-handle],[data-r6-toast-drag],[data-studio-ui]")) continue;
        const r = e.getBoundingClientRect(), c = win.getComputedStyle(e), at = { x: r.left + r.width / 2, y: r.top + r.height / 2, r };
        if (k || look) pieces.push({ ...at, say: [k || "box", k === "text" || k === "button" ? N(own(e)) + " " + c.fontSize + "/" + c.fontWeight : k === "field" ? c.fontSize : "", full(look, r.height)].filter(Boolean).join(" ") });
        // What is drawn with ::before or ::after counts like an element of its own.
        if (!e.matches("[data-component-type]")) for (const x of ["::before", "::after"]) { // there the editor writes the part's name
          const m = win.getComputedStyle(e, x), words = /^"(.*)"$/.exec(m.content)?.[1];
          if (words === undefined || m.display === "none" || !words && !(parseFloat(m.width) > 0)) continue;
          pieces.push({ ...at, say: [words ? "text " + N(words) + " " + m.fontSize + "/" + m.fontWeight : "box", full(say(e, x), parseFloat(m.height) || 0)].filter(Boolean).join(" ") });
        }
      }
      // In the order the eye meets them, not the order of the page's code.
      pieces.sort((a, b) => Math.round((a.y - b.y) / 8) || Math.round((a.x - b.x) / 8));
      const seen = pieces.map(({ r, say }, i) => { const last = pieces[i - 1]?.r;
        return (!last ? "" : r.left >= last.right - 3 && r.top < last.bottom ? "beside " : r.top >= last.bottom - 3 ? "below " : "on ") + say; });
      function N(x: unknown) { return JSON.stringify(x); }
      return { ...view, css, saw: seen.join(", "), ink: st.backgroundColor, radius: st.borderRadius };
    }, {q, part:spec.part, mode:spec.measure});
    // SETTING_SHOTS=<folder>: a picture of what was read, to look at a red line with one's own eyes.
    if (process.env.SETTING_SHOTS) await page.locator('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]').first()
      .screenshot({ path: `${process.env.SETTING_SHOTS}/${spec.control.replace(/\W/g, "-")}-${where}-${Date.now() % 1e7}.png`, timeout: 5000 }).catch(() => {});
    return { ...result, label: result.ink + "/" + result.radius };
  }
  async draw(log: Log, both = true) {
    type Drawing = Awaited<ReturnType<Look["measure"]>>;
    const [canvas,visitor] = await Promise.all([
      this.canvas(log.width).then(v => { const c = v as Drawing; log.canvas = c.label; return c; }),
      both ? this.visit(log.width).then(v => { const t = v as Drawing; log.visitor = t.label; return t; }) : undefined,
    ]);
    return {canvas,visitor:visitor!};
  }
}
async function faults(r: Look, log: Log, choice: string, before: Obj) {
  const {p,replies} = r;
  log.pressed = choice + " → refused Save";
  replies.way = "refused";
  const refused = await pressAndHear(p,r.saveButton,r.mine,p.locator("#lg-section-error,[role=alert]").filter({visible:true}).first());
  log.store = stored(log.s,await r.f.read());
  log.panel = await r.picked();
  log.check(!refused && await line(p,"Not saved. Try again.").count() && same(log.store,before) &&
    same(log.panel,[choice]) && !await p.getByText(/x{100}/).count(), "refusal must keep the draft and hide server text");
  log.pressed = choice + " → lost Save";
  replies.way = "lost";
  const n = replies.asked.length;
  const lost = await pressAndHear(p,r.saveButton,r.mine,line(p,"Save not confirmed. Try again."));
  log.check(!lost && replies.asked[n]?.status === 200, "expected unconfirmed Save");
  if (await r.saveButton.isEnabled()) {
    await r.saveButton.click();
    await settle(p);
  }
  log.check(replies.asked.length === n + 1 && !await line(p,"Save not confirmed. Try again.").count(),
    "retry must reread without a second write");
}

async function choices(r: Look, log: Log) {
  const s = log.s, at = "content_json.components.1.", c = component(r.f.clean), paths = s.paths.split(" ");
  // Begin with the inherited look, retaining the fixture's other styles, answers and media.
  for (const path of paths) if (path !== "props.slider_type") {
    set(c, path);
    const group = path.split(".").slice(0, -1).join(".");
    if (group !== "props" && read(c, group) && !Object.keys(read(c, group)).length) set(c, group); // an emptied group is refused
  }
  if (s.part === "car") { // buttons of the car list ask for the makes to show
    cars(r.w);
    c.type = "ButtonAnswerGroup"; c.choices = [];
    c.props.vehicle_featured_makes = CARS.makes.map(m => m.make_id);
  }
  if (s.part === "answer-toast") {
    set(c, "props.dyn.answer_toast.position", "inline");
    r.inlineSet = true;
  }
  // "Lines between" needs a second entry to stand between.
  if (s.part === "foldout" && c.children?.length === 2) c.children.push(...structuredClone(c.children).map((x: any) => ({ ...x, question_id: x.question_id + "_b" })));
  await r.start();
  await r.offered();
  const values: Record<string, Value> = Object.fromEntries(s.choices.map((name, i) => [name, (Object.values(target(s, i))[0] ?? null) as Value]));
  const prior = s.part === "amount" ? 2 : s.values.split(" ").findLastIndex(t => t !== "-"), saw = (v: unknown) => ({ saw: (v as { saw: string }).saw });
  log.errors.push(...await checkStand({
    id: s.id, control: s.control, width: log.width, choices: values, owners: paths.map(p => at + p),
    // Each choice has a drawing of its own, the same on the canvas and on the page.
    wrong: (_, value, now, before) => value !== null || now === before ? "" : before, differ: true,
    ...(s.part === "slider" && { along: /slider_look\.look$|slider_type$/, stores: () => undefined }),
    older: { name: s.choices[prior]!, body: clean => { for (const [path, v] of Object.entries(target(s, prior))) set(component(clean), path, v); return clean; } },
  }, rowStand(r as never, () => settle(r.p), async () => saw(await r.canvas(log.width)), async () => saw(await r.visit(log.width)), {
    act: async op => { await r.p.locator('[data-studio-act="' + op + '"]').first().evaluate((e: any) => e.click()); await settle(r.p); if (!await r.control.count()) await r.open(); },
  })));
  if (s.id.startsWith("T310.1-4 ")) {
    const before = stored(s, await r.f.read()), name = s.choices[1]!;
    await r.reload();
    await press(r.control.first(), name); await settle(r.p);
    await faults(r, log, name, before);
  }
}

async function back(log: Log) {
  await templates.inWorld(log.width,{},async (w,p) => {
    const s = log.s, tokens = s.values.split(" ");
    // The live Templates equivalent of theme-frame/background/back-button/look
    // is a native frame key. The first screen suppresses Back even when styled.
    const field = p.locator('[data-frame-key="back.style"]');
    const open = async () => {
      await pickScreen(p,"Details");
      await templates.go(w,"Layout Back button");
      if (!await field.count()) throw Error("NOT OFFERED " + s.control);
    };
    const drawn = async (page: Page, preview: boolean) => {
      const found: string[] = [];
      for (const frame of page.frames()) {
        if (preview && frame !== page.mainFrame() && !await (await frame.frameElement()).evaluate((e:any) => !!e.closest("[data-t125=canvas]"))) continue;
        const root = preview && frame === page.mainFrame() ? "[data-t125=canvas] " : "";
        const items = await frame.locator(root + ".lg-frame-back").filter({visible:true}).evaluateAll((els:any[]) =>
          els.map(e=>[...e.classList].find(c=>/^lg-frame-back--(?!pos-)/.test(c))?.slice("lg-frame-back--".length)));
        found.push(...items);
      }
      return found.join(",") || "hidden";
    };
    await open();
    const original = await field.inputValue(), snapshots = templates.stored(w);
    const select = async (value: string) => {
      await studioControl(field).select(value);
      await settle(p);
    };
    const check = async (value: string) => {
      log.panel = await field.inputValue();
      // The frame keeps only what differs from its default, under the key the panel's own field names.
      const kept = templates.stored(w), at = Object.keys(kept).filter(k => /(^|\.)back\.style$/.test(k));
      log.store = at.length ? kept[at.at(-1)!] : value === original ? JSON.stringify(value) : "no key with back.style; changed: " +
        Object.keys(kept).filter(k => kept[k] !== snapshots[k]).join(" ");
      log.canvas = await drawn(p,true);
      const {page} = await templates.visitor(w,log.width,"Details");
      try { log.visitor = await drawn(page,false); } finally { await page.close(); }
      log.check(log.panel === value && log.canvas === value && log.visitor === value,"expected "+value);
    };
    for (const value of [...tokens.filter(v=>v!==original),original]) {
      log.pressed = s.choices[tokens.indexOf(value)] ?? value;
      try {
        await select(value);
        // The preview answers a moment later: it has to stand within three seconds, before Save.
        let preview = await drawn(p,true);
        for (let i = 0; i < 30 && preview !== value; i++) { await p.waitForTimeout(100); preview = await drawn(p,true); }
        await templates.save(w);
        await templates.enter(w);
        await open();
        await check(value);
        log.check(preview === value && log.store === JSON.stringify(value),"before Save "+preview+" expected stored "+value);
      } catch(e) {
        log.fail(e);
        await templates.enter(w);
        await open();
      }
    }
    log.pressed = "Reset";
    const reset = field.locator("..").locator("[data-frame-reset],[data-look-reset],button[title=Reset]").first();
    if (await reset.count()) {
      await reset.click();
      await templates.save(w);
      await templates.enter(w);
      await open();
      await check(original);
      log.check(same(snapshots,templates.stored(w)),"Reset changed other frame values");
    } else log.check(false,"Reset not offered");
  });
}

// Each promotion is tested with three independent sections in ONE quote.
// Rotate the first screen of the variant so the visitor reaches the requested
// section without changing any answers, gates or shared-theme settings.
async function whole(r: Look, log: Log) {
  const {w, f} = r, {s} = w, db = s.db, mode = log.s.measure;
  const toast = mode === "toast", exit = mode === "exit";
  const quote = new URL(f.edit).searchParams.get("quote_id")!;
  const variant = (db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.public_id=?").get(f.funnel) as Obj).public_id;
  const url = "/dyn/l7/settings?quote="+quote;
  const rules = async (): Promise<Obj[]> => {
    const reply = await s.send("GET",url);
    return (reply.settings ?? reply).rules;
  };
  const carrier = toast ? f.id : (await rules())[0]!.where[0];
  const host = await s.send("GET","/sections/"+carrier);
  const source = structuredClone(f.clean);
  const looks: Obj[] = toast ? [{look:"outline",corners:"square",position:"inline"},{position:"inline"},{look:"solid"}]
    : exit ? [{shape:"card",panel:"button_primary_bg"},{},{shape:"sheet"}]
    : [{button_look:"soft",width:"m"},{},{button_look:"outline"}];
  const make = async (name:string, body:Obj) => s.section(name,body.content_json.components,{
    activity:"Sample",vertical:"Sample",content_json:body.content_json,...(body.dyn ? {dyn:body.dyn} : {}),...(name.includes(" part ") && !toast ? {display_mode:"popup"} : {}),
  });
  const parts: string[] = [], hosts: string[] = [];
  for (let i=0;i<3;i++) {
    const body = structuredClone(source);
    if (toast) set(component(body),"props.dyn.answer_toast",looks[i]);
    else if (!exit) body.dyn = i===1 ? undefined : {popup_part:looks[i]};
    if (!i) {
      await r.seed(body);
      parts.push(f.id);
      hosts.push(carrier);
    } else {
      const id = await make(mode+" part "+i,body);
      parts.push(id);
      hosts.push(toast ? id : await make(mode+" host "+i,host));
    }
  }
  const first = async (i:number) => s.pages(variant,[hosts[i]!,...hosts.filter((_,k)=>k!==i)]);
  await first(0);
  if (!toast) await s.send("PUT",url,{rules:parts.map((popup,i)=>({
    id:i ? mode+"-other-"+i : "part-"+r.part, popup, trigger:{kind:"leave"},where:[hosts[i]],
    ...(exit ? looks[i] : {}),
  }))});
  const local = async (i:number) => {
    if (exit) {
      const rule = (await rules()).find(x=>x.popup===parts[i])!;
      return Object.fromEntries(["shape","panel"].filter(k=>rule[k]!==undefined).map(k=>[k,rule[k]]));
    }
    const body = await s.send("GET","/sections/"+parts[i]);
    return (toast ? component(body).props.dyn?.answer_toast : body.dyn?.popup_part) ?? {};
  };
  const store = async () => {
    if (exit) return rules();
    if (toast) return JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(f.funnel) as Obj).theme_json ?? "{}").dyn?.toast;
    const reply = await s.send("GET","/dyn/r6-m02/part-looks?quote="+quote);
    return reply.funnels?.find((v:Obj)=>v.quote_id===quote)?.looks?.["part-popup"];
  };
  const p = r.p as Awaited<ReturnType<typeof editor>>;
  const open = async (i:number) => {
    await first(i);
    const id = parts[i]!;
    const fixture = {...f, id, path:"/sections/"+id, edit:editSection(id,quote)+"&funnel="+f.funnel};
    const row = new Look(w,log.s,fixture,p);
    row.inlineSet = true;
    row.body = await s.send("GET",fixture.path);
    await p.goto(fixture.edit,{waitUntil:"domcontentloaded"});
    await row.open();
    return row;
  };
  const current = await open(0);
  await current.offered();
  const buttons = current.control.locator("button").filter({visible:true});
  const save = async () => {
    const confirmed = line(p,"Saved.").first();
    await current.saveButton.click();
    const all = p.getByRole("button",{name:"Save for all",exact:true});
    if (await all.isVisible()) await all.click();
    await confirmed.waitFor({state:"visible",timeout:8000});
    await settle(p);
  };
  const ask = async (yes:boolean) => {
    const n = p.asked.length;
    if (!toast) p.cancel.next = !yes;
    await buttons.first().click();
    if (toast) {
      const dialog = p.getByRole("dialog",{name:/^Use this look for every answer toast/});
      await dialog.getByRole("button",{name:yes?"Use":"Cancel",exact:true}).click();
    } else log.check(p.asked.length===n+1,"expected one confirmation");
    await settle(p);
  };
  const old = await store(), initial = await current.draw(log);
  // Observe the unstyled recipient too. Matching an unchanged default must
  // never count as successful promotion.
  const unstyled = await (await open(1)).draw(log);
  await open(0);
  log.panel = await buttons.allTextContents();
  log.pressed = "Use for whole funnel → cancel";
  await ask(false);
  log.store = await store();
  log.check(same(log.store,old) && same(await local(0),looks[0]) && await current.saveButton.isDisabled(),"refusal changed look");
  log.pressed = "Use for whole funnel → agree";
  if (exit) {
    await ask(true);
    log.check(same(await store(),old),"changed rules before Save");
    await save();
  } else {
    const path = toast ? "/funnels/"+f.funnel+"/theme" : "/dyn/r6-m02/part-looks";
    const [response] = await Promise.all([p.waitForResponse(a=>a.request().method()==="PUT" &&
      new URL(a.url()).pathname.endsWith(path),{timeout:8000}),ask(true)]);
    log.check(response.ok(),"promotion HTTP "+response.status());
    await response.finished();
  }
  log.store = await store();
  if (toast) log.check(same(log.store,{style:"outline",corner:"square",place:"inline"}),"toast defaults");
  if (mode==="popup") log.check(same(log.store,{"dyn.popup_part.button_look":"soft","dyn.popup_part.width":"m"}),"popup defaults");
  for (const i of [1,2,0]) {
    log.pressed = "Use for whole funnel → section "+(i+1);
    const row = await open(i);
    const own = await local(i);
    const pair = await row.draw(log);
    log.check(same(own,exit?looks[0]:looks[i]),"own look "+brief(own));
    for (const side of ["canvas","visitor"] as const) {
      const a = pair[side], b = initial[side];
      if (i===1) log.check(!same(a.css,unstyled[side].css) ||
        Math.abs(a.part.w-unstyled[side].part.w)>=1,side+" recipient unchanged");
      if (i===2 && !exit) {
        log.check(!same(a.css,b.css),side+" third lost own choice");
        log.check(toast ? a.radius===b.radius : Math.abs(a.part.w-b.part.w)<1,side+" third did not inherit rest");
      } else log.check(same(a.css,b.css) && Math.abs(a.part.w-b.part.w)<1,side+" did not match source "+b.label);
    }
  }
  log.pressed = "Reset to theme → Save";
  await buttons.last().click();
  await settle(p);
  await save();
  await current.reload();
  log.store = await local(0);
  const after = await current.draw(log);
  log.check(same(log.store,{}),"own look still stored");
  for (const side of ["canvas","visitor"] as const) {
    const inherited = exit ? unstyled[side] : initial[side];
    log.check(same(after[side].css,inherited.css) && Math.abs(after[side].part.w-inherited.part.w)<1,side+" after Reset");
  }
  log.check(same(await local(2),exit?looks[0]:looks[2]),"Reset changed third part");
}

export async function run(w: World, spec: Setting, width: number) {
  const log = new Log(spec,width);
  try {
    if (spec.measure==="back") await back(log);
    else {
      const f = await setup(w,spec.part);
      const original = await f.read();
      const p = await editor(w.s,width);
      const row = new Look(w,spec,f,p);
      try {
        if (spec.id.startsWith("T310.2")) await whole(row,log);
        else await choices(row,log);
      } finally {
        await Promise.all([p,...row.visitors.values()].map(t=>t.context().close()));
        await row.seed(original);
      }
    }
  } catch(e) { log.fail(e); }
  log.finish();
}
