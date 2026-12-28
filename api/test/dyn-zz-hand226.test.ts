import { join } from "node:path";
import { it } from "vitest";
import {
  CHOICES, N, PAGE, PARTS, frames, js, openEditor, phone, picsDir, readLine, readRow,
  quiet, reload, vis, visit, words, world, type Choice, type Ed, type Obj, type One, type World,
} from "./helpers/dyn-t226-page";

import { saveSection } from "./helpers/dyn-look-section-save";
import { stores } from "./helpers/t41-stage";

// Save navigates the editor itself. A second reload can interrupt that navigation.
async function saveAndWait(p: Ed) {
  const offset = stores(p).length;
  const loaded = p.waitForEvent("domcontentloaded", { timeout: 15_000 }).then(() => true, () => false);
  await saveSection(p);
  if (!await loaded) throw Error("editor did not reload after Save");
  await p.getByText("Saved.", { exact: true }).filter({ visible: true }).first().waitFor();
  await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" });
  await quiet(p);
  const writes = stores(p).slice(offset);
  if (!writes.length || writes.some(r => r.status >= 400))
    throw Error("Save responses " + JSON.stringify(writes.map(r => [r.path, r.status])));
  return writes;
}

const timed = new Set(["part-button", "part-choice", "part-slider", "part-name", "part-card"]);
const clean = (x: unknown) => String(x instanceof Error ? x.message : x).replace(/\s+/g, " ").replaceAll("|", "/").trim();
const start = { "After previous": "after_prev", "With screen": "show", "On scroll": "scroll", "At time": "delay" };
const selector = (q: string) => `[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`;

function stored(w: World, one: One) {
  const id = one.edit.split("/sections/")[1]!.split("/")[0];
  const row = (w.s.db as any).prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id);
  const node = JSON.parse(row.content_json).components.find((c: Obj) => c.question_id === one.q);
  const motion = node.props?.dyn?.motion;
  const look = Object.entries<Obj>(node.look ?? {}).map(([role, v]) =>
    ({ role, key: v?.["motion.in.start"], ms: v?.["motion.in.delay_ms"] }))
    .filter(v => v.key != null || v.ms != null);
  return { motion: motion ?? null, look, key: look[0]?.key ?? motion?.start ?? "show",
    seconds: look[0]?.ms != null ? look[0].ms / 1000 : motion?.delay_s ?? 0 };
}

async function canvas(p: Ed, q: string) {
  const part = p.frameLocator(phone).locator(selector(q)).first();
  await part.waitFor({ state: "attached", timeout: 15_000 });
  return part.evaluate((e: any) => {
    const win = e.ownerDocument.defaultView, css = win.getComputedStyle(e), r = e.getBoundingClientRect();
    return { width: win.innerWidth, box: [Math.round(r.width), Math.round(r.height)],
      visible: e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
      state: e.getAttribute("data-lg-motion"), key: css.getPropertyValue("--lg-look-motion-in-start").trim(),
      delay: css.getPropertyValue("--lg-look-motion-in-delay_ms").trim() };
  });
}

async function openTiming(p: Ed, q: string, actions: string[]) {
  const layer = p.locator(`[data-outline-qid="${q}"] [data-outline-row]`).first();
  if (!await layer.isVisible()) {
    actions.push("click Layers");
    await p.locator('[data-rail-tab="layers"]:visible').first().click();
  }
  actions.push("click part " + q, "click Animation");
  await layer.click();
  await vis(p, '[data-insp-tab-btn="Animation"]').first().click();
  const link = vis(p, "[data-part-timing]").first();
  await link.waitFor();
  await frames(p);
  const line = await readLine(p);
  actions.push("click " + line.texts.join(" "));
  await link.click();
  await vis(p, "[data-part-start] [data-timing-wait] input").first().waitFor();
  await waitForRow(p);
  await frames(p);
  return line;
}

async function waitForRow(p: Ed, choice?: Choice, value?: string) {
  const end = Date.now() + 15_000;
  for (;;) {
    const row = await readRow(p);
    if (row.kind !== "none" && !row.busy && (!choice || row.picked === choice) &&
        (value === undefined || row.value === value)) return row;
    if (Date.now() >= end) throw Error("Timing row did not settle " + N(row));
    await p.waitForTimeout(100);
  }
}

