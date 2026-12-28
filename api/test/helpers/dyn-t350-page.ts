import { mkdirSync } from "node:fs";
import { it, expect } from "vitest";
import type { Locator, Page } from "playwright";
import { breakIt, judge, noteBreak, picture, twice, type Region } from "./cms-design";
import { notWhole, toTop } from "./dyn-t229-pieces";
import { API, editSection, openStage, type Obj, type Stage, type Tab } from "./t39-stage";
import { go_on, THEME, tab } from "./t41-stage";
import { saveSection } from "./dyn-look-section-save";
import { byName, check, dot, openAt, settle, writes } from "./dyn-t229-pieces";
export const FIND = process.env.T350_FIND === "1", T = { timeout: 120_000 };
export const panel = ".studio-cell-inspector", use = "Use for funnel", reset = "Use theme";
const N = JSON.stringify, pictures = () => process.env.DESIGN_PICS || process.env.HAND_PICTURES;
export async function photo(p: Page, what: string) {
  const d = pictures();
  if (d && !p.isClosed()) {
    mkdirSync(d, { recursive: true });
    await p.screenshot({ path: d + "/" + what + "-" + p.viewportSize()!.width + ".png" });
  }
}

export async function setup(s: Stage, entry: string, width: number) {
  const theme = (await s.send("POST", "/themes", { name: "Harbour", ...THEME })).item.id;
  const sections: Record<string, string> = {};
  for (const id of ["second", "first", "third"]) {
    const headline = { type: "QuestionHeadline", question_id: "head_" + id, bind: "section_headline" };
    const components = [headline, go_on(id)];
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
  await p.locator(`[data-insp-entry="${entry}"]`).filter({ visible: true }).first().waitFor();
  await tab(p, "Style");
  await settle(p);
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
// The editor draws its canvas several times while it opens, and each drawing replaces every element in it.
// Count the page's own requests until their answers are used: a drawing is an answer, painted at once.
const countRequests = `if (window === top && location.pathname.startsWith("/admin/")) {
  const send = window.fetch;
  window.t350Open = 0;
  window.fetch = function () {
    let over = false, read = false;
    const end = () => setTimeout(() => { if (!over) { over = true; window.t350Open--; } });
    window.t350Open++;
    return send.apply(this, arguments).then(r => {
      for (const how of ["json", "text"]) {
        const own = r[how].bind(r);
        r[how] = () => { read = true; const p = own(); p.then(end, end); return p; };
      }
      setTimeout(() => { if (!read) end(); });
      return r;
    }, e => { end(); throw e; });
  };
}`;
// The last drawing is done when the preview's own button is on again, no request is open and no drawing waits.
// flushCanvas is the editor's own call: it starts a waiting drawing now, and that opens a request.
async function drawn(p: Page) {
  await p.waitForFunction(() => {
    const w = globalThis as any, d = w.document;
    if (w.t350Open === undefined || !d.querySelector("#lg-studio-canvas-frame")) return true;
    if (w.t350Open || d.querySelector("[data-preview-open]")?.disabled) return false;
    w.__LG_INSPECTOR__.studio.flushCanvas();
    return !w.t350Open;
  }, undefined, { timeout: 20000 });
  await settle(p);
}
export function trial(name: string, entry: string, width: number, run: (r: Room) => Promise<void>) {
  it(name, T, async () => {
    const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
    const opened: Tab[] = [], open = s.open;
    s.open = async (...a) => { const p = await open(...a); opened.push(p); await p.addInitScript(countRequests); return p; };
    try { await run(await setup(s, entry, width)); }
    catch (error) {
      const p = opened.reverse().find(t => !t.isClosed());
      const e = error as Error;
      const why = e.message.slice(0, 115).replace(/[^a-zA-Z0-9.-]+/g, "-");
      const file = "red-" + name.split(" ").slice(0,name.startsWith("P05") ? 1 : 2).join("-").replace(/[^a-z0-9.-]/gi, "-") + "-" + entry + "-" + why;
      if (p) await photo(p, file);
      throw new Error((e.stack?.split("\n").find(s => s.includes("dyn-t350"))?.split("/").pop() ?? "") + " " + e.message.replace(/\s+/g," "));
    } finally { await s.close(); }
  });
}

export async function themeBytes(r: Room) {
  const res = await r.s.ask(API + "/themes/" + r.theme, { method: "GET" });
  check(res.ok, "read saved theme", res.status);
  return res.text();
}
export const section = async (r: Room, id = "first") => (await r.s.send("GET", "/sections/" + r.sections[id])).content_json;
export const lookWrite = (m: string, path: string) => /^(PUT|POST|PATCH|DELETE)$/.test(m) && !/check-save|preview|compare|double-count|\/plan\b/.test(path);
export type Choice = [string, string];
export async function choose(r: Room, p: Tab, [key, value]: Choice) {
  const area = p.locator(panel);
  const row = control(p, r.entry, key);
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

// Inspect the element that paints the letters. A wrapper can have different ink.
export const white = "rgb(255, 255, 255)", clear = "rgba(0, 0, 0, 0)";
export async function sample(button: Locator) {
  // The Themes phone disallows scripts. Wait in the host, then read synchronously.
  await drawn(button.page());
  return button.evaluate((e: any) => {
    const d = e.ownerDocument, w = d.defaultView;
    for (const a of e.getAnimations({ subtree: true })) if (a instanceof w.CSSTransition) a.finish();
    const walker = d.createTreeWalker(e, 4);
    let label;
    for (let n; (n = walker.nextNode());) {
      if (!n.data.trim() || n.parentElement.closest("svg,[aria-hidden=true]")) continue;
      const range = d.createRange();
      range.selectNodeContents(n);
      if (range.getBoundingClientRect().width && w.getComputedStyle(n.parentElement).visibility === "visible") {
        label = n.parentElement;
        break;
      }
    }
    if (!label) throw new Error("No letters on " + e.outerHTML);
    const c = w.getComputedStyle(e), ink = w.getComputedStyle(label).color;
    const layers: string[] = [];
    for (let at = label; at; at = at.parentElement) {
      const style = w.getComputedStyle(at);
      if (style.display === "contents") continue;
      if (style.backgroundImage !== "none") throw new Error("Unknown ground " + style.backgroundImage);
      layers.push(style.backgroundColor);
      if (style.backgroundColor.startsWith("rgb(")) break;
    }
    return { label: String(label.innerText).trim(), ink: String(ink), layers, fill: String(c.backgroundColor),
      border: String(c.borderTopColor), size: String(c.borderTopWidth), style: String(c.borderTopStyle),
      hover: Boolean(e.matches(":hover")) };
  });
}
type Paint = Awaited<ReturnType<typeof sample>>;
function contrast(x: Paint) {
  const channels = (s: string) => s.match(/[\d.]+/g)!.map(Number);
  const mix = (back: number[], front: number[]) => back.map((b, i) => b + (front[i]! - b) * (front[3] ?? 1));
  const ground = x.layers.map(channels).reduceRight(mix, [255,255,255]);
  const light = (rgb: number[]) => rgb.reduce((s, v, i) => s + [0.2126, 0.7152, 0.0722][i]! *
    (v <= 10 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4), .05);
  const ratio = light(mix(ground, channels(x.ink))) / light(ground);
  return Math.max(ratio, 1 / ratio);
}
type Look = "outline" | "pinned" | "filled" | "answer" | "unchanged";
function readable(x: Paint, look: Look, ink?: string, scaled = false) {
  // An explicit colour must survive even on a low-contrast Solid hover.
  if (!x.label || (!ink && contrast(x) < 4.5)) return false;
  // The Themes phone scales the frame to whole device pixels.
  const framed = scaled ? parseFloat(x.size) > 0 : x.size === "2px";
  if (look === "outline" || look === "pinned") {
    // A pinned button can paint the page ground over the scrolling content.
    const ground = x.fill === clear || (look === "pinned" && x.fill === white);
    return ground && framed && x.style === "solid" && x.border !== clear && x.ink === (ink ?? x.border);
  }
  if (look === "filled") return x.fill !== clear && x.ink === (ink ?? white);
  if (look === "answer") return x.size === "2px" && x.style === "solid";
  return true;
}
export async function inspect(b: Locator, where: string, look: Look, ink?: string, scaledPhone = false) {
  const p = b.page();
  await drawn(p);
  await b.waitFor({ state: "visible", timeout: 7000 });
  await b.scrollIntoViewIfNeeded();
  const paints: Paint[] = [];
  for (const over of scaledPhone ? [false] : [false, true]) {
    if (over) await b.hover({ force: true });
    else await p.mouse.move(1, 1);
    let x = await sample(b);
    // At phone scale a pinned button sits at the far end of the scrolling
    // canvas. Reposition the real pointer after scrolling and scaling finish.
    if (over && !x.hover) {
      if (look === "pinned") {
        await b.evaluate((e: any) => e.ownerDocument.defaultView.frameElement?.scrollIntoView({ block: "end", behavior: "instant" }));
      }
      await b.evaluate((e: any) => e.scrollIntoView({ block: "center", behavior: "instant" }));
      for (let i = 0; i < 8 && !x.hover; i++) {
        await settle(p);
        const point = await b.evaluate((e: any) => {
          const r = e.getBoundingClientRect(), w = e.ownerDocument.defaultView;
          const frame = w.frameElement?.getBoundingClientRect();
          return {
            x: (frame?.x ?? 0) + (r.x + r.width / 2) * ((frame?.width ?? w.innerWidth) / w.innerWidth),
            y: (frame?.y ?? 0) + (r.y + r.height / 2) * ((frame?.height ?? w.innerHeight) / w.innerHeight)
          };
        });
        await p.mouse.move(point.x, point.y);
        x = await sample(b);
      }
      if (!x.hover) await photo(p, "missed-hover-" + where);
    }
    const seen = N({ where, look, over, ...x, contrast: +contrast(x).toFixed(3) });
    console.log("T350", seen);
    expect.soft(readable(x, look, ink, scaledPhone) && x.hover === over, seen).toBe(true);
    paints.push(x);
  }
  return paints;
}
export async function breakInk(b: Locator) {
  const label = b.locator(".lg-btn-label:visible").first();
  const was = await label.getAttribute("style");
  await label.evaluate((e: any) => e.style.setProperty("color", "white", "important"));
  const broken = await sample(b);
  if (was === null) await label.evaluate(e => e.removeAttribute("style"));
  else await label.evaluate((e, s) => e.setAttribute("style", s), was);
  check(broken.ink === white && !readable(broken, "outline"), "white label must fail", broken);
}

// Keep each measurement and its counterexample together, on this page alone.
export function design(p: Tab, screen: string) {
  const width = p.viewportSize()!.width;
  const where = screen + " " + width;
  const report = (rule: string, faults: unknown[]) => {
    const name = "Design " + rule + " " + where;
    console.log(name, N(faults));
    expect.soft(N(faults), name).toBe("[]");
  };
  async function prove(rule: string, at: Locator, fault: string, css: string, read: () => Promise<string[]>) {
    const before = await read();
    report(rule, before);
    const el = (await at.elementHandle())!;
    const old = await el.getAttribute("style");
    try {
      await el.evaluate((e: any, style) => {
        e.style.cssText += ";transition:none!important;" + style;
      }, css);
      await settle(p);
      const red = (await read()).filter(x => !before.includes(x));
      if (red.length) noteBreak(rule, where + " " + fault, N(red));
      else report(rule, ["missed " + fault]);
    } finally {
      await el.evaluate((e, was) => was === null ? e.removeAttribute("style") : e.setAttribute("style", was), old);
      await settle(p);
    }
  }
  async function shell(list: Locator, frame: Locator, side: Locator, tabs: Locator, common: Locator) {
    const section = screen === "panel-ask-look";
    await toTop(common);
    const head = p.locator(section ? "[data-studio-topbar]" : ".lg-editor-head").filter({visible:true}).first();
    const misplaced = "position:relative!important;left:2200px!important;top:2200px!important";
    if (section) await photo(p, "panel-layout");
    await prove("Layout", frame, "phone moved out of the middle", misplaced, async () => {
      const [a,b,c] = await Promise.all([list, frame, side].map(x => x.boundingBox()));
      // At 390 the iframe is taller than the visible phone. Account for
      // every clipping ancestor up to the scrolling page.
      const clip = await frame.evaluate((e: any) => {
        const w = e.ownerDocument.defaultView;
        const boxes: { bottom: number; scroll: number }[] = [];
        for (let up = e.parentElement; up && up !== e.ownerDocument.body; up = up.parentElement) {
          if (w.getComputedStyle(up).overflowY === "visible") continue;
          boxes.push({ bottom: up.getBoundingClientRect().bottom, scroll: up.scrollTop });
        }
        return { boxes, page: w.scrollY };
      });
      const bottom = b && Math.min(b.y + b.height, ...clip.boxes.map(box => box.bottom));
      const ordered = a && b && c && (width === 1280 ? a.x + a.width <= b.x + 1 && b.x + b.width <= c.x + 1
        : bottom && a.y + a.height <= b.y + 1 && b.y < bottom && bottom <= c.y + 1);
      const bar = await head.innerText();
      const words = await head.evaluate((e: any) => [e.innerText, ...[...e.querySelectorAll("a, button")].filter(x => x.checkVisibility())
        .map(x => [x.title,x.getAttribute("aria-label")].join(" "))].join(" "));
      const name = section ? await head.locator("#lg-section-name:visible").inputValue() : "";
      const wanted = section ? [/Active/i, /Checks/, /Sections|Back|‹/, /Preview|▶/, /Save/] :
        [/Cover/, /Active/i, /Funnels|Back|‹/, /Preview|▶/, /Publish/, /Save/];
      const missing = wanted.filter(re => !re.test(words)).map(String);
      if (section && name !== "first") missing.push("section name first, saw " + name);
      return ordered && !missing.length ? [] : [N({ a,b,c,clip,bar,words,missing })];
    });
    const names = section ? ["Content","Style","Animation","Show when"] : ["Screens","Look","Logic","Data","Launch"];
    await prove(section ? "Side panel" : "Funnel editor", tabs.last(), "last tab drops", "position:relative!important;top:38px!important", async () => {
      const visible = await tabs.evaluateAll((es: any[]) => es.map(e => [e.innerText.trim(), e.getBoundingClientRect().top]));
      return N(visible.map(v => v[0])) === N(names) && visible.every(v => Math.abs(v[1]-visible[0]![1]) < 1) ? [] : [N(visible)];
    });
    await prove("Minimal", common, "common setting below window", misplaced, async () => {
      if (width === 1280) return [await notWhole(common)].filter(Boolean);
      const a = await side.boundingBox(), b = await common.boundingBox();
      return a && b && b.y + b.height - a.y <= 844 && b.x + b.width <= 391 ? [] : [N({a,b})];
    });
  }
  async function match(b: Locator, visitor: Locator) {
    const surface = (x: Paint) => [x.label,x.ink,x.fill,x.border,x.size,x.style];
    const want = surface(await sample(visitor));
    await prove("Canvas", b, "different frame colour", "border:5px solid magenta!important", async () => {
      const got = surface(await sample(b));
      return N(got) === N(want) ? [] : [N({want,got})];
    });
  }
  async function measure(region: Region, settings: Locator, key: string) {
    await picture(p, screen);
    const seen = await judge(p, region);
    for (const [rule, what, html] of [
      ["Words","a five word label","<label>Fill in this name here</label>"],
      ["Controls","a slider","<input type=range>"],
      ["Look","magenta ink","<span style='color:#ff00ff!important'>Wrong ink</span>"],
      ["Phone and computer","a cut button","<button style='display:block!important;overflow:hidden!important;width:4px!important;max-width:4px!important;white-space:nowrap!important;padding:0!important'>Clipped button</button>"]
    ] as const) {
      report(rule, seen.filter(f => f.rule === rule));
      const put = `(()=>{const e=document.createElement("div");e.id="t350-fault";e.style.cssText="position:fixed!important;top:2px!important;left:2px!important;z-index:99999!important;display:block!important";e.innerHTML=${N(html)};document.querySelector(${N(region.root)}).append(e)})()`;
      if (!await breakIt(p, region, rule, where + " " + what, put, 'document.getElementById("t350-fault").remove()'))
        report(rule, ["missed " + what]);
    }
    for (const f of seen) if (!["Words","Controls","Look","Phone and computer"].includes(f.rule)) report(f.rule, [f]);
    const read = async () => twice(await settings.evaluateAll((es: any[], k) => es.map(e => e.getAttribute(k) || e.innerText.trim()), key));
    const original = await read();
    report("One place", original);
    await settings.first().evaluate((e: any) => {
      const copy = e.cloneNode(true);
      copy.id = "t350-copy";
      e.after(copy);
    });
    const extra = (await read()).filter(f => !original.some(o => f.says === o.says));
    await p.locator("#t350-copy").evaluate(e => e.remove());
    if (extra.length) noteBreak("One place", where + " duplicate setting", N(extra));
    else report("One place", ["missed duplicate setting"]);
  }
  return { shell, match, measure };
}
