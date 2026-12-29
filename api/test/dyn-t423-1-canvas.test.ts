import { describe } from "vitest";
import { editSection, openStage, type Page, type Tab } from "./helpers/t39-stage";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { byName, check, lineCount, notWhole, openAt, openTab, settle, toTop, withoutMessages } from "./helpers/dyn-t200-pieces";

const title = "Do you walk every day of the week";
const copy = {
  one: "Read every word that stands above this small line of text today",
  two: "Your plan breaks it.",
  three: "Read every word that stands below this small line of text today",
  meadow: "Meadow",
};
const kinds = { group: "Group", one: "Text", two: "Text", three: "Text", card: "Card", meadow: "Text", subtitle: "Subtitle", next: "Button" };
type Part = keyof typeof kinds;
const top = "[data-studio-topbar]", rail = ".studio-cell-library", canvas = ".studio-cell-canvas", inspector = ".studio-cell-inspector";
const frame = "#lg-studio-canvas-frame", section = "[data-outline-current-section]", tiles = "#lg-add-parts-panel [data-part-id]";
const tab = "[data-rail-tab]", size = "[data-canvas-switch]", tags = "[data-canvas-name],[data-container-chip],.studio-container-chip,[data-part-tag],[data-canvas-tag],[data-part-chip]";
const row = (key: string) => `[data-outline-qid="${key}"] > [data-outline-row]`;
const part = (key: string) => `[data-question-id="${key}"]`;
const N = JSON.stringify;
const text = (key: keyof typeof copy) => ({
  type: "TextBlock", question_id: key, props: { role: "body", text: copy[key] },
  look: { body_text: { "place.above": 0, "place.below": 0 } },
});

