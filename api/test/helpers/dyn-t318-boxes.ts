// T318.3 and T318.4: boxes a visitor fills in, and Button. One table (CASES), one walk (`walk`), one recorder on the visitor's page.
import { exactWait } from "./page-ready";
import { appendFileSync, readFileSync } from "node:fs";
import { API, editSection } from "./t39-stage";
import { canvas, go_on, openStage, save, stored, text, unfold, type Obj, type Tab } from "./t41-stage";
import { loadFixture, type Fixture } from "./dyn-look-p05-fixture-load";
import { markOlderEngine } from "./dyn-look-engine-marker";
import { js, openEditor, panel, picsDir, quiet, reload, toPanel, vis, words, N, type Ed, type One, type Visit } from "./dyn-t226-page";
import { noteBreak, picture } from "./cms-design";

export type W = 390 | 1280;
export type Shot = Record<string, any>;
type Four = Record<"base" | "a" | "b" | "c" | "back", Shot>;
export interface Setting { id: string; name: string; path?: string; /** pressed in this order */ press: (string | number | boolean)[]; stores?: unknown[];
  /** what a person sees: v = the visitor's page, c = the canvas */ sees: (v: Four, c: Four, width: W) => string[] }
export interface Case { key: string; line: string; part: string; set?: (parts: Obj[]) => void; act: string; rows: Setting[] }

/* ---------- the table ---------- */
const no = (right: unknown, says: string) => right ? [] : [says];
const near = (a: number, b: number, d = 1.5) => typeof a === "number" && Math.abs(a - b) <= d;
const inBoth = (f: (s: Four, where: string) => string[]) => (v: Four, c: Four) => [...f(v, "visitor"), ...f(c, "canvas")];
const equal = (key: string, a: unknown, b: unknown) => inBoth((s, w) => no(s.a[key] === a && s.b[key] === b, `${w}: ${key} is ${s.a[key]} then ${s.b[key]}, not ${a} then ${b} (before ${s.base[key]})`));
const px = (key: string, a: number, b: number) => inBoth((s, w) => no(near(s.a[key], a) && near(s.b[key], b), `${w}: ${key} is ${s.a[key]} at ${a}, ${s.b[key]} at ${b} (before ${s.base[key]})`));
const invalid = (part: string): Setting => ({ id: `${part}/animation/when-the-answer-is-wrong`, name: "Invalid answer", path: "props.dyn.answer_motion.wrong", press: ["None", "Shake"], stores: ["none", "shake"],
  sees: v => [...no(v.a.refused, "test: the wrong answer was not refused"), ...no(v.a.shake < 1.5, `None, and the box moves ${v.a.shake} px after a wrong answer`), ...no(v.b.shake >= 2, `Shake, and the box moves only ${v.b.shake} px after a wrong answer`)] });
const valid = (part: string): Setting => ({ id: `${part}/animation/when-the-answer-is-valid`, name: "Valid answer", path: "props.dyn.answer_motion.valid", press: ["Tick appears", "None"], stores: ["tick_appears", "none"],
  sees: v => [...no(v.a.tick > 0, `Tick appears, and no tick after a right answer; there stood ${v.a.saw}`), ...no(v.b.tick === 0, `None, and a tick after a right answer: ${v.b.saw}`)] });
