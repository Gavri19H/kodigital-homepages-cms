// T156: the way to the two sections of the order, the readings of Layers and of the canvas, and the stand-in that holds
// the drawings of the edit canvas. Written from the order page alone, set-up taken over from dyn-t118-lake.
import { exactWait } from "./page-ready";
import type { Locator, Route } from "playwright";
import { SECTIONS, editSection, openStage, type Obj, type Stage } from "./t39-stage";
import { go_on, type Tab } from "./t41-stage";

export type Width = 390 | 1280;
export type Kind = "new" | "stored";
export const TITLE = "Along the lake", PAUSE = "Along", OLD = "Hill";
export const frame = "#lg-studio-canvas-frame", heading = "#lg-section-headline";
export const panel = '[data-insp-entry="section-settings"]';
export const nameTags = "[data-canvas-name],[data-container-chip],.studio-container-chip,[data-part-tag],[data-canvas-tag],[data-part-chip]";

export function check(ok: unknown, what: string, saw: unknown): asserts ok {
  if (!ok) throw Error(what + ": " + JSON.stringify(saw));
}
export const stable = `(async () => {
  await document.fonts.ready;
  const f = document.querySelector("${frame}");
  if (f?.contentDocument) await f.contentDocument.fonts.ready;
  for (const doc of [document, f?.contentDocument]) if (doc)
    for (const a of doc.getAnimations()) if (a instanceof doc.defaultView.CSSTransition) a.finish();
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
})()`;

/** Goes into the page as text. `rest` = what the canvas draws beside the Title; what is left over are the copies of the Title. */
export const READ = `window.t156 ??= {
  rest: [], log: [],
  words(s) { return (s ?? "").replace(/\\s+/g, " ").trim(); },
  drawn(raw) {
    const doc = document.querySelector("${frame}")?.contentDocument;
    if (!doc?.body || doc.readyState !== "complete") return null;
    const by = new Map(), walk = doc.createTreeWalker(doc.body, 4);
    while (walk.nextNode()) {
      const n = walk.currentNode, e = n.parentElement;
      if (!n.data.trim() || e.closest("script,style,noscript,[data-lg-editor-only],${nameTags}")) continue;
      if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const r = doc.createRange(); r.selectNodeContents(n);
      if (!(r.getBoundingClientRect().width > 0)) continue;
      by.set(e, (by.get(e) ?? "") + n.data);
    }
    return raw ? [...by.keys()] : [...by.values()].map(this.words);
  },
  titles() {
    const all = this.drawn(); if (!all) return null;
    const left = [...this.rest];
    return all.filter(t => { const i = left.indexOf(t); if (i < 0) return true; left.splice(i, 1); return false; });
  },
  layers() {
    return [...document.querySelectorAll("[data-outline-row]")].filter(r => r.checkVisibility() && this.words(r.querySelector("b")?.textContent) === "Title")
      .map(r => this.words(r.querySelector("[data-outline-words]")?.textContent));
  },
  now() { return { layers: this.layers(), canvas: this.titles() }; },
  watch() {
    const from = performance.now(); let last = "";
    const tick = () => { const n = this.now(), s = JSON.stringify(n); if (s !== last) { last = s; this.log.push({ ms: Math.round(performance.now() - from), ...n }); } requestAnimationFrame(tick); };
    tick();
  },
  async after(typed) {
    const next = () => new Promise(r => requestAnimationFrame(r)), want = this.words(typed), start = performance.now();
    while (this.layers().join("|") !== want && performance.now() - start < 1000) await next();
    const shown = performance.now(); let n = this.now();
    while (JSON.stringify(n.canvas) !== JSON.stringify([want]) && performance.now() - shown < 90) { await next(); n = this.now(); }
    return { typed, ...n };
  },
};`;
export type Seen = { layers: string[]; canvas: string[] | null };
export const now = (page: Tab) => page.evaluate(`{ ${READ} window.t156.now() }`) as Promise<Seen>;