async function editor(width: number, pulled: boolean, use: (p: Tab) => Promise<void>, extra: any[] = [], longPage=false) {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
  try {
    const id = await s.section(title, [
      { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
      { type: "Subheadline", question_id: "subtitle", bind: "section_subheadline" },
      { type: "ButtonAnswerGroup", question_id: "choice", question_key: "travel", internal_field: "travel",
        answer_type: "enum", required: false, props: { label: "Travel" },
        choices: ["Car", "Train"].map(label => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() })) },
      ...(longPage ? Array.from({length:30},(_,i)=>({...text("one"),question_id:"travel"+i})) : []),
      { type: "Stack", question_id: "group", props: { gap_px: 2, ...(pulled ? { dyn: { pull_up: { step: "md" } } } : {}) },
        children: [text("one"), text("two"), text("three"), { type: "CardPanel", question_id: "card",
          props: { padding: "m" }, children: [{ ...text("meadow"), ...(extra.length ? { props: { role:"body", text:deepName }, conditional: { when: "travel", op: "eq", value: "car" } } : {}) }] }] },
      ...extra, { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
    ]);
    const q = await s.send("POST", "/quotes", { quote_name: "Walking", funnel_name: "Walking", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    const funnel = q.funnels[0];
    await s.pages(funnel.variants[0].public_id, [id]);
    await markNewerEngine(s.db as never, funnel.public_id);
    const p = await openAt(s, editSection(id, q.public_id ?? q.quote.public_id), width, section);
    await p.mouse.move(2, 2);
    await ready(p);
    const device = await p.locator(size + "[aria-pressed=true]:visible").allInnerTexts();
    check(device.join() === "Phone", "Layout opens on Phone", device);
    // The editor can open with Travel selected. Section gives a neutral drawing.
    await pick(p, "section");
    await use(p);
  } finally { await s.close(); }
}

async function ready(p: Page) {
  await p.waitForFunction(({ frame, last }) => {
    const d = (globalThis as any).document.querySelector(frame)?.contentDocument;
    return d?.fonts.status === "loaded" && d.querySelector(last)?.getBoundingClientRect().width > 0;
  }, { frame, last: part("three") });
  await settle(p);
}
async function desktop(p: Page) {
  await (await byName(p, "Desktop", size)).click();
  await p.locator(canvas + '[data-device="desktop"]').waitFor();
  await p.mouse.move(2, 2);
  await ready(p);
}
async function pick(p: Page, key: Part | "section") {
  const target = key === "section" ? section : row(key);
  for (const parent of ["group", "card"]) {
    if (await p.locator(target).isVisible()) break;
    await p.locator(`[data-outline-qid="${parent}"] [data-outline-toggle]:visible`).first().click();
    await settle(p);
  }
  await p.locator(target).click();
  await p.locator(target + '[aria-pressed="true"]').waitFor();
  await p.mouse.move(2, 2);
  await ready(p);
}

type Box = { left: number; top: number; right: number; bottom: number };
type Mark = { key: string; rect: Box };
type View = { scale: number; clearance: string[]; parts: Mark[]; names: (Mark & { screenPx: number; device: string })[]; faults: string[] };

// Work entirely in the drawing's coordinate system. The editor scales its iframe
// differently on each device. Scrolling the drawing does not move its contents.
async function view(p: Page, expected: Part[]): Promise<View> {
  return p.frameLocator(frame).locator("body").evaluate((body: any, { tags, wanted, canvas }) => {
    const d = body.ownerDocument, win = d.defaultView, style = (e: any) => win.getComputedStyle(e);
    // Empty Subtitle has a width and a position but no line of text.
    const shown = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0 &&
      (e.getBoundingClientRect().height > 0 || e.matches('[data-question-id="subtitle"]') ||
        (e.matches("[data-selection-chrome]") && parseFloat(style(e).outlineWidth) > 0));
    const all = (selector: string): any[] => [...d.querySelectorAll(selector)].filter(shown);
    const rect = (r: Box): Box => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    const mark = (e: any, key: string): Mark => ({ key, rect: rect(e.getBoundingClientRect()) });
    const clearance: string[] = [];
    const faults: string[] = [], obstacles: Mark[] = [];
    const parts = all("[data-question-id]").map(e => {
      const m = mark(e, e.dataset.questionId);
      m.rect.top += win.scrollY; m.rect.bottom += win.scrollY;
      m.rect.left += win.scrollX; m.rect.right += win.scrollX;
      return m;
    });
    const iframe = win.frameElement, f = iframe.getBoundingClientRect();
    const cell = iframe.closest(canvas), scale = f.width / iframe.offsetWidth;
    const device = cell.dataset.device === "desktop" ? "Desktop" : "Phone";
    const labels = all(tags);
    const names = labels.map(e => {
      // Container chips paint their label with ::after.
      const pseudo = win.getComputedStyle(e, "::after"), after = pseudo.content;
      const painted = after === "attr(aria-label)" ? e.getAttribute("aria-label") : after.startsWith('"') ? JSON.parse(after) : "";
      const text = e.innerText.trim(), key = text || painted;
      const words = d.createTreeWalker(e, 4);
      let painter = text ? style(e) : pseudo;
      for (let n; text && (n = words.nextNode());) {
        if (n.data.trim() && n.parentElement.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
          painter = style(n.parentElement);
          break;
        }
      }
      const screenPx = parseFloat(painter.fontSize) * scale;
      if (!(screenPx >= 10.5)) faults.push("Clear " + key + " on " + device + ": " + screenPx + " px on screen, expected at least 10.5 px");
      return { ...mark(e, key), screenPx, device };
    });
    const owners = labels.map(e => e.dataset.canvasName || e.dataset.containerChip || e.dataset.moveHandle ||
      e.closest("[data-question-id]")?.dataset.questionId || e.closest("[data-selection-wrap]")?.querySelector("[data-question-id]")?.dataset.questionId);
    const seen = names.map(({ key }, i) => [owners[i], key]);
    const remaining = [...wanted];
    for (const [owner, word] of seen) {
      const i = remaining.findIndex(([id, kind]) => (!owner || owner === id) && word === kind);
      if (i >= 0) remaining.splice(i, 1);
    }
    if (names.length !== wanted.length || remaining.length)
      faults.push("expected " + JSON.stringify(wanted) + ", names " + JSON.stringify(seen) + " " + labels.map(e => e.outerHTML.slice(0, 220)));
    const selected = all(".studio-selected-node[data-question-id]");
    if (wanted.length) {
      const e = selected[0], s = e && style(e);
      const rings = all("[data-selection-chrome]").filter(node => parseFloat(style(node).outlineWidth));
      const around = e && rings.some(ring => {
        const a = ring.getBoundingClientRect(), b = e.getBoundingClientRect();
        return ["left","right","top","bottom"].every(k => Math.abs(a[k] - b[k]) <= 4);
      });
      if (selected.length !== 1 || e.dataset.questionId !== wanted[0]![0] ||
        !(parseFloat(s.outlineWidth) || around))
        faults.push("frame around " + wanted[0]![0] + ": " + JSON.stringify(selected.map(el => [el.dataset.questionId, style(el).outline, style(el).boxShadow, el.className])));
    }
    const walker = d.createTreeWalker(body, 4);
    for (let n; (n = walker.nextNode());) {
      const el = n.parentElement;
      if (!n.data.trim() || el.closest(tags + ",script,style,svg,option") || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const range = d.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (!r.width || !r.height) continue;
        if (el.closest('[data-question-id="title"],.lg-headline')) for (const tag of names) {
          const a = tag.rect;
          const gap = scale * Math.hypot(Math.max(0,r.left-a.right,a.left-r.right),Math.max(0,r.top-a.bottom,a.top-r.bottom));
          if (gap < 3) clearance.push(tag.key+" to "+n.data.trim()+": "+gap+" px, expected ≥3");
        }
        const b = rect(r);
        const leading = ((parseFloat(style(el).lineHeight) || r.height) - r.height) / 2;
        b.top += 3 - leading;
        b.bottom += leading;
        obstacles.push({ key: n.data.trim(), rect: b });
      }
    }
    for (const e of all("img,svg,canvas,video,[role=img],button,input,select,textarea,[role=button],[data-lg-choice],[data-width-handle],[data-field-resize-handle],[data-resize-handle],[data-m04-height-handle],span[data-selection-chrome]"))
      if (!e.closest(tags)) obstacles.push(mark(e, e.outerHTML.slice(0, 75)));
    // The scrolling device can be shorter than its iframe. Project its edges
    // back into CSS pixels in the drawing, without rounding the tag or text.
    const outer = cell.getBoundingClientRect();
    const left = outer.left + cell.clientLeft - f.left, top = outer.top + cell.clientTop - f.top;
    const bounds = { left: Math.max(0, left / scale), top: Math.max(0, top / scale),
      right: Math.min(win.innerWidth, (left + cell.clientWidth) / scale), bottom: Math.min(win.innerHeight, (top + cell.clientHeight) / scale) };
    for (const [i, name] of names.entries()) {
      const a = name.rect, el = labels[i];
      if (a.left < bounds.left || a.top < bounds.top || a.right > bounds.right || a.bottom > bounds.bottom ||
        el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
        faults.push("cut name " + JSON.stringify([name, bounds, el.scrollWidth, el.scrollHeight]));
      for (const other of [...obstacles, ...names.slice(i + 1)]) {
        const b = other.rect;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) >= 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= 1)
          faults.push("covers " + JSON.stringify([name, other]));
      }
    }
    return { parts, names, faults, scale, clearance };
  }, { tags, canvas, wanted: expected.map(key => [key, kinds[key]] as const) });
}
// Reporting only. Each assertion and each planted fault uses its own live view.
const measured = new Map<string, number[]>();
async function still(p: Page, ...expected: Part[]) {
  await ready(p);
  let previous = await view(p, expected);
  const end = Date.now() + 3000;
  do {
    await p.waitForTimeout(100);
    await settle(p);
    const now = await view(p, expected);
    if (now.names.length === expected.length && N(now) === N(previous)) {
      for (const n of now.names) {
        const key = p.viewportSize()?.width + " " + n.device;
        measured.set(key, [...(measured.get(key) ?? []), n.screenPx]);
      }
      return now;
    }
    previous = now;
  } while (Date.now() < end);
  if (previous.names.length === expected.length) previous.faults.push("names did not stand still " + N(previous.names));
  return previous;
}
function moved(before: Mark[], after: Mark[]) {
  if (before.length !== after.length) return ["parts before and after " + N([before, after])];
  return after.flatMap((m, i) => {
    const old = before[i]!;
    return m.key !== old.key || (Object.keys(m.rect) as (keyof Box)[]).some(k => Math.abs(m.rect[k] - old.rect[k]) >= 1)
      ? ["moved " + N([old, m])] : [];
  });
}

async function point(p: Page, key: "card" | "one") {
  const item = p.frameLocator(frame).locator(part(key));
  await item.evaluate((e: any) => e.scrollIntoView({ block: "center" }));
  await settle(p);
  const box = await item.boundingBox();
  check(box, "point at " + key, box);
  await p.mouse.move(box.x + (key === "card" ? 4 : box.width / 2), box.y + box.height / 2);
}
async function add(p: Page) {
  await openTab(p, tab, "Add");
  await p.locator(tiles).filter({ visible: true }).first().waitFor();
  await p.mouse.move(2, 2);
  await settle(p);
}

const bar = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]", ".builder-context > summary", "[data-preview-show]", "#lg-section-save"];
const problem = (rule: string, says: string): Finding => ({ rule, says });
async function layout(p: Page, width: number) {
  const issues: Finding[] = [];
  const boxes = await Promise.all([rail, canvas, inspector].map(css => p.locator(css).boundingBox()));
  const [l, c, r] = boxes;
  if (!l || !c || !r || !(width === 390
    ? l.y + l.height <= c.y + 1 && c.y + c.height <= r.y + 1 && [l, c, r].every(b => b.x <= width / 2 && b.x + b.width >= width / 2)
    : l.x + l.width <= c.x + 1 && c.x + c.width <= r.x + 1 && Math.abs(l.width - 230) < 1 && Math.abs(r.width - 270) < 1 &&
      Math.max(l.y, c.y, r.y) < Math.min(l.y + l.height, c.y + c.height, r.y + r.height)))
    issues.push(problem("Layout", "Layers, device, settings " + N(boxes)));
  let last = 0, mid = 0;
  for (const [i, css] of bar.entries()) {
    const el = p.locator(top).locator(css).filter({ visible: true });
    const b = await el.count() === 1 ? await el.boundingBox() : null;
    if (!b) { issues.push(problem("Layout", "missing bar item " + css)); continue; }
    if (!i) mid = b.y + b.height / 2;
    if (b.y > mid || b.y + b.height < mid || b.x < last - 1) issues.push(problem("Layout", "bar order or line " + N({ css, b, mid, last })));
    last = b.x + b.width;
    const words = await el.evaluate((e: any) => [e.value, e.innerText, e.getAttribute("aria-label"), e.title].filter(Boolean).join(" ").trim());
    if (![ /section|back/i, new RegExp(title), /active/i, /checks/i, /…|⋯|\.\.\.|more/i, /preview/i, /save/i ][i]!.test(words))
      issues.push(problem("Layout", css + " read " + N(words)));
    const cut = await notWhole(el);
    if (cut && !(i === 1 && N(JSON.parse(cut).by) === N(["its own words are cut"]) &&
      await el.evaluate((e: any) => (globalThis as any).getComputedStyle(e).textOverflow === "ellipsis")))
      issues.push(problem("Phone and computer", css + " " + cut));
  }
  return issues;
}