const look = "props.dyn.field_appearance.", btn = "props.dyn.button_look.", PINK = "#f9b3b0", BLUE = "#b0c9f9";
const style = (part: string, name: string, id: string, path: string | undefined, press: Setting["press"], sees: Setting["sees"], stores?: unknown[]): Setting => ({ id: `${part}/style/${id}`, name, path, press, sees, stores });
const alpha = inBoth((s, w) => no(near(s.a.lineAlpha, .2, .03) && near(s.b.lineAlpha, .8, .03), `${w}: the line's strength is ${s.a.lineAlpha} at 20, ${s.b.lineAlpha} at 80 (before ${s.base.lineAlpha})`));
const inBothAt = (f: (s: Four, at: string, w: W) => string[]): Setting["sees"] => (v, c, w) => [...f(v, "visitor", w), ...f(c, "canvas", w)];
const second: Setting["sees"] = v => [...no(v.base.second < 60, `All together, and the second comes ${v.base.second} ms after the first`), ...no(v.a.second > 40, `One by one, and the second comes ${v.a.second} ms after the first`)];
const inside = (c: Obj[]) => { c[1]!.props.dyn.field_appearance = { look: "label_inside", border_width: 3, border_colour: "accent" }; };
const button = (stick: Obj | null, motion?: Obj) => (c: Obj[]) => { const m = c[1]!, d = m.props.dyn; for (const k of ["stick", "button_look", "button_style"]) delete d[k]; delete m.layout; delete m.design_overrides; if (stick) d.stick = stick; if (motion) d.motion = motion; };
const plainPart = (key: string, tick = true): Case => ({ key, line: "T318.3 line 2", part: "part-" + key, act: key, rows: [invalid("part-" + key), ...tick ? [valid("part-" + key)] : []] });
export const CASES: Case[] = [
  { ...plainPart("email"), set: inside, rows: [invalid("part-email"), valid("part-email"),
    style("part-email", "Border opacity", "border-opacity", look + "border_opacity", [20, 80], alpha),
    style("part-email", "Exact box height", "exact-box-height", look + "box_height", [64, 88], px("boxHeight", 64, 88)),
    style("part-email", "Label size", "label-size", look + "label_size", [13, 19], px("labelSize", 13, 19)),
    style("part-email", "Label weight", "label-weight", look + "label_weight", ["Regular", "Bold"], equal("labelWeight", 400, 700), [400, 700])] },
  { ...plainPart("free-text"), set: inside, rows: [invalid("part-free-text"), valid("part-free-text"),
    style("part-free-text", "Border opacity", "border-opacity", look + "border_opacity", [20, 80], alpha),
    style("part-free-text", "Box corner radius", "box-corner-radius", look + "box_radius", [4, 20], px("radius", 4, 20)),
    style("part-free-text", "Box fill", "box-fill", look + "box_fill", [PINK, BLUE], equal("fill", PINK, BLUE))] },
  { ...plainPart("name"), rows: [invalid("part-name"), valid("part-name"), style("part-name", "Layout", "layout", "props.dyn.input_look.name_layout", ["Stacked", "Side by side"], equal("rows", 2, 1), ["stacked", "side_by_side"])] },
  plainPart("amount"), plainPart("phone"), plainPart("zip"),
  { ...plainPart("date", false), set: c => { delete c[1]!.props.dyn.date_look; c[1]!.props.dyn.live_line = { live_line_under: { title: "Result", line: "Measured" } }; }, rows: [invalid("part-date"),
    { id: "part-date/animation/when-the-live-line-appears", name: "Line entrance", path: "props.dyn.live_line.live_line_appears", press: ["None", "Fade up", "Slide down"], stores: ["none", "fade_up", "slide_down"],
      sees: v => [...no(v.a.line, "no line under the date after a right answer"), ...no(v.a.line?.faint > .95 && Math.abs(v.a.line?.rise) < 1, `None, and the line comes ${N(v.a.line)}`), ...no(v.b.line?.faint < .7 && v.b.line?.rise > 2, `Fade up, and the line comes ${N(v.b.line)}`), ...no(v.c.line?.rise < -2, `Slide down, and the line comes ${N(v.c.line)}`)] }] },
  { ...plainPart("address", false), rows: [invalid("part-address"),
    { id: "part-address/animation/when-the-lookup-fills-the-boxes", name: "After lookup", path: "props.dyn.answer_motion.lookup_fills_boxes", press: ["None", "One by one", "Fade"], stores: ["none", "one_by_one", "fade"],
      sees: v => [...no(v.a.filled?.n >= 2, `the lookup filled ${N(v.a.filled)}`), ...no(v.a.filled?.apart < 60 && v.a.filled?.faint > .95, `None, and the boxes fill ${N(v.a.filled)}`), ...no(v.b.filled?.apart > 60, `One by one, and the boxes fill ${N(v.b.filled)}`), ...no(v.c.filled?.faint < .7 && v.c.filled?.apart < 60, `Fade, and the boxes fill ${N(v.c.filled)}`)] }] },
  { ...plainPart("car", false), line: "T318.3 line 3", set: c => { delete c[1]!.props.dyn.field_appearance; delete c[1]!.design_overrides?.columns; c[1]!.type = "ButtonAnswerGroup"; c[1]!.props.vehicle_featured_makes = [448, 474]; }, rows: [invalid("part-car"),
    { id: "part-car/animation/answers-come-in", name: "Answers come in", path: "props.dyn.limit.reveal", press: ["One by one"], stores: ["one_by_one"], sees: second },
    { id: "part-car/animation/when-an-answer-is-picked", name: "On selection", path: "props.dyn.answer_motion.picked", press: ["None", "Pop", "Glow"], stores: ["none", "pop", "glow"],
      sees: v => [...no(v.a.grows < .5 && v.a.shadows < 3, `None, and the picked answer grows ${v.a.grows} px, ${v.a.shadows} shadows`), ...no(v.b.grows >= .5, `Pop, and the picked answer grows ${v.b.grows} px`), ...no(v.c.shadows >= 3, `Glow, and the picked answer has ${v.c.shadows} shadows`)] },
    style("part-car", "On phones", "on-phones", undefined, ["1 per row", "2 per row"], (v, c, w) => w === 390 ? equal("perRow", 1, 2)(v, c) : no(v.a.perRow === v.base.perRow && v.b.perRow === v.base.perRow, `visitor at 1280: ${v.base.perRow} per row became ${v.a.perRow}, ${v.b.perRow}`)),
    style("part-car", "Answer text colour", "more-style/answer-text-colour", "props.choice_text.text_color_hex", [PINK, BLUE], equal("choiceInk", PINK, BLUE)),
    style("part-car", "Picked answer looks", "picked-answer-looks", undefined, ["Filled", "Outline"], v => [...no(v.a.pickedFill !== v.a.otherFill, `Filled, and the picked answer's ground is ${v.a.pickedFill}, the others' ${v.a.otherFill}`), ...no(v.b.pickedFill === v.b.otherFill && v.b.pickedLine !== v.b.otherLine, `Outline, and the picked answer has ${v.b.pickedFill}, ${v.b.pickedLine}; the others ${v.b.otherFill}, ${v.b.otherLine}`)])] },
  { ...plainPart("contact", false), line: "T318.3 line 3", set: c => { delete c[1]!.props.dyn.limit; }, rows: [invalid("part-contact"),
    { id: "part-contact/animation/boxes-come-in", name: "Boxes come in", path: "props.dyn.limit.reveal", press: ["One by one"], stores: ["one_by_one"], sees: second },
    style("part-contact", "Direction", "direction", "props.direction", ["Side by side (stacks on phones)", "Top to bottom"], inBothAt((s, at, w) => no((w === 390 ? s.a.kidRows === 3 : s.a.kidRows < 3) && s.b.kidRows === 3, `${at}: 3 parts stand in ${s.a.kidRows} rows side by side, ${s.b.kidRows} top to bottom`)), ["horizontal", "vertical"])] },
  { key: "pin", line: "T318.4 line 1", part: "part-button", act: "none", set: button({ to: "bottom" }), rows: [
    style("part-button", "Pinned side inset", "side-inset-when-pinned", btn + "inset_px", [8, 24], px("left", 8, 24)),
    style("part-button", "Pinned bottom inset", "bottom-inset-when-pinned", btn + "bottom_px", [8, 40], inBoth((s, w) => no(near(s.b.below - s.a.below, 32, 3), `${w}: ${s.a.below} px above the lower edge at 8, ${s.b.below} at 40`)))] },
  { key: "pinwide", line: "T318.4 line 1", part: "part-button", act: "none", set: button({ to: "bottom" }), rows: [
    style("part-button", "Maximum pinned width", "maximum-pinned-width", btn + "max_width_px", [220, 300], px("width", 220, 300)),
    style("part-button", "White fade", "white-fade-behind-the-button", btn + "fade", [true], inBoth((s, w) => no(!s.base.fade && s.a.fade, `${w}: the ground behind the button is "${s.base.fade}" before, "${s.a.fade}" with the fade`)), [true])] },
  { key: "waits", line: "T318.4 line 2", part: "part-button", act: "tick", set: c => { button(null)(c); const t = structuredClone(TICK()); t.question_id = "q_t318_tick"; t.internal_field = "field_t318_tick"; delete t.props.dyn.motion; delete t.props.defaultValue; c.splice(1, 0, t); }, rows: [
    style("part-button", "Disabled fill", "disabled-fill", btn + "disabled_fill", [PINK, BLUE], v => [...no(v.a.waits, "test: the button doesn't wait"), ...no(v.a.bg === PINK && v.b.bg === BLUE, `waiting it is ${v.a.bg} then ${v.b.bg}, not ${PINK} then ${BLUE} (before ${v.base.bg})`), ...no(v.a.bgOn !== PINK, "turned on it keeps the waiting colour")]),
    { id: "part-button/animation/when-it-turns-on", name: "When enabled", path: "props.dyn.motion.turns", press: ["None", "Pulse once", "Glow"], stores: ["none", "pulse_once", "glow"],
      sees: v => [...no(v.a.grows < 1 && v.a.shadows < 3, `None, and it grows ${v.a.grows} px, ${v.a.shadows} shadows`), ...no(v.b.grows >= 1 && v.b.grewLast < 2500, `Pulse once, and it grows ${v.b.grows} px, last ${v.b.grewLast} ms after`), ...no(v.c.shadows >= 3, `Glow, and it has ${v.c.shadows} shadows`)] }] },
  { key: "letters", line: "T318.4 line 3", part: "part-button", act: "none", set: button(null, { loop: "pulse" }), rows: [
    style("part-button", "Letters", "letters", btn + "letters", ["CAPITALS", "Aa"], inBoth((s, w) => no(s.a.caps && s.a.spaced > .2 && !s.b.caps && s.b.spaced < .2, `${w}: CAPITALS gives capitals ${s.a.caps} spaced ${s.a.spaced}, Aa capitals ${s.b.caps} spaced ${s.b.spaced}`)), ["caps_spaced", "as_typed"]),
    { id: "part-button/animation/pulse-period", name: "Pulse period", press: [2, 5], sees: inBoth((s, w) => no(near(s.a.period, 2, .1) && near(s.b.period, 5, .1), `${w}: one pulse takes ${s.a.period} s at 2, ${s.b.period} s at 5`)) }] },
];

