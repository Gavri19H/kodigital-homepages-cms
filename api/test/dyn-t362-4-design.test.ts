import { afterAll, beforeAll, it } from "vitest";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { judge, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import { panel, phone, picsDir } from "./helpers/dyn-t226-page";
import { settle, toTop, withoutMessages } from "./helpers/dyn-t247-pieces";
import { drawn } from "./helpers/dyn-t336-waits";
import bindings from "../src/public/leadgen/look/map/part-picture-answers.json";
import { both, expand, fields, off, panelFit, type SizeRow, type Report } from "./helpers/dyn-t362-save";

const suppliedPics = process.env.DESIGN_PICS;
beforeAll(() => {
  if (!suppliedPics) process.env.DESIGN_PICS = mkdtempSync(join(tmpdir(), "t362-"));
});
afterAll(() => {
  if (suppliedPics === undefined) delete process.env.DESIGN_PICS;
  else process.env.DESIGN_PICS = suppliedPics;
});

const focus = "[data-t362-focus]";
const side: Region = {
  root: panel, panelSpacing: true, tabs: ["Content", "Style", "Animation", "Show when"],
  tabsAt: panel + " [data-insp-tab-btn]",
};
const faults = [
  ["Side panel", "extra tab", '<button data-insp-tab-btn role="tab">Surplus</button>'],
  ["Look", "magenta ink", '<div style="color:#ff00ff!important">Lake</div>'],
  ["Words", "long label", "<label>Choose when this part starts here</label>"],
  ["Controls", "native range", '<input type="range" style="display:block!important">'],
  ["Phone and computer", "clipped label", '<label style="display:block!important;width:12px!important;overflow:hidden!important;white-space:nowrap!important">Clipped</label>'],
] as const;

async function openRows(r: SizeRow, log: Report, screen: string) {
  const { p } = r;
  const style = r.entryBox.locator('[data-insp-tab="Style"]:visible');
  await expand(r);
  for (const slug of fields) await r.type(slug, 640);
  await drawn(p);
  await expand(r);
  // Exercise the simultaneous worst case in the rendered panel. No Save of
  // the synthetic display values (some alternatives are mutually exclusive).
  const boxes = "input,textarea,select,[role=switch],[contenteditable=true]";
  const state = await style.evaluate((root: any, selector) => {
    const w = root.ownerDocument.defaultView;
    const all = (css: string): any[] => [...root.querySelectorAll(css)];
    const seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    const boxes = all(selector).filter(seen);
    const expected = new Map<any, string>();
    for (const e of boxes) {
      if (e.disabled || e.readOnly) continue;
      if (e.matches("select")) {
        const ctx = root.ownerDocument.createElement("canvas").getContext("2d");
        ctx.font = w.getComputedStyle(e).font;
        const width = (o: any) => ctx.measureText(o.label).width;
        const choices = [...e.options].filter(o => !o.disabled && !o.hidden).sort((a,b) => width(b) - width(a));
        if (choices.length) {
          if (e.multiple) for (const o of choices) o.selected = true;
          else e.selectedIndex = choices[0].index;
          expected.set(e, e.multiple ? e.value : choices[0].value);
        }
      } else if (e.type === "number") {
        const side = e.closest('[data-insp-control*="/side-picture-"],[data-insp-control$="/minimum-answer-height"]');
        expected.set(e, e.max || (side ? "320" : "640"));
        e.value = expected.get(e);
      } else if (e.matches("[contenteditable=true]")) {
        e.textContent = "W".repeat(256);
        expected.set(e, e.textContent);
      } else if (e.matches("textarea,input[type=text],input:not([type]),input[type=url],input[type=search],input[type=email],input[type=tel]")) {
        expected.set(e, e.matches("[data-insp-hex]") ? "#FFFFFF" : "W".repeat(e.maxLength < 0 ? 256 : e.maxLength));
        e.value = expected.get(e);
      }
    }
    return { boxes: expected.size, folds: all("details[open],[data-look-tab-toggle]").filter(seen).length,
      values: boxes.map(e => expected.get(e) ?? null) };
  }, boxes);
  await p.mouse.move(1, 1);
  await settle(p);
  log.check("longest state", screen, "expanded folds and boxes", { boxes: state.boxes, folds: state.folds },
    state.folds > 0 && state.boxes > 0);
  const short = await style.locator(boxes).evaluateAll((es: any[], expected) => {
    const shown = es.filter(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }));
    const bad = shown.filter((e,i) => expected[i] !== null && (e.isContentEditable ? e.textContent : e.value) !== expected[i])
      .map(e => e.outerHTML.slice(0,100));
    if (shown.length !== expected.length) bad.push("box count changed from " + expected.length + " to " + shown.length);
    return bad;
  }, state.values);
  log.check("longest values retained", screen, [], short);
  const closed = style.locator("details:not([open]) > summary,[data-look-tab-toggle][aria-expanded=false],button[aria-expanded=false]:is([data-insp-fold],[data-fold],[data-design=fold])");
  log.check("switches on", screen, [], await style.locator(off)
    .filter({ visible: true }).evaluateAll((es: any[]) => es.map(e => e.outerHTML.slice(0,100))));
  log.check("all folds open", screen, [], await closed.filter({visible:true}).allInnerTexts());
  for (const slug of fields) log.check(slug, screen, ["640"], await r.field(slug).locator("input[type=number]:visible")
    .evaluateAll((es: any[]) => es.map(e => e.value)));
  const target = screen === "panel-style" ? fields[0] : fields[1];
  await r.field(target).evaluate((e: any) => e.setAttribute("data-t362-focus", ""));
  await toTop(style);
}

