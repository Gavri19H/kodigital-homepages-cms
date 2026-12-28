// T334. Share the proven pieces verbatim with T229. Only fixture content, never a look, comes from P05.
import { mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { it, expect } from "vitest";
import type { Frame, Locator, Page } from "playwright";
import { fixture } from "./dyn-look-p05-editor";
import { API, editSection, openStage, type Obj, type Stage, type Tab } from "./t39-stage";
import { go_on, THEME, tab, canvas, visitor, tapNext } from "./t41-stage";
import { saveSection } from "./dyn-look-section-save";
import { byName, check, dot, openAt, settle, writes } from "./dyn-t229-pieces";
import { focusBack } from "./dyn-t229-question";

export const FIND = process.env.T334_FIND === "1", T = { timeout: 120_000 };
export const panel = ".studio-cell-inspector", use = "Use for funnel", reset = "Use theme";
const N = JSON.stringify, pictures = () => process.env.DESIGN_PICS || process.env.HAND_PICTURES;
export async function photo(p: Tab, what: string) {
  const d = pictures();
  if (d && !p.isClosed()) {
    mkdirSync(d, { recursive: true });
    await p.screenshot({ path: d + "/" + what + "-" + p.viewportSize()!.width + ".png" });
  }
}

const sample = fixture();
function part(entry: string, id: string): Obj {
  const c = (sample.screens.find(x => x.entry === entry)!.section.content_json as Obj).components[1];
  const { type, children, choices, answer_type } = c;
  const props: Obj = {}, dyn: Obj = {};
  const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480"><rect width="800" height="480" fill="#356789"/></svg>');
  switch (entry) {
    case "part-button": return go_on(id);
    case "part-picture": props.logoMediaId = image; break;
    case "part-beforeafter": props.logoMediaId = image; dyn.compare = { right: "allparts/right.webp", left_label: "Before", right_label: "After" }; break;
    case "part-columns": props.mobile = "keep"; break;
    case "part-divider": props.variant = "line"; break;
    case "part-slides": dyn.show_as = { mode: "slides" }; break;
    case "part-foldout": dyn.show_as = { mode: "collapsible" }; break;
    case "part-sticky": dyn.stick = { to: "bottom" }; break;
    case "part-scratch": dyn.scratch = { cover: "accent" }; break;
    case "part-story": props.slides = [{ text: "First slide", time: 30 }, { text: "Second slide", time: 30 }]; break;
    case "part-in-page-progress": Object.assign(props, { step_names: ["Start", "Review", "Finish"], current_step_from: "fixed", current: 2 }); break;
    case "part-answer-toast": dyn.after_answer = { then: "message_stay", messages: { option_1: { text: "Well done" }, option_2: { text: "Done" } } }; break;
  }
  if (Object.keys(dyn).length) props.dyn = dyn;
  return { type, question_id: id, props, choices, answer_type,
    ...(answer_type && { internal_field: "field_" + id, required: false }),
    ...(children && { children: ["Overview", "More details"].map((text, i) => ({ type: "TextBlock", question_id: id + "_" + i, props: { role: i ? "body" : "heading", text } })) }) };
}

export async function setup(s: Stage, entry: string, width: number, two = false) {
  const theme = (await s.send("POST", "/themes", { name: "Harbour", ...THEME })).item.id;
  const sections: Record<string, string> = {};
  for (const id of ["second", "first", "third"]) {
    const headline = { type: "QuestionHeadline", question_id: "head_" + id, bind: "section_headline" };
    const components: Obj[] = entry === "part-headline" ? [{ ...headline, question_id: id }] : [headline, part(entry, id)];
    if (entry === "part-email") components.push(part("part-phone", "phone_" + id));
    if (id === "first" && two) components.push(part("part-email", "alternative"));
    if (entry !== "part-button") components.push(go_on("go_" + id));
    sections[id] = await s.section(id, components, { headline_text: "Finish" });
  }
  const made = await s.send("POST", "/quotes", { quote_name: "Cover", funnel_name: "East", activity: "quote_funnel", verticals: ["finance"], status: "active" });
  const quote = made.public_id ?? made.quote.public_id, east = made.funnels[0], west = await s.send("POST", "/quotes/" + quote + "/funnels", { funnel_name: "West" });
  const marker = await s.section("West", [go_on("west", "Enter West")]);
  for (const f of [east, west]) {
    await s.pages(f.variants[0].public_id, [...(f === west ? [marker] : []), ...Object.values(sections)]);
    const base = "/dyn/looks-move/" + f.public_id;
    const { token } = await s.send("GET", base + "/compare");
    if (token) await s.send("POST", base, { token });
    await s.send("PUT", "/funnels/" + f.public_id + "/theme", { theme_json: { theme_id: theme } });
  }
  await s.send("POST", "/quotes/" + quote + "/routing-rules", { rule_name: "West", priority: 1, status: "active",
    conditions_json: { groups: [{ field: "utm_source", op: "eq", value: "west" }] }, target_funnel_id: west.id });
  s.link("one", quote, "cover");
  return { s, entry, width, quote, east, west, sections, theme };
}
export type Room = Awaited<ReturnType<typeof setup>>;
export const url = (r: Room, id = "first", f = r.east) => editSection(r.sections[id]!, r.quote) + "&funnel=" + f.public_id;
export const ready = "[data-outline-current-section]";
export async function pick(p: Tab, entry: string, id: string) {
  const row = p.locator(`[data-outline-qid="${id}"] [data-outline-row]`).filter({ visible: true }).first();
  if (!await row.count()) await (await byName(p, "Layers")).click();
  await row.click();
  if (entry === "part-answer-toast") await p.locator(`[data-outline-view="${entry}"]`).filter({ visible: true }).first().click();
  await p.locator(`[data-insp-entry="${entry}"]`).filter({ visible: true }).first().waitFor();
  await tab(p, "Style");
  await settle(p);
  if (entry === "part-slides") await slidesNavigation(p);
}
// The responsive panel can replace Navigation between opening Style and
// choosing a value. Locate the live list or bar again at the point of use.
async function slidesNavigation(p: Tab, value?: string) {
  const area = p.locator(panel);
  const style = area.locator('[data-insp-tab-btn="Style"]:visible').first();
  const hasText = new RegExp("^" + (value ?? "Tabs") + "$");
  const list = area.locator("select:visible").filter({ has: p.locator("option").filter({ hasText }) });
  const button = area.locator("button:visible,[role=radio]:visible").filter({ hasText });
  for (const end = Date.now() + 10000; Date.now() < end;) {
    if (await style.getAttribute("aria-selected") !== "true") await style.click();
    await settle(p);
    if (await style.getAttribute("aria-selected") !== "true") continue;
    if (await list.count() === 1) {
      await list.scrollIntoViewIfNeeded();
      if (value) await list.selectOption({ label: value });
    } else if (await button.count() === 1) {
      await button.scrollIntoViewIfNeeded();
      if (value) await button.click();
    } else continue;
    await settle(p);
    return;
  }
  check(false, "Slides Style and Navigation", [value, await style.getAttribute("aria-selected"), await area.innerText()]);
}
export async function edit(r: Room, id = "first", before?: (p: Tab) => Promise<unknown>) {
  const p = await openAt(r.s, url(r, id), r.width, ready, before);
  await pick(p, r.entry, id);
  return p;
}
export const action = (p: Tab, name = use) => p.locator(panel + " button:visible").filter({ hasText: name === use ? /^Use for (whole )?funnel$/ : /^(Use theme|Reset to theme)$/ });
export async function expose(p: Tab, at: Locator) {
  for (let i = 0; i < 4 && !await at.isVisible(); i++) {
    const shut = at.locator("xpath=ancestor::details[not(@open)]").first().locator("xpath=./summary");
    if (!await shut.count()) break;
    await shut.click(); await settle(p);
  }
  check(await at.isVisible(), "visible " + at, await p.locator(panel).innerText());
  await at.scrollIntoViewIfNeeded(); await settle(p);
}
export function control(p: Tab, entry: string, key: string, area = "style") {
  return p.locator(`[data-insp-control="${entry}/${area}/${key}"]`).first();
}
export async function reveal(p: Tab) {
  const entry = await p.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry");
  await expose(p, control(p, entry!, "look-for-the-whole-funnel"));
  check(await action(p).count() === 1, "Use button", await p.locator(panel + " button:visible").allTextContents());
}
export function trial(name: string, entry: string, width: number, run: (r: Room) => Promise<void>) {
  it(name, T, async () => {
    const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
    const opened: Tab[] = [], open = s.open;
    s.open = async (...a) => { const p = await open(...a); opened.push(p); return p; };
    try { await run(await setup(s, entry, width, name.includes("second window"))); }
    catch (error) {
      const p = opened.reverse().find(t => !t.isClosed());
      const e = error as Error;
      const why = e.message.slice(0, 115).replace(/[^a-zA-Z0-9.-]+/g, "-");
      const file = "red-" + name.split(" ").slice(0,name.startsWith("P05") ? 1 : 2).join("-").replace(/[^a-z0-9.-]/gi, "-") + "-" + entry + "-" + why;
      if (p) await photo(p, file);
      throw new Error((e.stack?.split("\n").find(s => s.includes("dyn-t334"))?.split("/").pop() ?? "") + " " + e.message.replace(/\s+/g," "));
    } finally { await s.close(); }
  });
}

export function find(entry: string, width: number) {
  trial("Find " + entry, entry, width, async r => {
    const p = await openAt(r.s, url(r), width, ready);
    try {
      await pick(p, entry, "first");
      await reveal(p);
      check(await action(p, reset).count() === 1 && await p.locator("#lg-section-save").isVisible(), reset + " / Save", await p.locator(panel).innerText());
      if (entry === "part-button") {
        await (await byName(control(p, entry, "look"), "Outline")).click();
        await action(p).click();
        await byName(p, "Use"); await byName(p, "Cancel");
      }
    } catch (e) { await photo(p, "red-" + entry); throw e; }
  });
}

// Compare the whole logical store. Theme bytes include even the clocks and versions.
export async function themeBytes(r: Room) {
  const res = await r.s.ask(API + "/themes/" + r.theme, { method: "GET" });
  check(res.ok, "read saved theme", res.status);
  return res.text();
}
export function state(r: Room) {
  const { db } = r.s;
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as {name: string}[];
  const tables = names.filter(({ name }) => /theme/i.test(name) || /^leadgen_/.test(name));
  check(tables.length, "leadgen tables", names);
  return Object.fromEntries(tables.map(({ name }) => [name, db.prepare('SELECT * FROM "' + name + '"').all().map((row: unknown) =>
    JSON.stringify(row, (k,v) => !/theme/i.test(name) && /^(updated_at|(?:\w+_)?version)$/.test(k) ? undefined : typeof v === "bigint" ? String(v) : v)).sort()]));
}
export function unchanged(r: Room, before: ReturnType<typeof state>) {
  const after = state(r);
  const diff = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => N(after[k]) !== N(before[k]));
  check(!diff.length, "nothing stored", diff);
}
export const section = async (r: Room, id = "first") => (await r.s.send("GET", "/sections/" + r.sections[id])).content_json;
export const lookWrite = (m: string, path: string) => /^(PUT|POST|PATCH|DELETE)$/.test(m) && !/check-save|preview|compare|double-count|\/plan\b/.test(path);
export type Choice = [string, string];
export async function choose(r: Room, p: Tab, [key, value]: Choice) {
  const area = p.locator(panel);
  if (r.entry === "part-slides" && key === "navigation") return slidesNavigation(p, value);
  if (key === "cover-pattern") {
    await reveal(p);
    await (await byName(area, value)).click();
    await settle(p);
    return;
  }
  if (key === "columns-on-phones" && r.width === 1280) {
    // The phone columns do not affect a desktop grid. Choose a narrower
    // width in the Size fold there so the third tile grid differs visibly.
    const size = area.locator("details").filter({ has: p.locator("summary").filter({hasText:/^Size$/}) }).last();
    if (!await size.evaluate((e: any) => e.open)) await size.locator("summary").first().click();
    await settle(p);
    const width = size.getByText("Row width", {exact: true}).filter({visible:true}).first();
    check(await width.count(), "Grid row width", await size.innerText());
    const place = width.locator("xpath=ancestor::*[.//button[normalize-space(.)='Small']][1]");
    await (await byName(place, "Small")).click();
    await settle(p);
    return;
  }
  const row = control(p, r.entry, key);
  // Responsive controls can replace the original row entirely. Use the painted
  // choice, or its list, when that happens. Only open a fold on a visible path.
  if (!await row.isVisible()) {
    const named = area.locator("button:visible,[role=radio]:visible").filter({ hasText: new RegExp("^" + value + "$") });
    if (await named.count() === 1) { await named.click(); await settle(p); return; }
    if (key === "height" && await named.count() > 1) {
      const height = area.getByText("Height", { exact: true }).filter({ visible: true });
      const bar = height.locator("xpath=ancestor::*[.//button[normalize-space(.)='Auto']][1]");
      await byName(bar, value).then(button => button.click());
      await settle(p);
      return;
    }
    const list = area.locator("select:visible").filter({ has: p.locator("option").filter({hasText: new RegExp("^" + value + "$")}) });
    if (await list.count() === 1) { await list.selectOption({label:value}); await settle(p); return; }
  }
  if (/^(bar-colour|box-fill|cover-colour)$/.test(key)) {
    const select = area.locator("select:visible").filter({ has: p.locator("option").filter({hasText: new RegExp("^" + value + "$")}) });
    if (await select.count()) { await select.first().selectOption({label:value}); await settle(p); return; }
    const label = area.getByText(key === "bar-colour" ? "Bar colour" : key === "box-fill" ? "Box fill" : "Cover colour", {exact:true}).filter({visible:true}).first();
    await label.scrollIntoViewIfNeeded();
    const box = await label.boundingBox();
    check(box, "colour selector", key);
    await p.mouse.click(box.x + 26, box.y + box.height + 17);
    await p.keyboard.press(value[0]!);
    for (const char of value.slice(1)) await p.keyboard.press(char);
    await p.keyboard.press("Enter");
    await settle(p);
    return;
  }
  await expose(p, row);
  if (r.entry === "part-foldout" && key === "look" && value === "Plain") {
    // The plain option's caption varies. Verify the saved choice below.
    const options = row.locator("button:visible,[role=radio]:visible");
    const captions = (await options.allInnerTexts()).map(s => s.trim());
    const plain = captions.findIndex(s => /plain|no lines?|without lines?|text only/i.test(s));
    const other = captions.flatMap((s, i) => s && !/^(Cards|Lines)$/i.test(s) ? [i] : []);
    check(plain >= 0 || other.length === 1, "plain fold-out option", captions);
    await options.nth(plain >= 0 ? plain : other[0]!).click();
    await settle(p);
    return;
  }
  const b = row.locator("button,[role=radio]").filter({ visible: true, hasText: new RegExp("^" + value + "$") });
  if (/^\d+$/.test(value) && await row.locator("input:visible").count()) {
    await row.locator("input:visible").first().fill(value);
    await p.keyboard.press("Tab");
  } else if (await b.count() === 1) await b.click();
  else {
    const list = row.locator("select:visible");
    if (await list.count() === 1) await list.selectOption({ label: value });
    else {
      const menu = row.locator('button:visible,[role=combobox]:visible').first();
      check(await menu.count(), "choice " + key + " " + value, await row.innerText());
      await menu.click(); await settle(p);
      await p.getByText(value, {exact:true}).filter({visible:true}).last().click();
    }
  }
  await settle(p);
}
export async function saveStyle(r: Room, p: Tab, ...options: Choice[]) {
  const before = await themeBytes(r);
  for (const opt of options) await choose(r, p, opt);
  check(!(await dot(p, true)), "change before Save", options);
  p.setDefaultTimeout(25000);
  try { await saveSection(p); } finally { p.setDefaultTimeout(10000); }
  check(!(await dot(p, false)), "clean after Save", await p.locator("body").innerText());
  expect(await themeBytes(r)).toBe(before);
}
export async function again(r: Room, p: Tab, id = "first") {
  await p.reload();
  await p.locator(ready).first().waitFor();
  await pick(p, r.entry, id);
}
export async function ask(p: Tab) {
  await reveal(p);
  await action(p).click();
  const yes = p.getByRole("button", { name: "Use", exact: true }).filter({ visible: true });
  await yes.waitFor();
  await settle(p);
  return yes;
}
export async function cancel(r: Room, p: Tab) {
  const before = state(r), theme = await themeBytes(r), n = writes(p).length;
  const yes = await ask(p);
  await (await byName(p, "Cancel")).click();
  await yes.waitFor({ state: "hidden" });
  const focus = await focusBack(p, action(p));
  await settle(p);
  unchanged(r, before);
  expect(await themeBytes(r)).toBe(theme);
  check(!focus && writes(p).length === n, "Cancel restores focus and sends nothing", [focus, writes(p).slice(n)]);
}
export function funnelTheme(r: Room, f = r.east): Obj {
  const row = r.s.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(f.public_id) as { theme_json: string };
  return JSON.parse(row.theme_json);
}
export function elsewhere(r: Room) {
  return { west: funnelTheme(r, r.west), quote: r.s.db.prepare("SELECT * FROM leadgen_dyn_quote_settings WHERE area = 'part_looks' ORDER BY quote_id").all() };
}
export async function agree(r: Room, p: Tab, twice = false) {
  const before = await themeBytes(r), n = writes(p).length;
  const others = elsewhere(r), east = funnelTheme(r);
  const sent = p.waitForResponse(a => lookWrite(a.request().method(), new URL(a.url()).pathname), {timeout:15000});
  const press = async () => {
    if (r.entry === "part-answer-toast") {
      await reveal(p);
      const count = p.asked.length;
      await action(p).click();
      if (count !== p.asked.length) return; // the existing native toast question
      await p.getByRole("button", { name: "Use", exact: true }).click();
    } else {
      const yes = await ask(p);
      if (twice) await yes.evaluate((b: any) => { b.click(); b.click(); });
      else await yes.click();
      await yes.waitFor({ state: "hidden" });
    }
  };
  const [res] = await Promise.all([sent, press()]);
  await settle(p);
  const sentWrites = writes(p).slice(n);
  check(res.ok() && sentWrites.length === 1, "single successful press", [sentWrites.map(x => [x.path,x.status]), await p.locator(panel).innerText().then(t=>t.split("Use theme").pop()?.slice(0,140))]);
  expect(await themeBytes(r)).toBe(before);
  expect(elsewhere(r)).toEqual(others);
  if (!["part-button", "part-answer-toast"].includes(r.entry)) {
    const current = funnelTheme(r);
    check(current.theme_id === east.theme_id && Object.keys(current.part_looks?.[r.entry] ?? {}).length, "look in East beside saved theme", current);
  }
}

