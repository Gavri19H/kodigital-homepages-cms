import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, it } from "vitest";
import { openEditor, phone, quiet, reload, toPanel, vis, words, type Ed, type One } from "./helpers/dyn-t226-page";
import { ALL, isLong, readLists, world235, type ListName, type World235 } from "./helpers/dyn-t235-pieces";
import { openParents } from "./helpers/part-style";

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

const dir = process.env.DESIGN_PICS || "hand235";
const clean = (x: unknown) => String(x instanceof Error ? x.message : x).replace(/[|]/g, "/").replace(/\s+/g, " ").trim();
const json = JSON.stringify;

async function layers(p: Ed, q: string) {
  const row = p.locator(`[data-outline-qid="${q}"] [data-outline-row]`).first();
  await openParents(row);
  const folded = row.locator('xpath=ancestor::li/*/*[@data-outline-toggle]').filter({ visible: true, hasText: "▸" });
  for (let i = 0; i < 4 && !await row.isVisible() && await folded.count(); i++) await folded.first().click();
  await row.click();
  await vis(p, '[data-insp-tab-btn="Animation"]').first().click();
  await quiet(p);
  await toPanel(p);
}

async function waitForChoice(p: Ed, name: ListName, value: string) {
  const end = Date.now() + 15_000;
  for (;;) {
    const row = (await readLists(p))[name];
    if (row?.picked === value) return;
    if (Date.now() >= end) throw Error(name + " wanted " + value + " saw " + json(row));
    await p.waitForTimeout(100);
  }
}

async function press(p: Ed, name: ListName, value: string, reset: boolean, actions: string[]) {
  const row = (await readLists(p))[name];
  actions.push(name + " " + (reset ? "Reset" : value));
  if (!row || !row.names.includes(value)) throw Error(name + " missing " + value + " in " + json(row));
  if (reset) {
    await vis(p, `[data-look-key="motion.${name === "Entrance" ? "in.type" : "loop.effect"}"] [data-look-reset]`).first().click();
  } else if (row.kind === "list") {
    const select = vis(p, `select[aria-label="${name}"]`).first();
    // Type-ahead commits the first prefix match (Fade) and can replace the select mid-word.
    const index = row.names.indexOf(row.picked);
    if (index < 0) throw Error("no selected option in " + json(row));
    const delta = row.names.indexOf(value) - index;
    const key = delta < 0 ? "ArrowUp" : "ArrowDown";
    actions.push("click Escape " + key + " x" + Math.abs(delta) + " Tab");
    await select.click();
    await p.keyboard.press("Escape");
    for (let i = 1; i <= Math.abs(delta); i++) {
      await select.press(key);
      await waitForChoice(p, name, row.names[index + i * Math.sign(delta)]!);
    }
    await p.keyboard.press("Tab");
  } else {
    await vis(p, `[data-insp-option="${value}"]`).first().click();
  }
  await waitForChoice(p, name, value);
  await quiet(p);
  await toPanel(p);
}

async function inspect(p: Ed, entry: string, entrance: string, loop: string) {
  const lists = await readLists(p);
  const starts = await vis(p, "[data-part-timing]").first().evaluate((e: any) => ({
    text: e.innerText, top: e.getBoundingClientRect().top, color: e.ownerDocument.defaultView.getComputedStyle(e).color,
  }));
  const long = isLong(entry);
  const choices = {
    Entrance: ["Funnel default", "None", ...(long ? ["Fade"] : []), "Fade up", "Fade down", "Slide in", "Pop", ...(long ? ["Grow"] : [])],
    Loop: ["No", "Pulse", "Shine", "Float", ...(long ? ["Zoom", "Wiggle", "Marquee"] : [])],
  };
  const problems: string[] = [];
  let top = starts.top;
  if (!/Starts/i.test(starts.text)) problems.push("Starts");
  for (const name of ["Entrance", "Loop"] as const) {
    const row = lists[name];
    if (name === "Loop" && entry === "part-slides") {
      if (row) problems.push("extra Loop");
      continue;
    }
    const target = name === "Entrance" ? entrance : loop;
    if (!row || row.picked !== target || row.top <= top || row.cut.length || row.spoken !== name ||
        json(row.names) !== json(choices[name])) problems.push(name + " wanted " + target);
    if (!row) continue;
    top = row.top;
    if (target === "No" || target === "Funnel default") {
      if (row.marks) problems.push(name + " still marked");
    } else {
      const dark = (hex: string) => parseInt(hex.slice(1, 3), 16) < 125 && parseInt(hex.slice(3, 5), 16) < 145;
      if (row.kind === "list" ? !dark(row.ink) : row.ink !== "#ffffff" || !dark(row.ground))
        problems.push(name + " colour");
    }
  }
  return { starts, lists, problems };
}