async function pick(p: Ed, choice: Choice, keys: boolean, actions: string[]) {
  const r = await readRow(p);
  if (r.kind === "list") {
    const list = vis(p, "select[data-timing-starts]").first();
    // Chromium owns the native popup outside the page. Open it with the mouse and commit via keys.
    if (!keys) {
      actions.push("click Starts list Escape");
      await list.click();
      await p.keyboard.press("Escape");
    }
    else { actions.push("focus Starts list"); await list.focus(); }
    const index = r.names.indexOf(choice);
    if (index < 0) throw Error("missing " + choice + " in " + N(r));
    const delta = index - r.names.indexOf(r.picked);
    const arrow = delta < 0 ? "ArrowUp" : "ArrowDown";
    actions.push(arrow + " x" + Math.abs(delta) + " for " + choice);
    for (let i = 0; i < Math.abs(delta); i++) await list.press(arrow);
  } else {
    const button = vis(p, "[data-part-start] button,[data-part-start] [role=radio]").filter({ hasText: choice }).first();
    actions.push((keys ? "Space on " : "click Starts ") + choice);
    if (keys) await button.press("Space");
    else await button.click();
  }
  return waitForRow(p, choice);
}

async function design(p: Ed, one: One, actions: string[]) {
  const card = one.entry === "part-card";
  if (card) {
    const summary = vis(p, "summary").filter({ hasText: /^\s*Parts\s*$/i }).first();
    if (!await summary.evaluate((e: any) => e.parentElement.open)) {
      actions.push("click Parts fold");
      await summary.click();
      await frames(p);
    }
  }
  return js<{ fits: boolean; navy: string; timeline: string[]; parts: string[]; track: string; under: string; pixels: number }>(p,
    `(()=>{ ${PAGE}
      const s=starts(),edge=rect(root),t=row()?.closest("[data-timing-part]")?.querySelector("[data-timing-track]");
      const fold=all("summary").find(e=>clean(e).toLowerCase()==="parts")?.closest("details");
      const full=e=>clean(e).endsWith("…")&&e.title?e.title:clean(e);
      const parts=fold?all("button",fold).filter(b=>clean(b).includes("↓")).map(b=>{
        let a=b.parentElement;
        while(a!==fold&&!/[a-z]/i.test(clean(a)))a=a.parentElement;
        const copy=a.cloneNode(true);copy.querySelectorAll("button").forEach(x=>x.remove());
        return copy.textContent.replace(/\\s+/g," ").trim();
      }):[];
      const fits=!!s&&root.scrollWidth<=root.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1&&
        s.parts.every(e=>rect(e).left>=edge.left-1&&rect(e).right<=edge.right+1&&
          Math.abs(rect(e).top-rect(s.parts[0]).top)<2&&e.scrollWidth<=e.clientWidth+1&&
          (s.kind==="list"||ink(e).every(b=>b.left>=rect(e).left-1&&b.right<=rect(e).right+1)));
      return {fits,navy:s?.on?.length?ground(s.on[0]):"",timeline:all("[data-timing-part] > [role=button]").map(full),
        parts,track:t?hex(getComputedStyle(t).backgroundColor):"",under:t?ground(t.parentElement):"",pixels:t?rect(t).width:0}
    })()`);
}

// Put the target below the fold before runtime observes it, then move the real wheel.
async function scrollVisit(w: World, one: One, width: number) {
  const page = await w.s.open(width, 844);
  try {
    const sel = selector(one.q);
    await page.context().addInitScript(`(()=>{
      const outer=()=>document.querySelector(${N(sel)});
      new MutationObserver(()=>{
        const e=outer();if(!e||e.style.top==="2400px")return;
        e.style.setProperty("position","relative","important");e.style.setProperty("top","2400px","important")
      }).observe(document,{subtree:true,childList:true});
    })()`);
    await page.goto("https://one.test/lg/" + one.slug);
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached", timeout: 15_000 });
    const read = () => page.locator(sel).first().evaluate((e: any) => {
      const r=e.getBoundingClientRect(), win=e.ownerDocument.defaultView;
      let opacity=1;
      for(let a=e;a;a=a.parentElement) opacity*=Number(win.getComputedStyle(a).opacity);
      return { y: Math.round(r.top), inView: r.top<win.innerHeight && r.bottom>0,
        shown: e.checkVisibility({checkVisibilityCSS:true}) && opacity>.02, opacity };
    });
    await page.waitForTimeout(2000);
    const two = await read();
    let six;
    if (one.entry === "part-button") { await page.waitForTimeout(4000); six = await read(); }
    const wheel = (six ?? two).y - 300;
    await page.mouse.move(10, 400);
    await page.mouse.wheel(0, wheel);
    await page.waitForTimeout(1400);
    return { two, six, wheel, after: await read() };
  } finally { await page.context().close(); }
}

