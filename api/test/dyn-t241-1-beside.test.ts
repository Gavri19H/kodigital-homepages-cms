import * as S941 from "./helpers/s941";
import { describe, it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import { API, editSection, next, openStage, words, type Page, type Obj, type Stage, type Tab } from "./helpers/t39-stage";
import { answers, byName, check, dot, gone, line, lineCount, notWhole, openAt, openTab, otherWindow,
  pressAndHear, settle, stands, toTop, withoutMessages } from "./helpers/dyn-t241-pieces";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";

// T239 captions in the joined side panel.
const yes = "Yes", keep = "Keep on phones", no = "No";
const parts = ["Card", "Button", "Plan cards", "Text Inside"] as const;
type Part = typeof parts[number];
const frame = "#lg-studio-canvas-frame", ready = "[data-outline-current-section]", tabs = "[data-insp-tab-btn]";
const top = "[data-studio-topbar]", panel = "[data-test-panel]", rail = "[data-test-rail]";
const chosen = '[data-outline-qid="target"]', more = "More", setting = "Beside next part";
const visible = { visible: true }, json = JSON.stringify;
const stage = () => openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
const visitorUrl = "https://one.test/lg/beside";

async function plans(s: Stage) {
  const products = ["Basic", "Plus"].map((name, i) => ({
    key: "new_" + (i + 1), name, kind: "subscription", addon: false, regular_cents: (i + 1) * 500,
    interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 }, provider_ref: "price_demo_" + i, labels: [],
  }));
  const { id } = await s.send("POST", "/dyn/l8/offers", {
    name: "Demo plans", provider: "stripe", mode: "test", status: "active", products, price_lists: [],
    codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false, paypal: false }, currency: { code: "USD", show: "offer", rates: [] },
      labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: { origin: "fixture" } }, payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } },
  });
  return { type: "Checkout", props: { source: { offer: id }, mode: "buy", plans_look: "cards", price_shown: "total",
    show: { plans: true, summary: false, payment: false, guarantee: false } } };
}
async function fixture(s: Stage, kind: Part, many = false) {
  const beside = { ...words("Beside", 2), question_id: "beside" };
  const target = { ...(kind === "Card" ? { type: "CardPanel", props: {}, children: [words("Within")] }
    : kind === "Button" ? next() : kind === "Plan cards" ? await plans(s) : words("Inside")), question_id: "target" };
  const pair = kind === "Text Inside" ? [{ type: "Stack", question_id: "group", children: [target, beside] }] : [target, beside];
  const id = await s.section("Pair", [{ type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
    ...pair, ...(many ? Array.from({ length: 18 }, (_, i) => words("A longer line of text for the list of layers " + (i + 1), i + 10)) : []),
    ...(kind === "Button" ? [] : [next()])]);
  const q = await s.funnel("Pairs", id, [await s.section("End", [words("Finished"), next()])]);
  s.link("one", q.id, "beside");
  const mine = (method: string, path: string) => method === "PATCH" && path.split("?")[0] === API + "/sections/" + id;
  return { id, url: editSection(id, q.id), mine };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function pick(p: Page) {
  const layer = p.locator(chosen + " > [data-outline-row]").filter(visible);
  if (!await layer.count() && await p.locator('[data-outline-qid="group"]').count()) {
    await p.locator('[data-outline-qid="group"] > [data-outline-toggle]').filter(visible).click();
  }
  if (!await p.locator(chosen + "[data-outline-selected]").count()) await layer.click();
  await p.locator(tabs).filter(visible).first().waitFor();
  await settle(p);
}
async function style(p: Page) {
  await pick(p);
  await openTab(p, tabs, "Style");
}
async function row(p: Page) {
  const fold = (await byName(p, more, "summary")).locator("..");
  if (await fold.getAttribute("open") === null) {
    await (await byName(p, more, "summary")).click();
    await settle(p);
  }
  const label = line(fold, setting);
  check(await label.count() === 1, setting + " visible in More", await fold.innerText());
  return label.locator('xpath=ancestor::*[.//button[normalize-space(.)="No"]][1]');
}
async function picked(p: Page, kind: Part, want: string) {
  const bar = await row(p);
  const options = kind === "Plan cards" ? [no, yes] : [no, yes, keep];
  const states: Obj[] = [];
  for (const name of options) {
    const option = await byName(bar, name, "button");
    states.push(await option.evaluate((e: any) => ({ name: e.innerText.trim(), pressed: e.getAttribute("aria-pressed"),
      bg: e.ownerDocument.defaultView.getComputedStyle(e).backgroundColor })));
  }
  const on = states.filter(o => o.pressed === "true" || o.pressed === null && o.bg === "rgb(27, 58, 92)");
  check(on.length === 1 && on[0]!.name === want, kind + " picked " + want, states);
  if (kind === "Plan cards") check(!await line(bar, keep).count(), "Plan cards only has No and Yes", await bar.innerText());
}
async function choose(p: Page, kind: Part, want: string) {
  await (await byName(await row(p), want, "button")).click();
  const dirty = await dot(p, true);
  await settle(p);
  await picked(p, kind, want);
  check(!dirty, "changed " + want, dirty);
}
const saveButton = (p: Page) => p.locator("#lg-section-save").filter(visible);
async function save(p: Tab, f: Fixture) {
  const n = p.sent.length;
  check(await saveButton(p).isEnabled(), "Save enabled", await p.locator(top).innerText());
  const said = await pressAndHear(p, saveButton(p), f.mine, line(p, "Saved."));
  const sent = p.sent.slice(n).filter(w => f.mine(w.method, w.path));
  check(!said && sent.length === 1 && sent[0]!.status === 200, "saved this section once", { said, sent });
}
async function reload(p: Tab, kind: Part, want: string) {
  await p.reload({ waitUntil: "load" });
  await p.locator(ready).filter(visible).waitFor();
  await settle(p);
  await style(p);
  await picked(p, kind, want);
}
const root = (id: string) => `:is([data-question-id="${id}"],[data-lg-dyn-id="${id}"])`;
async function geometry(p: Page, canvas: boolean, desktop: boolean) {
  if (canvas) {
    const win = p.frameLocator(frame);
    await win.locator(root("beside")).filter(visible).first().waitFor();
    const wasDesktop = await win.locator("body").evaluate((e: any) => e.ownerDocument.defaultView.innerWidth >= 900);
    if (wasDesktop !== desktop) await (await byName(p, desktop ? "Desktop" : "Phone", "[data-canvas-switch]")).click();
    await p.waitForFunction(({ frame, desktop, beside }) => {
      const w = (globalThis as any).document.querySelector(frame)?.contentWindow;
      return w && (w.innerWidth >= 900) === desktop && w.document.querySelector(beside)?.offsetHeight;
    }, { frame, desktop, beside: root("beside") });
  }
  const area = canvas ? p.frameLocator(frame) : p;
  await toTop(area.locator(root("beside")).filter(visible).first());
  return area.locator("body").evaluate(async (body: any, selectors) => {
    const d = body.ownerDocument, w = d.defaultView;
    await d.fonts.ready;
    await new Promise(done => w.requestAnimationFrame(() => w.requestAnimationFrame(done)));
    return selectors.map(selector => {
      const e = [...d.querySelectorAll(selector)].find(el => el.checkVisibility() && el.offsetHeight && el.offsetWidth);
      if (!e) throw Error("Part " + selector + " missing in " + body.innerText);
      const { left, top, right, bottom } = e.getBoundingClientRect();
      return { left, top, right, bottom };
    });
  }, [root("target"), root("beside")]);
}
async function layout(p: Page, canvas: boolean, width: number, want: string) {
  const across = want === keep || want === yes && width === 1280;
  const [a, b] = await geometry(p, canvas, width === 1280);
  const right = a && b && (across ? b.left >= a.right && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) : b.top >= a.bottom);
  check(right, (canvas ? "Canvas " : "Visitor ") + width + (across ? " side by side" : " below"), { part: a, Beside: b });
}
async function visitor(s: Stage, width: number) {
  return openAt(s, visitorUrl, width, '#lg-funnel-root[data-lg-ready="1"]');
}
const cases = parts.flatMap(part => [
  { part, button: yes, number: 1, width: 1280 },
  ...(part === "Plan cards" ? [] : [{ part, button: keep, number: 2, width: 390 }]),
  { part, button: no, number: 3, width: 1280 },
]);
for (const width of [390, 1280]) describe(width + "px", () => {
  for (const { part, button, number } of cases.filter(c => c.width === width)) {
    it(`T241.1 row ${number} ${part} — ${button}`, async () => {
      const s = await stage();
      try {
        const f = await fixture(s, part), before = s.stored(f.id);
        const p = await openAt(s, f.url, width, ready);
        try {
          await style(p);
          await picked(p, part, no);
          if (button === no) {
            await choose(p, part, yes);
            await save(p, f);
            await reload(p, part, yes);
          }
          await choose(p, part, button);
          const sizes = button === yes ? [1280, 390] : button === keep ? [390] : part === "Text Inside" ? [] : [1280];
          for (const size of sizes) {
            await layout(p, true, size, button);
            if (part === "Card" && button !== no && size === width) {
              if (width === 390)
                await p.locator(".builder-desk").evaluate((e: any) => e.scrollIntoView({ block: "start", behavior: "instant" }));
              await settle(p);
              await picture(p, "canvas-beside-on");
            }
          }
          await save(p, f);
          await reload(p, part, button);
          for (const size of sizes) await layout(p, true, size, button);
          if (button === no) check(isDeepStrictEqual(s.stored(f.id), before), "No restores the original parts", { before, after: s.stored(f.id) });
          for (const size of button === no ? [1280] : [width, width === 390 ? 1280 : 390]) {
            const v = await visitor(s, size);
            try { await layout(v, false, size, button); }
            finally { await v.context().close(); }
          }
        } catch (err) {
          await picture(p, "failed-" + number + "-" + part.replaceAll(" ", "-"));
          throw err;
        }
      } finally { await s.close(); }
    }, 60_000);
  }
  designCases(width);
});

// The inspector and canvas share one editor. Keep each design trial independent.
const side = "panel-beside", studio = "canvas-beside";
const cardTabs = ["Content", "Style", "Animation", "Show when"];
const panelRegion: Region = { root: panel, tabs: cardTabs, tabsAt: tabs, panelSpacing: true };
const canvasRegions: Region[] = [{ root: top }, { root: rail, content: "[data-outline-row]" }, { root: ".builder-desk", content: frame }];
const control = "[data-insp-control]";
const issue = (rule: string, says: string, seen: unknown): Finding => ({ rule, says: says + " " + json(seen) });

async function mark(p: Page) {
  await p.evaluate(({ frame, ready, tabs }) => {
    const doc = (globalThis as any).document;
    for (const [selector, mark] of [[ready, "rail"], [tabs, "panel"]]) {
      let e = [...doc.querySelectorAll(selector)].find(el => el.checkVisibility());
      while (e?.parentElement && !e.parentElement.querySelector(frame)) e = e.parentElement;
      if (e) e.setAttribute("data-test-" + mark, "");
    }
  }, { frame, ready, tabs });
  await toTop(p.locator(chosen + " > [data-outline-row]"));
  await toTop(p.locator(tabs).filter(visible).first());
}
const moreTheme = "button inside 5px x 7px instead of 5 x 12: Use theme";
const topMenu = () => top + " .builder-pop";
const menuChoices = ["Part settings", "Library", "Preview settings"];
const menuActions = ["Undo", "Redo", "Design overrides", "Offer mapping 0/0", "Funnel screens", "Copy look", "Refresh", "New tab", "Archive"];
type Held = Finding & { photo: string; row: string };

async function readRegions(p: Page, regions: Region[], photo?: string, held: Held[] = []) {
  return withoutMessages(p, async () => {
    const all: Finding[] = [];
    for (const r of regions) {
      const seen = [...await judge(p, r)];
      if (!photo) { all.push(...seen); continue; }
      const take = (rule: Finding["rule"], says: string, row?: string) => {
        const i = seen.findIndex(f => f.rule === rule && f.says === says);
        if (i < 0) return;
        seen.splice(i, 1);
        if (row) held.push({ photo, row, rule, says });
      };
      if (r.root === panelRegion.root && seen.some(f => f.says === moreTheme)) {
        const button = await byName(p.locator(panel), "Use theme", "button");
        if (await button.evaluate((e: any) => e.ownerDocument.defaultView.getComputedStyle(e).padding === "5px 7px"))
          take("Look", moreTheme, "S0:STYLE-SMALL-BUTTONS");
      }
      if (r.root === ".builder-desk" && seen.some(f => f.says === "line in #1d2230: div")) {
        const dark = await p.locator(r.root).locator("div").filter(visible).evaluateAll((es: any[], fr: string) =>
          es.filter(e => {
            const s = e.ownerDocument.defaultView.getComputedStyle(e);
            return ["Top", "Right", "Bottom", "Left"].some(edge =>
              s["border" + edge + "Color"] === "rgb(29, 34, 48)" && parseFloat(s["border" + edge + "Width"]) > 0);
          }).map(e => e.matches(".studio-cell-canvas[data-device=mobile]") && !!e.querySelector(fr)), frame);
        if (dark.length === 1 && dark[0]) take("Look", "line in #1d2230: div");
      }
      if (r.root === top) {
        const style = await p.locator(top).locator("#lg-section-name").filter(visible).evaluate((e: any) => {
          const s = e.ownerDocument.defaultView.getComputedStyle(e);
          return s.fontSize + "/" + s.fontWeight;
        });
        if (style === "13px/700") take("Look", "box in 13 px instead of 11.5: Section name");
        else all.push(issue("Look", "Section name expected 13px/700", style));
      }
      if (r.root === topMenu()) {
        const entries = await p.locator(r.root).locator("button, a, summary, [role=menuitem]").filter(visible).evaluateAll((es: any[]) =>
          es.map(e => {
            const s = e.ownerDocument.defaultView.getComputedStyle(e), b = e.getBoundingClientRect();
            return { name: e.textContent.trim().replace(/\s+/g, " ") as string, font: s.fontSize + "/" + s.fontWeight,
              choice: e.matches("[data-studio-tools] > button"), x: b.left, right: b.right, y: b.top, height: b.height };
          }));
        const choices = entries.filter(e => e.choice);
        if (choices.length !== 3 || choices.some((e, i) => e.name !== menuChoices[i] || (i > 0 &&
          (Math.abs(e.x - choices[i - 1]!.right) > 1 || Math.abs(e.y - choices[0]!.y) > 1 || Math.abs(e.height - choices[0]!.height) > 1))))
          all.push(issue("Controls", "one joined bar for Part settings, Library, Preview settings", choices));
        for (const e of entries) {
          const says = `menu entry in ${e.font} instead of 11.5px/600: ${e.name}`;
          if (e.choice && menuChoices.includes(e.name)) {
            if (e.font === "10.5px/600") take("Look", says);
            else all.push(issue("Look", e.name + " expected 10.5px/600", e.font));
          } else if (!e.choice && menuActions.includes(e.name) && e.font === "11.5px/400")
            take("Look", says, "S0:SECTION-MENU-WEIGHT");
        }
        // T118 moves the usage button from the status row into More at 900px.
        const usage = p.viewportSize()!.width <= 900
          ? r.root + " button[data-studio-usage]"
          : top + " > .studio-status + button[data-studio-usage]";
        const label = p.locator(usage).filter({ visible: true, hasText: /^Used in 1 funnel$/ });
        if (await label.count() === 1 && await label.evaluate((e: any) => {
          const s = e.ownerDocument.defaultView.getComputedStyle(e);
          return e.matches("button[data-studio-usage]") && s.fontSize === "10.5px" && s.fontWeight === "600" && s.padding === "2px 8px";
        })) {
          take("Words", "menu entry of 4 words: Used in 1 funnel", "S0:USED-IN-LABEL-SIZE");
          take("Look", "menu entry in 10.5px/600 instead of 11.5px/600: Used in 1 funnel", "S0:USED-IN-LABEL-SIZE");
          take("Look", "menu entry inside 2px 8px instead of 4px 7px: Used in 1 funnel", "T263");
        } else all.push(issue("Look", "T263 usage label expected 10.5px/600 and 2px 8px", await label.allInnerTexts()));
      }
      all.push(...seen);
    }
    return all;
  });
}
async function places(p: Page) {
  const out: Finding[] = [];
  await toTop(p.locator(top));
  const [left, middle, right, bar] = await Promise.all([rail, ".builder-desk", panel, top].map(sel => p.locator(sel).first().boundingBox()));
  const wide = p.viewportSize()!.width === 1280;
  if (!left || !middle || !right || !bar || bar.y + bar.height > left.y + 1 || (wide ?
    Math.abs(left.width - 230) > 1 || Math.abs(right.width - 270) > 1 || left.x + left.width > middle.x + 1 || middle.x + middle.width > right.x + 1
    : left.y + left.height > middle.y + 1 || middle.y + middle.height > right.y + 1))
    out.push(issue("Layout", "Layers, canvas, inspector under the bar", { left, middle, right, bar }));
  const head = p.locator(top);
  for (const sel of ["a, [aria-label*=Back]", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]", "[data-preview-show]", "#lg-section-save"]) {
    const item = head.locator(sel).filter(visible).first();
    if (!await item.count()) out.push(issue("Layout", "Missing from bar", [sel, await head.innerText()]));
    else {
      const cut = await notWhole(item);
      if (cut) out.push(issue("Phone and computer", sel, cut));
    }
  }
  const phone = await p.frameLocator(frame).locator("body").evaluate((e: any) => e.ownerDocument.defaultView.innerWidth);
  if (phone >= 900) out.push(issue("Layout", "opens on Phone", phone));
  return out;
}
async function common(p: Page) {
  const out: Finding[] = [];
  const shown = await p.locator(panel).innerText();
  for (const name of ["Background", "Shadow", "Corners", "Border", "Alignment"]) {
    if (!shown.split("\n").some(s => s.trim() === name)) out.push(issue("Minimal", "missing " + name, shown));
  }
  if (await line(p.locator(panel), setting).count()) out.push(issue("Minimal", "Beside should be folded", shown));
  const box = await p.locator(panel).boundingBox();
  const depth = await p.locator(panel).evaluate((e: any) => e.scrollHeight);
  if (box && (depth > (p.viewportSize()!.width === 390 ? 844 : 900 - box.y) + 1 || (p.viewportSize()!.width === 1280 && box.y + box.height > 901)))
    out.push(issue("Minimal", "open Style too tall", { box, depth }));
  return out;
}
async function canvasCheck(p: Page, selected: boolean, visitorGap: number) {
  const [a, b] = await geometry(p, true, false);
  const out: Finding[] = [];
  if (!a || !b || Math.abs(b.top - a.bottom - visitorGap) > 1)
    out.push(issue("Canvas", "Card to Beside differs from visitor", { a, b, visitorGap }));
  const bad = await p.frameLocator(frame).locator("body").evaluate((body: any, selected) => {
    const doc = body.ownerDocument, walker = doc.createTreeWalker(body, 4), bad: string[] = [];
    const tags = "[data-canvas-name],[data-part-tag],[data-canvas-tag],[data-part-chip],[data-container-chip],.studio-container-chip,[data-test-tag]";
    const boxes = [...body.querySelectorAll(tags)].filter(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.offsetWidth);
    const name = (e: any) => e.innerText || e.getAttribute("aria-label");
    if (!selected && boxes.length) bad.push("unpicked " + boxes.map(name).join(","));
    if (selected && !boxes.some(e => name(e) === "Card")) bad.push("picked Card name missing " + JSON.stringify(boxes.map(name)));
    for (const e of boxes) {
      const a = e.getBoundingClientRect();
      for (const c of body.querySelectorAll("button,input,select,textarea")) {
        if (c.contains(e) || e.contains(c) || !c.checkVisibility()) continue;
        const b = c.getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) >= 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= 1) bad.push(name(e) + " covers control " + c.innerText);
      }
    }
    for (let n; (n = walker.nextNode());) {
      if (!n.data.trim() || n.parentElement.closest(tags) || !n.parentElement.checkVisibility()) continue;
      const r = doc.createRange(); r.selectNodeContents(n);
      for (const el of boxes) {
        const a = el.getBoundingClientRect();
        for (const b of r.getClientRects()) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) >= 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= 1) bad.push(name(el) + " covers " + n.data);
      }
    }
    return bad;
  }, selected);
  if (bad.length) out.push(issue("Canvas", "name", bad));
  return out;
}