/** The stored section of the order: first page of a local dynamic funnel. */
export async function inlet(stage: Stage) {
  const id = await stage.section("Inlet", [{ type: "QuestionHeadline", question_id: "heading", bind: "section_headline" }, go_on("next")],
    { activity: "Sample", vertical: "Sample", headline_text: OLD });
  const made = await stage.send("POST", "/quotes", { quote_name: "Inlet walk", funnel_name: "Inlet walk", activity: "Sample", verticals: ["Sample"], status: "active" });
  const quote = String(made.public_id ?? made.quote.public_id), first = made.funnels[0];
  await stage.pages(first.variants[0].public_id, [id]);
  const move = "/dyn/looks-move/" + first.public_id, { token } = await stage.send("GET", move + "/compare");
  await stage.send("POST", move, { token });
  stage.link("one", quote, "inlet");
  return { id, quote };
}
export const newStage = () => openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });

async function choose(page: Tab, id: string) {
  await page.waitForFunction(`[...(document.querySelector("${id}")?.options ?? [])].some(o => o.value === "Sample")`, undefined, { timeout: 8000 });
  const list = page.locator(id), bar = list.locator("xpath=following-sibling::*[1][@data-choice-bar]");
  if (await bar.isVisible()) await bar.getByRole("button", { name: "Sample", exact: true }).click();
  else await list.selectOption("Sample");
  check(await list.inputValue() === "Sample", "SET-UP: " + id + " keeps Sample", await list.inputValue());
}

export type Open = { page: Tab; kind: Kind; width: Width; title: Locator; opened: string };
export async function openSection(stage: Stage, width: Width, kind: Kind, stored: { id: string; quote: string }): Promise<Open> {
  const page = await stage.open(width, width === 390 ? 844 : 900) as Tab, wide = width === 1280;
  await page.addInitScript(cutReader);
  await page.goto(kind === "new" ? SECTIONS + "/new" : editSection(stored.id, stored.quote));
  const title = page.locator(heading), section = page.locator("[data-outline-current-section]").first();
  await section.waitFor();
  const opened = (await page.locator('[data-canvas-switch][aria-pressed="true"]').allInnerTexts()).join();
  if (!await title.isVisible()) await section.click();
  if (!await title.isVisible()) await page.locator(`${panel} [data-insp-tab-btn="Content"]`).click();
  if (kind === "new") {
    await page.locator("#lg-section-name").fill("Shore");
    await page.locator("#lg-section-name").press("Tab");
    await choose(page, "#lg-section-activity");
    await choose(page, "#lg-section-vertical");
  }
  if (wide) await page.locator('[data-canvas-switch="desktop"]').click();
  // A new section starts with two empty parts, Title and Subtitle: its canvas has no words yet. There the wait is for the finished drawing holding both parts.
  const starts = `["Title", "Subtitle"].every(n => [...document.querySelectorAll("[data-outline-row]")].some(r => r.checkVisibility() && window.t156.words(r.querySelector("b")?.textContent) === n))
    && ["QuestionHeadline", "Subheadline"].every(n => document.querySelector("${frame}").contentDocument.querySelector('[data-component-type="' + n + '"]'))`;
  await page.waitForFunction(`(() => { ${READ}
    const d = window.t156.drawn(), w = document.querySelector("${frame}")?.contentWindow?.innerWidth;
    return !!d && (w >= 900) === ${wide} && (${kind === "new" ? starts : `d.includes("Continue") && d.includes("${OLD}")`}); })()`, undefined, { timeout: 10000 })
    .catch(async e => { throw Error("SET-UP: canvas not drawn: " + JSON.stringify(await page.evaluate(`{ ${READ} [window.t156.drawn(), document.querySelector("${frame}")?.contentWindow?.innerWidth] }`)) + e); });
  await page.waitForTimeout(700); // the canvas may draw itself once more after the last choice
  await page.evaluate(stable);
  await page.evaluate(`{ ${READ} const d = window.t156.drawn(); if (${kind === "stored"}) d.splice(d.indexOf("${OLD}"), 1); window.t156.rest = d; }`);
  const start = await now(page);
  check(await title.inputValue() === (kind === "new" ? "" : OLD) && start.layers.length === 1 && start.canvas?.join() === (kind === "new" ? "" : OLD),
    "SET-UP: one Title row, and the canvas as stored", { start, box: await title.inputValue(), drawn: await page.evaluate("window.t156.drawn()"), rows: await page.locator("[data-outline-row]").allInnerTexts() });
  return { page, kind, width, title, opened };
}