// Measure the actual top bar and all three cells, including the stacked phone layout.
async function layout(r: SizeRow): Promise<string[]> {
  return r.p.evaluate(() => {
    const w = globalThis as any, d = w.document, bad: string[] = [];
    const rect = (s: string) => [...d.querySelectorAll(s)].find(e => e.checkVisibility() && e.offsetHeight)?.getBoundingClientRect();
    const left = rect(".studio-cell-library"), mid = rect(".studio-cell-canvas"), right = rect(".studio-cell-inspector");
    if (!left || !mid || !right || (w.innerWidth === 1280
      ? left.width !== 230 || right.width !== 270 || left.right > mid.left + 1 || mid.right > right.left + 1
      : left.bottom > mid.top + 1 || mid.bottom > right.top + 1))
      bad.push("Layers, canvas, settings " + JSON.stringify([left, mid, right]));
    const frame = d.querySelector("#lg-studio-canvas-frame");
    if (!frame?.contentWindow || frame.contentWindow.innerWidth >= 900) bad.push("canvas did not open on Phone");
    const bar = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]",
      ".builder-menu > summary", "[data-preview-show]", "#lg-section-save"].map(s => rect("[data-studio-topbar] " + s));
    if (bar.some(b => !b || b.left < -1 || b.right > w.innerWidth + 1) ||
        Math.max(...bar.map(b => b.top)) >= Math.min(...bar.map(b => b.bottom))) bad.push("top bar " + JSON.stringify(bar));
    return bad;
  });
}

const canvasTarget = (r: SizeRow) => `[data-question-id="${r.f.q}"] button[data-lg-choice] :is(.lg-card-img,[data-l2-media=picture] img)`;

async function readyCanvas(r: SizeRow) {
  await drawn(r.p);
  await r.p.waitForFunction(({ phone, target }) => {
    const d = (globalThis as any).document.querySelector(phone)?.contentDocument;
    return d && [...d.querySelectorAll(target)].some(e =>
      e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height);
  }, { phone, target: canvasTarget(r) });
}