async function layers(p: Page, key: Part = "card") {
  const issues: Finding[] = [];
  const rows = p.locator("[data-outline-qid] > [data-outline-row]:visible");
  const ids = await rows.evaluateAll((els: any[]) => els.map(e => e.parentElement.dataset.outlineQid as string));
  if (!["title","subtitle","choice","group","one","two","three","card","next"].every(id => ids.includes(id)))
    issues.push(problem("Layout", "Layers " + N(ids)));
  for (const el of await rows.all()) {
    const count = await lineCount(el);
    if (count !== 1) issues.push(problem("Phone and computer", N([await el.innerText(), count])));
  }
  const picked = await rows.evaluateAll((els: any[]) => els.filter(e => e.getAttribute("aria-pressed") === "true").map(e =>
    [e.parentElement.dataset.outlineQid, ...[e, e.parentElement].map(n => (globalThis as any).getComputedStyle(n).backgroundColor)]));
  if (picked.length !== 1 || picked[0]![0] !== key || !picked[0]!.includes("rgb(27, 58, 92)"))
    issues.push(problem("Look", "picked " + key + " navy " + N(picked)));
  for (const key of ["one", "three"] as const) {
    const details = await p.locator(row(key) + " [data-outline-words]:visible").evaluateAll((els: any[]) => els.map(e => {
      const s = (globalThis as any).getComputedStyle(e);
      return { words: e.innerText.trim() as string, title: e.closest("[title]")?.title as string,
        clipped: e.scrollWidth > e.clientWidth && s.textOverflow === "ellipsis" && s.overflowX !== "visible" };
    }));
    const d = details[0];
    if (!d || !d.title?.includes(copy[key]) || !(d.clipped || d.words.endsWith("…")))
      issues.push(problem("Words", key + " long text with ellipsis and title " + N(details)));
  }
  return issues;
}
async function grid(p: Page) {
  const issues: Finding[] = [];
  const bg = await p.locator(tab + '[aria-selected=true]').evaluate((el: any) => (globalThis as any).getComputedStyle(el).backgroundColor);
  if (bg !== "rgb(234, 240, 246)") issues.push(problem("Look", "Add tab " + bg));
  const pairs = await p.locator(tiles + ":visible").evaluateAll((els: any[]) => els.map(el => {
    const group = els.filter(item => item.parentElement === el.parentElement);
    const index = group.indexOf(el), a = el.getBoundingClientRect(), b = group[index - index % 2].getBoundingClientRect();
    return { name: el.innerText, index, top: a.top, left: a.left,
      ok: index % 2 ? Math.abs(a.top - b.top) < 1 && a.left >= b.right + 3 :
        !index || a.top >= group[index - 1].getBoundingClientRect().bottom + 3 };
  }));
  if (!pairs.some(x => x.index === 1) || pairs.some(x => !x.ok)) issues.push(problem("Controls", "tiles in pairs " + N(pairs)));
  return issues;
}

