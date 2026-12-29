// T323, test B: a pop-up that opens as a sheet, from the press in Screen settings to the visitor's page, and what is stored.
// The stage (editor, visitor, database) is t02-nothing-lost.ts; new here: the pop-up's funnel, the four rows, and the sheet watched while it moves.
import type { Locator, Page } from "playwright";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { settle } from "./dyn-t247-pieces";
import { leaving, questions, watched } from "./dyn-t323-asked";
import { EDITOR, openKit, VISITOR, type Obj } from "./t02-nothing-lost";

export const WIDTHS = [390, 1280] as const;
export const PANEL = "[data-insp-entry=screen-settings]";
export type Time = "backdrop_ms" | "enter_ms" | "exit_ms";
export const ROW = { font: "sheet-font", backdrop_ms: "backdrop-fade", enter_ms: "sheet-slides-up", exit_ms: "sheet-slides-down" } as const;
export const NAME: Record<Time, string> = { backdrop_ms: "Backdrop fade", enter_ms: "Sheet slides up", exit_ms: "Sheet slides down" };
const nap = (ms: number) => new Promise(r => setTimeout(r, ms));
export const vis = (at: Page | Locator, css: string) => at.locator(css).filter({ visible: true });
export async function until<V>(read: () => Promise<V>, right: (v: V) => boolean, ms = 6000): Promise<V> {
  for (const end = Date.now() + ms; ;) { const v = await read(); if (right(v) || Date.now() > end) return v; await nap(80); }
}

/** One case: every check is one printed line, and the case fails at its end with all that was wrong. */
export class Case {
  wrong: string[] = [];
  constructor(readonly name: string, readonly width: number) {}
  say(what: string, wanted: unknown, saw: unknown, ok: boolean) {
    const s = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);
    const text = `${what} ${this.width} | wanted ${s(wanted)} | saw ${s(saw)}`;
    process.stdout.write(`T323 | ${this.name} | ${ok ? text + " | ok" : "WRONG: " + text}\n`);
    if (!ok) this.wrong.push(text);
  }
  same(what: string, wanted: unknown, saw: unknown) { this.say(what, wanted, saw, JSON.stringify(wanted) === JSON.stringify(saw)); }
  note(what: string, saw: unknown) { process.stdout.write(`T323 | ${this.name} | PRINTED ${what} ${this.width} | ${typeof saw === "string" ? saw : JSON.stringify(saw)}\n`); }
  end() { this.wrong.push(...questions()); if (this.wrong.length) throw new Error(`${this.wrong.length} wrong:\n${this.wrong.join("\n")}`); }
}

type Kit = Awaited<ReturnType<typeof openKit>>;
export interface Place { id: string; funnel: string; variant: string; start: string; popup: string }
/** What a visitor sees of one opening and one closing. Times in ms; `ran` is the real movement, first to last frame that differs. */
export interface Seen {
  shape: string; font: string[]; files: string[];
  open: { sheet: number; shade: number; sheetRan: number; shadeRan: number };
  close: { sheet: number; shade: number; sheetRan: number; shadeRan: number; gone: number };
}
export interface Box { value: string; words: string; invalid: boolean }

const THEME = { roles: { brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } };

export class Sheet {
  pages = new Set<Page>();
  made = 0;
  constructor(readonly kit: Kit, readonly width: number) {}
  static async start(width: number) { return new Sheet(await openKit({ hasTouch: width === 390 }), width); }
  press = (l: Locator) => this.width === 390 ? l.tap() : l.click();
  async done() { for (const p of this.pages) await p.context().close().catch(() => {}); this.pages.clear(); }