async function layers(p: Page) {
  const rows = p.locator(rail + " [data-outline-qid]").filter(visible);
  const ids = await rows.evaluateAll((es: any[]) => es.map(e => e.getAttribute("data-outline-qid")));
  const out = twice(ids);
  for (const id of ["target", "beside", "title", "b_next1"]) {
    const item = rows.and(p.locator('[data-outline-qid="' + id + '"]')).first();
    if (!await item.count()) out.push(issue("Minimal", "part missing", id));
    else {
      const cut = await notWhole(item);
      if (cut) out.push(issue("Minimal", id, cut));
    }
  }
  const cut = await notWhole(saveButton(p));
  if (cut) out.push(issue("Minimal", "Save", cut));
  return out;
}
async function keys(p: Page) {
  const rows = await p.locator(panel + " :is([data-insp-control],[data-look-key])").filter(visible)
    .evaluateAll((es: any[]) => es.map(e => String(e.getAttribute("data-look-key") || e.getAttribute("data-insp-control"))));
  const bindings: Record<string, Obj> = Object.assign({}, ...SPEC_FILES.map(file => file.bindings));
  return rows.map(id => {
    const binding = bindings[id];
    return binding?.kind === "scalar" && binding.path ? binding.owner + " " + binding.path : id;
  });
}
async function besideFit(p: Page) {
  const box = await p.locator(panel).boundingBox();
  const buttons = await (await row(p)).locator("button").filter(visible).evaluateAll((es: any[]) => es.map(e => {
    const r = e.getBoundingClientRect();
    return { name: e.innerText, left: r.left, right: r.right, top: r.top, height: r.height, cut: e.scrollWidth > e.clientWidth + 1 };
  }));
  return !box || buttons.length !== 3 || buttons.some(b => b.cut || b.left < box.x - 1 || b.right > box.x + box.width + 1 ||
    Math.abs(b.top - buttons[0]!.top) > 1 || Math.abs(b.height - buttons[0]!.height) > 1)
    ? [issue("Phone and computer", "Beside next part bar cut or split", { box, buttons })] : [];
}
async function allTabs(p: Page) {
  const out: Finding[] = [], seen: string[] = [];
  for (const name of cardTabs) {
    await openTab(p, tabs, name);
    await mark(p);
    out.push(...await readRegions(p, [panelRegion]));
    const closed = p.locator(panel + " details:not([open]) > summary").filter(visible);
    for (let i = 0; i < 40 && await closed.count(); i++) {
      await closed.first().click();
      await settle(p);
    }
    await mark(p);
    const values = await keys(p);
    seen.push(...values);
    if (!await p.locator(panel + " :is(input,select,textarea,button):not([data-insp-tab-btn])").filter(visible).count())
      out.push(issue("Side panel", "empty " + name, values));
    out.push(...await readRegions(p, [panelRegion]));
  }
  return [...out, ...twice(seen)];
}
async function prove(p: Page, rule: string, fault: string, read: () => Promise<Finding[]>, plant: () => Promise<unknown>, undo: () => Promise<unknown>) {
  const old = (await read()).map(f => f.says);
  try {
    await plant(); await settle(p);
    const found = await read(), red = found.find(f => f.rule === rule && !old.includes(f.says));
    if (!red) return [issue(rule, "missed " + fault, found)];
    noteBreak(rule, fault, red.says);
    return [];
  } finally { await undo(); await settle(p); }
}
async function breaks(p: Page, name: string, gap: number) {
  const out: Finding[] = [], onSide = name === side;
  const area = onSide ? panelRegion : canvasRegions[0]!;
  const prefix = name + " " + p.viewportSize()!.width + " ";
  const button = onSide ? panel + " [data-insp-tab-btn]" : "#lg-section-save";
  for (const [rule, what, change] of [
    ["Look", "pink button", 'e.style.setProperty("background-color","magenta","important");e.style.setProperty("font-size","29px","important")'],
    ["Words", "long label", 'const l=document.createElement("label");l.textContent="This is a very long label with far too many words";e.parentElement.append(l);window.__added=l'],
    ["Controls", "range slider", 'const l=document.createElement("input");l.type="range";l.style.cssText="display:block!important;position:absolute;width:100px!important;height:20px!important";(e.closest("[data-test-panel]")||e.parentElement).append(l);window.__added=l'],
    ["Phone and computer", "button outside the window", 'e.style.setProperty("position","relative","important");e.style.setProperty("left","3000px","important")'],
  ] as const) {
    // This panel scrolls. Measure its specific bar against the column even when the tab is offscreen.
    if (onSide && rule === "Phone and computer") continue;
    const put = `(async()=>{const e=window.__btn=[...document.querySelectorAll('${button}')].find(e=>e.checkVisibility());window.__style=e.style.cssText;
      e.style.setProperty("transition","none","important");${change};await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})()`;
    const undo = "window.__btn.style.cssText=window.__style;window.__added?.remove();window.__added=null";
    if (!await breakIt(p, area, rule, prefix + what, put, undo)) out.push(issue(rule, "missed", what));
    await settle(p);
  }
  const move = async (selector: string, rule: string, css: string, read: () => Promise<Finding[]>) => {
    const e = (await p.locator(selector).filter(visible).first().elementHandle())!;
    const prev = await e.getAttribute("style");
    out.push(...await prove(p, rule, prefix + selector + " " + css, read, () => e.evaluate((e: any, css) => {
      e.style.cssText += ";transition:none!important;" + css + "!important";
    }, css), () => e.evaluate((e: any, prev) => prev === null ? e.removeAttribute("style") : e.setAttribute("style", prev), prev)));
  };
  await move("#lg-section-save", "Layout", "display:none", () => places(p));
  if (onSide) {
    const keepButton = await byName(await row(p), keep, "button");
    const buttonHandle = (await keepButton.elementHandle())!;
    const original = await buttonHandle.getAttribute("style");
    out.push(...await prove(p, "Phone and computer", prefix + "Keep on second line", () => besideFit(p),
      () => buttonHandle.evaluate((e: any) => {
        for (const [k, v] of Object.entries({ transition: "none", position: "relative", top: "32px" })) e.style.setProperty(k, v, "important");
      }), () => buttonHandle.evaluate((e: any, css) => css === null ? e.removeAttribute("style") : e.setAttribute("style", css), original)));
    await move(tabs, "Side panel", "display:none", () => readRegions(p, [panelRegion]));
    await move(panel, "Minimal", "min-height:1600px", () => common(p));
    const first = p.locator(panel + " " + control).filter(visible).first();
    out.push(...await prove(p, "One place", prefix + "duplicate control", async () => twice(await keys(p)),
      () => first.evaluate((e: any) => { const c = e.cloneNode(true); c.dataset.testDouble = "1"; e.after(c); }),
      () => p.locator("[data-test-double]").evaluate((e: any) => e.remove())));
  } else {
    await move(chosen, "Minimal", "display:none", () => layers(p));
    out.push(...await prove(p, "One place", prefix + "Card twice in Layers", () => layers(p),
      () => p.locator(chosen).evaluate((e: any) => { const c = e.cloneNode(true); c.dataset.testDouble = "1"; e.after(c); }),
      () => p.locator("[data-test-double]").evaluate((e: any) => e.remove())));
    const body = p.frameLocator(frame).locator("body");
    out.push(...await prove(p, "Canvas", prefix + "name over Beside", () => canvasCheck(p, true, gap),
      () => body.evaluate((body: any) => {
        const d = body.ownerDocument, e = d.createElement("div"), r = d.querySelector('[data-question-id="beside"]').getBoundingClientRect();
        e.dataset.testTag = "1"; e.textContent = "Text";
        e.style.cssText = `position:fixed!important;inset:${r.top}px auto auto ${r.left}px!important;width:${r.width}px!important;height:${r.height}px!important;background:white!important;z-index:99999!important`;
        body.append(e);
      }), () => body.locator("[data-test-tag]").evaluate((e: any) => e.remove())));
  }
  return out;
}