async function canvas(r: SizeRow): Promise<string[]> {
  await readyCanvas(r);
  return r.p.locator(phone).evaluate((f: any, target) => {
    const d = f.contentDocument, bad: string[] = [];
    const seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height;
    if (!d || ![...d.querySelectorAll(target)].some(seen)) return ["part missing from phone"];
    const names = [...d.querySelectorAll("[data-canvas-name],[data-container-chip],.studio-container-chip,[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")]
      .filter(e => seen(e) && e.innerText.trim());
    const walk = d.createTreeWalker(d.body, 4), range = d.createRange();
    for (let n; (n = walk.nextNode());) {
      if (!n.data.trim() || !seen(n.parentElement) || names.some(tag => tag.contains(n))) continue;
      // T118 protects the glyphs below the first 3 px of leading (trackCanvasNames).
      range.selectNodeContents(n);
      for (const tag of names) {
        const a = tag.getBoundingClientRect();
        for (const b of range.getClientRects()) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) >= 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top + 3) >= 1) bad.push(tag.innerText.trim() + " covers " + n.data.trim());
      }
    }
    return bad;
  }, canvasTarget(r));
}

const paths = new Map(bindings.filter(b => b.binding.path).map(b =>
  [b.control, b.binding.owner + "." + b.binding.path] as const));

async function settings(r: SizeRow) {
  const ids = await r.entryBox.locator("[data-insp-control]").filter({ visible: true })
    .evaluateAll((es: any[]) => es.map(e => e.dataset.inspControl as string));
  // Compare captions within their visible context. "More" on two tabs
  // and the same upload tool on two different answers are distinct.
  // Control IDs and stored paths still have to be unique across every tab.
  const names = await r.entryBox.locator("label, legend, summary, .form-label").filter({ visible: true })
    .evaluateAll((elements: any[]) => elements.flatMap(e => {
      const caption = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").trim();
      if (!caption) return [];
      // “When picked, set” names each answer in a child between two quotes: the quotes alone are no name.
      const named = /[\p{L}\p{N}]/u.test(caption) ? caption : e.innerText.replace(/\s+/g, " ").trim();
      const context = [];
      for (let parent = e.parentElement; parent; parent = parent.parentElement) {
        const key = parent.dataset.inspTab || parent.dataset.partFold || parent.dataset.inspGroup
          || parent.dataset.inspControl || parent.dataset.lookKey || parent.dataset.answerIndex;
        if (parent.matches("[data-choice-row]")) {
          const rows = parent.parentElement.querySelectorAll(":scope > [data-choice-row]");
          context.unshift("answer " + (Array.from(rows).indexOf(parent) + 1));
        }
        if (key !== undefined) context.unshift(key);
      }
      return [[...context, named].join(" ")];
    }));
  return { ids, names };
}
type Settings = Awaited<ReturnType<typeof settings>>;

async function onePlace(r: SizeRow, otherTabs: Settings[]) {
  const tabs = [...otherTabs, await settings(r)];
  const ids = tabs.flatMap(t => t.ids);
  const stored = ids.map(id => paths.get(id)).filter((path): path is string => !!path);
  return [...twice(ids), ...twice(stored), ...twice(tabs.flatMap(t => t.names))].map(f => f.says);
}