  /** A funnel of two screens; the button of the first opens the pop-up, whose rule asks for `shape`. */
  async place({ shape = "sheet" as string | null, sheet = null as Obj | null, theme = null as Obj | null } = {}): Promise<Place> {
    const n = ++this.made, k = this.kit;
    const next = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
    const title = { type: "QuestionHeadline", question_id: "title", bind: "section_headline" };
    const popup = String((await k.send("POST", "/sections", { section_name: `Sheet ${n}`, activity: "quote_funnel", vertical: "life", headline_text: "Special offer", status: "active",
      display_mode: "popup", continue_mode: "button", ...(sheet && { dyn: { popup_sheet: sheet } }),
      content_json: { components: [title, { type: "TextBlock", question_id: "words", props: { role: "body", text: "Words in the sheet" } }, next] } })).public_id);
    const q = await k.quote(`Funnel ${n}`, [
      { headline: "Start", parts: [title, { type: "ContinueButton", question_id: "opens", props: { label: "Show offer", dyn: { button_action: { do: "popup_open", popup } } } }] },
      { headline: "After", parts: [title, next] }]);
    await k.send("PUT", `/dyn/l7/settings?quote=${q.id}`, { rules: [{ id: "offer", popup, trigger: { kind: "manual" }, where: [q.sections[0]], once: false, ...(shape && { shape }) }] });
    if (theme) {
      const id = String((await k.send("POST", "/themes", { name: `Theme ${n}`, ...THEME })).item.id);
      await k.send("PATCH", `/themes/${id}`, { dyn: { popups: theme } });
      await k.send("PUT", `/funnels/${q.funnel}/theme`, { theme_json: { theme_id: id } });
    }
    return { id: q.id, funnel: q.funnel, variant: q.variant, start: q.sections[0]!, popup };
  }