/* ---------- the world: each case alone on a screen of its own funnel ---------- */
const fixture = () => JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")) as Fixture;
const TICK = () => (fixture().screens.find(x => x.entry === "part-tick-box")!.section.content_json as Obj).components[1] as Obj;
const at = (o: any, path: string) => path.split(".").reduce((x, k) => x?.[k], o);
export interface Own extends One { section: string }
export async function boxes(cases: readonly Case[]) {
  const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
  try {
    const sample = fixture(), q = new Map<string, string[]>();
    for (const c of cases) {
      const k = c.key.replace(/\W/g, ""), from = sample.screens.find(x => x.entry === c.part)!;
      const section = JSON.parse(N(from.section).replace(/((?:q|field)_allparts_)/g, `$1${k}_`)) as Obj, parts = section.content_json.components as Obj[], main = parts[1]!;
      ((parts[0]!.props ??= {}).dyn ??= {}).motion = { enter: "fade_up" }; main.props.dyn ??= {}; delete main.props.dyn.motion; delete main.props.dyn.answer_motion;
      for (const x of [main, ...(main.children ?? [])]) if (!/Stack|ContinueButton/.test(x.type)) x.required = true;
      c.set?.(parts);
      for (const r of c.rows) if (r.path) { const p = r.path.split("."), last = p.pop()!, h = at(main, p.join(".")); if (h) delete h[last]; }
      section.section_name = "T318 " + c.key; sample.screens.push({ entry: "t318-" + c.key, placed: false, section } as never); q.set(c.key, [main.question_id, parts[0]!.question_id]);
    }
    const ids = await loadFixture(async (method, path, body) => { const r = await s.ask(API + path, { method, headers: { "content-type": "application/json" }, body: N(body) }); return { status: r.status, text: await r.text() }; }, sample, id => markOlderEngine(s.db as never, id));
    const all = new Map<string, Own>();
    for (const c of cases) {
      const own = ids.sections["t318-" + c.key]!, slug = "b-" + c.key, last = await s.section("Finish " + c.key, [text("done", "Done"), go_on("finish")], { activity: "Sample", vertical: "Sample" });
      const made = await s.send("POST", "/quotes", { quote_name: "B " + c.key, funnel_name: "B " + c.key, activity: "Sample", verticals: ["Sample"], status: "active" }), quote = made.public_id ?? made.quote.public_id, funnel = made.funnels[0].public_id;
      await s.pages(made.funnels[0].variants[0].public_id, [own, last]);
      const t = await s.send("GET", `/dyn/looks-move/${funnel}/compare`).catch(() => null); if (t?.token) await s.send("POST", `/dyn/looks-move/${funnel}`, { token: t.token }).catch(() => {});
      if (!(await s.send("GET", `/funnels/${funnel}/engine`)).dyn_engine) throw new Error(c.key + ": its funnel is not on the newer editor");
      await s.send("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: ids.theme } }); s.link("one", quote, slug);
      all.set(c.key, { entry: c.part, q: q.get(c.key)![0]!, head: q.get(c.key)![1]!, edit: editSection(own, quote), slug, funnel, section: own });
    }
    return { s, all, close: () => s.close() };
  } catch (e) { await s.close(); throw e; }
}
export type Boxes = Awaited<ReturnType<typeof boxes>>;

/* ---------- what stands on a page: the same reading in the canvas and at the visitor ---------- */
const READ = `
  const outer=q=>{let e=mark(q);if(e?.matches("input,select,textarea"))while(e.parentElement&&e.parentElement!==document.body&&![...e.parentElement.querySelectorAll("[data-question-id],[data-lg-dyn-id],button")].some(x=>(x.getAttribute("data-question-id")??x.getAttribute("data-lg-dyn-id"))!==q))e=e.parentElement;return e},
    mark=q=>[...document.querySelectorAll('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]')].find(e=>!e.parentElement.closest('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]')),
    R=e=>e.getBoundingClientRect(),seen=e=>e.checkVisibility({checkVisibilityCSS:true})&&R(e).width>1&&R(e).height>1,rnd=(n,k=10)=>Math.round(n*k)/k,
    paint=new OffscreenCanvas(1,1).getContext("2d",{willReadFrequently:true}),
    rgba=c=>{paint.clearRect(0,0,1,1);paint.fillStyle="#000";paint.fillStyle=c;paint.fillRect(0,0,1,1);return [...paint.getImageData(0,0,1,1).data]},
    hex=c=>{const a=rgba(c);return a[3]<8?"":"#"+a.slice(0,3).map(v=>v.toString(16).padStart(2,"0")).join("")},
    inputs=r=>[...r.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea")].filter(seen),
    up=(e,r,f)=>{for(let a=e;a;a=a.parentElement){if(f(getComputedStyle(a)))return a;if(a===r)break}return e},
    choices=r=>{const l=[...r.querySelectorAll("button,[role=radio],[role=option],label")].filter(e=>seen(e)&&e.innerText.trim());return l.filter(e=>!l.some(x=>x!==e&&x.contains(e)))},
    lines=l=>new Set(l.map(e=>Math.round(R(e).top/6))).size,
    kidsOf=r=>[...r.querySelectorAll("[data-question-id],[data-lg-dyn-id]")].filter(e=>seen(e)&&/_child_\\d+$/.test(e.getAttribute("data-question-id")??e.getAttribute("data-lg-dyn-id"))&&!e.parentElement.closest('[data-question-id*="_child_"],[data-lg-dyn-id*="_child_"]')),
    face=r=>r.matches("button,a")?r:r.querySelector("button,a,[role=button]")??r,
    ticks=r=>{const o=[];for(const e of r.querySelectorAll("*")){if(!e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue;const n=[...e.attributes].filter(a=>!/^aria-|^d$|^id$/.test(a.name)).map(a=>a.name+"="+a.value).join(" ");
      if(/tick|checkmark/i.test(n)&&R(e).width>1&&!e.querySelector("input,button")&&!e.matches("input,button,label"))o.push(e.tagName+" "+n.slice(0,60));
      for(const s of ["::before","::after"]){const c=getComputedStyle(e,s);if(c.content!=="none"&&(/[\\u2713\\u2714]/.test(c.content)||/svg/.test(c.backgroundImage+c.maskImage)))o.push(e.tagName+s)}}
      if(/[\\u2713\\u2714]/.test(r.innerText))o.push("text");return o},
    read=q=>{const r=outer(q);if(!r)return {gone:true};const out={},i=inputs(r)[0],ch=choices(r),b=face(r),B=R(b),bs=getComputedStyle(b);
      if(i){const f=up(i,r,s=>hex(s.backgroundColor)!==""),l=up(i,r,s=>parseFloat(s.borderBottomWidth)>0&&s.borderBottomStyle!=="none"),h=up(i,r,s=>parseFloat(s.borderTopLeftRadius)>0);
        out.fill=hex(getComputedStyle(f).backgroundColor);out.boxHeight=rnd(l.offsetHeight);out.radius=parseFloat(getComputedStyle(h).borderTopLeftRadius);out.lineAlpha=rnd(rgba(getComputedStyle(l).borderBottomColor)[3]/255,100);
        const lab=[...r.querySelectorAll("label,legend,span,div")].filter(e=>seen(e)&&[...e.childNodes].some(n=>n.nodeType===3&&n.data.trim()))[0];if(lab){const s=getComputedStyle(lab);out.labelSize=rnd(parseFloat(s.fontSize));out.labelWeight=+s.fontWeight;out.label=lab.innerText.slice(0,30)}
        out.rows=lines(inputs(r))}
      out.kidRows=lines(kidsOf(r));
      if(ch.length){out.choices=ch.length;out.perRow=ch.filter(e=>Math.abs(R(e).top-R(ch[0]).top)<6).length;out.choiceInk=hex(getComputedStyle(document.createTreeWalker(ch[0],4).nextNode()?.parentElement??ch[0]).color);
        const on=ch.find(e=>e.matches("[aria-pressed=true],[aria-checked=true],[aria-selected=true]")||e.querySelector("input:checked")),off=ch.find(e=>e!==on);
        if(on&&off)for(const [k,e] of [["picked",on],["other",off]]){const s=getComputedStyle(e);out[k+"Fill"]=hex(s.backgroundColor);out[k+"Line"]=s.borderTopColor+s.borderTopWidth+s.boxShadow}}
      out.left=rnd(B.left);out.below=rnd(innerHeight-B.bottom);out.width=rnd(b.offsetWidth);out.bg=hex(bs.backgroundColor);out.waits=b.matches("[aria-disabled=true],:disabled");
      const tn=document.createTreeWalker(b,4).nextNode(),ts=tn&&getComputedStyle(tn.parentElement);out.caps=!!ts&&(ts.textTransform==="uppercase"||tn.data===tn.data.toUpperCase());out.spaced=ts?parseFloat(ts.letterSpacing)||0:0;
      const near=[r];for(let a=r.parentElement;a&&near.length<4&&a!==document.body;a=a.parentElement)near.push(a);out.fade=near.flatMap(e=>[undefined,"::before","::after"].map(s=>getComputedStyle(e,s).backgroundImage)).find(x=>/gradient/.test(x))?.slice(0,80)??"";
      const an=document.getAnimations().find(a=>a.effect?.target&&(r.contains(a.effect.target)||a.effect.target.contains(r))&&a.effect.getTiming().iterations===Infinity);out.period=an?rnd(+an.effect.getTiming().duration/1000,100):null;
      return out};`;
/** Frame by frame from the first moment: place, strength, value and shadow of the part's boxes. */
const RECORD = (q: string) => `(()=>{${READ}
  const W=window;W.__read=read;W.__ticks=()=>ticks(outer(${N(q)}));W.__s=[];W.__m={};W.__mark=n=>{W.__m[n]=performance.now()};
  const sight=e=>{let o=1;for(let a=e;a;a=a.parentElement)o*=+getComputedStyle(a).opacity;return o};
  const look=()=>{const r=document.querySelector('#lg-funnel-root[data-lg-ready="1"]')&&outer(${N(q)});if(r){const f=face(r),ch=choices(r),i=inputs(r),kid=kidsOf(r),live=[...r.querySelectorAll("*")].find(e=>!e.children.length&&/Measured/.test(e.textContent)&&seen(e));
    W.__s.push({t:performance.now(),i:i.slice(0,8).map(e=>[R(e).left,+(e.value!==""),sight(e)*rgba(getComputedStyle(e).color)[3]/255]),k:(kid.length>1?kid:ch.length>1?ch:i).slice(0,3).map(sight),x:R(r).left,
      c:ch.slice(0,2).map(e=>[R(e).left,R(e).width,getComputedStyle(e).boxShadow]),b:[R(f).width,getComputedStyle(f).boxShadow],l:live?[R(live).top-R(r).top,sight(live)]:null})}
    requestAnimationFrame(look)};requestAnimationFrame(look)})()`;
interface S { t: number; i: number[][]; k: number[]; x: number; c: [number, number, string][]; b: [number, string]; l: [number, number] | null }
/** The lookup is answered here; no real service is asked. */
const MAPS = `window.__LG_MAPS_KEY__="local";window.__places=[];window.google={maps:{places:{Autocomplete:class{addListener(n,f){if(n==="place_changed")window.__places.push(f)}getPlace(){return {address_components:[["street_number","10"],["route","Example St"],["locality","Example City"],["administrative_area_level_1","NY"],["postal_code","10001"]].map(([t,v])=>({types:[t],long_name:v,short_name:v}))}}}}}};`;
const WRONG: Record<string, string> = { email: "abc", phone: "12", zip: "12" };
const RIGHT: Record<string, string[]> = { email: ["ann.tester@example.com"], phone: ["2125550123"], zip: ["10001"], "free-text": ["Sample words"], name: ["Ann", "Tester"], amount: ["250"], date: ["2000-01-02"] };
export async function visit(w: Boxes, c: Case, one: Own, width: W, pic?: string, after?: (p: Tab) => Promise<unknown>): Promise<Shot> {
  const p = await w.s.open(width, 844) as Tab, sel = (q: string) => `[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`, part = p.locator(sel(one.q)).first(), read = () => js<Shot>(p, `__read(${N(one.q)})`);
  p.setDefaultTimeout(8000); await p.context().addInitScript((c.act === "address" ? MAPS : "") + RECORD(one.q));
  try {
    await p.goto(`https://one.test/lg/${one.slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); await p.waitForTimeout(1500);
    const out = await read(); if (out.gone) throw new Error("the part is not on the visitor's page");
    const since = (m: string) => js<S[]>(p, `__s.filter(s=>s.t>=(__m[${N(m)}]??0))`), start = await since("start"), came = (k: number) => start.find(s => (s.k[k] ?? 0) > .5)?.t ?? NaN, r1 = (n: number) => Math.round(n * 10) / 10;
    out.second = Math.round(came(1) - came(0)); if (pic) await picture(p as never, pic);
    // Some parts carry their id on the box itself.
    const box = ["input:not([type=hidden]):not([type=checkbox]):not([type=radio])", "textarea"], fields = p.locator(sel(one.q).split(",").flatMap(o => box.flatMap(b => [o + b.replace(/^(input|textarea)(.*)$/, "$2") + `:is(${b.match(/^\w+/)![0]})`, `${o} ${b}`])).join(",")).filter({ visible: true });
    if (c.act !== "none" && c.act !== "tick") {
      if (WRONG[c.act]) await fields.first().fill(WRONG[c.act]!);
      const x = (s: S) => s.i[0]?.[0] ?? s.c[0]?.[0] ?? s.x, was = x((await since("start")).at(-1)!);
      await js(p, `__mark("wrong")`); await p.getByRole("button", { name: "Next", exact: true }).filter({ visible: true }).first().click(); await p.waitForTimeout(1100);
      out.shake = r1(Math.max(0, ...(await since("wrong")).map(s => Math.abs(x(s) - was)))); out.refused = await part.isVisible();
    }
    if (c.act === "address") {
      if (!await js<number>(p, "__places.length")) { await fields.first().click(); await p.waitForTimeout(500); }
      const asks = await js<number>(p, `(__mark("right"),__places.forEach(f=>f()),__places.length)`); await p.waitForTimeout(1600);
      const s = await since("right"), t = s[0]!.i.map((_, k) => s.find(x => x.i[k]?.[1] && x.i[k]![2]! > .5)?.t).filter(x => x !== undefined) as number[], from = s.find(x => x.i.some(b => b[1]))?.t ?? 0;
      out.filled = { n: t.length, asks, apart: Math.round(Math.max(...t) - Math.min(...t)), faint: Math.round(100 * Math.min(1, ...s.filter(x => x.t >= from).flatMap(x => x.i.filter(b => b[1]).map(b => b[2]!)))) / 100 };
    } else if (RIGHT[c.act]) {
      const n = await fields.count(); await js(p, `__mark("right")`); for (const [k, v] of RIGHT[c.act]!.entries()) if (k < n) await fields.nth(k).fill(v);
      await p.keyboard.press("Tab"); await p.waitForTimeout(1200);
      const t = await js<string[]>(p, "__ticks()"), l = (await since("right")).filter(s => s.l).map(s => s.l!); out.tick = t.length;
      out.saw = t.slice(0, 2).join(" / ") || await part.evaluate((e: any) => e.innerHTML.replace(/\s+/g, " ").slice(-260)); out.line = l.length ? { faint: Math.round(100 * Math.min(...l.map(x => x[1]))) / 100, rise: r1(l[0]![0] - l.at(-1)![0]) } : null;
    } else if (c.act === "car" || c.act === "tick") {
      await js(p, `__mark("right")`); const car = c.act === "car";
      if (car) await js(p, `(()=>{${READ}choices(outer(${N(one.q)}))[0]?.click()})()`); else await p.locator(sel("q_t318_tick")).first().locator("input[type=checkbox],[role=checkbox],label").first().click({ force: true });
      await p.waitForTimeout(3200); const s = await since("right"), of = (x: S): [number, string] => car ? [x.c[0]?.[1] ?? 0, x.c[0]?.[2] ?? ""] : x.b, end = of(s.at(-1)!)[0];
      out.grows = r1(Math.max(...s.map(x => of(x)[0] - end))); out.grewLast = Math.round((s.filter(x => of(x)[0] - end > .5).at(-1)?.t ?? s[0]!.t) - s[0]!.t); out.shadows = new Set(s.map(x => of(x)[1])).size;
      const now = await read(); for (const k of ["pickedFill", "otherFill", "pickedLine", "otherLine"]) out[k] = now[k]; out.bgOn = now.bg; out.waitsOn = now.waits;
    }
    if (after) out.after = await after(p);
    return out;
  } catch (e) { throw new Error(`${String(e).replace(/\u001b\[\d+m/g, "").replace(/\s*\n\s*/g, " / ").slice(0, 500)} | the visitor's part: ${await part.evaluate((x: any) => x.outerHTML.replace(/ style="[^"]*"/g, "").replace(/\s+/g, " ").slice(0, 500), undefined, { timeout: 500 }).catch(() => "none")}`);
  } finally { await p.context().close(); }
}

/* ---------- the panel ---------- */
export async function openRow(p: Ed, one: Own, id: string) {
  const tab = /\/animation\//.test(id) ? "Animation" : "Style", bar = vis(p, `[data-insp-tab-btn="${tab}"]`).first(), press = () => p.locator(`[data-outline-qid="${one.q}"] [data-outline-row]`).first().evaluate((e: any) => e.click()).catch(() => {});
  if (await vis(p, "[data-insp-entry]").first().getAttribute("data-insp-entry", { timeout: 300 }).catch(() => null) !== one.entry) { await press(); for (let i = 0; i < 80 && !await bar.isVisible(); i++) { await p.waitForTimeout(100); if (i === 40) await press(); } }
  if (!await bar.isVisible()) throw new Error(`no tab ${tab}; the panel says: ${await words(p)}`);
  await bar.click(); await p.waitForTimeout(150);
  const c = p.locator(`${panel} [data-insp-control="${id}"]`).first(); if (await c.count()) await unfold(p as never, id).catch(() => {});
  if (!await c.isVisible()) throw new Error("not in the panel; there stood: " + (await js<string[]>(p, `[...document.querySelectorAll('${panel} [data-insp-control]')].map(e=>e.getAttribute("data-insp-control").split("/").pop())`)).join(", ").slice(0, 500));
  return c;
}
/** What the row shows: the pressed choice, the box's value or the switch. */
export const shows = async (p: Ed, one: Own, id: string): Promise<string> => (await openRow(p, one, id)).evaluate((e: any) => {
  const see = (l: any) => [...l].filter((x: any) => x.checkVisibility()), on = see(e.querySelectorAll('button[aria-pressed="true"],[role=radio][aria-checked="true"]')).map((b: any) => (b.textContent.trim() || b.getAttribute("aria-label") || b.title));
  if (on.length) return on.join("+"); const i = see(e.querySelectorAll("input,select"))[0]; return !i ? "" : i.type === "checkbox" ? String(i.checked) : i.tagName === "SELECT" ? i.selectedOptions[0]?.text ?? "" : i.value; });
export async function put(p: Ed, one: Own, id: string, value: string | number | boolean) {
  const c = await openRow(p, one, id), html = () => c.evaluate((e: any) => e.outerHTML.replace(/<svg.*?<\/svg>/gs, "").replace(/\s+/g, " ").slice(0, 600)), first = (s: string) => c.locator(s).filter({ visible: true }).first();
  if (typeof value === "boolean") { const b = c.locator("input[type=checkbox],[role=switch]").first(); if (await b.evaluate((e: any) => e.checked ?? e.getAttribute("aria-checked") === "true") !== value) await b.evaluate((e: any) => e.click()); }
  else if (typeof value === "number" || value === "" || value.startsWith("=")) { const b = first("input"); if (!await b.count()) throw new Error("no box in the row: " + await html()); await b.fill(String(value).replace("=", "")); await b.press("Tab"); }
  else if (value.startsWith("#")) {
    const at = `input[type=text],input:not([type])`; let b = first(at);
    if (!await b.count() && await first("button,summary").count()) { await first("button,summary").click(); await p.waitForTimeout(250); b = p.locator(`${panel} [data-insp-control="${id}"] input[type=text],[role=dialog] input[type=text],[popover] input[type=text]`).filter({ visible: true }).first(); }
    if (await b.count()) { await b.fill(value); await b.press("Tab"); }
    else { const n = c.locator("input[type=color]").first(); if (!await n.count()) throw new Error("no way to a colour in the row: " + await html()); await n.evaluate((e: any, v) => { e.value = v; for (const t of ["input", "change"]) e.dispatchEvent(new (globalThis as any).Event(t, { bubbles: true })); }, value); }
  } else {
    const all = c.locator("button,[role=radio]").filter({ visible: true }), names = (await all.evaluateAll((l: any[]) => l.map(e => (e.textContent.trim() || e.getAttribute("aria-label") || e.title || "").replace(/\s+/g, " ").toLowerCase()))), v = value.toLowerCase(), list = first("select");
    let k = names.indexOf(v); if (k < 0) k = names.findIndex(n => n && (n.startsWith(v) || v.startsWith(n)));
    if (k >= 0) await all.nth(k).click(); else if (await list.count() && await list.evaluate((e: any, v) => [...e.options].some((o: any) => o.text === v), value)) await list.selectOption({ label: value }); else throw new Error(`no choice ${value}; there stood ${names.join(", ")}; ${await html()}`);
  }
  await p.waitForTimeout(350);
}
/** Reset beside the name; false = the row has none. */
export async function reset(p: Ed, one: Own, id: string): Promise<boolean> {
  const row = await openRow(p, one, id); await row.hover({ timeout: 1500 }).catch(() => {}); const h = (await row.evaluateHandle((e: any) => {
    for (let a = e, n = 0; a && n < 3; a = a.parentElement, n++) { if (n && a.querySelectorAll("[data-insp-control]").length > 1) break; const b = [...a.querySelectorAll("button")].find((b: any) => b.checkVisibility() && (b.matches("[data-look-reset]") || /^reset/i.test(b.textContent.trim() || b.getAttribute("aria-label") || ""))); if (b) return b; } return null; })).asElement() as any;
  if (!h) { if (process.env.T318_RESET) note(`no Reset at ${id}; around it: ` + await js<string>(p, `(()=>{const e=document.querySelector('${panel} [data-insp-control="${id}"]');return [...document.querySelectorAll('${panel} button')].filter(b=>/reset|default|\u21ba/i.test(b.textContent+b.title+b.getAttribute("aria-label"))).map(b=>(b.checkVisibility()?"seen ":"hidden ")+(b.textContent.trim()||b.getAttribute("aria-label")||b.title)).slice(0,6).join(" | ")+" ;; "+e.parentElement.outerHTML.replace(/<svg.*?<\\/svg>/gs,"").replace(/\\s+/g," ").slice(0,260)})()`)); return false; } await h.click(); await p.waitForTimeout(350); return true;
}
const leaves = (o: any, path = "", out: Record<string, string> = {}) => { if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) leaves(v, path ? `${path}.${k}` : k, out); else out[path] = N(o); return out; };
export const node = (w: Boxes, one: Own) => (stored(w.s, one.section).components as Obj[]).find(x => x.question_id === one.q)!;
/** Each value of the part that is new, gone or changed. */
export const differ = (was: Obj, now: Obj) => { const a = leaves(was), b = leaves(now); return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]).map(k => `${k}: ${a[k] ?? "-"} -> ${b[k] ?? "-"}`); };
/** The leftovers of one setting: at its own path or under its own name anywhere; without a path everything no other row owns. */
export const leftover = (c: Case, r: Setting, was: Obj, now: Obj) => { const key = r.path?.split(".").pop(); return differ(was, now).filter(x => { const k = x.split(":")[0]!; return key ? k.split(".").pop() === key : !c.rows.some(o => o.path === k); }); };
const readCanvas = async (p: Ed, one: Own, width: W): Promise<Shot> => { const f = await canvas(p as never, width); let r: Shot = { gone: true }; for (let i = 0; i < 20 && r.gone; i++) { await p.waitForTimeout(200); r = await (f.evaluate(`(()=>{${READ}return read(${N(one.q)})})()`) as Promise<Shot>).catch(() => ({ gone: true })); } return r; };
export const note = (line: string) => { console.log(line.slice(0, 700)); const d = picsDir(); if (d) appendFileSync(`${d}/BOXES.md`, line + "\n"); };
let busy = 0; const line: (() => void)[] = [];
/** Three at a time: the computer is shared. */
export async function turn<T>(f: () => Promise<T>): Promise<T> { if (busy >= 3) await new Promise<void>(r => line.push(r)); else busy++; try { return await f(); } finally { const n = line.shift(); if (n) n(); else busy--; } }

