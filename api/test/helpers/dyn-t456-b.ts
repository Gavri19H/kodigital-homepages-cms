import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { EDITOR, SECTIONS, button, go, openStage, type Page, type Stage, type Locator } from "./t39-stage";
import { LISTS, labelsAndCards, world as listWorld, PLANT, ROOT } from "./dyn-t233-page";
import { world as rulesWorld } from "./dyn-t249";
import { C } from "./dyn-t129-page";
import { open } from "./dyn-t290";
import { reached } from "./dyn-t343b";
import { answers, byName, check, gone, line, lineCount, notWhole, openAt, openTab, pressAndHear, settle, stands, toTop, withoutMessages } from "./dyn-t308-pieces";
import { openPlace, startWorld, THE_PLACES, until } from "./dyn-t232-page";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./cms-design";

const N = JSON.stringify;
// The list helper assigns HAND_PICTURES even when it is unset. Node then
// gives DESIGN_PICS the literal text "undefined".
if (process.env.DESIGN_PICS === "undefined") process.env.DESIGN_PICS = "test-results/t456-2";
export const longName = "Everyone who requested a quote during the winter campaign for returning families";
const visible = (p: Page, css: string) => p.locator(css).filter({ visible: true });

export const sections = LISTS.find(l => l.key === "sections")!;
export const list = (width: number) => listWorld(width, sections);
export const stage = () => openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
export const name = (p: Page) => p.getByRole("textbox", { name: "Section name", exact: true });
export async function create(s: Stage, width: number) {
  const p = await s.open(width, width === 390 ? 844 : 900);
  p.setDefaultTimeout(6000);
  await go(p, SECTIONS + "/new");
  await button(p, "Save").waitFor();
  await name(p).waitFor();
  await settle(p);
  return p;
}
export const siteWrite = (method: string, path: string) => method === "PATCH" && path === "/api/admin/settings";
const privateError = "internal-storage-detail";
const refused = "Not saved. Try again.", uncertain = "Save not confirmed. Try again.";
export async function settings(s: Stage, width: number) {
  s.site("east");
  let refusal: () => Response = () => Response.json({ error: privateError, key: "site_name" }, { status: 422 });
  let a!: Awaited<ReturnType<typeof answers>>;
  const p = await openAt(s, EDITOR + "/admin/settings?site_id=east", width, "#setting-site_name", async tab => {
    a = await answers(s, tab, siteWrite, () => refusal());
  });
  return { s, p, a, refuse: (reply: () => Response) => { refusal = reply; a.way = "refused"; } };
}
export const screens = ["funnel-offer-rules", "answer-offer-map", "connections"] as const;
export async function inspectors(width: number, full: boolean, read: (p: Page, screen: typeof screens[number]) => Promise<void>,
  visit: readonly typeof screens[number][] = screens, connectors = false) {
  const w = await rulesWorld({ full: true });
  try {
    const { p } = await open(w, width, "offer-rules");
    if (connectors) {
      // Without a connector both tabs show the same empty picker.
      w.s.db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)")
        .run(w.s.rowId("leadgen_quotes", w.quote), N({ v: 1, connectors: [C.Fern, C.Pine], plan: [], secret_answers: [] }));
    }
    if (full) {
      await w.there({ rule_name: longName });
      w.s.db.prepare("UPDATE leadgen_quotes SET quote_name=? WHERE public_id=?").run(longName, w.quote);
      w.s.db.prepare("UPDATE leadgen_funnels SET funnel_name=? WHERE quote_id=?").run(longName, w.s.rowId("leadgen_quotes", w.quote));
    }
    const start = await p.locator('a[href*="/dyn/r6-p16/scr-funnel-offer-rules"]').filter({ visible: true }).first().getAttribute("href");
    const url = new URL(start!, EDITOR);
    url.searchParams.delete("panel");
    url.searchParams.delete("embedded");
    for (const screen of visit) {
      url.pathname = "/admin/leadgen/dyn/r6-p16/scr-" + screen;
      await go(p, url.href);
      await settle(p);
      await read(p, screen);
    }
  } finally { await w.close(); }
}

const tabLook = (tab: Locator) => tab.evaluate((e: any) => {
  const c = e.ownerDocument.defaultView.getComputedStyle(e);
  return { ink: c.color, background: c.backgroundColor, size: c.fontSize, weight: c.fontWeight,
    radius: c.borderRadius, shadow: c.boxShadow };
});

async function contentLook(width: number) {
  const place = THE_PLACES.find(x => x.screen === "choice-content")!;
  const w = await startWorld(width, place);
  try {
    await openPlace(w, place);
    const tab = await byName(w.page.locator(place.root), "Content", "[data-insp-tab-btn]");
    check(await tab.getAttribute("aria-selected") === "true", "Content is selected", await tab.getAttribute("aria-selected"));
    return await tabLook(tab);
  } finally { await w.close(); }
}