  /* ---------- what is stored ---------- */
  private json(v: unknown): unknown { try { return typeof v === "string" && /^[[{]/.test(v) ? JSON.parse(v) : v; } catch { return v; } }
  /** Every popup_sheet of the section's own row, with the column it stands in. */
  stored(p: Place): { at: string; value: Obj }[] {
    const row = this.kit.database.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(p.popup) as Obj, out: { at: string; value: Obj }[] = [];
    const walk = (v: unknown, at: string) => { if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
      if (k === "popup_sheet") out.push({ at: `${at}.${k}`, value: x as Obj }); else walk(x, `${at}.${k}`); } };
    for (const [k, v] of Object.entries(row)) walk(this.json(v), k);
    return out;
  }
  /** One key as stored; "twice" when it stands in more than one place. */
  value(p: Place, key: string): unknown { const all = this.stored(p).filter(s => s.value && key in s.value); return all.length > 1 ? "twice: " + all.map(s => s.at) : all[0]?.value[key] ?? null; }
  /** The row without its sheet and without times and counts of saving: only the press may change it. */
  rest(p: Place): string {
    const row = { ...(this.kit.database.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(p.popup) as Obj) };
    for (const k of Object.keys(row)) if (/updated|version|revision|hash|etag|saved/.test(k)) delete row[k]; else row[k] = this.json(row[k]);
    const drop = (v: any): any => Array.isArray(v) ? v.map(drop) : v && typeof v === "object"
      ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== "popup_sheet").map(([k, x]) => [k, drop(x)]).filter(([k, x]) => !(k === "dyn" && (x == null || !Object.keys(x as Obj).length)))) : v;
    const out = drop(row); for (const k of Object.keys(out)) if (/dyn/.test(k) && (out[k] == null || out[k] === "" || !Object.keys(out[k]).length)) delete out[k];
    return JSON.stringify(out);
  }
  /** Places outside the section's row that hold a popup_sheet (copies made by publishing are printed, not judged). */
  elsewhere(): string[] {
    const db = this.kit.database, out: string[] = [];
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Obj[]) if (name !== "leadgen_sections")
      for (const row of db.prepare(`SELECT * FROM "${name}"`).all() as Obj[]) for (const [k, v] of Object.entries(row)) if (typeof v === "string" && v.includes("popup_sheet")) out.push(`${name}.${k}`);
    return [...new Set(out)];
  }

  /* ---------- the editor ---------- */
  async editor(p: Place): Promise<Page> {
    const page = watched(await this.kit.open(this.width, this.width === 390 ? 844 : 900)); this.pages.add(page);
    await page.context().route("**/lg/runtime/lgfonts/**", async r => { // the editor's own fonts
      const res = await leadgenPublicRouter.request(new URL(r.request().url()).pathname, undefined, { ...this.kit.env, EDGE_INNER: "1" } as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
      await r.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
    });
    await this.load(page, p); return page;
  }
  async load(page: Page, p: Place) {
    await leaving(page, () => page.goto("about:blank")); await page.goto(`${EDITOR}/admin/leadgen/sections/${p.popup}/edit`);
    await vis(page, "[data-outline-row=part]").first().waitFor(); await page.waitForTimeout(1200); await this.settings(page);
  }
  /** Screen settings, tab Look, by the way a person takes. */
  async settings(page: Page) {
    await this.press(vis(page, ".builder-menu summary").first()); await page.waitForTimeout(300);
    await this.press(page.getByText("Funnel screens", { exact: true }).filter({ visible: true }).first()); await page.waitForTimeout(500);
    const row = vis(page, "[data-insp-screen=screen-settings]");
    if (!await row.count()) await this.press(vis(page, "summary").filter({ hasText: "Flow and screens" }).first());
    await row.first().waitFor(); await this.press(row.first()); await vis(page, PANEL).first().waitFor(); await page.waitForTimeout(900);
    const look = vis(page, `${PANEL} [role=tab]`).filter({ hasText: /^\s*Look\s*$/ });
    if (await look.count() && await look.first().getAttribute("aria-selected") !== "true") { await this.press(look.first()); await page.waitForTimeout(400); }
  }
  /** The row of one setting, its folds opened; null when it isn't there. */
  async row(page: Page, key: keyof typeof ROW, root = PANEL): Promise<Locator | null> {
    const all = page.locator(`${root} [data-insp-control$="${ROW[key]}"]`), seen = all.filter({ visible: true });
    for (let i = 0; i < 4 && !await seen.count() && await all.count(); i++) {
      const heads = all.first().locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true });
      if (!await heads.count()) break; await this.press(heads.first()); await settle(page);
    }
    return await seen.count() ? seen.first() : null;
  }
  async need(page: Page, key: keyof typeof ROW): Promise<Locator> { const r = await this.row(page, key); if (!r) throw new Error(`the row ${ROW[key]} isn't in sight in Screen settings`); return r; }
  async box(page: Page, key: Time): Promise<Box> {
    const row = await this.need(page, key), input = row.locator("input").first();
    return { value: await input.inputValue(), invalid: await input.evaluate((e: any) => e.getAttribute("aria-invalid") === "true" || !e.checkValidity()),
      words: await page.evaluate(`[...document.querySelectorAll("${PANEL} .form-error, ${PANEL} [role=alert], [data-studio-topbar] [role=alert], [data-studio-topbar] [role=status], .toast, [role=dialog]")].filter(e => e.checkVisibility()).map(e => e.innerText.trim()).filter(Boolean).join(" / ").slice(0, 300)`) as string };
  }
  /** Types as a person does and leaves the box. */
  async type(page: Page, key: Time, text: string) {
    const input = (await this.need(page, key)).locator("input").first();
    await input.click(); await page.keyboard.press("Control+A"); await page.keyboard.press("Delete"); if (text) await page.keyboard.type(text);
    await page.keyboard.press("Tab"); await page.waitForTimeout(500);
  }
  async choose(page: Page, name: string) {
    const row = await this.need(page, "font"), list = row.locator("select").first();
    if (await list.count()) await list.selectOption({ label: name }); else await this.press(row.locator("button, [role=radio], label").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first());
    await page.waitForTimeout(500);
  }
  async font(page: Page): Promise<string> {
    const row = await this.need(page, "font");
    return row.evaluate((r: any) => { const s = r.querySelector("select"); if (s) return s.selectedOptions[0]?.textContent.trim() ?? "";
      return [...r.querySelectorAll("button, [role=radio], input:checked")].filter((e: any) => e.matches("[aria-pressed=true], [aria-checked=true], [aria-selected=true], .active, .is-active, :checked")).map((e: any) => (e.innerText || e.closest("label")?.innerText || "").trim()).join("+"); });
  }
  /** The menu that holds this button, opened by what a person presses for it (T338's way): "" when the button is in sight then. */
  async openMenu(page: Page, way: "undo" | "redo"): Promise<string> {
    for (const b of await page.locator(`[data-studio-act="${way}"]`).all()) {
      const opener = await b.evaluateHandle((b: any) => {
        for (let e = b.parentElement; e; e = e.parentElement) {
          const at = e.tagName === "DETAILS" ? !e.open && e.querySelector(":scope > summary")
            : !e.checkVisibility() && (e.id && b.ownerDocument.querySelector(`[aria-controls="${e.id}"],[popovertarget="${e.id}"]`) || e.previousElementSibling?.matches("button") && e.previousElementSibling);
          if (at && at.checkVisibility()) return at;
        }
        return null;
      });
      const at = opener.asElement(); if (!at) continue;
      await at.click(); await settle(page); if (await b.isVisible()) return "";
    }
    return "no button in sight, no menu that shows it";
  }
  /** Undo or Redo: the button in sight, else the menu's line, else the keys. `ok` is false when none of the three did it. `read` reads the row. */
  async step(page: Page, way: "undo" | "redo", read: () => Promise<string>): Promise<{ ok: boolean; how: string }> {
    const back = async () => { if (!await vis(page, PANEL).count()) await this.settings(page); };
    const b = vis(page, `[data-studio-act="${way}"]`).first(), inSight = await b.count() > 0, was = await read();
    let no = inSight ? "" : await this.openMenu(page, way);
    if (!no && await b.isDisabled()) no = "its button is grey";
    if (!no) { await this.press(b); await settle(page); await page.waitForTimeout(700); await back(); return { ok: true, how: inSight ? "the button in sight" : "the menu's line" }; }
    await page.evaluate("document.activeElement?.blur()");
    const keys = way === "undo" ? "Control+z" : "Control+Shift+z"; await page.keyboard.press(keys); await settle(page);
    for (const end = Date.now() + 3000; Date.now() < end; await page.waitForTimeout(200)) { await back(); if (await read() !== was) return { ok: true, how: `the keys ${keys} (${no})` }; }
    return { ok: false, how: `${no}; ${keys} changed nothing` };
  }
  /** Undo, then Redo, each judged by what the row shows. */
  async undoRedo(page: Page, c: Case, first: string, now: string, read: () => Promise<string>) {
    for (const [way, want] of [["undo", first], ["redo", now]] as const) {
      const did = await this.step(page, way, read); c.say(`${way}: can be done`, "button, menu or keys", did.how, did.ok); c.same(`${way}: the row shows`, want, await read());
    }
  }
  /** Save, "Save for all" when asked. The status, or null when nothing was sent within `ms`. */
  async save(page: Page, p: Place, ms = 12_000): Promise<number | null> {
    const button = vis(page, "#lg-section-save").first(); if (await button.isDisabled()) return null;
    await page.evaluate("window.beforeSave = true");
    const came = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().split("?")[0]!.endsWith(`/sections/${p.popup}`), { timeout: ms }).catch(() => null);
    const all = vis(page, "button").filter({ hasText: /^\s*Save for all\s*$/ });
    await this.press(button); await Promise.race([came, all.first().waitFor({ timeout: ms - 500 }).then(() => this.press(all.first()), () => null)]);
    const res = await came;
    if (res?.ok()) await until(() => page.evaluate("!window.beforeSave && document.readyState==='complete' && document.querySelector('#lg-section-save')?.disabled === true").catch(() => false), v => v === true, 15_000);
    await page.waitForTimeout(300); return res?.status() ?? null;
  }
  /** The canvas once it stands still for 700 ms: the first font of each text in the pop-up. */
  async canvas(page: Page): Promise<string[]> {
    const read = () => page.evaluate(`(() => { const f = [...document.querySelectorAll("iframe")].find(e => e.id === "lg-studio-canvas-frame" || e.name === "lg-studio-canvas-frame"), d = f?.contentDocument; if (!d) return ["no canvas"];
      const w = d.createTreeWalker(d.body, 4), out = new Set(); for (let n; (n = w.nextNode());) if (/Special offer|Words in the sheet|^\\s*Continue\\s*$/.test(n.data) && n.parentElement.checkVisibility()) out.add(n.data.trim() + ": " + d.defaultView.getComputedStyle(n.parentElement).fontFamily.split(",")[0].replace(/["']/g, "")); return [...out].sort(); })()`) as Promise<string[]>;
    let last = JSON.stringify(await read()), since = Date.now();
    for (const end = Date.now() + 12_000; Date.now() < end && Date.now() - since < 700;) { await nap(100); const now = JSON.stringify(await read()); if (now !== last) { last = now; since = Date.now(); } }
    return JSON.parse(last);
  }

  /* ---------- the visitor ---------- */
  async visit(p: Place, less = false): Promise<Seen> {
    this.kit.live(p); const page = watched(await this.kit.open(this.width, this.width === 390 ? 844 : 900)), files: string[] = [];
    page.on("request", r => { if (/lgfonts|\.woff2?/.test(r.url())) files.push(r.url().split("/").pop()!.split("?")[0]!); });
    try {
      if (less) await page.emulateMedia({ reducedMotion: "reduce" });
      const answer = await page.goto(VISITOR + "/lg"); if (answer?.status() !== 200) throw new Error(`the visitor's page answers ${answer?.status()}`);
      const button = vis(page, "button, a").filter({ hasText: /^\s*Show offer\s*$/ }).first(); await button.waitFor(); await settle(page); await page.waitForTimeout(300);
      // Watches from the press on, frame by frame: place of the sheet, opacity of the shade, and the durations the browser computed.
      await page.evaluate(`window.t323 = () => { const frames = [], t0 = performance.now(); let on = true; const ms = s => Math.max(...String(s || "0s").split(",").map(x => parseFloat(x) * (/ms/.test(x) ? 1 : 1000)));
        const step = () => { const host = document.querySelector(".lg-dyn-popup-host"), sheet = host?.querySelector(":scope > [data-lg-section]"), shade = host?.querySelector(":scope > .lg-dyn-popup-backdrop");
          const drawn = sheet && sheet.checkVisibility(), a = drawn ? getComputedStyle(sheet) : null, b = drawn && shade ? getComputedStyle(shade) : null;
          frames.push({ t: performance.now() - t0, there: !!drawn, closing: !!host?.classList.contains("lg-dyn-popup-closing"), top: drawn ? sheet.getBoundingClientRect().top : null, opacity: b ? +b.opacity : null,
            sheet: a && a.animationName !== "none" ? ms(a.animationDuration) : 0, shade: b && b.animationName !== "none" ? ms(b.animationDuration) : 0, name: host?.className ?? "" });
          if (on) requestAnimationFrame(step); }; step(); return () => { on = false; return frames; }; }`);
      const ran = (f: Obj[], k: "top" | "opacity") => { const v = f.filter(x => x[k] !== null); const moves = v.slice(1).flatMap((x, i) => Math.abs(x[k] - v[i]![k]) > (k === "top" ? 0.02 : 0.0005) ? [[v[i]!.t, x.t]] : []); return moves.length ? Math.round(moves.at(-1)![1]! - moves[0]![0]!) : 0; };
      const watch = async (act: () => Promise<unknown>, over: string, least: number): Promise<Obj[]> => {
        await page.evaluate("window.t323stop = window.t323()"); await act();
        await page.waitForFunction(over, undefined, { timeout: 9000 }).catch(() => {}); await page.waitForTimeout(least);
        return page.evaluate("window.t323stop()") as Promise<Obj[]>;
      };
      const still = `(() => { const h = document.querySelector(".lg-dyn-popup-host"), s = h?.querySelector(":scope > [data-lg-section]"); return !!s && s.checkVisibility() && ![s, h.querySelector(":scope > .lg-dyn-popup-backdrop")].some(e => e?.getAnimations().some(a => a.playState === "running")); })()`;
      const opened = (await watch(() => this.press(button), still, 150)).filter(f => f.there);
      if (!opened.length) throw new Error("the pop-up didn't open on the visitor's page");
      const font = await page.evaluate(`(() => { const s = document.querySelector(".lg-dyn-popup-host > [data-lg-section]"), w = document.createTreeWalker(s, 4), out = []; for (let n; (n = w.nextNode());) if (n.data.trim() && n.parentElement.checkVisibility() && !n.parentElement.closest("style,script,svg,.lg-dyn-popup-close")) out.push(n.data.trim() + ": " + getComputedStyle(n.parentElement).fontFamily.split(",")[0].replace(/["']/g, "")); return [...new Set(out)].sort(); })()`) as string[];
      const shape = String(opened.at(-1)!.name).match(/lg-dyn-popup--(\w+)/)?.[1] ?? "?";
      const shut = (await watch(() => page.keyboard.press("Escape"), `!document.querySelector(".lg-dyn-popup-host > [data-lg-section]")?.checkVisibility()`, 50));
      const closing = shut.filter(f => f.there && f.closing), last = shut.find((f, i) => i && !f.there && shut[i - 1]!.there);
      const max = (f: Obj[], k: string) => Math.max(0, ...f.map(x => x[k]));
      return { shape, font, files: [...new Set(files)].sort(),
        open: { sheet: max(opened, "sheet"), shade: max(opened, "shade"), sheetRan: ran(opened, "top"), shadeRan: ran(opened, "opacity") },
        close: { sheet: max(closing, "sheet"), shade: max(closing, "shade"), sheetRan: ran(closing, "top"), shadeRan: ran(closing, "opacity"), gone: last ? Math.round(last.t - (closing[0]?.t ?? last.t)) : closing.length ? -1 : 0 } };
    } finally { await page.context().close(); }
  }
}
/** The computed durations alone, without what the machine's speed changes. */
export const times = (s: Seen) => ({ up: s.open.sheet, shadeIn: s.open.shade, down: s.close.sheet, shadeOut: s.close.shade });
/** Real movement against the wanted time: an easing's end may be too fine to see, a slow machine may be late. */
export const ranFor = (ran: number, ms: number) => ms <= 1 ? ran <= 120 : ran >= ms * 0.5 && ran <= ms + 700;