const screens = ["canvas-phone", "canvas-desktop", "section-layers", "add-parts"] as const;
type Screen = typeof screens[number];
const rules = ["Layout", "Side panel", "One place", "Words", "Controls", "Look", "Canvas", "Minimal", "Phone and computer"];
const mainBar: Region = { root: top, fits: true, content: "#lg-section-name,[data-full-section-name]" };
const panelTabs = inspector + " [data-insp-tab-btn]";
const side: Region = { root: inspector, tabsAt: panelTabs, tabs: ["Content", "Style", "Animation", "Show when"] };
const list: Region = { root: rail, content: "[data-outline-words]", tabs: ["Layers", "Add"], tabsAt: tab };
const desk: Region = { root: canvas, content: frame };
const places = async (p: Page) => twice(await p.locator(
  "[data-insp-control], [data-canvas-switch], [data-rail-tab], [data-part-id], [data-outline-qid] > [data-outline-row]"
).filter({ visible: true }).evaluateAll((els: any[]) => els.map(e =>
  e.dataset.inspControl || e.dataset.canvasSwitch || e.dataset.railTab || e.dataset.partId || e.parentElement.dataset.outlineQid)));

async function common(p: Page, screen: Screen, width: number) {
  const issues: Finding[] = [];
  const keys = screen === "add-parts" ? [tab, tiles] : screen === "section-layers" ? [tab, "[data-outline-row]"] : [size, frame];
  for (const css of keys) {
    const bounds = await p.locator(css + ":visible").evaluateAll((els: any[]) => els.map(e => {
      const r = e.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom };
    }));
    const limit = width === 390 ? 844 : 900 - (await p.locator(top).boundingBox())!.height;
    if (!bounds.length || Math.max(...bounds.map(b => b.bottom)) - Math.min(...bounds.map(b => b.top)) > limit)
      issues.push(problem("Minimal", css + " outside common height " + N({ bounds, limit })));
  }
  const modes = await p.locator(size + ":visible").allInnerTexts();
  const current = await p.locator(size + "[aria-pressed=true]:visible").allInnerTexts();
  if (modes.join() !== "Phone,Desktop" || current.join() !== (screen === "canvas-desktop" ? "Desktop" : "Phone"))
    issues.push(problem("Controls", "devices " + N({ modes, current })));
  return issues;
}

