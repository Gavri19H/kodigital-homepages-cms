import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { EDITOR, SECTIONS, button, go, openStage, type Page, type Stage, type Locator } from "./t39-stage";
import { LISTS, labelsAndCards, world as listWorld, PLANT, ROOT } from "./dyn-t233-page";
import { world as rulesWorld } from "./dyn-t249";
import { open } from "./dyn-t290";
import { reached } from "./dyn-t343b";
import { answers, check, line, lineCount, notWhole, openAt, openTab, pressAndHear, settle, stands, toTop, withoutMessages } from "./dyn-t308-pieces";
import { breakIt, judge, labels, noteBreak, picture, twice, type Region } from "./cms-design";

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
export async function settings(s: Stage, width: number) {
  s.site("east");
  let refusal: () => Response = () => Response.json({ error: "Not saved. Try again.", key: "site_name" }, { status: 422 });
  let a!: Awaited<ReturnType<typeof answers>>;
  const p = await openAt(s, EDITOR + "/admin/settings?site_id=east", width, "#setting-site_name", async tab => {
    a = await answers(s, tab, siteWrite, () => refusal());
  });
  return { p, a, refuse: (reply: () => Response) => { refusal = reply; a.way = "refused"; } };
}
export const screens = ["funnel-offer-rules", "answer-offer-map", "connections"] as const;
export async function inspectors(width: number, full: boolean, read: (p: Page, screen: typeof screens[number]) => Promise<void>) {
  const w = await rulesWorld({ full: true });
  try {
    const { p } = await open(w, width, "offer-rules");
    if (full) {
      await w.there({ rule_name: longName });
      w.s.db.prepare("UPDATE leadgen_quotes SET quote_name=? WHERE public_id=?").run(longName, w.quote);
      w.s.db.prepare("UPDATE leadgen_funnels SET funnel_name=? WHERE quote_id=?").run(longName, w.s.rowId("leadgen_quotes", w.quote));
    }
    const start = await p.locator('a[href*="/dyn/r6-p16/scr-funnel-offer-rules"]').filter({ visible: true }).first().getAttribute("href");
    const url = new URL(start!, EDITOR);
    url.searchParams.delete("panel");
    url.searchParams.delete("embedded");
    for (const screen of screens) {
      url.pathname = "/admin/leadgen/dyn/r6-p16/scr-" + screen;
      await go(p, url.href);
      await settle(p);
      await read(p, screen);
    }
  } finally { await w.close(); }
}

export async function survey(p: Page, screen: string, region: Region, message?: Locator) {
  const root = visible(p, region.root);
  check(await root.count() === 1, screen + " visible region " + region.root, (await p.locator("body").innerText()).slice(0, 500));
  await toTop(root);
  if (message) await message.scrollIntoViewIfNeeded();
  await picture(p, "t456-" + screen);
  if (message) await toTop(root);
  const findings = message ? await withoutMessages(p, () => judge(p, region)) : await judge(p, region);
  if (message) {
    const messages = await judge(p, { root: region.root });
    for (const f of messages) if (["Look", "Words", "Controls"].includes(f.rule)) findings.push(f);
  }
  findings.push(...twice(await labels(p, region.root)));
  if (process.env.DESIGN_PICS)
    writeFileSync(join(process.env.DESIGN_PICS, `t456-${screen}-${p.viewportSize()!.width}.json`), N(findings));
  return [...new Set(findings.map(f => `Design ${f.rule} ${screen} ${p.viewportSize()!.width} ${f.says}`))];
}

