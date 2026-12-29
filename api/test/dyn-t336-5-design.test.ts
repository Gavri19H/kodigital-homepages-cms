import { afterAll, beforeAll, it } from "vitest";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { judge, labels, noteBreak, picture, twice, type Region } from "./helpers/cms-design";
import { panel, phone, picsDir } from "./helpers/dyn-t226-page";
import { settle, toTop } from "./helpers/dyn-t247-pieces";
import { drawn } from "./helpers/dyn-t336-waits";
import { both, screens, type ColourRow, type Report } from "./helpers/dyn-t336-save";

const suppliedPics = process.env.DESIGN_PICS;
beforeAll(() => {
  if (!suppliedPics) process.env.DESIGN_PICS = mkdtempSync(join(tmpdir(), "t336-"));
});
afterAll(() => {
  if (suppliedPics === undefined) delete process.env.DESIGN_PICS;
  else process.env.DESIGN_PICS = suppliedPics;
});

const focus = "[data-t336-focus]";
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
  ["Minimal", "control below window", '<div style="position:fixed!important;top:20000px!important">Below</div>'],
] as const;

async function openRows(r: ColourRow, log: Report) {
  const { p } = r;
  const rows = p.locator(panel + ' [data-insp-tab="Style"]:visible [data-insp-control][data-insp-type=color]');
  await rows.evaluateAll((els: any[]) => {
    for (const el of els) for (let up = el.parentElement; up; up = up.parentElement)
      if (up.tagName === "DETAILS") up.open = true;
  });
  await settle(p);
  await r.control.evaluate((e: any) => {
    e.setAttribute("data-t336-focus", "");
    e.scrollIntoView({ block: "center", behavior: "instant" });
  });
  await p.mouse.move(1, 1);
  await settle(p);
  const ids = await rows.filter({ visible: true }).evaluateAll((es: any[]) => es.map(e => e.dataset.inspControl as string));
  const expected = [r.controlId];
  if (r.isNumber) expected.push("part-number/style/live-value-colour", "part-number/style/switch-background",
    "part-number/style/selected-unit-background");
  log.check("colour rows open", "panel", expected, ids, expected.every(id => ids.includes(id)), "colour row missing");
}

// Measure the actual top bar and all three cells, including the stacked phone layout.
async function layout(r: ColourRow): Promise<string[]> {
  return r.p.evaluate(() => {
    const w = globalThis as any, d = w.document, bad: string[] = [];
    const rect = (s: string) => [...d.querySelectorAll(s)].find(e => e.checkVisibility() && e.offsetHeight)?.getBoundingClientRect();
    const left = rect(".studio-cell-library"), mid = rect(".studio-cell-canvas"), right = rect(".studio-cell-inspector");
    if (!left || !mid || !right || (w.innerWidth === 1280
      ? left.width !== 230 || right.width !== 270 || left.right > mid.left + 1 || mid.right > right.left + 1
      : left.bottom > mid.top + 1 || mid.bottom > right.top + 1))
      bad.push("Layers, canvas, settings " + JSON.stringify([left, mid, right]));
    const bar = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]",
      ".builder-menu > summary", "[data-preview-show]", "#lg-section-save"].map(s => rect("[data-studio-topbar] " + s));
    if (bar.some(b => !b || b.left < -1 || b.right > w.innerWidth + 1) ||
        Math.max(...bar.map(b => b.top)) >= Math.min(...bar.map(b => b.bottom))) bad.push("top bar " + JSON.stringify(bar));
    return bad;
  });
}

const canvasTarget = (r: ColourRow) => r.isNumber ? ".l2-unit-label" : "[data-l9-preview-part=summary], [data-l9-summary]";

async function readyCanvas(r: ColourRow) {
  await drawn(r.p);
  await r.p.waitForFunction(({ phone, target }) => {
    const d = (globalThis as any).document.querySelector(phone)?.contentDocument;
    return d && [...d.querySelectorAll(target)].some(e =>
      e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height);
  }, { phone, target: canvasTarget(r) });
}

async function canvas(r: ColourRow): Promise<string[]> {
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
      range.selectNodeContents(n);
      for (const tag of names) {
        const a = tag.getBoundingClientRect();
        for (const b of range.getClientRects()) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) >= 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= 1) bad.push(tag.innerText.trim() + " covers " + n.data.trim());
      }
    }
    return bad;
  }, canvasTarget(r));
}