async function canvasPicture(p: Page, screen: string) {
  await p.locator(size).first().evaluate((e: any) => {
    e.scrollIntoView({ block: "start" });
    e.ownerDocument.defaultView.scrollBy(0, -12);
  });
  await settle(p);
  await picture(p, screen);
}

async function design(p: Page, screen: Screen, width: number, baseline: Mark[], key: Part) {
  const addOpen = screen === "add-parts";
  const root = screen.startsWith("canvas") ? desk : list;
  const issues: Finding[] = [];
  // Reset puts the whole page at the top. A tall Add rail can put Card
  // below the phone window, where its label must be hidden (T423.1-3).
  const drawing = async () => {
    if (addOpen && width === 390) {
      await p.frameLocator(frame).locator(part(key)).evaluate((e:any) => e.scrollIntoView({block:"center"}));
      await settle(p);
    }
    const v = await view(p, [key]);
    return [...v.faults, ...moved(baseline, v.parts)].map(s => problem(s.startsWith("Clear ") ? "Clear" : "Canvas", s));
  };
  const reset = async () => {
    await toTop(p.locator(addOpen ? tiles + ":visible" : row(key)).first());
    await toTop(p.locator(frame));
    await p.mouse.move(2, 2);
    await settle(p);
  };
  await reset();
  if (screen.startsWith("canvas")) await canvasPicture(p, screen);
  else await picture(p, screen);
  await reset();
  await withoutMessages(p, async () => {
    // Judge the controls separately so the device bezel isn't treated as a control border.
    for (const region of [mainBar, list, desk, side, { root: ".builder-desk .studio-canvas-controls" }]) issues.push(...await judge(p, region));
    issues.push(...await layout(p, width), ...await places(p), ...await common(p, screen, width),
      ...await drawing(), ...await (addOpen ? grid(p) : layers(p, key)));

    const probes: [Region, string, string, string][] = [
      [root, "Words", "long label", "<label>Choose another name right here</label>"],
      [root, "Controls", "range slider", "<input type=range>"],
      [root, "Look", "magenta type", "<div style='color:#ff00ff!important'>Lake</div>"],
      [side, "Side panel", "extra tab", "<button role=tab data-insp-tab-btn='Extra'>Extra</button>"],
      [mainBar, "Minimal", "below window", "<div style='position:fixed!important;top:110vh!important'>Below</div>"],
      [root, "Phone and computer", "two button rows", "<div><button aria-pressed='false' style='display:block!important'>Up</button><button aria-pressed='true' style='display:block!important'>Down</button></div>"],
    ];
    for (const [region, rule, what, html] of probes) {
      const put = `{const e=document.createElement("div");e.id="t200";e.innerHTML=${N(html)};document.querySelector(${N(region.root)}).prepend(e)}`;
      if (!await breakIt(p, region, rule, screen + " " + width + " " + what, put, 'document.getElementById("t200").remove()'))
        issues.push(problem(rule, "missed break " + what));
    }

    async function prove(rule: string, what: string, read: () => Promise<Finding[]>, put: string) {
      const old = await read();
      await p.evaluate(put);
      try {
        await settle(p);
        const red = (await read()).find(f => f.rule === rule && !old.some(o => o.says === f.says) &&
          (rule !== "Canvas" || f.says.startsWith("covers ") && f.says.includes("Meadow")) &&
          (rule !== "Clear" || f.says.startsWith("Clear Tiny ") && Math.abs(parseFloat(f.says.split(": ")[1]!) - 5) < 0.001));
        if (red) {
          if (rule === "Clear") {
            const device = screen === "canvas-desktop" ? "Desktop" : "Phone";
            const sizes = measured.get(width + " " + device);
            if (sizes?.length) what += " (minimum over " + sizes.length + " settled names so far: " + Math.min(...sizes) + " px)";
          }
          noteBreak(rule, screen + " " + width + " " + what, red.says);
        }
        else issues.push(problem(rule, "missed break " + what));
      } finally { await p.evaluate("window.undoT200()"); await settle(p); }
    }
    await prove("Layout", "Save off the bar", () => layout(p, width), `{
      const el=document.querySelector("#lg-section-save"), old=el.style.cssText;
      window.undoT200=()=>el.style.cssText=old;
      for(const [k,v] of Object.entries({transition:"none",position:"relative",top:"110px"}))el.style.setProperty(k,v,"important");
    }`);
    await prove("One place", "duplicate device setting", () => places(p), `{
      const el=document.querySelector("[data-canvas-switch]"), copy=el.cloneNode(true);
      el.after(copy);window.undoT200=()=>copy.remove();
    }`);
    await prove("Canvas", "name on Meadow", drawing, `{
      const doc=document.querySelector("${frame}").contentDocument, range=doc.createRange();
      const words=doc.createTreeWalker(doc.querySelector('${part("meadow")}'),4);
      while(words.nextNode())if(words.currentNode.data.trim()==="Meadow"){range.selectNodeContents(words.currentNode);break}
      const b=range.getBoundingClientRect(), tag=doc.createElement("div");
      tag.setAttribute("data-canvas-name","meadow");tag.setAttribute("data-name-visible","");tag.textContent="Text";
      for(const [k,v] of Object.entries({position:"fixed",left:b.left+"px",top:b.top+"px",width:"60px",height:"24px",background:"navy",color:"white",transition:"none",opacity:"1",visibility:"visible"}))tag.style.setProperty(k,v,"important");
      doc.body.append(tag);window.undoT200=()=>tag.remove();
    }`);
    if (screen.startsWith("canvas")) await prove("Clear", "name at 5 px on screen", drawing, `{
      const frame=document.querySelector("${frame}"), doc=frame.contentDocument, tag=doc.createElement("div");
      const scale=frame.getBoundingClientRect().width/frame.offsetWidth;
      tag.setAttribute("data-canvas-name","two");tag.setAttribute("data-name-visible","");tag.textContent="Tiny";
      for(const [k,v] of Object.entries({position:"fixed",left:"20px",top:"20px","font-size":5/scale+"px",transition:"none",opacity:"1",visibility:"visible"}))tag.style.setProperty(k,v,"important");
      doc.body.append(tag);window.undoT200=()=>tag.remove();
    }`);
  });
  // Inspect each tab in place. Distinct labels for one stored setting still
  // count as duplicates, including controls inside folded groups.
  const settings: string[] = [];
  for (const name of side.tabs!) {
    await openTab(p, panelTabs, name);
    const closed = p.locator(inspector + " details.lg-insp-group:not([open]) > summary:visible");
    for (let n = 0; n < 40 && await closed.count(); n++) {
      await closed.first().click();
      await settle(p);
    }
    if (await closed.count()) issues.push(problem("Side panel", name + " could not open all settings"));
    const fields = p.locator(inspector + " [data-insp-control]");
    const shown = await p.locator(inspector).locator("input,textarea,select,button:not([role=tab])").filter({ visible: true }).count();
    if (!shown) issues.push(problem("Side panel", name + " has no settings"));
    settings.push(...await fields.filter({ visible: true }).evaluateAll((els: any[]) => els.map(e => String(e.dataset.inspControl))));
  }
  issues.push(...twice(settings));
  const messages = issues.map(i => "Design " + i.rule + " " + screen + " " + width + " — " + i.says);
  check(!messages.length, "Design", messages);
}