// The two renderers need not use identical wrappers. Compare peers within each renderer.
export const selector = (id: string) => `[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`;
export type Paint = Record<string, string | number>;
const pictured = new Set(["part-foldout", "part-story", "part-slides", "part-scratch", "part-sticky"]);
const pixels = new WeakMap<Paint, Buffer>();
async function boxPaint(at: Locator): Promise<Paint> {
  // The desktop editor shrinks a 326px box to 142px. Capture at the frame's
  // native scale so thin lines survive and the crop starts on a whole pixel.
  // Only magnify the outer frame, never resize its viewport or style the part.
  const original = await at.evaluate((el: any) => {
    const frame = el.ownerDocument.defaultView.frameElement;
    if (!frame) return;
    const outer = frame.getBoundingClientRect(), box = el.getBoundingClientRect();
    const zoom = outer.width / frame.offsetWidth;
    if (zoom >= 1) return;
    const old = frame.getAttribute("style");
    const win = frame.ownerDocument.defaultView;
    const c = win.getComputedStyle(frame);
    const [ox, oy] = c.transformOrigin.split(" ").map(parseFloat);
    const x = Math.round(outer.left + (outer.width - box.width) / 2);
    const y = Math.round(outer.top + (outer.height - box.height) / 2);
    const dx = (x - outer.left - frame.clientLeft - box.left) / zoom;
    const dy = (y - outer.top - frame.clientTop - box.top) / zoom;
    const base = new win.DOMMatrix(c.transform === "none" ? undefined : c.transform);
    const native = base.translate(dx - ox, dy - oy).scale(1 / zoom).translate(ox, oy);
    frame.style.setProperty("transform", native.toString(), "important");
    return old as string | null;
  });
  let png: Buffer;
  try {
    png = await at.screenshot({ animations: "disabled", caret: "hide", scale: "css" });
  } finally {
    if (original !== undefined) await at.evaluate((el: any, style) => {
      const frame = el.ownerDocument.defaultView.frameElement;
      if (style === null) frame.removeAttribute("style"); else frame.setAttribute("style", style);
    }, original);
  }
  const { width, height, rgba } = await at.page().evaluate(async data => {
    const w = globalThis as any;
    const bytes = w.Uint8Array.fromBase64(data);
    const image = await w.createImageBitmap(new w.Blob([bytes], { type: "image/png" }));
    const { width, height } = image;
    const ctx = new w.OffscreenCanvas(width, height).getContext("2d");
    ctx.drawImage(image, 0, 0);
    image.close();
    return { width, height, rgba: new w.Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer).toBase64() };
  }, png.toString("base64"));
  const view = { width, height, hash: createHash("sha256").update(png).digest("hex") };
  pixels.set(view, Buffer.from(rgba, "base64"));
  return view;
}
function pixelDifference(a: Paint, b: Paint) {
  const left = pixels.get(a), right = pixels.get(b);
  if (!left || !right) return;
  if (a.hash === b.hash) return 0;
  const aw = Number(a.width), ah = Number(a.height), bw = Number(b.width), bh = Number(b.height);
  if (Math.abs(aw - bw) > 1 || Math.abs(ah - bh) > 1) return 1;
  // A scaled canvas can round either edge of the clip out by one pixel.
  // Align the common rectangle and compare all four channels of every pixel.
  let best = 1;
  for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
    const w = Math.min(aw, bw - dx), h = Math.min(ah, bh - dy);
    const x0 = Math.max(0, -dx), y0 = Math.max(0, -dy);
    const count = (w - x0) * (h - y0);
    let changed = 0;
    for (let y = y0; y < h; y++) for (let x = x0; x < w; x++) {
      if (left.readUInt32LE(4 * (y * aw + x)) !== right.readUInt32LE(4 * ((y + dy) * bw + x + dx))) changed++;
    }
    best = Math.min(best, changed / count);
  }
  return best;
}
export async function paint(page: Frame | Page, id: string, entry?: string): Promise<Paint> {
  const at = page.locator(selector(id)).filter({ visible: true }).first();
  await at.waitFor({ timeout: 5000 });
  // A frame can be replaced between locating the part and reading its styles.
  // Require the same connected, painted result twice across rendering frames.
  const sample = () => at.evaluate((box: any, kind) => {
    const out: Record<string, string | number> = {};
    const win = box.ownerDocument.defaultView;
    if (!win || !box.isConnected || !win.getComputedStyle(box).fontSize) return out;
    const drawn = (el: any) => el.checkVisibility({ checkVisibilityCSS: true }) && el.getBoundingClientRect().width;
    if (kind === "part-sticky" || kind === "part-story") {
      // The bar moves with scroll and the story advances. Compare the visible
      // card and its text independently of the slide index and playback dots.
      const parts: Record<string, any> = { part: box };
      if (kind === "part-story") {
        const card = [...box.querySelectorAll("[data-lg-story-slide]")].find(drawn);
        const text = card?.querySelector("[data-lg-story-text]");
        if (!text || !drawn(text)) return out;
        parts.card = card;
        parts.text = text;
      } else {
        [...box.children].filter(el => el.hasAttribute("data-question-id") && drawn(el))
          .forEach((child, i) => { parts["child" + i] = child; });
      }
      for (const [name, el] of Object.entries(parts)) {
        const style = win.getComputedStyle(el);
        for (const key of ["backgroundColor", "backgroundImage", "border", "borderRadius", "padding"])
          out[name + "." + key] = style[key];
      }
      return out;
    }
    // Columns can have a separate positioning wrapper. Start at the common
    // painted parent of the two columns, independent of its surrounding slot.
    if (kind === "part-columns") {
      const content = [box, ...box.querySelectorAll("*")].filter(el => drawn(el) &&
        el.innerText?.includes("Overview") && el.innerText.includes("More details"));
      if (!content.length) throw new Error("Both columns expected in " + box.outerHTML);
      box = content.at(-1);
      const widths = [...box.children].filter(drawn).map(el => el.getBoundingClientRect().width);
      if (widths.length === 2) out.split = Math.round(100 * widths[0] / (widths[0] + widths[1]));
    }
    const read = (e: any, place: string) => {
      const c = win.getComputedStyle(e), k = place + "." + e.tagName + ".";
      for (const key of ["backgroundColor","backgroundImage","color","borderRadius","border","boxShadow","fontSize","fontWeight","lineHeight","textAlign","textTransform","display","gap","padding","margin","gridTemplateColumns","flexDirection","flexBasis","justifyContent","alignItems","position"]) out[k + key] = c[key];
      out[k + "width"] = e.getBoundingClientRect().width;
      out[k + "height"] = e.getBoundingClientRect().height;
      if (kind === "part-button") {
        // S0:BUTTON-OUTLINE-WORDS — inherited Outline keeps white text. Ignore
        // text colour and placement margins, still compare fill, border and radius.
        delete out[k + "color"];
        delete out[k + "margin"];
        // Even a missing border serializes with the text's currentColor.
        if (c.borderStyle === "none") out[k + "border"] = "none";
      }
      if (kind === "part-email") {
        out[k + "borderTop"] = c.borderTop;
        out[k + "borderBottom"] = c.borderBottom;
      }
      const children = (node: any): any[] => [...node.children].flatMap(child => drawn(child) ? [child] : children(child));
      children(e).forEach((child, i) => read(child, place + "." + i));
    };
    read(box, "0");
    return out;
  }, entry);
  let previous: Paint = {};
  for (let i = 0; i < 10; i++) {
    await page.evaluate("document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))");
    const now = await sample();
    if (Object.keys(now).length && isDeepStrictEqual(previous, now)) {
      if (entry === "part-sticky" || entry === "part-story") return now;
      return entry && pictured.has(entry) ? boxPaint(at) : now;
    }
    previous = now;
  }
  throw new Error("Unstable drawing of " + id + " — saw " + N(previous));
}
function difference(a: Paint, b: Paint) {
  if ((a.width !== b.width || a.height !== b.height) && (pixelDifference(a, b) ?? 1) <= 0.01) return [];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k =>
    a[k] !== b[k] && !(/\.(width|height)$/.test(k) && Math.abs(Number(a[k]) - Number(b[k])) < 1));
}
export function same(what: string, a: Paint, b: Paint) {
  const d = difference(a, b);
  check(Object.keys(a).length && !d.length, what, d.map(k => [k, a[k], b[k], ...(k === "hash" ? [pixelDifference(a,b)] : [])]));
}
export async function onCanvas(r: Room, id: string, f = r.east, variant?: string) {
  const p = await openAt(r.s, url(r, id, f) + (variant ? "&variant=" + variant : ""), r.width, ready);
  const frame = await canvas(p, r.width, selector(id));
  const view = await paint(frame, id, r.entry);
  const phone = r.entry === "part-email" ? await paint(frame, "phone_" + id) : {};
  await p.context().close();
  return { view, phone };
}
async function visit(r: Room, west = false) {
  const p = await visitor(r.s, "cover" + (west ? "?utm_source=west" : ""), r.width, { still: true });
  p.setDefaultTimeout(5000);
  if (west) {
    check(await p.getByText("Enter West", { exact: true }).count(), "West routing", await p.locator("body").innerText());
    await tapNext(p, "Enter West");
  }
  const view = await paint(p, "second", r.entry);
  const phone = r.entry === "part-email" ? await paint(p, "phone_second") : {};
  if (west) { await p.context().close(); return { view, phone }; }
  await tapNext(p);
  const first = await paint(p, "first", r.entry);
  await tapNext(p);
  const third = await paint(p, "third", r.entry);
  await p.context().close();
  return { view, phone, first, third };
}
export async function drawings(r: Room) {
  const [visitorView, first, second, third, west, other] = await Promise.all([
    visit(r), onCanvas(r, "first"), onCanvas(r, "second"), onCanvas(r, "third"),
    visit(r, true), onCanvas(r, "second", r.west)
  ]);
  return {
    canvas: { first: first.view, second: second.view, third: third.view, phone: second.phone, west: other.view },
    visitor: { first: visitorView.first!, second: visitorView.view, third: visitorView.third!, phone: visitorView.phone, west: west.view },
  };
}
type Views = Awaited<ReturnType<typeof drawings>>;
export function compare(r: Room, before: Views, after: Views) {
  for (const surface of ["canvas", "visitor"] as const) {
    const a = before[surface], b = after[surface], where = r.entry + " " + surface;
    peers(where, a, b, r.entry === "part-phone");
    if (r.entry === "part-email") same(where + " Phone unchanged", a.phone, b.phone);
    same(where + " other funnel unchanged", a.west, b.west);
  }
}
type Peers = Pick<Views["canvas"], "first" | "second" | "third">;
function peers(where: string, a: Peers, b: Peers, sameSetting = false, thirdStored = false) {
    const gives = difference(a.first, a.second), own = difference(a.third, a.second);
    check(gives.length, where + " source has a visible style", [a.first, a.second]);
    same(where + " second follows first", a.first, b.second);
    same(where + " source unchanged", a.first, b.first);
    if (sameSetting) {
      // A saved choice (e.g. Card colour) can look just like the initial
      // theme. It must still differ from the look being given to the funnel.
      check((thirdStored || own.length) && difference(a.third, a.first).length, where + " third has a distinct Look", [a.third,a.first,a.second]);
      same(where + " third keeps its own Look", a.third, b.third);
      return;
    }
    const kept = own.filter(k => a.third[k] !== a.first[k] && a.third[k] !== undefined);
    const rest = gives.filter(k => a.third[k] === a.second[k] && a.first[k] !== undefined);
    check(kept.length && kept.some(k => b.third[k] === a.third[k]), where + " third keeps own choice", kept.map(k => [k,a.third[k],b.third[k]]));
    check(rest.length && rest.some(k => b.third[k] === a.first[k]), where + " third takes rest", rest.map(k => [k,a.first[k],b.third[k]]));
}

