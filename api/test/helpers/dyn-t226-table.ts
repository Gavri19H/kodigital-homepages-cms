// T226: the loop as one table of rows (setting, value, expected). A later batch only adds rows.
import { appendFileSync, writeFileSync } from "node:fs";
import { noteBreak } from "./cms-design";
import { animation, both, choose, openEditor, picsDir, readLine, readRow, reload, save, timing, type, words, N, PAGE, js,
  type Choice, type Ed, type Line, type One, type Row, type Visit, type World } from "./dyn-t226-page";

type Two = { 390: Visit; 1280: Visit };
interface Step { task: string; width: 390 | 1280; starts: Choice; wait: string; box: "Wait" | "At"; line: string; clean: ("starts" | "wait")[]; comes: "timed" | "scroll" | "stands"; from?: number; till?: number; only?: string[] }
export const TABLE: Step[] = [
  { task: "T226.1 row 1", width: 1280, starts: "After previous", wait: "1.5", box: "Wait", line: "Starts 1.5 s after the previous part › Timing", clean: [], comes: "timed", from: 1.8, till: 2.1 },
  { task: "T226.1 row 1", width: 390, starts: "On scroll", wait: "0", box: "Wait", line: "Starts on scroll › Timing", clean: ["wait"], comes: "scroll" },
  { task: "T226.1 row 2", width: 390, starts: "With screen", wait: "0", box: "Wait", line: "Starts with the screen › Timing", clean: ["starts", "wait"], comes: "stands" },
  { task: "T226.2 row 1", width: 1280, starts: "At time", wait: "2", box: "At", line: "Starts 2 s after the screen › Timing", clean: [], comes: "timed", from: 1.9, till: 2.3, only: ["part-button", "part-choice", "part-slider", "part-name", "part-card"] },
];
/** Question group comes 0.4 s early (S0). */
const EARLY: Record<string, number> = { "part-question-group": 1.4 };

/* ---------- the checks: each gives what is wrong, nothing = right ---------- */
export const wrongStarts = (r: Row, s: Step) => [
  ...r.picked === s.starts ? [] : [`Starts says ${r.picked || "nothing"}, not ${s.starts}`],
  ...s.clean.includes("starts") && r.dotStarts ? [`${r.dotStarts} mark or Reset beside Starts`] : []];
export const wrongWait = (r: Row, s: Step) => [
  ...r.value === s.wait ? [] : [`the box holds ${r.value ?? "nothing"}, not ${s.wait}`],
  ...r.name === s.box ? [] : [`the box is named ${r.name || "nothing"}, not ${s.box}`],
  ...s.clean.includes("wait") && r.dotWait ? [`${r.dotWait} mark or Reset beside the 0`] : []];
export const wrongLine = (l: Line, s: Step) => [
  ...l.texts.length === 1 ? [] : [`the line stands ${l.texts.length} times: ${l.texts.join(" | ")}`],
  ...l.texts.every(t => t === s.line) ? [] : [`the line says "${l.texts[0]}", not "${s.line}"`],
  ...l.whole ? [] : ["the line is cut or past the panel's edge"],
  ...l.colour === "#2a5d93" ? [] : [`the line is ${l.colour}, not blue`],
  ...l.boxes.length ? [`Animation holds a box for Starts or Wait: ${l.boxes.join(", ")}`] : []];
export function wrongVisit(entry: string, v: Visit, s: Step, first?: Visit): string[] {
  const out: string[] = [], say = (t: string) => { out.push(t); };
  if (!v.there) return ["the part is not on the page"];
  if (s.comes === "timed") {
    const from = EARLY[entry] ?? s.from!, till = s.till!;
    if (!v.head) say("the first part never began");
    if (v.soon > .02) say(`in sight after 0.7 s (${v.soon})`);
    if (v.seen < .98) say(`not in sight at the end (${v.seen})`);
    if (v.after !== null && (v.after < from || v.after > till)) say(`starts ${v.after} s after the first part, not ${from} to ${till}`);
    // the eye reads frame by frame: a tenth more room on each side
    if (v.eye === null || v.eye < from - .1 || v.eye > till + .1) say(`first seen ${v.eye ?? "never"} s after the first part, not ${from} to ${till}`);
  } else if (s.comes === "scroll") {
    if (!v.below) say("test: the part was not below the window");
    if (v.before > .02) say(`in sight without a scroll, after 2 s (${v.before})`);
    if ((v.before6 ?? 0) > .02) say(`in sight without a scroll, after 6 s (${v.before6})`);
    if (v.seen < .98 || !v.inWindow) say(`not in sight once scrolled to (${v.seen}, in the window: ${v.inWindow})`);
  } else {
    if (v.soon < .98) say(`not in sight from the start (${v.soon} after 0.7 s)`);
    if (v.moves !== first!.moves || v.marks !== first!.marks) say(`an entrance that was not there before: ${v.moves} moves ${v.marks || "no mark"}, before ${first!.moves} moves ${first!.marks || "no mark"}`);
    if (Math.abs((v.first ?? 99) - (first!.first ?? 99)) > .3) say(`first seen ${v.first} s after the page, before ${first!.first} s`);
  }
  return out;
}
const gets = (v: Visit | undefined, s: Step) => !v ? "not visited" : s.comes === "timed" ? `0.7 s: ${v.soon}, comes ${v.after ?? v.eye ?? "never"} s after the first part, seen from ${v.eye ?? "never"} s, end ${v.seen}` :
  s.comes === "scroll" ? `unscrolled ${v.before}${v.before6 === undefined ? "" : `, 6 s: ${v.before6}`}, scrolled to ${v.seen}` : `0.7 s: ${v.soon}, moves ${v.moves}, ${v.marks || "no mark"}`;