export async function connections(width: number) {
  const reference = await contentLook(width), bad: string[] = [];
  const names = ["Amplitude", "Facebook", "App account"];
  await inspectors(width, false, async p => {
    const root = visible(p, "[data-p16-screen=scr-connections]");
    const tab = (name: string) => byName(root, name, "[role=tab]");
    const inspect = async (wanted: string, keyboard = false) => {
      const findings: string[] = [];
      const selectedTabs = await root.locator('[role=tab][aria-selected=true]').filter({ visible: true }).allInnerTexts();
      if (selectedTabs.length !== 1) findings.push("expected one selected tab " + N(selectedTabs));
      const settings = await root.locator('select[aria-label="API version"], input[aria-label="Test email endings"], select[data-picker=product]')
        .filter({ visible: true }).evaluateAll((es: any[]) => es.map(e => e.getAttribute("aria-label")));
      const expected = wanted === "Facebook" ? "API version" : wanted === "Amplitude" ? "Test email endings" : "Product offer";
      if (settings.length !== 1 || settings[0] !== expected) findings.push("expected settings for " + wanted + " " + N(settings));
      for (const name of names) {
        const item = await tab(name), selected = await item.getAttribute("aria-selected");
        const style = await tabLook(item), active = name === wanted;
        const focused = await item.evaluate((e: any) => e === e.ownerDocument.activeElement);
        if (selected !== String(active)) findings.push(name + " aria-selected " + N(selected));
        if (active && keyboard && !focused) findings.push("focus did not reach " + name);
        if (active && N(style) !== N(reference)) findings.push(name + " should look like Content " + N({ style, reference }));
        if (!active && style.background === reference.background && style.ink === reference.ink && style.shadow === reference.shadow)
          findings.push(name + " also looks selected " + N(style));
      }
      return findings;
    };
    const verify = async (action: string, wanted: string, keyboard = false) => {
      await p.waitForLoadState("load");
      await root.waitFor();
      await p.mouse.move(2, 2);
      await settle(p);
      bad.push(...(await inspect(wanted, keyboard)).map(f => action + " → " + wanted + ": " + f));
    };
    const navigate = async (name: string, press: () => Promise<void>) => {
      const before = new URL(p.url());
      await Promise.all([
        p.waitForURL(url => url.pathname === before.pathname && url.searchParams.get("tab") === name, { waitUntil: "load" }),
        press(),
      ]);
    };
    // The standalone route defaults to Facebook (6e25ade2c, r6-p16/connections.ts).
    await verify("open", "Facebook");
    const amplitude = await tab("Amplitude");
    await navigate("Amplitude", () => amplitude.click());
    await verify("click", "Amplitude");
    await prove(p, await tab("Amplitude"), "Tabs", "wrong open connection colour",
      { "background-color": "magenta" }, () => inspect("Amplitude"));
    for (const name of ["Facebook", "App account", "Amplitude"]) {
      const item = await tab(name);
      await navigate(name, () => item.click());
      await verify("click", name);
      await p.reload();
      await verify("reload", name);
      await visible(p, "[data-p16-screen=scr-connections] select[data-picker=variant]").focus();
      await p.keyboard.press("Tab");
      await verify("Tab", name, true);
    }
    for (const [key, name] of [["ArrowRight", "Facebook"], ["ArrowRight", "App account"],
      ["ArrowLeft", "Facebook"], ["ArrowLeft", "Amplitude"], ["ArrowRight", "Facebook"]] as const) {
      await navigate(name, () => p.keyboard.press(key));
      await until(p, () => root.locator('[aria-selected=true]').allInnerTexts(), t => t.includes(name), 1500);
      await verify(key, name, true);
    }
    await p.reload();
    await verify("reload after arrows", "Facebook");
  }, ["connections"], true);
  check(!bad.length, "Connections", bad);
}

export async function survey(p: Page, screen: string, region: Region, message?: Locator) {
  const root = visible(p, region.root);
  check(await root.count() === 1, screen + " visible region " + region.root, (await p.locator("body").innerText()).slice(0, 500));
  await toTop(root);
  if (message) await message.scrollIntoViewIfNeeded();
  await picture(p, "t456-" + screen);
  if (message) await toTop(root);
  const findings = message ? await withoutMessages(p, () => judge(p, region)) : await judge(p, region);
  if (region.tables && screen.startsWith("funnel-offer-rules"))
    findings.push(...await ruleNames(root, screen.endsWith("-longest"), findings));
  if (message) {
    const messages = await judge(p, { root: region.root });
    if (screen === "site-saved") await savedLine(message, messages);
    for (const f of messages) if (["Look", "Words", "Controls"].includes(f.rule)) findings.push(f);
  }
  findings.push(...twice(await labels(p, region.root)));
  if (process.env.DESIGN_PICS)
    writeFileSync(join(process.env.DESIGN_PICS, `t456-${screen}-${p.viewportSize()!.width}.json`), N(findings));
  return [...new Set(findings.map(f => `Design ${f.rule} ${screen} ${p.viewportSize()!.width} ${f.says}`))];
}

export async function prove(p: Page, target: Locator, rule: string, what: string, styles: Record<string, string>, read: () => Promise<string[]>) {
  const old = await read();
  const el = (await target.elementHandle())!;
  const was = await el.getAttribute("style");
  try {
    await el.evaluate((e: any, css) => {
      e.style.setProperty("transition", "none", "important");
      for (const [k, v] of Object.entries(css)) e.style.setProperty(k, v, "important");
    }, styles);
    await settle(p);
    const after = await read(), red = after.find(f => !old.includes(f));
    check(red, "undetected " + what, { old, after });
    noteBreak(rule, what, red);
  } finally {
    await el.evaluate((e: any, s) => s === null ? e.removeAttribute("style") : e.setAttribute("style", s), was);
    await settle(p);
  }
}

export async function plants(p: Page, region: Region) {
  const missed = [];
  for (const rule of ["Words", "Controls", "Look", "Phone and computer"] as const) {
    const [what, put, undo] = PLANT[rule];
    if (!await breakIt(p, region, rule, what, put.replace(ROOT, region.root), undo)) missed.push(rule);
  }
  const old = twice(await labels(p, region.root));
  await p.locator(region.root).evaluate((el: any) => el.insertAdjacentHTML("beforeend", "<div data-test-duplicate><label>Winter code</label><label>Winter code</label></div>"));
  const red = twice(await labels(p, region.root)).find(f => !old.some(o => o.says === f.says));
  await p.locator("[data-test-duplicate]").evaluate((e: any) => e.remove());
  if (red) noteBreak("One place", "Winter code twice", red.says);
  else missed.push("One place");
  return missed.map(r => "undetected " + r);
}

export async function cards(p: Page) {
  const bad: string[] = [];
  const q = await labelsAndCards(p);
  for (const card of q.cards) if (!card.corners || card.corners.some((c: string) => c !== "9px")) bad.push("9px corners " + N(card));
  const actions = visible(p, "[data-t233-card] :is(button,a)").filter({ hasText: /^\s*(Edit|Report)\s*$/ });
  if (!await actions.count()) bad.push("missing card actions");
  const styles = await actions.evaluateAll((es: any[]) => es.map(e => {
    const s = e.ownerDocument.defaultView!.getComputedStyle(e);
    return [s.fontSize, s.fontWeight, s.padding, s.borderRadius];
  }));
  for (const style of styles) {
    if (N(style) !== N(["11.5px", "600", "5px 12px", "7px"])) bad.push("action " + N(style));
  }
  const metrics = await metricLines(p);
  if (metrics.filter(m => m.name === "Validation-error rate").length !== q.cards.length || !q.cards.length)
    bad.push("expected one Validation-error rate per card " + N(metrics));
  for (const m of metrics) if (!m.fits) bad.push("metric must fit on one line " + N(m));
  return [...new Set(bad)];
}