// Append after the shared breaks have finished writing their report.
async function smallButtonBreak(p: Page, width: number) {
  const area = p.locator(panel);
  const theme = await line(area, "Use theme").count() ? await byName(area, "Use theme", "button") : line(area, setting);
  const planted = await theme.evaluateHandle((e: any) => {
    const b = e.ownerDocument.createElement("button");
    b.type = "button";
    b.textContent = "Test button";
    b.style.setProperty("padding", "5px 7px", "important");
    b.style.setProperty("transition", "none", "important");
    e.after(b);
    return b;
  });
  try {
    await settle(p);
    const found = await readRegions(p, [panelRegion], side);
    const red = found.find(f => f.rule === "Look" && f.says === "button inside 5px x 7px instead of 5 x 12: Test button");
    check(red, "Look must catch the small button beside Use theme", found);
    noteBreak("Look", `${side} ${width} Test button beside Use theme with 5 x 7 padding`, red.says);
  } finally {
    await planted.evaluate((b: any) => b.remove());
    await planted.dispose();
    await settle(p);
  }
}
function report(name: string, width: number, findings: Finding[], held: Held[]) {
  for (const h of held) console.log(`${h.photo}-${width}.png ${h.row} ${h.rule} — ${h.says}`);
  // The tab sweep can report the same panel finding again.
  const remaining = findings.filter(f => !held.some(h => h.photo === name && h.rule === f.rule && h.says === f.says));
  const errors = [...new Set(remaining.map(f => `Design ${f.rule} ${name} ${width} — ${f.says}`))];
  check(!errors.length, "design findings", errors);
}
function designCases(width: number) {
  for (const screen of [side, studio]) it(`Design Layout, Side panel, One place, Words, Controls, Look, Canvas, Minimal, Phone and computer ${screen} ${width}`, async () => {
    const s = await stage();
    try {
      const f = await fixture(s, "Card"), p = await openAt(s, f.url, width, ready);
      const out: Finding[] = [];
      const held: Held[] = [];
      let gap = 0;
      if (screen === studio) {
        const v = await visitor(s, 390);
        const [a, b] = await geometry(v, false, false);
        gap = b!.top - a!.bottom;
        await v.context().close();
        await picture(p, screen + "-open");
        out.push(...await canvasCheck(p, false, gap));
        await p.frameLocator(frame).locator(root("target")).filter(visible).first().hover({ position: { x: 6, y: 6 } });
        await settle(p);
        out.push(...await canvasCheck(p, true, gap));
        await p.mouse.move(0, 0);
      }
      await style(p);
      await mark(p);
      out.push(...await withoutMessages(p, () => places(p)));
      if (screen === side) {
        out.push(...await common(p));
        await row(p);
        await mark(p);
        await line(p.locator(panel), setting).scrollIntoViewIfNeeded();
        await picture(p, side);
        await mark(p);
        out.push(...await readRegions(p, [panelRegion], side, held), ...await withoutMessages(p, () => besideFit(p)));
        await smallButtonBreak(p, width);
      } else {
        await picture(p, studio);
        out.push(...await canvasCheck(p, true, gap), ...await readRegions(p, canvasRegions, studio, held), ...await withoutMessages(p, () => layers(p)));
      }
      out.push(...await withoutMessages(p, () => breaks(p, screen, gap)));
      if (screen === side) out.push(...await allTabs(p));
      else {
        await p.locator(top + " .builder-context > summary").filter(visible).click();
        await toTop(p.locator(top));
        const photo = studio + "-menu";
        await picture(p, photo);
        const menu: Region[] = [{ root: topMenu(), menu: true, ownList: "select" }];
        out.push(...await readRegions(p, menu, photo, held));
        const library = await byName(p.locator(topMenu()), "Library", "[data-studio-tools] > button");
        const original = await library.getAttribute("style");
        for (const [rule, fault, sentence, changes] of [
          ["Controls", "Library moved 12px right", "one joined bar for Part settings, Library, Preview settings",
            { position: "relative", left: "12px" }],
          ["Look", "Library in 11.5px/400", "Library expected 10.5px/600",
            { "font-size": "11.5px", "font-weight": "400" }],
        ] as const) {
          out.push(...await prove(p, rule, `${photo} ${width} ${fault}`,
            async () => (await readRegions(p, menu, photo)).filter(f => f.says.includes(sentence)),
            () => library.evaluate((e: any, styles) => {
              e.style.setProperty("transition", "none", "important");
              for (const [key, value] of Object.entries(styles)) e.style.setProperty(key, value, "important");
            }, changes),
            () => library.evaluate((e: any, style) => style === null ? e.removeAttribute("style") : e.setAttribute("style", style), original)));
        }
      }
      report(screen, width, out, held);
    } finally { await s.close(); }
  }, 100_000);
  it(`Design Words, Look, Controls, Minimal, Phone and computer ${studio} Save states ${width}`, async () => {
    const s = await stage();
    try {
      const f = await fixture(s, "Card", true);
      let a!: Awaited<ReturnType<typeof answers>>;
      const p = await openAt(s, f.url, width, ready, async p => { a = await answers(s, p, f.mine); });
      const out: Finding[] = [];
      const held: Held[] = [];
      const snap = async (state: string, dialog = false) => {
        await toTop(p.locator(top));
        await picture(p, studio + "-" + state);
        if (dialog) {
          await toTop(await byName(p, "Save for all"));
          const cut = await notWhole(await byName(p, "Save for all"));
          if (cut) out.push(issue("Minimal", "Save for all", cut));
        }
        if (!dialog) await mark(p);
        const regions = dialog ? [{ root: 'dialog.studio-confirm[open][aria-label="Save for every funnel?"]' }] : [...canvasRegions, panelRegion];
        await toTop(p.locator(top));
        const findings = await readRegions(p, regions, studio + "-" + state, held);
        for (const finding of findings) {
          if (!out.some(old => old.rule === finding.rule && old.says.endsWith(" " + finding.says)))
            out.push({ rule: finding.rule, says: state + " " + finding.says });
        }
        for (const alert of await p.locator("[role=alert]").filter(visible).all()) {
          const words = await alert.innerText();
          if (/xxxxx/.test(words) || words.split(/\s+/).length > 12 || await lineCount(alert) > (width === 390 ? 2 : 1))
            out.push(issue("Words", state, words));
        }
      };
      await style(p); await row(p);
      const rename = async (p: Page, text: string) => {
        await p.locator("#lg-section-name").fill(text);
        const d = await dot(p, true);
        check(!d, "unsaved name", d);
      };
      await rename(p, "");
      await snap("empty");
      await saveButton(p).click();
      const missing = await stands(line(p, "Section name missing. Enter a name."));
      if (missing) out.push(issue("Words", "missing name", missing));
      await snap("client-refused");
      await rename(p, "Pair changed with a very long name that needs the whole bar to fit");
      await snap("typed");
      await p.locator(top + " .builder-context > summary").filter(visible).click();
      await toTop(p.locator(top));
      await picture(p, studio + "-long-name");
      const longName = await p.locator("#lg-section-name").inputValue();
      if (!await line(p.locator(top + " .builder-pop"), longName).count())
        out.push(issue("Words", "full long name in menu", await p.locator(top + " .builder-pop").innerText()));
      await p.locator(top + " .builder-context > summary").filter(visible).click();
      await settle(p);
      await saveButton(p).click();
      const confirm = line(p, "Save for all");
      await confirm.waitFor();
      await snap("confirm", true);
      a.way = "refused";
      const refusal = p.locator("[role=alert]").filter(visible).filter({ hasText: /\S/ }).first();
      const sent = await pressAndHear(p, confirm, f.mine, refusal);
      await snap("refused");
      const refused = await refusal.allInnerTexts();
      if (refused[0] !== "Not saved. Try again.") out.push(issue("Words", "unknown refusal", refused));
      if (sent) out.push(issue("Words", "refusal", sent));
      await save(p, f);
      await snap("saved");
      await rename(p, "Again");
      const left = await gone(line(p, "Saved."));
      if (left) out.push(issue("Words", "Saved.", left));
      a.way = "late";
      const before = a.asked.length;
      await saveButton(p).click(); await confirm.click();
      for (const end = Date.now() + 5000; !a.asked[before]?.status && Date.now() < end;) await p.waitForTimeout(40);
      try {
        check(a.asked[before]?.status === 200, "late stored", a.asked);
        await rename(p, "Later");
        await snap("sending");
        await S941.slow("late");
        a.alive();
      } finally { S941.said("late"); a.release(); }
      await settle(p);
      await p.waitForTimeout(600);
      a.way = "lost";
      const lost = await pressAndHear(p, saveButton(p), f.mine, line(p, "Save not confirmed. Try again."));
      await snap("lost");
      if (lost) out.push(issue("Words", "uncertain", lost));
      // T336 first checks the server. A matching revision and name confirm
      // this lost reply without sending a duplicate PATCH.
      const count = a.asked.length;
      const read = (method: string, path: string) => method === "GET" && f.mine("PATCH", path);
      const checked = await pressAndHear(p, saveButton(p), read, line(p, "Saved."));
      const stored = () => (s.db.prepare("SELECT section_name FROM leadgen_sections WHERE public_id=?").get(f.id) as Obj).section_name;
      check(!checked && a.asked.length === count && stored() === "Later",
        "read confirms Later without another write", { checked, requests: a.asked, name: stored() });

      // Also require byte-for-byte replay when the read lacks its revision.
      await rename(p, "Replay");
      a.way = "lost";
      const again = await pressAndHear(p, saveButton(p), f.mine, line(p, "Save not confirmed. Try again."));
      check(!again && stored() === "Replay", "second answer lost after storage", { again, name: stored() });
      const pending = a.asked.at(-1)!;
      await p.route(u => read("GET", u.pathname) && u.searchParams.get("look_view") === "1", async route => {
        const u = new URL(route.request().url());
        const response = await s.ask(u.pathname + u.search, { method: "GET", headers: route.request().headers() });
        const headers = new Headers(response.headers);
        headers.delete("etag");
        await route.fulfill({ status: response.status, headers: Object.fromEntries(headers), body: await response.text() });
      }, { times: 1 });
      const replayed = await pressAndHear(p, saveButton(p), f.mine, line(p, "Saved."));
      const retry = a.asked.at(-1)!;
      check(!replayed && retry !== pending && retry.match === pending.match && retry.body === pending.body,
        "retry uses original request", { replayed, pending, retry });
      if (a.asked[0]?.match) {
        await rename(p, "My pair");
        await otherWindow(s, f.url, width, ready, f.mine, p => rename(p, "Other pair"), p => save(p, f));
        const conflict = await pressAndHear(p, saveButton(p), f.mine, refusal);
        await snap("conflict");
        if (conflict) out.push(issue("Words", "conflict", conflict));
      }
      report(studio, width, out, held);
    } finally { await s.close(); }
  }, 90_000);
}