/* ---------- the walk: every setting of one case; `fault` plants one ---------- */
const PICS: Record<string, string> = { "contact-direction": "contact-direction", pin: "button-pinned", waits: "button-waiting" };
const SAME = ["fill", "boxHeight", "radius", "lineAlpha", "labelSize", "labelWeight", "rows", "kidRows", "perRow", "choiceInk", "pickedFill", "left", "below", "width", "bg", "caps", "fade", "period", "tick"];
export const walk = (w: Boxes, c: Case, width: W) => turn(async () => {
  const one = w.all.get(c.key)!, miss = new Map(c.rows.map(r => [r.id, [] as string[]])), dead = new Set<string>(), first = new Map<string, string>(), how = new Map<string, string>(), live = (l = c.rows) => l.filter(r => !dead.has(r.id));
  const bad = (r: Setting, t: string) => { miss.get(r.id)!.push(t); }, say = (e: unknown) => String(e).replace(/^Error: /, "").replace(/\u001b\[\d+m/g, "").replace(/\s*\n\s*/g, " / ").slice(0, 900), v = {} as Four, cv = {} as Four, was = node(w, one); let stop = "", refused = "";
  const p = await openEditor(w.s, one, width);
  try {
    p.on("response", (x: any) => { if (x.status() >= 400 && x.request().method() !== "GET") x.text().then((t: string) => { refused = t.replace(/\s+/g, " ").slice(0, 400); }, () => {}); });
    // The visitor and the panel are looked at side by side; a miss of the visit is thrown where it is awaited.
    const base = visit(w, c, one, width); base.catch(() => {});
    for (const r of c.rows) try { first.set(r.id, await shows(p, one, r.id)); } catch (e) { dead.add(r.id); bad(r, say(e)); }
    cv.base = await readCanvas(p, one, width); v.base = await base;
    for (const [k, name] of (["a", "b", "c"] as const).entries()) {
      const now = c.rows.filter(r => k < r.press.length), shown = new Map<string, string>(); if (!live(now).length) continue;
      for (const r of live(now)) try { await put(p, one, r.id, r.press[k]!); } catch (e) { dead.add(r.id); bad(r, `press ${r.press[k]}: ${say(e)}`); }
      await quiet(p); cv[name] = await readCanvas(p, one, width); for (const r of live(now)) shown.set(r.id, await shows(p, one, r.id));
      if (!live(now).length) continue;
      // Nothing new to save: every choice pressed stood there already.
      if (!await p.locator("#lg-section-save").isDisabled()) await save(p as never); const kept = node(w, one);
      for (const r of live(now)) if (r.path) {
        const got = at(kept, r.path), want = r.stores?.[k] ?? (typeof r.press[k] === "number" ? r.press[k] : got), key = r.path.split(".").pop(), twice = Object.keys(leaves(kept)).filter(x => x.split(".").pop() === key && x !== r.path);
        const stood = got === undefined && shown.get(r.id) === first.get(r.id); if (stood) note(`${width} | ${c.key} | ${r.name} | ${r.press[k]} stood there unset; pressed, nothing is stored`); else if (got === undefined || got !== want) bad(r, `${r.press[k]} saved, the store holds ${N(got)} at ${r.path}; changed: ${differ(was, kept).join("; ").slice(0, 300)}`); if (twice.length) bad(r, `stored a second time at ${twice.join(", ")}`);
      } else if (!leftover(c, r, was, kept).length) bad(r, `${r.press[k]} saved, and nothing changed in the store`);
      const seen = visit(w, c, one, width, k ? undefined : PICS[c.key.replace(/-\d+$/, "")]); seen.catch(() => {}); await reload(p);
      for (const r of live(now)) { const s = await shows(p, one, r.id).catch(say); if (s !== shown.get(r.id)) bad(r, `${r.press[k]}: the panel showed ${shown.get(r.id)}, after save and reload ${s}`); }
      v[name] = await seen;
      if (!k && c.key === "car") { await openRow(p, one, c.rows[0]!.id); await toPanel(p); await picture(p as never, "car-panel"); }
    }
    for (const n of ["a", "b", "c"] as const) { v[n] ??= v.b ?? v.a ?? v.base; cv[n] ??= cv.b ?? cv.a ?? cv.base; }
    for (const r of live()) { for (const t of r.sees(v, cv, width)) bad(r, t); }
    if (process.env.T318_SEE) note(N({ key: c.key, v, cv }));
    if (c.key === "email" || c.key === "pin") proveTable(c, was, node(w, one), v, cv, width);
    for (const r of live()) try {
      if (await reset(p, one, r.id)) how.set(r.id, "Reset");
      else { const f = first.get(r.id)!, l = r.press[0]; how.set(r.id, `no Reset, back to "${f}"`); await put(p, one, r.id, typeof l === "number" ? "" : typeof l === "boolean" ? false : f || "no choice"); }
    } catch (e) { bad(r, `no Reset and no way back to "${first.get(r.id)}": ${say(e)}`); }
    await quiet(p); if (live().length) { if (!await p.locator("#lg-section-save").isDisabled()) await save(p as never); const end = node(w, one); for (const r of live()) { const l = leftover(c, r, was, end); if (l.length) bad(r, `${how.get(r.id)}: left in the store ${l.join("; ").slice(0, 300)}`); } }
    const back = visit(w, c, one, width); back.catch(() => {}); await reload(p); for (const r of live()) { const s = await shows(p, one, r.id).catch(say); if (s !== first.get(r.id)) bad(r, `${how.get(r.id)}, save, reload: the panel shows ${s}, before the first press ${first.get(r.id)}`); }
    v.back = await back; const off = SAME.filter(k => N(v.back[k]) !== N(v.base[k]) && !(typeof v.base[k] === "number" && near(v.back[k], v.base[k]))); if (Math.abs((v.back.shake ?? 0) - (v.base.shake ?? 0)) > 3) off.push("shake");
    if (off.length) stop = "after Reset the visitor's page draws otherwise than before: " + off.map(k => `${k} ${N(v.base[k])} -> ${N(v.back[k])}`).join("; ");
  } catch (e) { const alert = (await p.locator("[role=alert],#lg-section-error,[data-studio-status]").filter({ visible: true }).allInnerTexts().catch(() => [])).join(" / ").replace(/\s+/g, " ").slice(0, 300), sent = p.sent.filter(x => x.status >= 400).at(-1)?.body, motion = sent?.match(/"answer_motion":\{[^}]*\}/g)?.join(" ") ?? ""; stop = `stopped: ${say(e)} | the page says: ${alert}; sent ${motion}; answered ${refused} | the panel: ${(await words(p)).slice(0, 200)}`; const d = picsDir(); if (d) await p.screenshot({ path: `${d}/red-${c.key}-${width}.png` }).catch(() => {}); }
  finally { await p.context().close().catch(() => {}); }
  const out: string[] = [];
  for (const r of c.rows) { const l = miss.get(r.id)!; note(`${width} | ${c.key} | ${r.name} | ${l.length ? "WRONG: " + l.join(" ;; ") : stop.startsWith("stopped") ? "NOT PROVEN" : "RIGHT"}`); out.push(...l.map(t => `${c.line} ${c.part} ${r.name}: ${t}`)); }
  if (stop) { note(`${width} | ${c.key} | the whole part | ${stop}`); out.push(`${c.line} ${c.part}: ${stop}`); }
  return out;
});
/** The two planted faults: a value stored without effect, and a leftover in the store after Reset. */
function proveTable(c: Case, was: Obj, kept: Obj, v: Four, cv: Four, width: W) {
  const r = c.rows.at(-1)!, still = { ...v, a: v.base, b: v.base, c: v.base }, dead = r.sees(still, { ...cv, a: cv.base, b: cv.base, c: cv.base }, width), left = leftover(c, r, was, kept);
  if (!dead.length) throw new Error(`the planted fault stayed unnoticed: ${r.name} stored without effect`); if (!left.length) throw new Error(`the planted fault stayed unnoticed: ${r.name} left in the store`);
  noteBreak("T318 table " + width, `${r.name} stored, the page as before the press`, dead[0]!); noteBreak("T318 table " + width, `${r.name} left in the store after Reset`, left[0]!);
}