import { cases as c, scenario } from "./helpers/dyn-t423-cases";
import { newStage, inlet, openSection, TITLE, watch, typeOut } from "./helpers/dyn-t156-title";

for (const [index, width] of ([390, 1280] as const).entries()) {
  describe("piece " + (index + 1), () => {
    scenario(width, c.slice(1, 3), async record => editor(width, false, async p => {
      for (const key of ["card","group","one","two","three","subtitle","next"] as const)
        await record(c[1]!, "pick " + key, async () => {
          await pick(p,key);
          const v = await still(p,key);
          check(v.names.length === 1 && !v.clearance.length, "expected a name ≥3px from headline", [v.names,v.clearance]);
        });
      await record(c[2]!, "pick two, point at one", async () => {
        await pick(p,"two");
        await point(p,"one");
        const v = await still(p,"two","one");
        check(v.names.length === 2, "expected both names", v.names);
        const a = v.names[0]!.rect, b = v.names[1]!.rect;
        const gap = v.scale * Math.hypot(Math.max(0,a.left-b.right,b.left-a.right), Math.max(0,a.top-b.bottom,b.top-a.bottom));
        check(gap >= 4, "expected ≥4px between names", gap);
      });
    }));
    scenario(width,[c[3]!],async record=>editor(width,false,async p=>{
      await record(c[3]!, "Card → Add → scroll to top and back", async () => {
        await pick(p,"card");
        await add(p);
        const card = p.frameLocator(frame).locator(part("card"));
        const pane = p.locator(canvas);
        const visible = async () => card.evaluate((el:any) => {
          const f = el.ownerDocument.defaultView.frameElement, bounds = f.getBoundingClientRect();
          const cell = f.closest(".studio-cell-canvas").getBoundingClientRect(), r=el.getBoundingClientRect();
          const scale=bounds.width/f.offsetWidth;
          const win = f.ownerDocument.defaultView;
          return bounds.top+r.bottom*scale>Math.max(0,cell.top,bounds.top) &&
            bounds.top+r.top*scale<Math.min(win.innerHeight,cell.bottom,bounds.bottom);
        });
        await card.evaluate((e:any) => e.scrollIntoView({block:"center"}));
        await settle(p);
        check(await visible(), "Card in view before scrolling away", width);
        const before = await still(p,"card");
        await p.frameLocator(frame).locator(part("title")).first().evaluate((e:any)=>e.scrollIntoView({block:"start"}));
        await pane.evaluate((e:any) => {e.scrollTop=0; e.querySelector("iframe").contentWindow.scrollTo(0,0);});
        await settle(p);
        const inSight = await visible(), away = await view(p,inSight ? ["card"] : []);
        await card.evaluate((e:any)=>e.scrollIntoView({block:"center"}));
        await p.mouse.move(2,2);
        const back=await still(p,"card");
        check(before.names.length===1 && !inSight && away.names.length===0 && await visible() && back.names.length===1,
          "expected Card tag only with Card visible", {inSight, before:before.names,away:away.names,back:back.names});
      });
    },[],true));
    scenario(width, [c[9]!], async record => {
      const s = await newStage();
      try {
        const {page, title} = await openSection(s,width,"stored",await inlet(s));
        await record(c[9]!, "select Title and type " + TITLE, async () => {
          await watch(page); await title.click(); await title.selectText();
          await typeOut(page,TITLE);
          const line = page.frameLocator(frame).locator('[data-question-id="heading"]').filter({hasText: TITLE}).first();
          await line.waitFor(); await settle(page);
          const b = await line.boundingBox(), cell=await page.locator(canvas).boundingBox();
          check(b && cell && b.y>=Math.max(0,cell.y) && b.y+b.height<=Math.min(page.viewportSize()!.height,cell.y+cell.height)
            && await title.evaluate((el:any)=>el===el.ownerDocument.activeElement),"expected typed Title visible while focused", {b,cell});
        });
      } finally { await s.close(); }
    });
  });
  describe("piece " + (index + 3), () => {
    const labels = screens.map(s => c[s==="add-parts"?15:s==="section-layers"?4:1]+" Design "+s+" "+rules.join(" "));
    scenario(width, labels, async record => editor(width,false,async p => {
      for (const screen of ["section-layers","add-parts","canvas-phone","canvas-desktop"] as const) {
        await record(labels[screens.indexOf(screen)]!,screen,async () => {
          await openTab(p,tab,"Layers"); await pick(p,"section");
          if(screen==="canvas-desktop") await desktop(p);
          const baseline=await still(p);
          const key=screen.startsWith("canvas")?"two":"card";
          await pick(p,key);
          if(screen==="add-parts") await add(p);
          await still(p,key);
          await design(p,screen,width,baseline.parts,key);
        });
      }
    }));
  });
}