// Observe each new document, including the canvas iframe, from its first paint.
const recorder = (q: string) => `(() => {
  const id = ${json(q)}, find = () => document.querySelector('[data-question-id="'+id+'"]') ||
    document.querySelector('[data-lg-dyn-id="'+id+'"]');
  const r = window.hand235 = {entries:[], others:[], wide:0, first:null, ys:[], loop:null};
  new MutationObserver(records => {
    for(const {target:e} of records) if(e.getAttribute("data-lg-motion")==="in"){
      const s=getComputedStyle(e), from=s.getPropertyValue("--lg-dyn-motion-from").trim();
      if(e===find()) r.entries.push([from,s.getPropertyValue("--lg-dyn-motion-from-opacity").trim(),s.animationName]);
      else r.others.push([e.getAttribute("data-question-id")||e.getAttribute("data-lg-dyn-id"),from]);
    }
  }).observe(document,{subtree:true,attributes:true,attributeFilter:["data-lg-motion"]});
  function sample(){
    requestAnimationFrame(sample);
    const e=find();
    if(!e)return;
    const s=getComputedStyle(e), box=e.getBoundingClientRect();
    let opacity=+s.opacity;
    for(let a=e.parentElement;a;a=a.parentElement)opacity*=+getComputedStyle(a).opacity;
    r.first ??= opacity;
    r.visible=s.visibility==="visible" && box.width>0 && box.height>0 ? opacity : 0;
    r.size=[Math.round(box.width),Math.round(box.height)];
    r.wide=Math.max(r.wide, document.documentElement.scrollWidth-innerWidth);
    r.loop=e.getAttribute("data-lg-loop");
    r.animation=s.animationName;
    if(r.loop)r.ys.push(new DOMMatrixReadOnly(s.transform==="none"?undefined:s.transform).m42);
  }
  sample();
})()`;

type Reading = {
  entries: string[][]; others: string[][]; wide: number; first: number | null;
  visible: number; loop: string | null; animation: string; travel: number; loops: string[];
};
const measurement = `(() => {
  const r=window.hand235;
  if(!r)throw Error("motion recorder unavailable at "+location.pathname);
  const {ys,...rest}=r;
  return {...rest,travel:ys.length?Math.max(...ys)-Math.min(...ys):0,
    loops:[...document.querySelectorAll("[data-lg-loop]")].map(e=>e.getAttribute("data-lg-loop"))};
})()`;

function agrees(r: Reading, from: string, float: boolean, baseline: number) {
  const first = r.entries[0];
  return r.visible > .9 && r.wide <= baseline + 2 &&
    (from ? r.entries.length === 1 && first?.[0] === from && first[1] === "0" && first[2]?.includes("enter")
      : !r.entries.length && Number(r.first) > .9) &&
    (float ? r.loop === "float" && r.animation.includes("float") && r.travel > .05 && r.loops.length === 1
      : !r.loop && !r.loops.length);
}

async function stored(w: World235, one: One) {
  const section = await w.s.send("GET", "/sections/" + one.edit.split("/sections/")[1]!.split("/")[0]);
  const fields: Record<string, unknown> = {};
  function scan(node: any, path: string, inside = false) {
    if (!node || typeof node !== "object") return;
    if (node.question_id && node.question_id !== one.q) return;
    for (const [key, value] of Object.entries(node)) {
      const next = path + "." + key;
      const motion = inside || key === "motion" || key.startsWith("motion.");
      if (motion && typeof value === "string") fields[next] = value;
      else scan(value, next, motion);
    }
  }
  function find(node: any): boolean {
    if (!node || typeof node !== "object") return false;
    if (node.question_id === one.q) { scan(node, one.q); return true; }
    return Object.values(node).some(find);
  }
  if (!find(section.content_json.components)) throw Error("stored component missing " + one.q);
  return fields;
}

async function visit(w: World235, one: One, width: number, float = false) {
  const page = await w.s.open(width, 844);
  try {
    page.setDefaultTimeout(15_000);
    await page.context().addInitScript(recorder(one.q));
    await page.goto("https://one.test/lg/" + one.slug);
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    // Keep observing for at least the original window, including any duplicate entrance.
    await page.waitForTimeout(1550);
    const end = Date.now() + 15_000;
    for (;;) {
      const live = await page.evaluate(measurement) as Reading;
      if (live.visible > .9 && (!float || live.travel > .05) || Date.now() >= end) return live;
      await page.waitForTimeout(100);
    }
  } finally { await page.context().close(); }
}