/* ---------- one part through the table ---------- */
const lines = new Map<string, string[]>();
function write(quarter: string, line: string) {
  console.log(line);
  const dir = picsDir(), name = `${dir}/LOOP-${quarter}.md`; if (!dir) return;
  if (!lines.has(quarter)) { lines.set(quarter, []); writeFileSync(name, "part | setting | value | expected | the panel after the reload | visitor at 390 | visitor at 1280 | result\n"); }
  lines.get(quarter)!.push(line); appendFileSync(name, line + "\n");
}
export async function walk(w: World, one: One, quarter: string): Promise<string[]> {
  const red: string[] = [], dir = picsDir(), file = (n: string) => `${dir}/${n.replace(/[^a-z0-9-]+/gi, "-")}.png`;
  const first: Two = await both(w, one);
  for (const s of TABLE) {
    if (s.only && !s.only.includes(one.entry)) continue;
    const name = `${one.entry} ${s.starts}`; let p: Ed | undefined, r: Row | undefined, l: Line | undefined, v: Two | undefined, stop = "";
    try {
      p = await openEditor(w.s, one, s.width);
      await animation(p, one.q); await timing(p); await choose(p, s.starts); await type(p, s.wait); await save(p);
      await reload(p); await animation(p, one.q); l = await readLine(p); await timing(p); r = await readRow(p);
      const panelRed = [...wrongStarts(r, s), ...wrongWait(r, s), ...wrongLine(l, s)];
      if (panelRed.length && dir) await p.screenshot({ path: file(`red-${name}-panel-${s.width}`) });
      if (one.entry === "part-button" && !panelRed.length) await provePanel(p, one, s);
    } catch (e) {
      stop = String(e).split("\n")[0]!.slice(0, 400);
      if (p) { stop += " | the panel: " + (await words(p)).slice(0, 200); if (dir) await p.screenshot({ path: file(`red-${name}-stopped-${s.width}`) }).catch(() => {}); }
    } finally { await p?.context().close().catch(() => {}); }
    if (!stop) try {
      v = await both(w, one, s.comes === "scroll" ? { far: true, long: one.entry === "part-button" } : {});
    } catch (e) { stop = "the visitor's page: " + String(e).split("\n")[0]!.slice(0, 300); }
    const seen = ([390, 1280] as const).flatMap(k => v ? wrongVisit(one.entry, v[k], s, first[k]).map(t => { if (dir && v![k].png) writeFileSync(file(`red-${name}-visitor-${k}`), v![k].png!); return `visitor ${k}: ${t}`; }) : []);
    const both_ = stop ? ["stopped: " + stop] : [...wrongLine(l!, s), ...seen];
    const rows: [string, string, string, string, string[]][] = [
      ["Starts", s.starts, `${s.starts}; "${s.line}"`, r ? `${r.picked}; "${l!.texts.join(" | ")}"${r.dotStarts ? "; ●" : ""}` : "-", [...r ? wrongStarts(r, s) : [], ...both_]],
      [s.box, s.wait, `${s.box} ${s.wait}${s.from ? `, ${EARLY[one.entry] ?? s.from} to ${s.till} s` : ""}`, r ? `${r.name} ${r.value}${r.dotWait ? "; ●" : ""}` : "-", [...r ? wrongWait(r, s) : [], ...both_]]];
    for (const [setting, value, want, panelSays, bad] of rows) {
      write(quarter, `${one.entry} | ${setting} | ${value} | ${want} | ${panelSays} | ${gets(v?.[390], s)} | ${gets(v?.[1280], s)} | ${bad.length ? "WRONG: " + bad.join("; ").replaceAll("|", "/") : "RIGHT"}`);
      if (bad.length) red.push(`${s.task} ${one.entry} ${setting} ${value}: ${bad.join("; ")}`);
    }
    if (one.entry === "part-button" && v && !seen.length) red.push(...await proveVisit(w, one, s, first));
  }
  return red;
}