async function inspectTabs(r: SizeRow, log: Report) {
  const { p } = r, others: Settings[] = [];
  for (const tab of ["Content", "Animation", "Show when", "Style"]) {
    await log.tryStep("Side panel " + tab, "panel", async () => {
      const button = r.entryBox.locator(`[data-insp-tab-btn="${tab}"]:visible`);
      await button.click();
      await settle(p);
      log.check("Side panel " + tab + " selected", "panel", "true", await button.getAttribute("aria-selected"));
      const body = r.entryBox.locator(`[data-insp-tab="${tab}"]`);
      await toTop(body);
      if (tab === "Content") {
        await trial(r, log, "Minimal", "control below window", async () => r.entryBox.evaluate((entry: any) => {
          const panel = entry.closest(".studio-cell-inspector"), box = panel.getBoundingClientRect();
          const w = entry.ownerDocument.defaultView;
          const limit = w.innerWidth === 390 ? box.top + 844 : 900;
          const bottom = Math.max(...[...entry.querySelectorAll("*")].filter(e => e.checkVisibility())
            .map(e => e.getBoundingClientRect().bottom));
          const bad: string[] = [];
          if (bottom > limit + 1) bad.push("Content ends " + Math.round(bottom - limit) + " px below limit");
          for (const e of [panel, ...panel.querySelectorAll("*")]) {
            if (e.checkVisibility() && !e.matches("textarea,select") && /auto|scroll/.test(w.getComputedStyle(e).overflowY) &&
              e.scrollHeight > e.clientHeight + 1) bad.push("Content scrolls " + e.scrollHeight + " in " + e.clientHeight);
          }
          return bad;
        }), () => body.evaluate((e: any) => e.insertAdjacentHTML("beforeend",
          '<button id="t362-plant" style="position:fixed!important;top:20000px!important">Below</button>')),
        () => p.locator("#t362-plant").evaluate((e: any) => e.remove()));
      }
      const count = await body.locator("input,textarea,select,button,[role=switch],summary,[contenteditable=true]").filter({ visible: true }).count();
      log.check("Side panel " + tab, "panel", "at least one setting", count, count > 0, "empty tab");
      const findings = await withoutMessages(p, () => judge(p, side));
      for (const rule of new Set(findings.map(f => f.rule)))
        log.check(rule + " " + tab, "panel", [], findings.filter(f => f.rule === rule).map(f => f.says));
      if (tab !== "Style") {
        await body.locator("details").evaluateAll((es: any[]) => es.forEach(e => e.open = true));
        await settle(p);
        others.push(await settings(r));
      }
    });
  }
  return others;
}

type Read = () => Promise<string[]>;
type Plant = () => Promise<unknown>;

// Only a new finding from the very same measurement proves that a plant was caught.
async function trial(r: SizeRow, log: Report, rule: string, what: string, read: Read, put: Plant, undo: Plant) {
  const where = rule === "Canvas" ? "canvas " + log.width : "panel";
  await log.tryStep(rule, where, async () => {
    const measure = async () => {
      await toTop(r.p.locator(panel));
      return rule === "Phone and computer" || rule === "Minimal" ? withoutMessages(r.p, read) : read();
    };
    const before = await measure();
    log.check(rule, where, [], before, undefined, rule + " failed");
    if (log.width !== 390 || log.id !== "T362-longest-panel-style") return;
    try {
      await put();
      await settle(r.p);
      const after = await measure();
      const red = after.find(s => !before.includes(s) && (rule !== "Canvas" || s.startsWith("Part name covers ")));
      log.check(rule + " plant " + what, where, "new finding", red ?? after, !!red, "planted fault missed");
      if (red) noteBreak(rule, log.id + " " + log.width + " " + what, red);
    } finally {
      await undo();
      await settle(r.p);
    }
  });
}