// A reply that breaks off halfway: the head and half the body arrive, then the stream fails, as on a lost line. The browser sends nothing again.
function cutReader() {
  const win = globalThis as any, real = win.fetch.bind(win);
  win.t156cuts = 0;
  win.fetch = async (...args: any[]) => {
    const reply = await real(...args);
    if (!reply.headers.has("x-t156-cut")) return reply;
    const half = new Uint8Array(await reply.arrayBuffer());
    let sent = false;
    return new win.Response(new win.ReadableStream({ pull(c: any) {
      if (!sent) { sent = true; c.enqueue(half); } else { win.t156cuts++; c.error(new TypeError("network error")); }
    } }, { highWaterMark: 0 }), { status: reply.status, headers: reply.headers });
  };
}

export type Held = { title: string; state: "held" | "answered" | "cut" | "given up by the page"; go: (cut?: boolean) => Promise<void> };
/** Holds every drawing the edit canvas asks for from now on (its body names picture_quote and no runtime). */
export async function holdDrawings(page: Tab, stage: Stage) {
  const held: Held[] = [], gone = new Set<unknown>();
  let free = false;
  page.on("requestfailed", r => gone.add(r));
  await page.route(u => u.pathname.endsWith("/sections/preview"), async (route: Route) => {
    const request = route.request(), text = request.postData() ?? "{}", body = JSON.parse(text) as Obj;
    if (free || !("picture_quote" in body) || "runtime" in body) return route.fallback();
    let open!: (cut: boolean) => void;
    const wait = new Promise<boolean>(r => { open = r; });
    const one: Held = { title: text.includes(`"${TITLE}"`) ? TITLE : text.includes(`"${PAUSE}"`) ? PAUSE : String(body.headline ?? body.headline_text ?? "?"), state: "held",
      go: async (cut = false) => {
        if (one.state !== "held") return;
        if (gone.has(request)) { one.state = "given up by the page"; open(false); return; }
        const done = page.waitForEvent("requestfinished", { predicate: r => r === request, timeout: 8000 }).catch(() => null);
        one.state = cut ? "cut" : "answered"; open(cut); await done;
        await page.waitForTimeout(300); await page.evaluate(stable);
      } };
    held.push(one);
    if (!await wait) return route.fallback().catch(() => {});
    const u = new URL(request.url()), reply = await stage.ask(u.pathname + u.search, { method: "POST", headers: { "content-type": "application/json" }, body: text });
    const whole = Buffer.from(await reply.arrayBuffer());
    return route.fulfill({ status: 200, headers: { "content-type": "application/json", "x-t156-cut": "1" }, body: whole.subarray(0, whole.length >> 1) }).catch(() => {});
  });
  return { held, asked: () => held.map(h => ({ title: h.title, state: h.state })), stop: () => { free = true; } };
}
export async function until(what: () => boolean, ms: number) {
  for (const end = Date.now() + ms; Date.now() < end;) { if (what()) return true; await new Promise(r => setTimeout(r, 40)); }
  return false;
}
/** Types letter by letter; after each one: what Layers and the canvas show, read in the same moment. */
export async function typeOut(page: Tab, words: string, before = "") {
  const steps: (Seen & { typed: string })[] = [];
  let typed = before;
  for (const letter of words) {
    const next = Date.now() + 100;
    typed += letter;
    await page.keyboard.press(letter === " " ? "Space" : letter);
    steps.push(await page.evaluate(`window.t156.after(${JSON.stringify(typed)})`) as Seen & { typed: string });
    await exactWait(page, Math.max(0, next - Date.now()));
  }
  return steps;
}
export const watch = (page: Tab) => page.evaluate(`{ ${READ} window.t156.watch(); }`);
export const seenAll = (page: Tab) => page.evaluate("window.t156.log") as Promise<(Seen & { ms: number })[]>;