async function prove(p: Page, target: Locator, rule: string, what: string, styles: Record<string, string>, read: () => Promise<string[]>) {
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

async function plants(p: Page, region: Region) {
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
  // A metric is a generated flex item. Ranges on the cell see only the value.
  const metrics = await visible(p, "[data-builder-rows] [data-metric][data-column]").evaluateAll((es: any[]) => es.map(e => {
    const s = e.ownerDocument.defaultView!.getComputedStyle(e, "::before");
    return { name: e.getAttribute("data-column"), content: s.content, height: parseFloat(s.height),
      line: parseFloat(s.lineHeight), overflow: e.scrollWidth - e.clientWidth };
  }));
  if (metrics.filter(m => m.name === "Validation-error rate").length !== q.cards.length || !q.cards.length)
    bad.push("expected one Validation-error rate per card " + N(metrics));
  for (const m of metrics) if (!(m.height > 0 && m.height <= m.line + 1) || m.overflow > 1 || m.content === "none")
    bad.push("metric must fit on one line " + N(m));
  return [...new Set(bad)];
}

export async function cardFaults(p: Page) {
  const first = visible(p, "[data-t233-card]").first();
  const read = () => cards(p);
  await prove(p, first, "Look", "square card", { "border-radius": "0" }, read);
  await prove(p, first.getByRole("link", { name: "Edit", exact: true }), "Look", "tight Edit", { padding: "1px" }, read);
  await prove(p, first.locator("[data-metric=validation_error_rate]"), "Phone and computer", "no room for rate",
    { "max-width": "20px", "flex-basis": "20px" }, read);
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
  await prove(p, name(p), "Look", "name with 1px padding", { padding: "1px" }, () => titleBar(p));
  await prove(p, button(p, "Save"), "Minimal", "Save below the window",
    { position: "relative", top: "200vh" }, () => titleBar(p));
  await prove(p, name(p), "Funnel editor", "name below title row",
    { position: "relative", top: "120px" }, () => editorPlaces(p));
  await prove(p, visible(p, "iframe").first(), "Canvas", "canvas past the right edge",
    { position: "relative", left: "200vw" }, () => editorPlaces(p));
}

export async function titleBar(p: Page) {
  const bad: string[] = [];
  await toTop(name(p));
  const padding = await name(p).evaluate((e: any) => {
    const c = e.ownerDocument.defaultView!.getComputedStyle(e);
    return [c.paddingLeft, c.paddingRight];
  });
  if (padding.some(x => x !== "8px")) bad.push("name padding " + N(padding));
  for (const control of [name(p), button(p, "Save"), button(p, "Preview")]) {
    const cut = await notWhole(control);
    if (cut) bad.push(cut);
  }
  return bad;
}

export const siteName = (p: Page) => visible(p, "#setting-site_name");
const tabNames = ["General", "Logo", "SEO", "Ads", "Social", "Newsletter", "Advanced"];
const siteRegion: Region = { root: "main", tabs: tabNames, tabsAt: ".settings-tablist [role=tab]", panelSpacing: true };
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
  for (const tab of state ? ["General"] : tabNames) {
    await openTab(p, "main [role=tab]", tab);
    bad.push(...await survey(p, "site-" + tab + state, siteRegion));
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
export async function siteSaves({ p, a, refuse }: Site) {
  const bad: string[] = [];
  const state = async (key: string, message: Locator) => {
    bad.push(...await survey(p, "site-" + key, siteRegion, message));
    bad.push(...await withoutMessages(p, () => tabLine(p)));
  };
  const save = visible(p, "[data-action=save-settings]");
  const success = visible(p, "[data-field=status_message]").filter({ hasText: /^Saved\b/ });
  const error = visible(p, "#settings-form-error");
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
  const saved = await pressAndHear(p, save, siteWrite, success);
  check(!saved && !await error.count() && a.asked[1]?.status === 200, "save", { saved, asked: a.asked });
  await state("saved", success);
  await reload("Winter");
  await siteName(p).fill("Spring");
  a.way = "lost";
  const lost = await pressAndHear(p, save, siteWrite, error);
  check(!lost && !await success.count() && a.asked[2]?.status === 200 && await siteName(p).inputValue() === "Spring", "lost response", { lost, asked: a.asked });
  await state("lost", error);
  await reload("Spring");
  check(a.asked.slice().length === 3, "no repeated writes", a.asked);
  // This form has no If-Match. Check the contents on a fresh read after
  // each failure instead of assuming a particular version or conflict UI.
  for (const [status, body] of [[422, ""], [422, "{"], [503, "Unavailable"]] as const) {
    await siteName(p).fill("Summer");
    refuse(() => new Response(body, { status }));
    const failed = await pressAndHear(p, save, siteWrite, error);
    check(!failed && !await success.count() && a.asked.at(-1)?.status === status && await siteName(p).inputValue() === "Summer",
      "failed Save keeps the draft", { status, failed, seen: await error.allInnerTexts() });
    await reload("Spring");
  }
  return bad;
}

export async function lateSave({ p, a }: Site) {
  const save = visible(p, "[data-action=save-settings]");
  const success = visible(p, "[data-field=status_message]").filter({ hasText: /^Saved\b/ });
  await siteName(p).fill("January");
  a.way = "late";
  const first = p.waitForRequest(r => siteWrite(r.method(), new URL(r.url()).pathname));
  await save.click();
  let design: string[];
  try {
    await reached(p, a);
    if (await save.isEnabled()) await save.click();
    await siteName(p).fill("February");
    await settle(p);
    design = await survey(p, "site-pending", siteRegion);
  } finally { a.release(); }
  const reply = await (await first).response();
  check(reply?.ok(), "first site save", reply?.status());
  const said = await stands(success);
  const kept = await siteName(p).inputValue();
  await p.reload();
  const stored = await siteName(p).inputValue();
  check(!said && kept === "February" && stored === "January" && a.asked.length === 1,
    "one write, later typing stays in the box", { said, kept, stored, writes: a.asked.map(w => [w.way, w.status]) });
  check(!design.length, "Site settings while saving", design);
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
    const row = visible(p, root + " tbody tr").filter({ has: line(p, state ? longName : "Winter") });
    const edit = row.locator("a,button").filter({ visible: true, hasText: /^\s*Edit\s*$/ });
    if (await edit.count() !== 1) bad.unshift("missing Edit in the rule " + await p.locator(root).innerText());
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