async function metricLines(p: Page) {
  const metrics = await visible(p, "[data-builder-rows] [data-metric][data-column]").evaluateAll((es: any[]) => es.map(e => {
    const doc = e.ownerDocument, name = e.getAttribute("data-column"), win = doc.defaultView;
    const s = win.getComputedStyle(e, "::before");
    const overflow = e.scrollWidth - e.clientWidth;
    // A generated flex item has no Range. Read its own used size, even if
    // the cell still has room for the value alongside it.
    if (s.content !== "none" && s.content !== "normal" && s.content !== '""') {
      const ctx = doc.createElement("canvas").getContext("2d");
      ctx.font = s.font || [s.fontWeight, s.fontSize, s.fontFamily].join(" ");
      if (s.letterSpacing !== "normal") ctx.letterSpacing = s.letterSpacing;
      return { name, content: s.content, height: parseFloat(s.height), line: parseFloat(s.lineHeight),
        width: parseFloat(s.width), needed: ctx.measureText(name).width, overflow };
    }
    const walker = doc.createTreeWalker(e, 4), range = doc.createRange();
    for (let n; (n = walker.nextNode());) if (n.data.trim() === name) {
      range.selectNodeContents(n);
      const b = range.getBoundingClientRect(), label = n.parentElement;
      return { name, content: n.data, height: b.height, line: parseFloat(win.getComputedStyle(label).lineHeight),
        width: label.clientWidth || b.width, needed: b.width, overflow };
    }
    return { name, content: "", height: 0, line: 0, width: 0, needed: 0, overflow };
  }));
  return metrics.map(m => ({ ...m, fits: m.height > 0 && m.height <= m.line + 1 &&
    m.overflow <= 1 && (!Number.isFinite(m.width) || m.needed <= m.width + 1) }));
}

export async function cardFaults(p: Page) {
  const first = visible(p, "[data-t233-card]").first();
  const read = () => cards(p);
  await prove(p, first, "Look", "square card", { "border-radius": "0" }, read);
  await prove(p, first.getByRole("link", { name: "Edit", exact: true }), "Look", "tight Edit", { padding: "1px" }, read);
  const rate = (await first.locator("[data-metric=validation_error_rate]").elementHandle())!;
  const before = await metricLines(p);
  const undo = await rate.evaluateHandle((e: any) => {
    const doc = e.ownerDocument, content = doc.defaultView.getComputedStyle(e, "::before").content;
    const css = "display:inline-block!important;transition:none!important;flex:0 0 20px!important;" +
      "width:20px!important;min-width:0!important;max-width:20px!important;white-space:normal!important;word-break:break-all!important";
    if (content !== "none" && content !== "normal" && content !== '""') {
      // Only a stylesheet can target the generated label.
      const style = doc.createElement("style");
      e.setAttribute("data-t456-rate", "");
      style.textContent = "[data-builder-rows] [data-metric][data-column][data-t456-rate]::before{" + css + "}";
      doc.head.append(style);
      return () => { style.remove(); e.removeAttribute("data-t456-rate"); };
    }
    const walker = doc.createTreeWalker(e, 4);
    for (let n; (n = walker.nextNode());) if (n.data.trim() === e.getAttribute("data-column")) {
      const text = n;
      const label = doc.createElement("span");
      label.style.cssText = css;
      text.replaceWith(label);
      label.append(text);
      return () => label.replaceWith(text);
    }
    throw new Error("missing rate label");
  });
  try {
    await settle(p);
    const after = await metricLines(p);
    const red = after.find((m, i) => m.name === "Validation-error rate" && m.width === 20 && !m.fits && before[i]?.width !== 20);
    check(red, "undetected no room for rate", { before, after });
    noteBreak("Phone and computer", "no room for rate at " + p.viewportSize()!.width, "metric must fit on one line " + N(red));
  } finally {
    await undo.evaluate(restore => restore());
    await undo.dispose();
    await settle(p);
  }
}

export async function editorPlaces(p: Page) {
  await toTop(name(p));
  const bad: string[] = [];
  const controls = [name(p), button(p, /^Checks/), button(p, "Preview"), button(p, "Save")];
  const boxes = await Promise.all(controls.map(c => c.boundingBox()));
  const top = boxes[0]!;
  if (boxes.some((b, i) => !b || b.y >= top.y + top.height || b.y + b.height <= top.y ||
      (i && b.x < boxes[i - 1]!.x + boxes[i - 1]!.width - 1))) bad.push("Funnel editor title row " + N(boxes));
  const canvas = await visible(p, "iframe").first().boundingBox();
  if (!canvas || canvas.y < top.y + top.height - 1 || canvas.x < -1 || canvas.x + canvas.width > p.viewportSize()!.width + 1)
    bad.push("Canvas outside the space below the title " + N({ canvas, top }));
  return bad;
}

export async function editorFaults(p: Page) {
  const paint = await titlePaint(p);
  await prove(p, name(p), "Look", "wrong section name colour", { color: "magenta" }, () => titleBar(p, paint));
  await prove(p, name(p), "Look", "name with 1px padding", { padding: "1px" }, () => titleBar(p));
  await prove(p, name(p), "Look", "oversized section name", { "font-size": "19px" }, () => titleBar(p));
  await prove(p, name(p), "Look", "light section name", { "font-weight": "300" }, () => titleBar(p));
  await prove(p, button(p, "Save"), "Minimal", "Save below the window",
    { position: "relative", top: "200vh" }, () => titleBar(p));
  await prove(p, name(p), "Funnel editor", "name below title row",
    { position: "relative", top: "120px" }, () => editorPlaces(p));
  await prove(p, visible(p, "iframe").first(), "Canvas", "canvas past the right edge",
    { position: "relative", left: "200vw" }, () => editorPlaces(p));
}