import { readFileSync } from "node:fs";
const deepName = "Every word of this very long line must still be available to the person selecting this part";
const samples = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json",import.meta.url),"utf8")).screens;
function sample(id:string) {
  const node=structuredClone(samples.find((x:any)=>x.entry==="part-"+id).section.content_json.components[1]);
  delete node.layout; delete node.props.dyn;
  return node;
}
const dots = '.studio-outline-tools summary[aria-label="Part actions"]:visible';
async function select(p: Page,id:string) {
  await p.locator(row(id)).click();
  await settle(p);
}
for (const [i,width] of [390,1280].entries()) describe("piece "+(5+i),()=>{
  const grid=sample("picture-answers");
  grid.choices[0].badge="New";
  grid.choices[0].disabled=true;
  const long = deepName;
  const twoStars=["stars","second"].map(question_id=>({type:"Rating",question_id,props:{stars:5,colour:"accent",show:"stars"}}));
  const actions=["skip","copy"].map(action=>({type:"ContinueButton",question_id:action,props:{label:"Continue",
    dyn:{button_action:action==="copy"?{do:action,copy:{text:"Lake"}}:{do:action}}}}));
  scenario(width,[5,6,7,8,11,14].map(n=>c[n]!),async record=>editor(width,false,async p=>{
    await record(c[5]!,"expand Group and Card, select nested Text",async()=>{
      await pick(p,"meadow");
      const label=p.locator(row("meadow"));
      const x=await label.evaluate((e:any)=>{
        const w=e.querySelector("[data-outline-words]"), r=w.getBoundingClientRect();
        const range=e.ownerDocument.createRange(),text=e.ownerDocument.createTreeWalker(w,4).nextNode();range.setStart(text,0);range.setEnd(text,3);
        const width=range.getBoundingClientRect().width;
        return {space:r.width,need:width,title:e.title||w.title,badge:e.parentElement.querySelector("[data-outline-badge]")?.innerText};
      });
      check(x.badge==="when" && x.space>=x.need && x.title.includes(long),"expected three letters and full title",x);
    });
    await record(c[11]!,"select conditional Text",async()=>{
      await pick(p,"meadow");
      const badge=await p.locator('[data-outline-qid="meadow"] > [data-outline-badge]').boundingBox();
      const menu=await p.locator(dots).boundingBox();
      check(menu && badge && badge.x+badge.width<=menu.x && Math.abs(menu.y-badge.y)<10,"expected when then dots", {badge,menu});
    });
    await record(c[6]!,"select second Stars",async()=>{
      await select(p,"second");
      const gap=await p.locator(row("second")).evaluate((e:any)=>{
        const range=e.ownerDocument.createRange();range.selectNodeContents(e.querySelector("[data-outline-words]"));
        return e.querySelector("[data-outline-number]").getBoundingClientRect().left-range.getBoundingClientRect().right;
      });
      check(gap>=0 && gap<=8,"expected no. 2 within 8px of Stars value",gap);
    });
    await record(c[8]!,"second Stars → ⋯ → Move into",async()=>{
      await select(p,"second");await p.locator(dots).click();
      const list=p.locator("[data-outline-move-into]:visible");
      const measured=await list.evaluate((e:any)=>{
        const win=e.ownerDocument.defaultView,walker=e.ownerDocument.createTreeWalker(e.closest(".builder-pop"),4);
        const first=e.options[0]?.text.trim(), selected=e.selectedOptions[0]?.text.trim();
        for(let n;n=walker.nextNode();) if(!e.contains(n)&&/^Move into[… .]*$/i.test(n.data.trim())){
          const label=n.parentElement,s=win.getComputedStyle(label),range=e.ownerDocument.createRange();
          range.selectNodeContents(n);
          const b=label.contains(e)?range.getBoundingClientRect():label.getBoundingClientRect();
          return {first,selected,size:s.fontSize,weight:s.fontWeight,gap:e.getBoundingClientRect().top-b.bottom};
        }
        return {first,selected};
      });
      await p.locator(dots).click();
      check(measured.first && measured.selected && measured.size==="10.5px" && measured.weight==="600" && Math.abs(measured.gap!-3)<1,
        "expected Move into label 10.5/600, 3px gap and nonblank option",measured);
    });
    await record(c[14]!,"select three Continue buttons",async()=>{
      const names=[];
      for(const [key,action] of [["next","Go to the next screen"],["skip","Skip a screen"],["copy","Copy a value"]] as const){
        await select(p,key);
        await p.frameLocator(frame).locator(part(key)).first().evaluate((e:any) => e.scrollIntoView({block:"center"}));
        await settle(p);
        const v=await view(p,[]);
        names.push({action,layer:await p.locator(row(key)).innerText(),canvas:v.names.map(n=>n.key).join()});
      }
      check(names.every(x=>[x.layer,x.canvas].every(s=>s.includes(x.action)||(x.action.startsWith("Go")&&s.includes("Continue"))))
        && new Set(names.map(n=>n.canvas)).size===3,"expected action names in Layers and on canvas",names);
    });
    await record(c[11]!,"pick first picture answer → ⋯",async()=>{
      await select(p,grid.question_id);
      await p.frameLocator(frame).locator(part(grid.question_id)+" [data-lg-choice]").first().click();
      const actions=p.locator('details:has([data-choice-act="badge"])').filter({visible:true}).first();
      if(!await p.locator('[data-choice-act="badge"]:visible').count()) await actions.locator("summary").first().click();
      await p.mouse.move(2,2);await settle(p);
      const paint=await p.locator('[data-choice-act]:visible').evaluateAll((els:any[])=>els.map(e=>{
        const s=e.ownerDocument.defaultView.getComputedStyle(e);
        return {name:e.dataset.choiceAct,on:e.getAttribute("aria-pressed"),bg:s.backgroundColor,fg:s.color};
      }));
      const off=paint.find(x=>x.name==="duplicate");
      check(off && ["badge","disabled"].every(name=>paint.some(x=>x.name===name&&x.on==="true"&&x.bg!==off.bg&&x.fg!==x.bg)),
        "expected Badge and Disabled painted on",paint);
    });
    await record(c[7]!,"Layers → funnel screen",async()=>{
      await p.locator('[data-outline-screen][data-outline-funnel] [data-outline-row=screen]').first().click();
      await settle(p);
      const tools=p.locator("[data-outline-screen-tools]:visible");
      const sizes=await tools.locator("input,button").evaluateAll((els:any[])=>els.map(e=>{
        const s=e.ownerDocument.defaultView.getComputedStyle(e);
        return [e.tagName,s.fontSize,s.fontWeight,s.padding,s.borderRadius,e.scrollWidth<=e.clientWidth+1];
      }));
      check(sizes.length===5 && sizes.every(([tag,size,w,pad,r,fit])=>size==="11.5px"&&r==="7px"&&fit&&
        (tag==="INPUT"?pad==="6px 8px":w==="600"&&pad==="5px 12px")),"expected shared box and four button dimensions",sizes);
    });
  },[...twoStars,...actions,grid]));
  scenario(width,[c[4]!],async record=>editor(width,false,async p=>{
    await record(c[4]!,"pick Checkout without offer",async()=>{
      await add(p);
      const selector = '[data-part-id="part-checkout"]';
      const group = p.locator("[data-part-group]").filter({has:p.locator(selector)}).filter({visible:true}).first();
      const tile = group.locator(selector).first();
      if (!await tile.isVisible()) await group.locator("summary").first().click();
      await tile.click();
      await p.locator('[data-insp-entry="part-checkout"]:visible').first().waitFor();
      await openTab(p,tab,"Layers");
      const pay = p.locator('[data-outline-qid]').filter({has:p.locator('[data-outline-row] > b').filter({hasText:/^Checkout$/})});
      await pay.locator('[data-outline-row]').click();
      const issue=pay.locator('[data-outline-issue][data-block]');
      await issue.waitFor();
      const mark=await issue.boundingBox(),menu=await p.locator(dots).boundingBox(),name=await pay.locator("[data-outline-row]").boundingBox();
      const message=await issue.evaluate((e:any)=>[e.title,e.textContent,e.getAttribute("aria-label")].join(" "));
      check(mark&&menu&&name&&message.includes("Check this part")&&mark.x>=name.x+name.width-1&&mark.x+mark.width<=menu.x+1&&
        [mark,menu].every(b=>Math.abs(b.y+b.height/2-name.y-name.height/2)<=4)&&mark.width<=24,
        "expected one line with accessible warning before ⋯",{name,mark,menu,message});
    });
  }));
});