/* ---------- each kind of check goes red on a fault, on Button ---------- */
async function plant(p: Ed, rule: string, what: string, put: string, undo: string, check: () => Promise<string[]>) {
  for (let i = 0; i < 3; i++) { // a redraw may wipe it
    await js(p, `(()=>{${PAGE}${put}})()`); const found = await check(); await js(p, `(()=>{${PAGE}${undo}})()`);
    if (found.length) { noteBreak(rule, what, found[0]!); return; }
  }
  throw new Error(`the planted fault stayed unnoticed: ${rule}, ${what}`);
}
async function provePanel(p: Ed, one: One, s: Step) {
  const gone = `document.querySelectorAll(".f226").forEach(e=>e.remove());`, rowRed = async () => { const r = await readRow(p); return [...wrongStarts(r, s), ...wrongWait(r, s)]; };
  if (s.starts === "After previous") {
    await plant(p, s.task, "Starts shows the first choice", `const x=starts();if(x.kind==="list"){window.f226=x.box.selectedIndex;x.box.selectedIndex=0}else x.on.forEach(e=>{window.f226=[e,e.getAttribute("aria-pressed"),e.getAttribute("aria-checked")];e.removeAttribute("aria-pressed");e.removeAttribute("aria-checked");e.style.setProperty("transition","none","important");e.style.setProperty("background","#fff","important")})`,
      `const x=starts();if(x.kind==="list")x.box.selectedIndex=window.f226;else{const [e,a,b]=window.f226;if(a)e.setAttribute("aria-pressed",a);if(b)e.setAttribute("aria-checked",b);e.style.removeProperty("background")}`, rowRed);
    await plant(p, s.task, "the box holds 9", `wait().value="9"`, `wait().value=${N(s.wait)}`, rowRed);
    await animation(p, one.q);
    const lineRed = async () => wrongLine(await readLine(p), s), find = `const e=all("[data-part-timing]")[0];`;
    await plant(p, s.task, "the blue line twice", find + `const c=e.cloneNode(true);c.classList.add("f226");e.after(c)`, gone, lineRed);
    await plant(p, s.task, "the blue line pushed past the panel", find + `e.style.setProperty("position","relative","important");e.style.setProperty("left","200px","important")`, find + `e.style.removeProperty("left");e.style.removeProperty("position")`, lineRed);
    await plant(p, s.task, "a box for Starts in Animation", `root.insertAdjacentHTML("beforeend",'<label class="f226">Starts</label>')`, gone, lineRed);
    const old = await js<string>(p, `(()=>{${PAGE}${find}window.f226=e.innerHTML;return clean(e)})()`);
    await plant(p, s.task, `other words than "${old}"`, find + `e.textContent="Starts with the screen › Timing"`, find + `e.innerHTML=window.f226`, lineRed);
  } else {
    if (s.clean.length) await plant(p, s.task, "a mark beside the 0", `wait().insertAdjacentHTML("afterend",'<span class="f226" data-here-dot>●</span>')`, gone, rowRed);
    if (s.box === "At") await plant(p, s.task, "the box named Wait", `const h=wait().closest("[data-timing-wait]")??wait().parentElement;const t=document.createTreeWalker(h,4);window.f226=[];for(let n;n=t.nextNode();)if(/\\bAt\\b/.test(n.data)){window.f226.push([n,n.data]);n.data=n.data.replace(/\\bAt\\b/,"Wait")}`, `window.f226.forEach(([n,d])=>{n.data=d})`, rowRed);
  }
}
async function proveVisit(w: World, one: One, s: Step, first: Two): Promise<string[]> {
  const out: string[] = [];
  for (const fault of (s.comes === "timed" ? ["shown", "late"] : s.comes === "scroll" ? ["shown"] : ["late"]) as ("shown" | "late")[]) {
    const v = await both(w, one, { far: s.comes === "scroll", fault });
    for (const k of [390, 1280] as const) {
      const bad = wrongVisit(one.entry, v[k], s, first[k]), what = `${s.starts}: the part ${fault === "shown" ? "shown from the start" : "held back to 2.9 s"}, visitor ${k}`;
      if (bad.length) noteBreak(s.task, what, bad[0]!); else out.push(`${s.task} the planted fault stayed unnoticed: ${what}`);
    }
  }
  return out;
}