async function design(r: SizeRow, log: Report, screen: string) {
  const { p } = r;

  const others = await inspectTabs(r, log);
  await log.tryStep("open all size settings", screen, () => openRows(r, log, screen));
  await log.tryStep("picture", "panel", async () => {
    const dir = picsDir(), name = screen + "-" + log.width + ".png";
    // Keep the evidence even when the shared font or canvas check rejects it.
    let captured = false;
    try {
      await readyCanvas(r);
      const target = screen === "panel-style" ? r.control : r.field(fields[1]);
      await target.evaluate((e: any) => e.scrollIntoView({ block: "center", behavior: "instant" }));
      await settle(p);
      await picture(p, screen);
      captured = true;
    } finally {
      if (dir && !captured) await p.screenshot({ path: join(dir, name) });
    }
    log.check("picture", "panel", name, dir && existsSync(join(dir, name)) ? name : "missing", !!dir && existsSync(join(dir, name)), "picture missing");
  });

  const remove = () => p.locator("#t362-plant").evaluateAll((es: any[]) => es.forEach(e => e.remove()));
  const insert = (root: string, html: string) => () => p.locator(root).evaluate((e: any, html) =>
    e.insertAdjacentHTML("afterbegin", '<div id="t362-plant">' + html + '</div>'), html);
  for (const [rule, what, html] of faults) {
    await trial(r, log, rule, what, async () => {
      const issues = (await judge(p, side)).filter(f => f.rule === rule).map(f => f.says);
      if (rule === "Phone and computer") issues.push(...await panelFit(r));
      return issues;
    }, insert(rule === "Phone and computer" ? focus : side.root, html), remove);
  }

  const style = (css: string) => () => p.evaluate(css => {
    const d = (globalThis as any).document, s = d.createElement("style");
    s.id = "t362-plant"; s.textContent = css; d.head.appendChild(s);
  }, css);
  await trial(r, log, "Clear", "hide size caption", async () => {
    const captions = await p.locator(focus).locator(".form-label, legend, label").filter({ visible: true }).allInnerTexts();
    const name = screen === "panel-style" ? "Exact card width" : "Exact tile width";
    return captions.some(t => t.trim() === name) ? [] : ["missing size caption " + JSON.stringify(captions)];
  }, style(focus + " :is(.form-label,legend,label){display:none!important}"), remove);

  await trial(r, log, "One place", "repeat size setting", () => onePlace(r, others), () => r.control.evaluate((e: any) => {
    const duplicate = e.cloneNode(true);
    duplicate.id = "t362-plant"; duplicate.removeAttribute("data-t362-focus"); e.after(duplicate);
  }), remove);
  await toTop(p.locator(panel));
  await trial(r, log, "Layout", "move settings over canvas", () => layout(r), async () => {
    // The phone is centred in the desk. On desktop the empty margin alone can exceed 180 px.
    const mid = await p.locator(".studio-cell-canvas:visible").first().boundingBox();
    const right = await p.locator(panel + ":visible").first().boundingBox();
    if (!mid || !right) throw new Error("missing canvas or settings");
    const dx = mid.x + (mid.width - right.width) / 2 - right.x;
    const dy = mid.y - right.y;
    await style(panel + `{transform:translate(${dx}px,${dy}px)!important;z-index:9999!important}`)();
  }, remove);
  await trial(r, log, "Funnel editor", "hide Save", async () => {
    const missing: string[] = [];
    for (const s of [".studio-back", "#lg-section-name", "[data-preview-show]", "#lg-section-save"]) {
      if (await p.locator("[data-studio-topbar] " + s).filter({ visible: true }).count() !== 1) missing.push(s + " missing");
    }
    return missing;
  }, style("#lg-section-save{display:none!important}"), remove);

  await trial(r, log, "Canvas", "part name over words", () => canvas(r), () => p.locator(phone).evaluate((frame: any, target) => {
    const d = frame.contentDocument;
    const part = [...d.querySelectorAll(target)].find(e => e.checkVisibility() && e.getBoundingClientRect().height);
    if (!part) throw new Error("no part to cover");
    (part.closest("button").querySelector(".lg-card-title") ?? part).scrollIntoView({ block: "center", behavior: "instant" });
    const tag = d.createElement("div");
    tag.id = "t362-cover"; tag.setAttribute("data-canvas-name", ""); tag.textContent = "Part name";
    // Studio normally hides name tags and removes their visible flag as the phone scrolls.
    tag.style.cssText = "position:fixed!important;inset:0!important;width:auto!important;max-width:none!important;" +
      "visibility:visible!important;opacity:1!important;z-index:2147483647!important;background:#1B3A5C;color:white";
    d.body.appendChild(tag);
  }, canvasTarget(r)), () => p.locator(phone).evaluate((frame: any) => frame.contentDocument.getElementById("t362-cover")?.remove()));
}

for (const screen of ["panel-style","panel-folds"]) {
  const id = "T362-longest-" + screen;
  it(id, () => both(id, (r, log) => design(r, log, screen)), 240_000);
}
