// T152, the CMS design (DESIGN.md): the Section editor's Pay canvas on Phone and Desktop, Full timing before Play, the bar with Layers, and
// the Section's Content and Timing, at 390 and 1280, a planted fault beside each check. Written from the page of the task and DESIGN.md.
import { afterAll, beforeAll, describe, it } from "vitest";
import { breakIt, judge, noteBreak, twice, type Finding, type Region } from "./helpers/cms-design";
import { closeBrowser } from "./helpers/dyn-t74-shop";
import { against, canvas, cutRect, edit, exact, keep, mark, nameTags, place, rect, settled, shoot, still, there, tight, timingTab, toPlans, TRIALS, visible, visit, wholePanel, type Device, type Drawing, type Frame, type Locator, type Page, type Place, type Trial } from "./helpers/dyn-t152-page";

const PAY = ["pay-phone", "pay-desktop", "pay-full-timing", "pay-phone-list", "pay-desktop-list", "pay-full-timing-list"] as const, REST = ["save-bar", "panel-section-content", "timing-refused"] as const;
const SCREENS = [...PAY, ...REST];
type Screen = typeof SCREENS[number];
const RULES = ["Layout", "Side panel", "One place", "Words", "Controls", "Look", "Canvas", "Minimal", "Phone and computer"] as const;
const TABS = ["Content", "Timing", "Show when"], CONTENT = "[data-outline-words], [data-outline-row=section] span, #lg-section-name, #lg-section-headline, iframe"; // names and words of the person's own
type See = () => Promise<string[]>;

