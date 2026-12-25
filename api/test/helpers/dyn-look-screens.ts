// I1, all screens (CONTRACT 28.B, B2 step 1 and B3.5): every screen of every funnel page, pop-ups too, as a visitor sees
// it: the side's own page run by the side's own page scripts in Chromium. The page is loaded once per width and led from screen
// to screen by its own engine. Messages hold numbers, tags, lg- classes and masked values only, never a name or a text.
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import type { Browser, Page } from "playwright";
import { baseTree } from "./dyn-look-base";

export type Scripts = { runtime: string; dyn: Map<string, string> };
export type Screen = { no: number; indices: number[]; popup: string | null };
export type Funnel = { no: number; key: string; was: string; now: string; screens: Screen[] };
export type Result = { drawn: number; total: number; differs: { at: string; key: string; cause: string }[]; undrawn: { at: string; why: string }[] };

/** The page scripts of one side, with the engine object reachable from the test (one property added to its debug handle). */
async function scriptsOf(src: string): Promise<Scripts> {
  const dir = mkdtempSync(join(tmpdir(), "dyn-look-screens-"));
  try {
    const outfile = join(dir, "scripts.cjs");
    await build({ outfile, bundle: true, platform: "node", format: "cjs", logLevel: "silent", stdin: { resolveDir: src, contents: `
      export { LEADGEN_RUNTIME_JS as runtime } from "./public/leadgen/runtime/engine-bundle.generated";
      export { LG_DYN_ENGINE_JS as engine, LG_DYN_ENGINE_FILE as file } from "./public/leadgen/dynamic/client/dyn-engine.generated";
      export { LG_DYN_PACKS as packs } from "./public/leadgen/dynamic/packs.generated";` } });
    const m = createRequire(import.meta.url)(outfile) as { runtime: string; engine: string; file: string; packs: Record<string, { file: string; js: string }> };
    const open = (js: string) => {
      const parts = js.split("window.__LG_ENGINE__={");
      if (parts.length !== 2) throw new Error("the page script no longer sets window.__LG_ENGINE__ once: repair helpers/dyn-look-screens.ts");
      return parts.join("window.__LG_ENGINE__={self:this,");
    };
    return { runtime: open(m.runtime), dyn: new Map([[m.file, open(m.engine)], ...Object.values(m.packs).map(p => [p.file, p.js] as [string, string])]) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
export const sideScripts = async () => ({
  was: await scriptsOf(join(await baseTree(), "api/src")), now: await scriptsOf(join(import.meta.dirname, "..", "..", "src")),
});

export type Placed = { section: string; page_id: number | null; slot_id: number | null };
/** The screens of one page, in its own order. `placed` says which sections share a page: the slots of one page show together,
 *  and every A/B candidate of a slot is shown once. A pop-up is a screen of its own. */
export function screensOf(html: string, placed: Placed[]): Screen[] {
  const config = /<script[^>]*id="lg-config"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!config) throw new Error("the page has no lg-config");
  const sections = (JSON.parse(config[1]!) as { sections: { section_public_id: string; display_mode?: string }[] }).sections;
  const rows = [...placed];
  const pages = new Map<unknown, Map<unknown, number[]>>();
  sections.forEach(({ section_public_id: id, display_mode }, i) => {
    const at = rows.findIndex(row => row.section === id);
    const row = at < 0 ? undefined : rows.splice(at, 1)[0];
    const alone = display_mode === "popup" || row === undefined;
    const page = alone ? `alone ${i}` : row.page_id ?? `alone ${i}`, slot = alone ? 0 : row.slot_id ?? `alone ${i}`;
    if (!pages.has(page)) pages.set(page, new Map());
    pages.get(page)!.set(slot, [...(pages.get(page)!.get(slot) ?? []), i]);
  });
  const screens: Omit<Screen, "no">[] = [];
  for (const slots of pages.values()) {
    const all = [...slots.values()];
    const first = sections[all[0]![0]!]!;
    for (let c = 0; c < Math.max(...all.map(s => s.length)); c++) {
      screens.push({ indices: all.map(s => s[Math.min(c, s.length - 1)]!), popup: first.display_mode === "popup" ? first.section_public_id : null });
    }
  }
  return screens.map((screen, i) => ({ no: i + 1, ...screen }));
}

// Page text (no DOM types in tsconfig). The clock stands still, animations jump to their end, repeating timers and waits over a
// second never fire: both sides are seen at rest, and no screen moves on by itself.
const STILL = `(() => {
  const RealDate = Date, now = ${Date.UTC(2026, 11, 14, 12)};
  window.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(now); } static now() { return now; } };
  sessionStorage.clear();
  let frame = 0, seed = 1, hold = false;
  performance.now = () => frame * 10000;
  Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const raf = requestAnimationFrame.bind(window), wait = setTimeout.bind(window);
  window.requestAnimationFrame = run => raf(() => hold || run(++frame * 10000));
  window.setTimeout = (run, ms = 0, ...a) => ms > 1000 || hold && ms ? 0 : wait(run, ms / 20, ...a);
  window.setInterval = () => 0;
  const rest = async () => {
    for (let i = 0; i < 2; i++) {
      await new Promise(done => raf(() => raf(() => wait(done, 15))));
      for (const a of document.getAnimations()) {
        if (hold) { a.pause(); a.currentTime = 0; continue; }
        try { a.finish(); } catch { a.pause(); a.currentTime = 0; }
      }
    }
    await new Promise(done => raf(() => wait(done, 0)));
  };
  const hash = text => { let h = 5381, g = 52711; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h = h * 33 ^ c; g = g * 31 + c | 0; }
    return (h >>> 0).toString(36) + (g >>> 0).toString(36); };
  const mask = value => value.replace(/url\\([^)]*\\)|"[^"]*"/g, m => "#" + hash(m));
  // Not read: custom properties (they come in no fixed order; what they do shows in the others) and margins (Chromium tells an
  // automatic margin as 0 or as its width by chance; what a margin does shows in the boxes).
  const styles = (el, pseudo) => { const s = getComputedStyle(el, pseudo); return Array.from(s).filter(p => !/^(--|margin-)/.test(p)).map(p => p + ":" + mask(s.getPropertyValue(p))); };
  let last = [];
  window.__screens = {
    ready: () => !!window.__LG_ENGINE__ && window.__LG_ENGINE__.self.earlyEvents === null,
    async show(screen) {
      hold = false;
      const why = await this.go(screen);
      if (why !== "the engine did not show the screen") return why;
      // A screen that moves on by itself is looked at as it opens, its timers and movements held.
      await rest();
      hold = true;
      return this.go(screen);
    },
    async go({ indices, popup }) {
      const engine = window.__LG_ENGINE__.self, dyn = window.__LG_DYN__;
      document.querySelector("dialog[data-lg-intro]")?.close();
      dyn?.actions.close_popup?.({});
      await rest();
      const at = popup === null ? indices : [0];
      engine.store.state.back_stack = at[0] ? [at[0] - 1] : [];
      engine.store.setSectionIndex(at[0]);
      engine.enterPage(null, true, true, at);
      if (popup !== null) {
        if (!dyn?.actions.open_popup) return "the page has no script that opens pop-ups";
        dyn.actions.open_popup({ section: popup });
      }
      await rest();
      for (const i of indices) {
        const el = document.querySelector('[data-lg-section][data-lg-index="' + i + '"]');
        if (!el) return "the screen is not in the page";
        if (el.checkVisibility()) continue;
        if (popup !== null) return "the pop-up did not open";
        return el.hidden ? "the engine did not show the screen" : "the screen is empty for a visitor (hidden by its own style)";
      }
      return null;
    },
    digest() {
      last = [];
      for (const el of document.querySelectorAll("body, body *")) {
        if (!el.checkVisibility()) continue;
        const box = el.getBoundingClientRect();
        const name = el.tagName + Array.from(el.classList).filter(c => /^lg-[a-z_-]+$/.test(c)).slice(0, 2).map(c => "." + c).join("");
        const own = Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.data).join("|");
        last.push([name, ["box:" + [box.x, box.y, box.width, box.height].map(Math.round).join(","),
          "text:#" + hash(own + "|" + (el.value ?? "") + "|" + (el.placeholder ?? "")),
          "picture:#" + hash(el.currentSrc || el.getAttribute("src") || ""), ...styles(el),
          ...["::before", "::after"].flatMap(p => ["none", "normal"].includes(getComputedStyle(el, p).content) ? [] : styles(el, p).map(s => p + " " + s))]]);
      }
      return last.length + " " + hash(JSON.stringify(last));
    },
    dump: () => last,
  };
})()`;
type Dump = [string, string[]][];
// Follows from another difference (a taller text moves all below it): named only when nothing else differs.
const SIZE = /^(::\w+ )?(box|width|height|inline-size|block-size|perspective-origin|transform-origin|top|right|bottom|left|inset-[\w-]+):/;

/** The first difference in a style, text or picture; else the first in size or place; else the first element. */
export function causeOf(was: Dump, now: Dump): string {
  let size = "";
  for (let i = 0; i < Math.min(was.length, now.length); i++) {
    const [name, a] = was[i]!, [other, b] = now[i]!;
    if (name !== other) return `${name} -> ${other} (another element)`;
    for (let j = 0; j < Math.max(a.length, b.length); j++) {
      if (a[j] === b[j]) continue;
      const line = `${name} ${a[j] ?? "(none)"} -> ${b[j] ?? "(none)"}`;
      if (!SIZE.test(a[j] ?? b[j]!)) return line;
      size ||= line;
    }
  }
  return was.length === now.length ? size || "same" : `elements shown ${was.length} -> ${now.length}`;
}

type Shown = { why: string | null; digest: string; dump: () => Promise<Dump> };
/** Opens one side's page; the returned function leads it to a screen. */
async function openPage(page: Page, html: string, scripts: Scripts, width: number) {
  await page.unrouteAll();
  await page.route("**/*", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/funnel") return route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
    // The visit is accepted as on the live site; every other address (pictures, fonts, counting) stays unanswered on both sides.
    if (path === "/lg/attempt") return route.fulfill({ json: { funnel_attempt_id: "att_screens", session_id: "screens" } });
    const js = /^\/lg\/runtime\/\d+\.js$/.test(path) ? scripts.runtime : scripts.dyn.get(path.replace("/lg/runtime/dyn/", ""));
    return js === undefined ? route.abort() : route.fulfill({ contentType: "text/javascript; charset=utf-8", body: js });
  });
  await page.setViewportSize({ width, height: 900 });
  await page.goto("https://funnel.invalid/funnel", { waitUntil: "load" });
  await page.waitForFunction("window.__screens.ready()", undefined, { timeout: 10_000, polling: 20 });
  return async (screen: Screen): Promise<Shown> => {
    const why = await page.evaluate(`window.__screens.show(${JSON.stringify(screen)})`) as string | null;
    return { why, digest: why === null ? await page.evaluate("window.__screens.digest()") as string : "",
      dump: () => page.evaluate("window.__screens.dump()") as Promise<Dump> };
  };
}

/** Compares every screen of every funnel at every width; goes on to the end whatever it finds. `fresh`: today's page is opened
 *  anew for every screen, BASE's not (on unchanged code this shows that going from screen to screen gives the same). */
export async function compareScreens(browser: Browser, scripts: { was: Scripts; now: Scripts }, funnels: Funnel[], widths: readonly number[],
  { lanes = 3, fresh = false } = {}): Promise<Result> {
  const result: Result = { drawn: 0, total: funnels.reduce((n, f) => n + f.screens.length, 0), differs: [], undrawn: [] };
  const queue = [...funnels];
  await Promise.all(Array.from({ length: lanes }, async () => {
    const context = await browser.newContext({ reducedMotion: "no-preference" });
    await context.addInitScript(STILL);
    try {
      for (let funnel = queue.shift(); funnel; funnel = queue.shift()) {
        const { no, key, was, now, screens } = funnel;
        const failed = new Set<number>();
        const miss = (screen: Screen, width: number, why: string) => { failed.add(screen.no); result.undrawn.push({ at: `funnel ${no} screen ${screen.no} at ${width}`, why }); };
        for (const width of widths) {
          const [a, b] = [await context.newPage(), await context.newPage()];
          const openBoth = () => Promise.all([openPage(a, was, scripts.was, width), openPage(b, now, scripts.now, width)]);
          try {
            let show = await openBoth();
            for (const [i, screen] of screens.entries()) {
              try {
                if (fresh && i) show = [show[0], await openPage(b, now, scripts.now, width)];
                const [x, y] = await Promise.all([show[0](screen), show[1](screen)]);
                if (x.why !== null && y.why !== null) { miss(screen, width, x.why); continue; }
                let cause = x.why === y.why ? null : `the screen shows on one side only (${x.why ?? y.why})`;
                if (cause === null && x.digest !== y.digest) {
                  cause = causeOf(await x.dump(), await y.dump());
                  // A screen that differs from itself between two showings proves nothing.
                  const again = await Promise.all([show[0](screen), show[1](screen)]);
                  const loose = [again[0].digest !== x.digest && "the base version", again[1].digest !== y.digest && "today's version"].filter(Boolean);
                  if (loose.length) { miss(screen, width, `it does not stand still (two showings of ${loose.join(" and of ")} differ)`); continue; }
                }
                if (cause !== null) result.differs.push({ at: `funnel ${no} screen ${screen.no} at ${width}`, key, cause });
              } catch (error) { miss(screen, width, `crash: ${(error as Error).name}`); }
            }
          } catch (error) {
            for (const screen of screens) if (!failed.has(screen.no)) miss(screen, width, `the page did not get ready (${(error as Error).name})`);
          } finally { await a.close(); await b.close(); }
        }
        result.drawn += screens.length - failed.size;
      }
    } finally { await context.close(); }
  }));
  return result;
}

/** Lines grouped by cause, the largest group first. */
export function byCause(rows: { at: string; cause: string }[]): string[] {
  const groups = new Map<string, string[]>();
  for (const { at, cause } of rows) groups.set(cause, [...(groups.get(cause) ?? []), at]);
  return [...groups].sort((a, b) => b[1].length - a[1].length).map(([cause, all]) => {
    const places = new Map<string, string[]>();
    for (const at of all) {
      const [, funnel, screen, width] = /^funnel (\d+) screen (\d+) at (\d+)$/.exec(at)!;
      places.set(`funnel ${funnel} at ${width}`, [...(places.get(`funnel ${funnel} at ${width}`) ?? []), screen!]);
    }
    return `${cause} [${all.length}]: ${[...places].map(([place, screens]) => `${place} screen ${screens.join(",")}`).join("; ")}`;
  });
}