async function onePlace(r: ColourRow) {
  const ids = await r.p.locator(panel + " [data-insp-control]").filter({ visible: true })
    .evaluateAll((es: any[]) => es.map(e => e.dataset.inspControl as string));
  return [...twice(ids), ...twice(await labels(r.p, panel))].map(f => f.says);
}

type Read = () => Promise<string[]>;
type Plant = () => Promise<unknown>;

// Only a new finding from the very same measurement proves that a plant was caught.
async function trial(r: ColourRow, log: Report, rule: string, what: string, read: Read, put: Plant, undo: Plant) {
  const where = rule === "Canvas" ? "canvas " + log.width : "panel";
  await log.tryStep(rule, where, async () => {
    const before = await read();
    log.check(rule, where, [], before, undefined, rule + " failed");
    try {
      await put();
      await settle(r.p);
      const after = await read();
      const red = after.find(s => !before.includes(s) && (rule !== "Canvas" || s.startsWith("Part name covers ")));
      log.check(rule + " plant " + what, where, "new finding", red ?? after, !!red, "planted fault missed");
      if (red) noteBreak(rule, log.id + " " + log.width + " " + what, red);
    } finally {
      await undo();
      await settle(r.p);
    }
  });
}

async function design(r: ColourRow, log: Report, screen: string) {
  const { p } = r;
  await openRows(r, log);
  await log.tryStep("picture", "panel", async () => {
    const dir = picsDir(), name = screen + "-" + log.width + ".png";
    // Keep the evidence even when the shared font or canvas check rejects it.
    await readyCanvas(r);
    try { await picture(p, screen); }
    catch (error) {
      if (dir) await p.screenshot({ path: join(dir, name) });
      throw error;
    }
    log.check("picture", "panel", name, dir && existsSync(join(dir, name)) ? name : "missing", !!dir && existsSync(join(dir, name)), "picture missing");
  });

  const remove = () => p.locator("#t336-plant").evaluateAll((es: any[]) => es.forEach(e => e.remove()));
  const insert = (root: string, html: string) => () => p.locator(root).evaluate((e: any, html) =>
    e.insertAdjacentHTML("afterbegin", '<div id="t336-plant">' + html + '</div>'), html);
  for (const [rule, what, html] of faults) {
    // The open Style tab scrolls. The colour row itself must fit in the window.
    const region = rule === "Minimal" ? { root: focus, fits: true } : side;
    await trial(r, log, rule, what, async () => (await judge(p, region)).filter(f => f.rule === rule).map(f => f.says),
      insert(region.root, html), remove);
  }

  const style = (css: string) => () => p.evaluate(css => {
    const d = (globalThis as any).document, s = d.createElement("style");
    s.id = "t336-plant"; s.textContent = css; d.head.appendChild(s);
  }, css);
  await trial(r, log, "Clear", "hide colour caption", async () => {
    const captions = await r.control.locator(".form-label, legend, label").filter({ visible: true }).allInnerTexts();
    const expected = r.isNumber ? /Unit label colour/i : /Savings colour|Discount and save colour/i;
    return captions.some(t => expected.test(t)) ? [] : ["missing colour caption " + JSON.stringify(captions)];
  }, style(focus + " :is(.form-label,legend,label){display:none!important}"), remove);

  await trial(r, log, "One place", "repeat colour setting", () => onePlace(r), () => r.control.evaluate((e: any) => {
    const duplicate = e.cloneNode(true);
    duplicate.id = "t336-plant"; duplicate.removeAttribute("data-t336-focus"); e.after(duplicate);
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
    part.scrollIntoView({ block: "center", behavior: "instant" });
    const tag = d.createElement("div");
    tag.id = "t336-cover"; tag.setAttribute("data-canvas-name", ""); tag.textContent = "Part name";
    // Studio normally hides name tags and removes their visible flag as the phone scrolls.
    tag.style.cssText = "position:fixed!important;inset:0!important;width:auto!important;max-width:none!important;" +
      "visibility:visible!important;opacity:1!important;z-index:2147483647!important;background:#1B3A5C;color:white";
    d.body.appendChild(tag);
  }, canvasTarget(r)), () => p.locator(phone).evaluate((frame: any) => frame.contentDocument.getElementById("t336-cover")?.remove()));
}

for (const screen of screens) {
  const name = screen + "-style";
  const id = "T336-design-" + name;
  it(id, () => both(id, screen, (r, log) => design(r, log, name)), 240_000);
}