async function walk(w: World235, entry: string, width: number) {
  const failed: string[] = [];
  const report = (task: number, action: string, state: string, bad: boolean) => {
    const line = ["HAND", "T235." + task, entry, width, action, state].map(clean).join("|");
    process.stdout.write(line + "\n");
    if (bad) failed.push(line);
  };
  let page: Ed | undefined, shot = false;
  const picture = async (p: Ed) => {
    await p.screenshot({ path: join(dir, entry + "-" + width + ".png"), timeout: 15_000 });
    shot = true;
  };
  let action = "Open Layers select " + entry + " click Animation";
  try {
    const one = await w.part(entry);
    const p = page = await openEditor(w.s, one, width);
    p.setDefaultTimeout(15_000);
    p.setDefaultNavigationTimeout(15_000);
    await p.context().addInitScript(recorder(one.q));
    await reload(p);
    await layers(p, one.q);
    const canvas = async () => {
      const frame = await (await p.locator(phone).elementHandle())?.contentFrame();
      if (!frame) throw Error("canvas frame missing " + one.q);
      await frame.waitForFunction("window.hand235?.first != null", undefined, { timeout: 15_000 });
      return await frame.evaluate(measurement) as Reading;
    };
    const initial = await inspect(p, entry, "Funnel default", "No");
    report(2, action, "panel before choices " + json(initial), !!initial.problems.length);
    const before = await canvas();
    const original = await stored(w, one);
    const base = await visit(w, one, width);
    report(1, action + " open visitor page", `panel ${json(initial.lists)} canvas ${json(before)} stored ${json(original)} visitor ${json(base)}`,
      !agrees(before, "", false, before.wide) || !agrees(base, "", false, base.wide));

    const slides = entry === "part-slides";
    for (const clear of [false, true]) {
      const entrance = clear ? "Funnel default" : width === 390 ? "Fade down" : "Fade up";
      const loop = clear ? "No" : "Float";
      const reset = clear && ["part-button", "part-card"].includes(entry);
      const actions = ["Click Animation controls"];
      const errors: string[] = [];
      const note = (e: unknown) => { errors.push(clean(e)); };
      for (const name of ["Entrance", "Loop"] as const) {
        if (slides && name === "Loop") continue;
        const value = name === "Entrance" ? entrance : loop;
        await press(p, name, value, reset, actions).catch(note);
        action = actions.join(" ");
        const current = await readLists(p);
        const preview = await canvas().catch(note);
        const bad = current[name]?.picked !== value || !!errors.length;
        report(2, action, `panel after press ${json(current)} canvas ${json(preview)} errors ${json(errors)}`, bad);
        if (bad) errors.push(name + " wanted " + value);
      }
      const chosen = await inspect(p, entry, entrance, loop).catch(note);
      if (!clear) await picture(p).catch(note);
      report(2, action, "panel and list layout " + json(chosen) + " errors " + json(errors),
        !chosen || !!chosen.problems.length || !!errors.length);
      action += " click Save";
      const writes = await saveAndWait(p).then(rows => rows.map(r => [r.method, r.status]), note);
      action += " wait for reload click Layers part Animation";
      await layers(p, one.q);
      const panel = await inspect(p, entry, entrance, loop).catch(note);
      const fields = await stored(w, one).catch(note);
      const drawn = await canvas().catch(note);
      action += " open visitor page";
      const live = await visit(w, one, width, !slides && !clear).catch(note);
      const from = clear ? "" : width === 390 ? "translateY(-16px)" : "translateY(16px)";
      const float = !slides && !clear;
      const values = Object.values(fields || {});
      if (!fields || (clear ? json(fields) !== json(original) :
          values.filter(v => v === entrance.toLowerCase().replace(" ", "_")).length !== 1 ||
          values.filter(v => v === "float").length !== Number(float))) errors.push("stored motion differs");
      // The editor shows a stationary part. T235.1 measures playback on the visitor page.
      if (!drawn || !agrees(drawn, "", false, before.wide)) errors.push("canvas differs from static preview");
      if (!live || !agrees(live, from, float, base.wide) || json(live.others) !== json(base.others))
        errors.push("visitor motion differs");
      report(1, action, `Save ${json(writes)} panel ${json(panel)} canvas ${json(drawn)} stored ${json(fields)} visitor ${json(live)} errors ${json(errors)}`,
        !panel || !!panel.problems.length || !!errors.length);
    }
  } catch (e) {
    const seen = page ? await words(page).catch(clean) : entry;
    report(1, action, "panel read " + seen + " error " + clean(e), true);
  } finally {
    if (page) {
      if (!shot) await picture(page).catch(e => report(2, "Capture open Animation panel", "picture failed with " + clean(e), true));
      await page.context().close().catch(e => report(1, "Close section editor page", "close failed with " + clean(e), true));
    }
  }
  return failed;
}

for (const width of [390, 1280]) describe("T235 by hand " + width, () => {
  let w: World235;
  beforeAll(async () => {
    mkdirSync(dir, { recursive: true });
    w = await world235();
  }, 120_000);
  afterAll(async () => { await w?.close(); }, 120_000);
  for (const entry of ALL) it(entry, async () => {
    const failures = await walk(w, entry, width);
    if (failures.length) throw new Error(failures.join("\n"));
  }, 120_000);
});