export type PartRow = [string, string, Choice, Choice];
export function partCases(rows: PartRow[], width: number) {
  const only = process.env.T334_ONLY?.split(",");
  for (const [key, kind, give, keep] of rows) {
    const entry = "part-" + kind;
    if (only?.[0] && !only.includes(entry)) continue;
    if (FIND) { find(entry, width); continue; }
    trial(key + " " + entry + " Cancel, Use, own choice and Use theme", entry, width, async r => {
      const plain = await section(r);
      const originalThird = pictured.has(entry) ? await section(r, "third") : undefined;
      const [p, second, own] = await Promise.all([edit(r), openAt(r.s, url(r, "second"), width, ready), edit(r, "third")]);
      await Promise.all([saveStyle(r, p, give), saveStyle(r, own, keep)]);
      const stored = await section(r);
      check(N(plain) !== N(stored), "Save took the choice", stored);
      const savedThird = pictured.has(entry) ? await section(r, "third") : undefined;
      if (pictured.has(entry)) check(!isDeepStrictEqual(originalThird, savedThird), "third stored an explicit choice", savedThird);
      if (kind === "foldout") expect((await section(r, "third")).components[1].props.dyn.show_as.fold_look).toBe("plain");
      // S0:CANVAS-SKIPS-LOOKS — only the visitor draws Fold-out Cards,
      // Story Card and Scratch Stripes, even on the source part.
      const visitorOnlyStyle = ["foldout", "story", "scratch"].includes(kind);
      // Reuse the editors for the three sections. One visitor walks the same
      // three steps each time. West and the quote are checked in agree().
      const views = async () => {
        const read = async (page: Tab, id: string) => {
          // The selected part has an editor-only badge and focus corners.
          // Pick the headline instead, including after a reload restores selection.
          const headline = page.locator(`[data-outline-qid="head_${id}"] [data-outline-row]:visible`).first();
          if (width === 390 && !await headline.count()) await (await byName(page, "Layers")).click();
          await headline.click();
          await settle(page);
          const frame = await canvas(page, width, selector(id));
          if (pictured.has(entry)) {
            await page.mouse.move(0, 0);
            await settle(page);
          }
          return paint(frame, id, entry);
        };
        const [firstView, secondView, thirdView, v, west] = await Promise.all([
          read(p, "first"), read(second, "second"), read(own, "third"), visit(r),
          visitorOnlyStyle ? onCanvas(r, "second", r.west) : undefined,
        ]);
        return {
          west: west?.view,
          canvas: { first: firstView, second: secondView, third: thirdView },
          visitor: { first: v.first!, second: v.view, third: v.third! },
        };
      };
      // Start both sets of screenshots after a reload, with the same frame zoom and scroll.
      if (pictured.has(entry)) await Promise.all([p.reload(), second.reload(), own.reload()]);
      const before = await views();
      await pick(p, entry, "first");
      await cancel(r, p);
      await agree(r, p);
      await again(r, p);
      check(N(await section(r)) === N(stored), "Use leaves the part intact", await section(r));
      await reveal(p);
      const inherited = funnelTheme(r);
      await Promise.all([second.reload(), own.reload(), (async () => {
        await action(p, reset).click();
        const dirty = await dot(p, true);
        check(!dirty, "Use theme should clear the saved choices", [stored.components[1],await p.locator(panel).innerText()]);
        await saveStyle(r, p);
        await p.reload();
      })()]);
      expect(funnelTheme(r)).toEqual(inherited);
      const cleared = await section(r);
      if (pictured.has(entry)) expect(await section(r, "third")).toEqual(savedThird);
      // A cleared, empty override object contains no setting. "Keep" on
      // phones is itself a Columns look, so the reset must also remove it.
      const first = cleared.components[1];
      // These values identify the part itself and must survive clearing its look.
      if (kind === "scratch") expect(first.props.dyn.scratch.cover).toBe(plain.components[1].props.dyn.scratch.cover);
      if (kind === "sticky") expect(first.props.dyn.stick.to).toBe(plain.components[1].props.dyn.stick.to);
      if (first.design_overrides && !Object.keys(first.design_overrides).length) delete first.design_overrides;
      if (kind === "columns") delete plain.components[1].props.mobile;
      const after = await views();
      const failures: string[] = [];
      for (const surface of ["canvas", "visitor"] as const) {
        try {
          if (kind === "sticky") {
            const { first, second } = before[surface];
            check(first["part.backgroundColor"] === "rgba(0, 0, 0, 0)" && first["part.backgroundImage"] === "none" &&
              first["part.backgroundColor"] !== second["part.backgroundColor"], "Sticky " + surface + " with and without See-through", [first, second]);
          }
          if (kind === "story" && surface === "visitor") {
            const { first, second } = before.visitor;
            check(first["card.backgroundColor"] !== second["card.backgroundColor"] &&
              first["card.borderRadius"] !== second["card.borderRadius"], "Story visitor with and without Card", [first, second]);
          }
          if (surface === "canvas" && visitorOnlyStyle) {
            same(entry + " canvas second follows first", before.canvas.first, after.canvas.second);
            same(entry + " canvas West unchanged", before.west!, after.west!);
          } else peers(entry + " " + surface, before[surface], after[surface], give[0] === keep[0], savedThird !== undefined);
        }
        catch (error) { failures.push((error as Error).message); }
      }
      const changes = (a: Obj, b: Obj, path = ""): unknown[] =>
        isDeepStrictEqual(a, b) ? [] : a && b && typeof a === "object" && typeof b === "object"
          ? [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => changes(a[k], b[k], path + "." + k))
          : [[path, a, b]];
      if (!isDeepStrictEqual(cleared, plain)) failures.push("Use theme must restore content including cover and edge " + N(changes(plain,cleared)));
      if (failures.length) throw new Error(failures.map(s => s.split(" — saw ")[0]).join(", ") + " — " + failures.join(" / "));
    });
  }
}