/* ---------- Starts and Wait ---------- */
/** `visit` of dyn-t226-page.ts, but the part is as strong as the faintest of its visible boxes: Car and Contact fade their boxes, not their frame. */
export async function arrive(w: { s: Boxes["s"] }, one: One, width: number, o: { far?: boolean; long?: boolean; fault?: "shown" | "late" } = {}): Promise<Visit> {
  const p = await w.s.open(width, 844) as Tab, sel = `[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]`;
  await p.context().addInitScript(`(()=>{const sel=${N(sel)},W=window,far=${!!o.far},fault=${N(o.fault ?? "")};W.__t={marks:[],eye:null,head:null,ready:null};
    // "As long as nobody scrolls": the page puts the cursor into a date field by itself, and Chromium scrolls down to it in spite of preventScroll.
    if(far){const put=HTMLElement.prototype.focus;HTMLElement.prototype.focus=function(o){return this.type==="date"?undefined:put.call(this,o)}}
    const outer=()=>[...document.querySelectorAll(sel)].find(e=>!e.parentElement.closest(sel));
    const top=()=>W.__t.top??document.querySelector('[data-question-id="${one.head}"],[data-lg-dyn-id="${one.head}"]');
    W.__sight=e=>{let o=1;for(let a=e;a;a=a.parentElement){const s=getComputedStyle(a);if(s.display==="none")return 0;o*=+s.opacity}return getComputedStyle(e).visibility==="visible"?o:0};W.__outer=outer;
    const line=W.__sight;W.__sight=e=>{if(e!==outer())return line(e);const b=[...e.querySelectorAll("input:not([type=hidden]):not([type=radio]):not([type=checkbox]),select,textarea,button,label")].filter(x=>{const r=x.getBoundingClientRect(),s=getComputedStyle(x);return r.width>1&&r.height>1&&s.visibility==="visible"});return b.length?Math.min(...b.map(line)):0};
    const put=()=>{const e=outer();if(!e)return;if(far&&e.style.top!=="2400px"){e.style.setProperty("position","relative","important");e.style.setProperty("top","2400px","important")}
      if(fault==="shown"&&e.style.opacity!=="1"){e.style.setProperty("animation","none","important");e.style.setProperty("transition","none","important");e.style.setProperty("opacity","1","important")}
      if(fault==="late"&&!W.__t.free&&e.style.opacity!=="0"){e.style.setProperty("opacity","0","important")}};
    // "in" can be over before the observer is told: any first change of the mark away from waiting counts, each element once.
    const begun=new Set();new MutationObserver(l=>{put();const e=outer();if(!e)return;for(const r of l){const x=r.target,m=r.attributeName==="data-lg-motion"&&x.getAttribute("data-lg-motion");
      if(!m||!/^(in|done)$/.test(m)||begun.has(x))continue;begun.add(x);const h=top(),part=x===e||x.contains(e)&&!(h&&x.contains(h));if(!part&&!h&&!e.contains(x))W.__t.top=x;
      W.__t.marks.push([performance.now(),part?"part":!e.contains(x)?"head":"inside"])}}).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:["data-lg-motion"]});
    const look=()=>{const e=outer(),h=top(),t=performance.now();if(document.querySelector('#lg-funnel-root[data-lg-ready="1"]'))W.__t.ready??=t;
      if(W.__t.ready!==null){if(h&&h!==e&&W.__t.head===null&&W.__sight(h)>.02)W.__t.head=t;if(e&&W.__t.eye===null&&W.__sight(e)>.02)W.__t.eye=t;
        if(fault==="late"&&!W.__t.free&&t-W.__t.ready>2900){W.__t.free=true;e?.style.removeProperty("opacity")}}
      requestAnimationFrame(look)};requestAnimationFrame(look)})()`);
  try {
    await p.goto(`https://one.test/lg/${one.slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    const read = () => js<Obj>(p, `(()=>{const e=__outer(),t=__t,r=e?.getBoundingClientRect(),m=k=>t.marks.find(x=>x[1]===k)?.[0]??null,sec=(a,b)=>a===null||b===null?null:Math.round((a-b)/10)/100;
      const marks=[];for(let a=e;a&&a.id!=="lg-funnel-root";a=a.parentElement)for(const x of a.attributes)if(/motion/.test(x.name))marks.push(x.name+"="+x.value);
      return {there:!!e,sight:e?Math.round(__sight(e)*100)/100:0,top:r?.top??0,inWindow:!!r&&r.top<innerHeight&&r.bottom>0,after:sec(m("part"),m("head")),eye:sec(t.eye,t.head??t.ready),first:sec(t.eye,t.ready),head:t.head!==null,moves:t.marks.filter(x=>x[1]==="part").length,marks:marks.sort().join(" ")}})()`);
    await exactWait(p, 700); const soon = await read();
    await exactWait(p, o.far ? 1300 : 2900); let a = await read(), before6: number | undefined; const before = a;
    if (o.long) { await exactWait(p, 4000); before6 = (await read()).sight; }
    if (o.far) { await js(p, `__outer()?.scrollIntoView({block:"center"})`); await p.waitForTimeout(1500); a = await read(); }
    return { there: a.there, soon: soon.sight, before: before.sight, before6, below: before.top > 844, seen: a.sight, inWindow: a.inWindow, after: a.after, eye: a.eye, first: a.first, head: a.head, moves: a.moves, marks: a.marks, png: await p.screenshot().catch(() => undefined) };
  } finally { await p.context().close(); }
}
/** Straight into the store, as an older Save left it. */
export function store(w: Boxes, one: Own, change: (part: Obj) => void) {
  const db = w.s.db as any, json = JSON.parse(db.prepare("SELECT content_json AS j FROM leadgen_sections WHERE public_id = ?").get(one.section).j) as Obj;
  change((json.components as Obj[]).find(x => x.question_id === one.q)!); db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(N(json), one.section);
}