for (const width of [390, 1280] as const) describe(`${width}px`, () => { describe("Design", () => {
  const found = Object.fromEntries(SCREENS.map(s => [s, [] as Finding[]])) as Record<Screen, Finding[]>, looked = new Set<Screen>();
  const say = (screen: Screen, rule: string, ...all: string[]) => found[screen].push(...all.map(says => ({ rule: (RULES as readonly string[]).includes(rule) ? rule : "Controls", says })));
  const button = (p: Page, name: string | RegExp) => visible(p, "button").filter({ hasText: typeof name === "string" ? exact(name) : name }).first();

  /** Layout: list, device and settings, and what stands on top. In Full timing: the settings left of the device, on a phone below it. */
  async function layout(p: Page, timing: boolean): Promise<string[]> {
    const says: string[] = [], device = await cutRect(await there("The device", visible(p, "iframe"))), panel = await rect(await there("The settings", visible(p, "[data-insp-entry]")));
    const list = timing ? null : await rect(await there("The list of parts", visible(p, ".studio-rail-tabs"))), order = width === 390 ? [...(list ? [list] : []), device, panel] : timing ? [panel, device] : [list!, device, panel];
    if (order.some((r, i) => i > 0 && (width === 390 ? order[i - 1]!.bottom > r.top + 1 : order[i - 1]!.right > r.left + 1))) says.push(`list, device and settings stand at ${JSON.stringify([list, device, panel])}`);
    const top = await visible(p, "a, button, input, span").evaluateAll((l: any[]) => l.filter(e => { const r = e.getBoundingClientRect(); return r.top + (globalThis as any).scrollY < 60; }).map(e => [e.id === "lg-section-name" ? "NAME" : "", e.hasAttribute("data-studio-status") ? "STATUS" : "", e.innerText, e.getAttribute("aria-label")].filter(Boolean).join(" ").replace(/\s+/g, " ").trim()));
    for (const [what, t] of [["Back", /‹/], ["Save", /^Save$/], ...(timing ? [["Play", /▶ ?Play/]] : [["the name", /^NAME/], ["the status", /^STATUS/], ["Checks", /^Checks/], ["Preview", /▶/]])] as [string, RegExp][]) if (!top.some(x => t.test(x))) says.push(`${what} doesn't stand on top: ${JSON.stringify(top)}`);
    return says;
  }
  const picked = async (p: Page, device: Device): Promise<string[]> => { const on = await button(p, device).evaluate((e: any) => (globalThis as any).getComputedStyle(e).backgroundColor); return on === "rgb(27, 58, 92)" ? [] : [`${device} isn't the picked one, its ground is ${on}`]; };
  async function tabsRight(p: Page): Promise<string[]> {
    const tabs = visible(p, "[data-insp-entry] > [role=tablist] > [role=tab]"), is = (await tabs.allInnerTexts()).map(t => t.trim()), tops = new Set(await tabs.evaluateAll((l: any[]) => l.map(e => Math.round(e.getBoundingClientRect().top))));
    return [...(JSON.stringify(is) === JSON.stringify(TABS) ? [] : [`tabs ${JSON.stringify(is)} instead of ${JSON.stringify(TABS)}`]), ...(tops.size === 1 ? [] : [`tabs in ${tops.size} rows`])];
  }
  /** No name twice. The switch Show belongs to the name on its own line (Title, Subtitle). */
  const onePlace = async (p: Page, root: string) => twice(await p.evaluate((css: string) => [...(globalThis as any).document.querySelectorAll(`${css} :is(label, legend, summary, .form-label)`)].filter((e: any) => e.checkVisibility()).map((e: any) => {
    const own = (x: any) => [...x.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").trim() || x.textContent.trim(), name = own(e); if (name !== "Show") return name;
    const line = [...(globalThis as any).document.querySelectorAll(`${css} :is(label, .form-label)`)].find((x: any) => x !== e && x.checkVisibility() && own(x) !== "Show" && Math.abs(x.getBoundingClientRect().top + x.getBoundingClientRect().height / 2 - e.getBoundingClientRect().top - e.getBoundingClientRect().height / 2) < 10);
    return `${line ? own(line) : ""} Show`; }).filter(Boolean) as string[], root)).map(f => f.says);
  const sideways = (p: Page): Promise<string[]> => p.evaluate(`(() => { const d = document.documentElement, x = Math.max(d.scrollWidth, document.body.scrollWidth) - innerWidth; return x > 1 ? ["the page scrolls sideways by " + x + " px"] : []; })()`) as Promise<string[]>;
  /** These things stand whole inside the window. */
  const inWindow = async (p: Page, things: [string, Locator][]): Promise<string[]> => { const says: string[] = [], { width: w, height: h } = p.viewportSize()!;
    for (const [what, item] of things) { const r = await rect(await there(what, item)); if (r.left < -1 || r.top < -1 || r.right > w + 1 || r.bottom > h + 1) says.push(`${what} doesn't stand whole in the window: ${JSON.stringify(r)}`); } return says; };

  async function own(p: Page, screen: Screen, rule: string, what: string, put: () => Promise<unknown>, back: () => Promise<unknown>, see: See) {
    const was = await see(); let red: string | undefined;
    for (let n = 0; n < 3 && !red; n++) { await put(); await still(p); red = (await see()).find(t => !was.includes(t)); await back(); await still(p); }
    if (red) noteBreak(rule, `${screen} ${width}: ${what}`, red); else say(screen, rule, `the check didn't notice: ${what}`);
  }
  const styled = (item: Locator, css: Record<string, string>) => [
    () => item.evaluate((e: any, css: any) => { e.setAttribute("data-t152-was", e.getAttribute("style") ?? ""); e.style.setProperty("transition", "none", "important"); for (const k in css) e.style.setProperty(k, css[k], "important"); }, css),
    () => item.evaluate((e: any) => { e.setAttribute("style", e.getAttribute("data-t152-was") ?? ""); e.removeAttribute("data-t152-was"); })] as const;
  interface Look { p: Page; screen: Screen; region: Region; more?: Region[]; timing?: boolean; frame: Frame; device?: Device; drawn?: () => Promise<Drawing>; visitor?: Drawing; common: () => Promise<string[]>; far: Locator }
  /** All rules at one screen as it stands now: the picture first, then every check with its planted fault. */
  async function look({ p, screen, region, more = [], timing = false, frame, device, drawn, visitor, common, far }: Look) {
    await p.mouse.move(1, p.viewportSize()!.height - 1);
    const why = await shoot(p, screen); looked.add(screen); if (why) say(screen, why.startsWith("the canvas shows") ? "Canvas" : "Look", why);
    const panel = await wholePanel(p), roots = [region, ...more];
    for (const r of roots) { for (const f of await judge(p, r)) say(screen, f.rule, f.says); say(screen, "Look", ...await tight(p, r.root)); }
    say(screen, "Layout", ...await layout(p, timing)); if (device) say(screen, "Layout", ...await picked(p, device));
    say(screen, "Side panel", ...await tabsRight(p)); say(screen, "One place", ...await onePlace(p, panel));
    say(screen, "Phone and computer", ...await sideways(p)); say(screen, "Minimal", ...await common());
    const idle = async () => (await nameTags(frame)).map(t => `nothing is pointed at or picked, and a name shows: ${JSON.stringify(t)}`); say(screen, "Canvas", ...await idle());
    if (drawn && visitor) say(screen, "Canvas", ...against(await drawn(), visitor));
    // the faults
    const add = (html: string) => `document.querySelector(${JSON.stringify(region.root)}).insertAdjacentHTML("beforeend", ${JSON.stringify(html)})`, undo = `document.querySelectorAll("[data-t152-fault]").forEach(e => e.remove())`, big = "position:static!important;display:block!important;";
    for (const [rule, what, html] of [["Words", "a label of five words", `<div data-t152-fault style="${big}"><label style="${big}">A label with five words</label></div>`], ["Controls", "a slider", `<div data-t152-fault style="${big}"><input type=range style="${big}width:80px!important;height:20px!important;opacity:1!important"></div>`],
      ["Look", "words in another font", `<div data-t152-fault style="${big}font-family:serif!important">Other font</div>`], ["Phone and computer", "words cut off", `<div data-t152-fault style="${big}width:30px!important;overflow:hidden!important;white-space:nowrap!important">Words that are cut off</div>`]] as const) {
      let red = false; for (let n = 0; n < 3 && !red; n++) red = await breakIt(p, region, rule, `${screen} ${width}: ${what}`, add(html), undo);
      if (!red) say(screen, rule, `the check didn't notice: ${what}`);
    }
    const put = (root: string, html: string) => () => p.evaluate(`document.querySelector(${JSON.stringify(root)}).insertAdjacentHTML("beforeend", ${JSON.stringify(html)})`), out = () => p.evaluate(undo);
    await own(p, screen, "One place", "a name twice", put(panel, `<div data-t152-fault style="${big}"><label>Twin</label><label>Twin</label></div>`), out, () => onePlace(p, panel));
    await own(p, screen, "Look", "a button that touches a word", put(region.root, `<div data-t152-fault style="display:flex!important;gap:0!important"><span>Word</span><button style="margin:0!important">Press</button></div>`), out, () => tight(p, region.root));
    await own(p, screen, "Phone and computer", "something wider than the page", put("body", `<div data-t152-fault style="position:absolute!important;left:0!important;top:0!important;width:3000px!important;height:4px!important"></div>`), out, () => sideways(p));
    const tablist = await mark(visible(p, "[data-insp-entry] > [role=tablist]").first(), "tabs");
    await own(p, screen, "Side panel", "a fourth tab", put(tablist, `<div data-t152-fault role=tab style="display:block!important">Extra</div>`), out, () => tabsRight(p));
    const save = p.locator(await mark(button(p, "Save"), "save")); // by its mark: hidden it is no visible button any more
    await own(p, screen, "Layout", "no Save on top", ...styled(save, { visibility: "hidden" }), () => layout(p, timing));
    await own(p, screen, "Layout", "the settings on the wrong side", ...styled(visible(p, "[data-insp-entry]").first(), { transform: "translate(-3000px, -3000px)" }), async () => { const all = await layout(p, timing); return width === 1280 && timing ? all.concat((await rect(visible(p, "[data-insp-entry]").first())).left < 0 ? ["the settings stand outside the window"] : []) : all; });
    if (device) await own(p, screen, "Layout", `${device} not the picked one`, ...styled(button(p, device), { background: "rgb(255, 255, 255)" }), () => picked(p, device));
    await own(p, screen, "Canvas", "a name on the canvas with nothing picked", () => frame.evaluate(`document.body.insertAdjacentHTML("beforeend", '<div data-t152-tag style="position:fixed!important;left:20px!important;top:20px!important;width:60px!important;height:20px!important">Name</div>')`), () => frame.evaluate(`document.querySelectorAll("[data-t152-tag]").forEach(e => e.remove())`), idle);
    if (drawn && visitor) await own(p, screen, "Canvas", "Continue 9 px lower than the visitor has it", ...styled(frame.getByRole("button", { name: "Continue" }).or(frame.getByText("Continue", { exact: true })).filter({ visible: true }).first(), { position: "relative", top: "9px" }), async () => against(await drawn(), visitor));
    await own(p, screen, "Minimal", "a common setting 3000 px lower", ...styled(far, { position: "relative", top: "3000px" }), common);
  }
  const strip = async (p: Page): Promise<Region> => ({ root: await mark(button(p, "Phone").locator("xpath=.."), "devices"), content: CONTENT });

  /** One trial: Phone and Desktop on the canvas, and Full timing before Play. */
  async function canvases(at: Place, list: boolean) {
    const by: Record<Device, Drawing> = {} as never, end = (s: string) => (s + (list ? "-list" : "")) as Screen;
    for (const [device, wide] of [["Phone", 390], ["Desktop", 1280]] as const) { const v = await visit(at, wide, wide === width ? `visitor-${list ? "list" : "cards"}` : undefined); by[device] = v.drawn; await v.close(); }
    let p = await edit(at, width);
    say(end("pay-phone"), "Layout", ...(await picked(p, "Phone")).map(t => `the canvas doesn't open on Phone: ${t}`));
    const panel = async (): Promise<Region> => ({ root: await wholePanel(p), content: CONTENT, tabs: TABS, tabsAt: "[data-insp-tab-btn]" });
    const plansWhole = (frame: Frame, device: Device): See => async () => { // the three plans and Continue stand in the device without scrolling in it
      const d = await settled(p, frame, at.plans), top = Number(await frame.evaluate(`[...document.querySelectorAll("*")].filter(e => e.checkVisibility() && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim() === "Pick a plan."))[0].getBoundingClientRect().top + scrollY`)), high = device === "Phone" ? 844 : 900, low = Math.max(...d.cards.map(c => c.box.y + c.box.h), d.go ? d.go.y + d.go.h : 9999) + top;
      return low > high ? [`the plans and Continue end at ${Math.round(low)} px, ${device} has ${high}`] : []; };
    const pay = async (screen: Screen, device: Device, timing: boolean) => {
      const { frame, box } = await canvas(p, device); await settled(p, frame, at.plans); if (!timing || width === 390) await toPlans(p, box, frame);
      if (timing) await p.evaluate("scrollTo(0, 0)");
      await look({ p, screen, region: await panel(), more: [await strip(p)], timing, frame, device, drawn: () => settled(p, frame, at.plans), visitor: by[device], common: plansWhole(frame, device), far: frame.getByText("Continue", { exact: true }).filter({ visible: true }).first() });
    };
    await pay(end("pay-phone"), "Phone", false); await pay(end("pay-desktop"), "Desktop", false);
    await p.context().close(); p = await edit(at, width);
    await (await timingTab(p)).click(); await there("Play in the timing window", button(p, /^\s*▶\s*Play\s*$/));
    await pay(end("pay-full-timing"), width === 390 ? "Phone" : "Desktop", true);
    await p.context().close();
  }
  /** The bar with Layers, the Section's Content and its Timing. */
  async function used(at: Place) {
    const p = await edit(at, width), { frame } = await canvas(p); await settled(p, frame, at.plans);
    const top = async (item: Locator) => { await item.evaluate((e: any) => e.scrollIntoView({ block: "start" })); await still(p); };
    await p.evaluate("scrollTo(0, 0)");
    const rail: Region = { root: await mark(visible(p, ".studio-rail-tabs").first().locator("xpath=.."), "rail"), content: CONTENT }, bar: Region = { root: ".studio-topbar", content: CONTENT, fits: true };
    await look({ p, screen: "save-bar", region: rail, more: [bar], frame, far: button(p, "Save"), common: () => inWindow(p, [["Section", visible(p, "[data-outline-row=section]").first()], ["Preview", button(p, /▶/)], ["Checks", button(p, /^\s*Checks/)], ["Save", button(p, "Save")]]) });
    const settings = async (screen: Screen, things: [string, Locator][]) => {
      const root = await wholePanel(p); await top(visible(p, "[data-insp-entry]").first());
      await look({ p, screen, region: { root, content: CONTENT, tabs: TABS, tabsAt: "[data-insp-tab-btn]" }, frame, far: things.at(-1)![1], common: async () => { // counted from the top of the panel: at 390 it stands below the canvas
        const from = (await rect(visible(p, "[data-insp-entry]").first())).top, room = width === 390 ? 844 : 900 - (await rect(visible(p, ".studio-topbar").first())).bottom, says: string[] = [];
        for (const [what, item] of things) { const end = (await rect(await there(what, item))).bottom - from; if (end > room) says.push(`${what} ends ${Math.round(end)} px under the panel's top, the window has ${Math.round(room)}`); } return says; } });
    };
    const named = (t: string) => visible(p, "[data-insp-entry] :is(label, legend, .form-label)").filter({ hasText: exact(t) }).first();
    await settings("panel-section-content", [["Title", named("Title")], ["Show as", named("Show as")]]);
    const link = await timingTab(p); await settings("timing-refused", [["Open full timing", link]]);
    await p.context().close();
  }

  beforeAll(async () => {
    const walks: [string, Screen[], Trial, (at: Place) => Promise<void>][] = [["Cards", [...PAY.slice(0, 3)], TRIALS["Cards, the theme's own is List"], at => canvases(at, false)], ["List", [...PAY.slice(3)], TRIALS.List, at => canvases(at, true)], ["the used screens", [...REST], TRIALS["Cards, the theme's own is List"], used]];
    for (const [name, screens, trial, walk] of walks) {
      let at: Place | undefined;
      try { at = await place(trial); await walk(at); }
      catch (error) { const says = `the walk ‘${name}’ stopped: ${String(error).slice(0, 1500)}`; for (const s of screens) if (!looked.has(s)) for (const rule of RULES) say(s, rule, says); else say(s, "Controls", `after the picture ${says}`); }
      finally { await at?.shop.close(); }
    }
    keep(`FOUND-${width}.md`, SCREENS.map(x => `## ${x}\n${[...new Set(found[x].map(f => `- ${f.rule}: ${f.says}`))].join("\n") || "- nothing"}`).join("\n\n") + "\n");
  }, 420_000);
  afterAll(closeBrowser);

  for (const screen of SCREENS) for (const rule of RULES) it(`Design ${rule} ${screen} ${width}`, () => {
    const all = [...new Set(found[screen].filter(f => f.rule === rule).map(f => f.says))];
    if (!looked.has(screen) && !all.length) all.push("no picture was made");
    if (all.length) throw new Error(`${rule} ${screen} ${width} — ${JSON.stringify(all)}`);
  });
}); });