// The long title must keep the colours and edges judged on the short title.
export const titlePaint = (p: Page) => name(p).evaluate((e: any) => {
  const c = e.ownerDocument.defaultView.getComputedStyle(e);
  return { ink: c.color, background: c.background, border: c.border, radius: c.borderRadius, padding: c.padding };
});

export async function titleBar(p: Page, reference?: Awaited<ReturnType<typeof titlePaint>>) {
  const bad: string[] = [];
  await toTop(name(p));
  if (reference) {
    const paint = await titlePaint(p);
    if (N(paint) !== N(reference)) bad.push("section title changed appearance " + N({ paint, reference }));
  }
  const { padding, family, size, weight } = await name(p).evaluate((e: any) => {
    const c = e.ownerDocument.defaultView!.getComputedStyle(e);
    return { padding: [c.paddingLeft, c.paddingRight], family: c.fontFamily, size: c.fontSize, weight: c.fontWeight };
  });
  if (padding.some(x => x !== "8px")) bad.push("name padding " + N(padding));
  if (!/^["']?Inter\b/.test(family) || size !== "13px" || weight !== "700")
    bad.push("section name must be Inter 13px bold (700) " + N({ family, size, weight }));
  for (const control of [name(p), button(p, "Save"), button(p, "Preview")]) {
    const cut = await notWhole(control);
    if (cut) bad.push(cut);
  }
  return bad;
}

export const siteName = (p: Page) => visible(p, "#setting-site_name");
export const tabNames = ["General", "Logo", "SEO", "Ads", "Social", "Newsletter", "Advanced"];
export const siteRegion: Region = { root: "main", tabs: tabNames, tabsAt: ".settings-tablist [role=tab]", panelSpacing: true };
async function savedLine(message: Locator, findings: Finding[]) {
  const offset = findings.find(f => f.rule === "Look" && /^"Saved\b.*" starts -?\d+ px beside its box$/.test(f.says));
  if (!offset) return;
  const seen = await message.evaluate((status: any) => {
    const e = status.closest("[role=alert], [role=status], .alert, .form-error") || status;
    const doc = e.ownerDocument, win = doc.defaultView;
    const visible = (el: any) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      el.getBoundingClientRect().width > 1 && el.getBoundingClientRect().height > 1;
    let up = e.previousElementSibling;
    while (up && !visible(up)) up = up.previousElementSibling;
    const boxes = "input:not([type=hidden], [type=checkbox], [type=radio], [type=button]), select, textarea";
    const field = up && (up.matches(boxes) ? up : [...up.querySelectorAll(boxes)].find(visible));
    if (!field) return;
    const range = doc.createRange(), walker = doc.createTreeWalker(e, 4);
    range.selectNodeContents(e);
    const raw = range.getBoundingClientRect().left;
    for (let n; (n = walker.nextNode());) {
      const i = n.data.indexOf("Saved");
      if (i < 0) continue;
      range.setStart(n, i);
      range.setEnd(n, i + 5);
      const words = range.getBoundingClientRect().left, box = field.getBoundingClientRect().left;
      const marks = [...e.querySelectorAll("*")].filter(el => visible(el) && !el.contains(n) && !el.closest("svg *"))
        .map(el => el.getBoundingClientRect().left).filter(x => x < words);
      const before = win.getComputedStyle(e, "::before"), style = win.getComputedStyle(e);
      if (!["none", "normal"].includes(before.content) && before.display !== "none" && before.visibility === "visible") {
        const start = e.getBoundingClientRect().left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
        marks.push(start + parseFloat(before.marginLeft));
      }
      const left = Math.min(words, ...marks);
      return { box, raw, words, mark: left < words ? left : null, before: before.content,
        rangeOffset: Math.round(raw - box), textOffset: Math.round(words - box), offset: Math.round(left - box) };
    }
  });
  if (!seen) return;
  if (seen.offset === 0) {
    findings.splice(findings.indexOf(offset), 1);
    return;
  }
  const part = seen.mark === null ? "Saved text" : "mark before Saved";
  offset.says = part + " starts " + seen.offset + " px from the box's left edge (" +
    seen.offset + " = round(" + (seen.mark ?? seen.words) + " - " + seen.box + ")), text offset " + seen.textOffset + " px " + N(seen);
}
async function tabLine(p: Page) {
  const tabs = visible(p, "main [role=tab]");
  const places = await tabs.evaluateAll((es: any[]) => es.map(e => {
    const r = e.getBoundingClientRect();
    return [e.textContent, r.top, r.bottom] as const;
  }));
  const bad = [];
  if (places.length < 2 || Math.min(...places.map(t => t[2])) <= Math.max(...places.map(t => t[1]))) bad.push("tab rows " + N(places));
  for (const tab of await tabs.all()) if (await lineCount(tab) !== 1) bad.push("wrapped tab " + await tab.innerText());
  return bad;
}
export async function siteTabs(p: Page, state: string) {
  await toTop(siteName(p));
  const bad = await withoutMessages(p, () => tabLine(p));
  for (const key of ["tagline", "site_description"]) {
    const row = await visible(p, "[data-ai-write=" + key + "]").evaluate((button: any) => {
      const parent = button.closest(".form-label-row"), label = parent.querySelector("label");
      const style = button.ownerDocument.defaultView.getComputedStyle(parent);
      const a = label.getBoundingClientRect(), b = button.getBoundingClientRect();
      return { label: label.htmlFor, wrap: style.flexWrap, beside: label.checkVisibility() && a.right <= b.left + 1 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= 1, overflow: parent.scrollWidth - parent.clientWidth };
    });
    if (row.label !== "setting-" + key || !row.beside || row.overflow > 1 || (p.viewportSize()!.width === 390 && row.wrap !== "wrap"))
      bad.push(key + " label beside Write with AI, wrapping on a phone " + N(row));
  }
  for (const tab of state ? ["General"] : tabNames) {
    await openTab(p, "main [role=tab]", tab);
    bad.push(...await survey(p, "site-" + tab + state, siteRegion));
    if (tab === "Logo") {
      const names = await visible(p, "main :is(button, [role=button], label, input[type=button]):not([role=tab], [data-action=save-settings])")
        .evaluateAll((es: any[]) => {
          const files = es.filter(e => e.control?.type === "file");
          const buttons = files.length === 2 ? files : es.filter(e => !e.matches("label") || e.control?.type === "file" || e.matches("[role=button]"));
          return buttons.map(e => (e.getAttribute("aria-label")?.trim() || e.title?.trim() ||
            e.innerText?.trim() || (e.matches("input[type=button]") ? e.value.trim() : "")).replace(/\s+/g, " "));
        });
      if (names.length < 2 || names.some(n => !n) || new Set(names).size !== names.length || twice(names).length)
        bad.push("Logo image buttons need distinct names " + N(names));
    }
  }
  if (!state) {
    await openTab(p, "main [role=tab]", "General");
    bad.unshift(...await plants(p, siteRegion));
    const tab = visible(p, "main [role=tab]").first();
    await prove(p, tab, "Layout", "one tab lower", { position: "relative", top: "100px" }, () => tabLine(p));
    await prove(p, tab, "Tabs", "one tab wraps", { "white-space": "normal", "word-break": "break-all",
      "max-width": "8px", "min-width": "0", padding: "0" }, () => tabLine(p));
  }
  return bad;
}

type Site = Awaited<ReturnType<typeof settings>>;
const saveSite = (p: Page) => visible(p, "[data-action=save-settings]");
const siteStatus = (p: Page) => visible(p, "[data-field=status_message]");
const siteError = (p: Page) => visible(p, "#settings-form-error");

async function siteFeedback(p: Page, expected: string, draft: string) {
  const errors = await siteError(p).allInnerTexts(), status = (await siteStatus(p).allInnerTexts()).filter(Boolean);
  const typed = await siteName(p).inputValue();
  const leaked = (await p.locator("body").innerText()).includes(privateError);
  const saved = expected === "Saved.";
  return !leaked && typed === draft && N(errors) === N(saved ? [] : [expected]) && N(status) === N(saved ? [expected] : [])
    ? [] : ["expected " + N({ expected, draft }) + " saw " + N({ errors, status, typed, leaked })];
}

export async function siteSaves({ p, a, refuse }: Site, lostScreen = "lost") {
  const bad: string[] = [];
  const state = async (key: string, message: Locator) => {
    bad.push(...await survey(p, "site-" + key, siteRegion, message));
    bad.push(...await withoutMessages(p, () => tabLine(p)));
  };
  const save = saveSite(p);
  const success = siteStatus(p).filter({ hasText: /^Saved\b/ });
  const error = siteError(p);
  const original = await siteName(p).inputValue();
  const reload = async (wanted: string) => {
    await p.reload();
    await settle(p);
    check(await siteName(p).inputValue() === wanted, "reloaded " + wanted, await siteName(p).inputValue());
  };
  await siteName(p).fill("{{incomplete}}");
  await save.click();
  check(!await stands(error) && !a.asked.length, "page refuses placeholders", a.asked);
  await state("invalid", error);
  await reload(original);
  await siteName(p).fill("Winter");
  a.way = "refused";
  const refusal = await pressAndHear(p, save, siteWrite, error);
  check(!refusal && !await success.count() && await siteName(p).inputValue() === "Winter" && a.asked[0]?.status === 422, "refusal keeps draft", { refusal, asked: a.asked });
  await state("refused", error);
  bad.push(...await siteFeedback(p, refused, "Winter"));
  const saved = await pressAndHear(p, save, siteWrite, success);
  check(!saved && !await error.count() && a.asked[1]?.status === 200, "save", { saved, asked: a.asked });
  await state("saved", success);
  bad.push(...await siteFeedback(p, "Saved.", "Winter"));
  await siteName(p).fill("Autumn");
  const stale = await gone(success);
  if (stale) bad.push("Saved must clear on edit: " + stale + " " + N(await siteStatus(p).allInnerTexts()));
  await reload("Winter");
  await siteName(p).fill("Spring");
  a.way = "lost";
  const lost = await pressAndHear(p, save, siteWrite, error);
  check(!lost && !await success.count() && a.asked[2]?.status === 200 && await siteName(p).inputValue() === "Spring", "lost response", { lost, asked: a.asked });
  await state(lostScreen, error);
  bad.push(...await siteFeedback(p, uncertain, "Spring"));
  await reload("Spring");
  check(a.asked.slice().length === 3, "no repeated writes", a.asked);
  // This form has no If-Match. Check the contents on a fresh read after
  // each failure instead of assuming a particular version or conflict UI.
  for (const [status, body, cut] of [[422, ""], [422, "{"], [503, "Unavailable"], [422, "{", true],
    [422, N({ error: privateError })], [422, N({ error: privateError, key: "site_name", code: "unknown" })]] as const) {
    await siteName(p).fill("Summer");
    refuse(() => new Response(body, { status, headers: {
      "content-type": "application/json", ...(cut ? { "x-test-cut": "1", "content-length": "80" } : {}),
    } }));
    const failed = await pressAndHear(p, save, siteWrite, error);
    check(!failed && !await success.count() && a.asked.at(-1)?.status === status && await siteName(p).inputValue() === "Summer",
      "failed Save keeps the draft", { status, failed, seen: await error.allInnerTexts() });
    bad.push(...(await siteFeedback(p, status === 503 ? uncertain : refused, "Summer")).map(f => N({ status, body, cut }) + " " + f));
    await reload("Spring");
  }
  return bad;
}

// A dropped PATCH never reaches the handler. A cut reply reaches it once.
// Keep the background read offline until the operator presses Save again.
export async function siteRetry({ p, a, refuse }: Site, mode: "lost" | "offline" | "correct") {
  const save = saveSite(p), error = siteError(p), bad: string[] = [];
  const requests: string[] = [];
  let retry = false, read = false, release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  p.on("response", response => {
    const url = new URL(response.url());
    if (retry && response.ok() && response.request().method() === "GET" && url.origin === EDITOR && url.pathname === "/api/admin/settings")
      read = true;
  });
  await p.route(u => u.origin === EDITOR && u.pathname === "/api/admin/settings", async route => {
    const req = route.request(), method = req.method();
    if (!retry) {
      if (method === "GET" || mode === "offline") return route.abort("internetdisconnected");
    } else {
      requests.push(method);
      if (method === "PATCH" && !read) bad.push("write before the read returned");
      if (method === "GET") {
        if (new URL(req.url()).searchParams.get("site_id") !== "east") bad.push("wrong site " + req.url());
        await held;
      }
    }
    return route.fallback();
  });
  await siteName(p).fill("April");
  if (mode === "offline") {
    const failed = p.waitForEvent("requestfailed", r => siteWrite(r.method(), new URL(r.url()).pathname));
    await Promise.all([failed, save.click()]);
    const missing = await stands(error);
    check(!missing && !a.asked.length, "offline save", { missing, writes: a.asked });
  } else {
    a.way = "lost";
    const missing = await pressAndHear(p, save, siteWrite, error);
    check(!missing && a.asked.length === 1 && a.asked[0]?.status === 200, "stored before cut", { missing, writes: a.asked });
  }
  bad.push(...await siteFeedback(p, uncertain, "April"));
  const wanted = mode === "correct" ? "May" : "April";
  if (mode === "correct") {
    await siteName(p).fill(wanted);
    refuse(() => Response.json({ error: privateError }, { status: 422 }));
  }
  retry = true;
  try {
    await save.click();
    await until(p, () => requests.length, Boolean, 3000);
    await settle(p);
    if (N(requests) !== N(["GET"])) bad.push("retry must read before writing, saw " + N(requests));
  } finally { release(); }
  if (requests[0] === "GET") await until(p, () => read, Boolean, 3000);
  if (!read) bad.push("no successful retry read");
  if (mode === "correct") {
    await until(p, () => error.allInnerTexts(), lines => lines.includes(refused), 3000);
    await settle(p);
    bad.push(...await siteFeedback(p, refused, wanted));
    if (N(requests) !== N(["GET", "PATCH"]) || a.asked.at(-1)?.status !== 422) bad.push("correcting save " + N({ requests, writes: a.asked }));
    const failed = await pressAndHear(p, save, siteWrite, siteStatus(p).filter({ hasText: /^Saved\b/ }));
    if (failed) bad.push(failed);
  }
  const remaining = await gone(error, 3000);
  if (remaining) bad.push(remaining + " " + N(await error.allInnerTexts()));
  const expected = mode === "lost" ? ["GET"] : mode === "offline" ? ["GET", "PATCH"] : ["GET", "PATCH", "PATCH"];
  if (N(requests) !== N(expected) || a.asked.at(-1)?.status !== 200 || await siteName(p).inputValue() !== wanted)
    bad.push("retry expected " + N(expected) + " saw " + N({ requests, writes: a.asked, draft: await siteName(p).inputValue() }));
  if (mode !== "lost" || (await siteStatus(p).allInnerTexts()).some(Boolean)) bad.push(...await siteFeedback(p, "Saved.", wanted));
  await p.reload();
  await settle(p);
  const stored = await siteName(p).inputValue();
  check(stored === wanted && !bad.length, "Save after " + mode, { bad, stored, wanted, requests });
}

// Watch the visible line throughout the unconfirmed interval, including while
// the form is waiting for a background read. A later error must not hide a false success.
async function watchSaved(p: Page) {
  const watcher = await p.evaluateHandle(() => {
    const doc = (globalThis as any).document;
    let shown = false;
    const observer = new (globalThis as any).MutationObserver(() => {
      for (const e of doc.querySelectorAll("[data-field=status_message]"))
        if (e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && /^Saved\b/.test(e.innerText.trim())) shown = true;
    });
    observer.observe(doc.body, { childList: true, characterData: true, subtree: true, attributes: true });
    return () => { observer.disconnect(); return shown; };
  });
  return () => watcher.evaluate(stop => stop());
}

export async function badConfirmation(s: Stage, width: number, fault: "another site" | "missing site name" | "empty body") {
  // Alter just the confirmation, keeping the real handler's other fields.
  const { p, a } = await settings({ ...s, async ask(path, init) {
    const reply = await s.ask(path, init);
    if (!siteWrite(init.method, path) || reply.status !== 200) return reply;
    if (fault === "empty body") return new Response("", { headers: { "content-type": "application/json" } });
    const data = await reply.json() as { site_id: string; updated_keys: string[] };
    if (fault === "another site") data.site_id = "west";
    else data.updated_keys = data.updated_keys.filter(key => key !== "site_name");
    return Response.json(data);
  } }, width);
  const save = saveSite(p), error = siteError(p), requests: string[] = [];
  let retry = false, failedRead = false;
  // No independent confirmation is possible, even on the next press.
  p.on("requestfailed", r => {
    const url = new URL(r.url());
    if (retry && r.method() === "GET" && url.origin === EDITOR && url.pathname === "/api/admin/settings") failedRead = true;
  });
  await p.route(u => u.origin === EDITOR && u.pathname === "/api/admin/settings", route => {
    const r = route.request();
    if (retry) requests.push(r.method() + " " + new URL(r.url()).searchParams.get("site_id"));
    return r.method() === "GET" ? route.abort("internetdisconnected") : route.fallback();
  });
  await siteName(p).fill("March");
  const sawSaved = await watchSaved(p);
  const missing = await pressAndHear(p, save, siteWrite, error.or(siteStatus(p).filter({ hasText: /^Saved\b/ })));
  const sent = JSON.parse(a.asked[0]?.body ?? "{}");
  const first = await siteFeedback(p, uncertain, "March");
  check(!missing && !first.length && a.asked.length === 1 && a.asked[0]?.status === 200 &&
    sent.site_id === "east" && sent.updates?.site_name === "March", "unconfirmed 200: " + fault, { missing, first, writes: a.asked });
  retry = true;
  await save.click();
  await until(p, () => failedRead || requests.some(r => r.startsWith("PATCH")), Boolean, 3000);
  const still = await stands(error);
  const again = await siteFeedback(p, uncertain, "March"), saved = await sawSaved();
  check(failedRead && !still && !again.length && !saved && N(requests) === N(["GET east"]) && a.asked.length === 1,
    "retry must read first and keep the draft", { still, again, saved, failedRead, requests, writes: a.asked });
}

export async function lateSave({ s, p, a }: Site) {
  const save = saveSite(p);
  const writes = () => a.asked.map(w => [w.status, JSON.parse(w.body).updates?.site_name]);
  const success = siteStatus(p).filter({ hasText: /^Saved\b/ });
  await siteName(p).fill("January");
  const sawSaved = await watchSaved(p);
  a.way = "late";
  const first = p.waitForRequest(r => siteWrite(r.method(), new URL(r.url()).pathname));
  let answered = false;
  const answer = first.then(r => r.response()).then(reply => { answered = true; return reply; });
  let design: string[];
  try {
    // Both attempts run in one browser task. A disabled button ignores the second.
    await save.evaluate((e: any) => { e.click(); e.click(); });
    await reached(p, a);
    await until(p, () => a.asked[0]?.status, Boolean);
    await siteName(p).fill("February");
    await settle(p);
    design = await survey(p, "site-pending", siteRegion);
    check(a.asked.length === 1 && a.asked[0]?.way === "late" && a.asked[0].status === 200 && !answered && !await success.count(),
      "first Save stored with its response still held", { answered, writes: a.asked, success: await success.allInnerTexts() });
  } finally { a.release(); }
  const reply = await answer;
  check(reply && reply.ok(), "first site save", reply?.status());
  await reply.finished();
  const ready = await until(p, () => save.isEnabled(), Boolean);
  const stale = await gone(success);
  const status = await siteStatus(p).allInnerTexts();
  const kept = await siteName(p).inputValue();
  const read = await s.ask("/api/admin/settings?site_id=east", { method: "GET" });
  const data = await read.json() as { settings: { key: string; value: string }[] };
  const stored = data.settings.find(row => row.key === "site_name")?.value;
  const saved = await sawSaved();
  check(ready && !stale && !saved && kept === "February" && stored === "January" && N(writes()) === N([[200, "January"]]),
    "one write, later typing stays unsaved", { ready, stale, saved, status, kept, stored, writes: a.asked });
  const said = await pressAndHear(p, save, siteWrite, success);
  const feedback = await siteFeedback(p, "Saved.", "February");
  const wanted = [[200, "January"], [200, "February"]];
  check(!said && !feedback.length && N(writes()) === N(wanted), "save the later typing once", { said, feedback, writes: a.asked });
  await p.reload();
  await settle(p);
  const reloaded = await siteName(p).inputValue();
  check(reloaded === "February" && N(writes()) === N(wanted), "later typing after reload", { reloaded, writes: a.asked });
  check(!design.length, "Site settings while saving", design);
}

async function ruleNames(root: Locator, longest: boolean, findings: Finding[] = []) {
  const wanted = longest ? [longName] : ["Winter", "No renters"];
  const rows = await root.evaluate((el: any, names) => {
    const doc = el.ownerDocument, win = doc.defaultView, range = doc.createRange();
    const seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().height > 1;
    const cells = (row: any) => [...row.cells].filter(seen);
    // Use the same text edges as the table judge. A wrapper's border can
    // start several pixels before the first letter in the Type column.
    const words = (cell: any) => {
      const walker = doc.createTreeWalker(cell, 4), nodes = [];
      for (let n; (n = walker.nextNode());) {
        if (!n.data.trim() || n.parentElement.closest("select,textarea,button,option,[data-studio-colour],[data-look-control=colour]")) continue;
        let owner = n.parentElement;
        while (owner && win.getComputedStyle(owner).display === "contents") owner = owner.parentElement;
        if (!owner || !seen(owner)) continue;
        range.selectNodeContents(n);
        nodes.push({ n, owner, rects: [...range.getClientRects()].filter(r => r.width && r.height) });
      }
      return nodes;
    };
    const result = [];
    for (const table of [...el.querySelectorAll("table")].filter(seen)) {
      const head = [...table.rows].find(r => seen(r) && r.querySelector("th"));
      const columns = head ? cells(head) : [];
      const type = columns.findIndex(c => c.innerText.trim().toLowerCase() === "type");
      for (const row of [...table.rows].filter(seen)) {
        if (row === head) continue;
        const fields = cells(row);
        const cell = fields.find(c => names.includes(c.innerText.trim())) ?? fields[type - 1];
        if (!cell) continue;
        const name = cell.innerText.trim();
        let raw = -Infinity, drawn = -Infinity, letters = 0;
        for (const { n, owner, rects } of words(cell)) {
          let left = -Infinity, right = Infinity, top = -Infinity, bottom = Infinity, end = Infinity;
          for (let up = owner; up && cell.contains(up); up = up.parentElement) {
            const s = win.getComputedStyle(up), b = up.getBoundingClientRect();
            if (s.display === "contents" || s.display === "inline") continue;
            if (s.overflowX !== "visible") {
              left = Math.max(left, b.left + parseFloat(s.borderLeftWidth));
              let edge = b.right - parseFloat(s.borderRightWidth);
              if (s.textOverflow === "ellipsis" && up.scrollWidth > up.clientWidth) {
                edge -= parseFloat(s.paddingRight);
                const ctx = doc.createElement("canvas").getContext("2d");
                ctx.font = s.font || [s.fontWeight, s.fontSize, s.fontFamily].join(" ");
                end = Math.min(end, edge - ctx.measureText("…").width);
              }
              right = Math.min(right, edge);
            }
            if (s.overflowY !== "visible") {
              top = Math.max(top, b.top + parseFloat(s.borderTopWidth));
              bottom = Math.min(bottom, b.bottom - parseFloat(s.borderBottomWidth));
            }
          }
          for (const r of rects) {
            raw = Math.max(raw, r.right);
            if (r.bottom > top && r.top < bottom && r.left < right && r.right > left)
              drawn = Math.max(drawn, Math.min(r.right, right));
          }
          // Ranges include the hidden suffix. Count complete letters on each
          // drawn line, reserving the ellipsis itself only on a cut line.
          if (names.includes(name)) for (const m of n.data.matchAll(/\p{L}/gu)) {
            range.setStart(n, m.index);
            range.setEnd(n, m.index + m[0].length);
            const b = range.getBoundingClientRect();
            const cut = rects.some(r => r.right > right && r.top < b.bottom && r.bottom > b.top);
            if (b.width && b.height && b.left >= Math.max(0, left) - 1 && b.right <= Math.min(cut ? end : Infinity, right, win.innerWidth) + 1 &&
                b.top >= top - 1 && b.bottom <= bottom + 1) letters++;
          }
        }
        let gap;
        if (fields.length === columns.length && fields[type - 1] === cell && raw > drawn && Number.isFinite(drawn)) {
          const start = Math.min(...words(fields[type]).flatMap(w => w.rects.map(r => r.left)));
          const framed = (c: any) => parseFloat(win.getComputedStyle(c).borderLeftWidth) > 0 ||
            [...c.querySelectorAll("input,select,textarea,button,[role=switch],[data-studio-colour],[data-look-control=colour]")].some(seen);
          if (Number.isFinite(start))
            gap = { head: columns[type].innerText, raw: start - raw, drawn: start - drawn, both: framed(cell) && framed(fields[type]) };
        }
        result.push({ name, letters, gap });
      }
    }
    return result;
  }, wanted);
  const bad: Finding[] = [];
  for (const { gap } of rows) if (gap) {
    // Replace only the shared reader's exact gap for this clipped name.
    const says = (px: number) => `gap before ${gap.head} is ${px}px, need 3–16px`;
    const i = findings.findIndex(f => f.rule === "Phone and computer" && f.says === says(gap.raw));
    if (i >= 0) findings.splice(i, 1);
    if (gap.drawn < 3 || gap.drawn > 16 && gap.both) bad.push({ rule: "Phone and computer", says: says(gap.drawn) });
  }
  if (root.page().viewportSize()!.width === 390) for (const name of wanted) {
    const need = longest ? 20 : name.match(/\p{L}/gu)!.length;
    const matches = rows.filter(r => r.name === name);
    if (!matches.length || matches.some(r => r.letters < need))
      bad.push({ rule: "Phone and computer", says: `need ${need} letters of "${name}", saw ` + N(rows) });
  }
  return bad;
}

async function funnelTitle(title: Locator) {
  await toTop(title);
  const text = (await title.innerText()).trim(), cut = await notWhole(title), lines = await lineCount(title);
  return text === "Funnel rules" && !cut && lines === 1 ? [] : ["whole Funnel rules title " + N({ text, cut, lines })];
}

export async function standalone(p: Page, screen: typeof screens[number], state: string) {
  const root = "[data-p16-screen=scr-" + screen + "]";
  const bad = await survey(p, screen + state, { root, panelSpacing: true, tables: screen === "funnel-offer-rules", content: "tbody tr td:nth-child(2)" });
  const selected = await visible(p, root + " select[data-picker]").evaluateAll((es: any[]) => es.map(e => e.selectedOptions[0]?.text));
  if (selected.length < 3 || (state && selected[0] !== longName)) bad.unshift("standalone choices " + N(selected));
  const choices = await visible(p, root + " .p16-choices select").evaluateAll((es: any[]) => es.map(e => {
    const style = e.ownerDocument.defaultView.getComputedStyle(e);
    return [style.fontSize, style.borderRadius, style.paddingLeft];
  }));
  if (!choices.length || choices.some(c => N(c) !== N(["11.5px", "7px", "8px"]))) bad.unshift("pickers " + N([...new Set(choices.map(c => c.join("/")))]));
  if (screen === "funnel-offer-rules") {
    const title = visible(p, root + " h1");
    bad.unshift(...await funnelTitle(title));
    if (!state) await prove(p, title, "Phone and computer", "clipped Funnel rules title",
      { "max-width": "10px", "min-width": "0", overflow: "hidden", "white-space": "nowrap" }, () => funnelTitle(title));
    const row = visible(p, root + " tbody tr").filter({ has: line(p, state ? longName : "Winter") });
    const edit = row.locator("a,button").filter({ visible: true, hasText: /^\s*Edit\s*$/ });
    if (await edit.count() !== 1) bad.unshift("missing Edit in the rule " + await p.locator(root).innerText());
    else if (p.viewportSize()!.width === 390)
      await prove(p, line(row, state ? longName : "Winter"), "Phone and computer", "rule name cut",
        { display: "inline-block", "min-width": "0", "max-width": "8px", padding: "0", overflow: "hidden",
          "white-space": "nowrap", "text-overflow": "ellipsis" },
        async () => (await ruleNames(visible(p, root), !!state)).filter(f => f.says.startsWith("need ")).map(f => f.says));
    else if (!state && p.viewportSize()!.width === 1280)
      await prove(p, edit, "Phone and computer", "Edit broken between letters",
        { display: "inline-block", width: "5px", "min-width": "0", "white-space": "normal", "word-break": "break-all" }, () => buttonWords(p, root));
  }
  return [...new Set(await buttonWords(p, root)), ...bad];
}

async function buttonWords(p: Page, root: string) {
  const bad: string[] = [];
  const buttons = visible(p, root + " :is(button, [role=button], a.btn, td a, nav a, [role=tab])");
  for (const b of await buttons.all()) {
    const text = (await b.innerText()).trim();
    if (text === "Edit" || /^\S+$/.test(text)) {
      const lines = await lineCount(b);
      if (lines !== 1) bad.push(text + " on " + lines + " lines");
    } else if (await b.evaluate((e: any) => {
      const doc = e.ownerDocument, walker = doc.createTreeWalker(e, 4);
      for (let n; (n = walker.nextNode());) for (const word of (n.textContent ?? "").matchAll(/\S+/g)) {
        const range = doc.createRange();
        range.setStart(n, word.index!);
        range.setEnd(n, word.index! + word[0].length);
        if (range.getClientRects().length > 1) return true;
      }
      return false;
    })) bad.push("word broken in " + text);
  }
  return bad;
}