async function inspect(w: World, one: One, width: number, report: Reporter) {
  const p = await openEditor(w.s, one, width);
  p.setDefaultTimeout(15_000);
  const button = one.entry === "part-button", card = one.entry === "part-card";
  const dir = picsDir();
  let shot = false;
  async function picture() {
    if (!dir || shot) return;
    await p.screenshot({ path: join(dir, `hand226-${one.entry}-${width}.png`), timeout: 15_000 });
    shot = true;
  }
  const previous = width === 390 ? 1.2 : 1.3, at = width === 390 ? 1.7 : 1.8;
  const steps: [Choice, number, string][] = [
    ["After previous", previous, previous + " s after the previous part"],
    ["On scroll", 0, "on scroll"],
    ["With screen", 0, "with the screen"],
  ];
  if (timed.has(one.entry)) steps.splice(1, 0, ["At time", at, at + " s after the screen"]);
  let baseline: Awaited<ReturnType<typeof visit>> | undefined;
  let ready = false;
  try {
    const actions = ["open section editor"];
    const data: Obj = {};
    try {
      data.line = await openTiming(p, one.q, actions);
      ready = true;
      data.panel = await readRow(p);
      data.canvas = await canvas(p, one.q);
      data.stored = stored(w, one);
      actions.push("open visitor page");
      baseline = await visit(w, one, width);
      data.visitor = { ...baseline, png: undefined };
      report(1, actions, data, !baseline.there || data.panel.whose !== one.q ||
        data.panel.picked !== "With screen" || data.panel.value !== "0" || !data.canvas.visible ||
        data.stored.key !== "show" || data.stored.seconds !== 0 ? ["initial part"] : []);
    } catch (e) { report(1, actions, data, [clean(e)]); }

    for (const [choice, seconds, description] of steps) {
      const task = choice === "At time" ? 2 : 1;
      const pressed = ["edit Starts for " + choice], issues: string[] = [], state: Obj = {};
      const check = (ok: unknown, label: string) => { if (!ok) issues.push(label); };
      const key = start[choice];
      const label = task === 2 ? "At" : "Wait";
      const designStep = button || (card && task === 2);
      try {
        if (!ready) {
          pressed.push("reload editor");
          await reload(p);
          await openTiming(p, one.q, pressed);
        }
        ready = false;
        if (button && choice === "After previous") {
          state.keyboard = await pick(p, "On scroll", true, pressed);
          check(state.keyboard.picked === "On scroll", "keyboard selection");
        }
        const selected = state.selected = await pick(p, choice, false, pressed);
        check(selected.picked === choice && selected.name === label, "Starts or field label");
        if (choice !== "With screen") {
          pressed.push("click " + label + " Control+A type " + seconds + " Tab");
          const input = vis(p, "[data-timing-wait] input").first();
          await input.click();
          await p.keyboard.press("Control+a");
          await p.keyboard.type(String(seconds), { delay: 45 });
          await p.keyboard.press("Tab");
          await waitForRow(p, choice, String(seconds));
          await quiet(p);
        }
        const before = state.panel = await readRow(p);
        check(before.whose === one.q && before.picked === choice && before.value === String(seconds), "edited row");
        pressed.push("click Save");
        const offset = p.sent.length;
        try { await saveAndWait(p); }
        finally {
          state.responses = p.sent.slice(offset).filter(x=>x.method!=="GET").map(x=>[x.path,x.status]);
        }
        pressed.push("wait for editor reload");
        state.stored = stored(w, one);
        check(state.stored.key === key && state.stored.seconds === seconds, "stored start or seconds");
        try {
          const line = state.line = await openTiming(p, one.q, pressed);
          ready = true;
          const row = state.reloaded = await readRow(p);
          check(line.whole && !line.boxes.length && line.texts.length === 1 &&
            line.texts[0] === "Starts " + description + " › Timing", "Animation summary");
          check(row.whose === one.q && row.picked === choice && row.name === label &&
            row.value === String(seconds) && (seconds || !row.dotWait) &&
            (key !== "show" || !row.dotStarts), "reloaded row or reset marks");
          if (designStep) {
            try {
              const d = state.layout = await design(p, one, pressed);
              check(row.kind === (width === 390 ? "bar" : "list") && N(row.names) === N(CHOICES)
                && d.fits && (width !== 390 || d.navy === "#1b3a5c"), "choice layout");
              if (card) {
                check(d.timeline.length >= 3 && d.timeline.every(name => d.parts.includes(name) && !/\s[-–—]\s/.test(name))
                  && d.timeline.some(name => name.startsWith("Card · ")), "Parts and Timing names");
                check(d.pixels > 0 && d.track && d.track !== d.under, "picked track");
              }
            } catch (e) { issues.push(clean(e)); }
          }
          if ((button || card) ? task === 2 : key === "after_prev") {
            await vis(p, "[data-timing-wait] input").first().scrollIntoViewIfNeeded();
            await picture();
          }
        } catch (e) { issues.push(clean(e)); state.inspector = await words(p); }
        try {
          const c = state.canvas = await canvas(p, one.q);
          check(c.visible && (!c.key || c.key === key) && (!c.delay || parseFloat(c.delay) === seconds*1000), "canvas part");
        } catch (e) { issues.push(clean(e)); }
        pressed.push("open visitor page");
        if (key === "scroll") {
          pressed.push("wheel to part");
          const v = state.visitor = await scrollVisit(w, one, width);
          check(v.two.y >= 844 && !v.two.shown && !v.six?.shown && v.after.shown && v.after.inView, "scroll visibility");
        } else {
          const v = await visit(w, one, width);
          state.visitor = { ...v, png: undefined };
          check(v.there && v.seen > .95, "visitor visibility");
          if (key === "show") {
            check(baseline && v.moves === baseline.moves && v.first !== null && baseline.first !== null &&
              Math.abs(v.first-baseline.first) <= .2 && Math.abs(v.soon-baseline.soon)<.05, "original entrance");
          } else {
            const lag = key === "after_prev" ? .45 : 0;
            const earliest = one.entry === "part-question-group" ? seconds-.15 : seconds+lag-.2;
            check(v.soon === 0 && v.eye !== null && v.eye >= earliest && v.eye <= seconds+lag+.3, "visitor onset");
          }
        }
      } catch (e) { issues.push(clean(e)); state.inspector = await words(p); }
      report(task, pressed, state, issues);
      if (designStep) report(3, pressed, state, issues);
    }
  } finally {
    try { await picture(); } finally { await p.context().close(); }
  }
}

type Reporter = (task: number, actions: string[], state: Obj, issues: string[]) => void;
for (const width of [390, 1280]) for (const entry of PARTS) {
  it("T226 " + width + " " + entry, async () => {
    const failures: string[] = [];
    const report: Reporter = (task, actions, state, issues) => {
      const line = ["HAND","T226."+task,entry,width,actions.join(", "),
        "observed page values " + N(state) + (issues.length ? " failures " + N(issues) : "")].map(clean).join("|");
      process.stdout.write(line + "\n");
      if (issues.length) failures.push(line);
    };
    let w: World | undefined;
    try {
      w = await world([entry], false, entry === "part-card" ? ["part-divider", "part-text"] : []);
      await inspect(w, w.parts.get(entry)!, width, report);
    } catch (e) {
      report(1, [w ? "open or finish editor page" : "open section fixture page"], { error: clean(e) }, [clean(e)]);
    } finally {
      try { await w?.close(); }
      catch (e) { report(1, ["close section editor pages"], { error: clean(e) }, [clean(e)]); }
    }
    if (failures.length) throw Error(failures.join("\n"));
  }, 120_000);
}
