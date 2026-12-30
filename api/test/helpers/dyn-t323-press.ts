// T323, the browser cases of PRESSES.md: the shared stage. One case = one funnel with a logo, the page frame and Back, pressed like a person.
// The funnel, the panel's rows, Undo, Save, the canvas and the visitor's walk are dyn-t323-screens' own (Funnel); here is what they lack:
// what Save and the mark on top say, leaving by '‹ Sections' answered with Stay, a refused and a lost Save, whole rows of the store.
import { it } from "vitest";
import type { Page } from "playwright";
import { openKit, type Obj } from "./t02-nothing-lost";
import { questions, watched } from "./dyn-t323-asked";
import { Funnel, Lines, N, PANEL, WIDTHS, type Choice, type Kit } from "./dyn-t323-screens";

const flat = (v: unknown) => (typeof v === "string" ? v : N(v) ?? "nothing").replace(/\s+/g, " ").trim();
/** The same whatever the order of the keys. */
const sorted = (v: any): any => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;

/** One line per check: T323P | case | width | what | wanted | saw | ok/WRONG. The red ones come together at the end. */
export class Said extends Lines {
  override is(what: string, wanted: unknown, saw: unknown, ok = N(sorted(wanted)) === N(sorted(saw))) {
    const s = `T323P | ${this.id} | ${this.width} | ${flat(what)} | wanted ${flat(wanted).slice(0, 330)} | saw ${flat(saw).slice(0, 330)} | ${ok ? "ok" : "WRONG"}`;
    process.stdout.write(s + "\n"); if (!ok) this.bad.push(s); return ok;
  }
  /** Seen and told, not judged: PRESSES.md says nothing about it. */
  override note(what: string, saw: string) { process.stdout.write(`T323P | ${this.id} | ${this.width} | ${flat(what)} | wanted - | saw ${flat(saw).slice(0, 330)} | seen\n`); }
  override end() { this.bad.push(...questions()); if (this.bad.length) throw new Error(this.bad.join("\n")); }
}

export interface Case { kit: Kit; width: number; say: Said; /** Its own funnel; `screen` = what the middle screen holds already, null = nothing was ever set. */ funnel(screen?: Obj | null): Promise<Funnel> }
/** One case at 390 (by finger) and at 1280 (by mouse): `-t "T323P-1 "` runs both, `-t "T323P-1 .* 390"` one. */
export function pressed(id: string, name: string, run: (c: Case) => Promise<void>) {
  for (const width of WIDTHS) it(`T323P-${id} ${name} ${width}`, async () => {
    const from = Date.now(), kit = await openKit({ hasTouch: width === 390 }), say = new Said(id, width);
    try {
      await run({ kit, width, say, funnel: (screen = null) => Funnel.make(kit, width, screen) });
      say.note("seconds", String(Math.round((Date.now() - from) / 1000))); say.end();
    } finally { await kit.close(); }
  }, 140_000);
}

/** A choice that asks for a second one, pressed alone: nothing is picked under it. For Funnel.pick. */
export const alone = (name: "A theme colour" | "An image"): Choice => ({ name, stored: {}, draws: {} });

/** Save as it stands in the top bar. */
export async function saveSays(p: Page): Promise<{ on: boolean; words: string }> {
  return p.locator("#lg-section-save").filter({ visible: true }).first().evaluate((e: any) => ({ on: !e.disabled && e.getAttribute("aria-disabled") !== "true", words: e.innerText.trim() }));
}
/** The mark at the top: its words when it is in sight (it is drawn as a dot, its words are its title), "" when it is not. */
export async function markSays(p: Page): Promise<string> {
  const mark = p.locator("[data-studio-dirty-indicator]").filter({ visible: true }).first();
  return await mark.count() ? mark.evaluate((e: any) => e.innerText.trim() || e.title) : "";
}
/** What the page says about a Save, wherever its message stands; "" = nothing. */
export async function errorSays(p: Page): Promise<string> {
  const e = p.locator("#lg-section-error").filter({ visible: true }).first();
  return await e.count() ? flat(await e.innerText()) : "";
}

export interface Asked { asks: boolean; by: "a box of the CMS" | "the browser's leave box" | "nobody"; words: string; stayed: boolean }
/** Presses '‹ Sections' and answers Stay. Nobody asks = the page is left: open the section again before going on. */
export async function leaveBySections(p: Page, width: number): Promise<Asked> {
  const from = p.url(), got: string[] = [];
  // Expected here and only here; every other question stays a red line of dyn-t323-asked.
  p.removeAllListeners("dialog");
  p.on("dialog", d => { got.push(`${d.type()} "${d.message()}"`); d.dismiss().catch(() => {}); });
  try {
    const link = p.locator(".studio-topbar .studio-back").filter({ visible: true }).first(), box = p.locator("dialog[open]").filter({ visible: true }).first();
    const press = (width === 390 ? link.tap() : link.click()).then(() => null, e => e as Error);
    for (const end = Date.now() + 10_000; Date.now() < end; await new Promise(r => setTimeout(r, 50))) {
      if (got.length) { await press; return { asks: got.every(g => g.startsWith("beforeunload")), by: "the browser's leave box", words: got.join(" + "), stayed: p.url() === from }; }
      if (p.url() !== from) return { asks: false, by: "nobody", words: `left to ${new URL(p.url()).pathname}`, stayed: false };
      if (await box.count().catch(() => 0)) {
        const words = flat(await box.innerText()), stay = box.getByRole("button", { name: "Stay", exact: true });
        if (!await stay.count()) return { asks: true, by: "a box of the CMS", words: `${words} (no 'Stay' in it)`, stayed: false };
        await (width === 390 ? stay.tap() : stay.click()); await box.waitFor({ state: "hidden" });
        return { asks: true, by: "a box of the CMS", words, stayed: p.url() === from };
      }
    }
    const no = await Promise.race([press, Promise.resolve(null)]);
    return { asks: false, by: "nobody", words: no ? `the press failed: ${no.message.split("\n")[0]}` : "nothing came within 10 s", stayed: true };
  } finally { watched(p); }
}

/** The funnel's screens are refused by the server until the returned function is called. Funnel.save() then gives [{status: 400}]. */
export function refuseSaves(kit: Kit, path = /\/dyn\/l12\/flow/): () => void {
  kit.rule.refuse = r => r.method !== "GET" && path.test(r.path) ? Response.json({ error: "words of the server" }, { status: 400 }) : null;
  return () => { kit.rule.refuse = null; };
}
/** The server stores the next write of the funnel's screens, its answer never comes. Once. */
export async function loseNextAnswer(kit: Kit, p: Page, path = /\/dyn\/l12\/flow/) {
  let lost = false;
  await p.route(u => path.test(u.pathname), async route => {
    const r = route.request(), u = new URL(r.url()); if (lost || r.method() === "GET") return route.fallback();
    lost = true; const at = u.pathname + u.search, res = await kit.ask(at, { method: r.method(), headers: r.headers(), body: r.postData() });
    kit.sent.push({ method: r.method(), path: at, status: res.status, body: JSON.parse(r.postData() ?? "null") }); await route.abort("connectionreset");
  });
}

/** A section's whole row in the store, its JSON read. */
export function sectionRow(kit: Kit, section: string): Obj {
  const row = kit.database.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(section) as Obj;
  return Object.fromEntries(Object.entries(row).map(([k, v]) => { if (/_json$/.test(k) && typeof v === "string") try { return [k, JSON.parse(v)]; } catch { /* as it is */ } return [k, v]; }));
}
/** The words of one row of Screen settings, Look. */
export async function rowWords(p: Page, key: string): Promise<string> {
  return flat(await p.locator(`${PANEL} [data-insp-control="screen-settings/look/${key}"]`).filter({ visible: true }).first().innerText());
}

/** Picks a colour of the theme under 'A theme colour' with the keyboard: Tab from the choice just pressed to its list, then its name is typed.
 *  Gives how it was reached; the panel's own words afterwards are the caller's check. */
export async function typeThemeColour(p: Page, name: string): Promise<string> {
  const list = p.locator(`${PANEL} [data-insp-control="screen-settings/look/background"] select[name="background_role"]`).first();
  const there = () => list.evaluate((e: any) => e.ownerDocument.activeElement === e), chosen = () => list.evaluate((e: any) => e.selectedOptions[0]?.textContent.trim() ?? "");
  let tabs = 0; for (; tabs < 15 && !await there(); tabs++) await p.keyboard.press("Tab");
  if (!await there()) return "Tab never reaches the list of colours";
  await p.keyboard.type(name, { delay: 40 });
  for (const end = Date.now() + 3000; Date.now() < end && await chosen() !== name;) await new Promise(r => setTimeout(r, 50));
  return `${tabs} x Tab, typed ${name}, the list says ${await chosen()}`;
}
/** A colour of the theme as the canvas or the visitor's page knows it, to compare with Seen.colour. */
export const roleColour = (p: Page, role: string, where: "canvas" | "visitor"): Promise<string> => p.evaluate(`(()=>{ const D=${where === "visitor" ? "document" : 'document.querySelector("iframe#lg-studio-canvas-frame,iframe[name=lg-studio-canvas-frame]").contentDocument'}, r=D.querySelector("#lg-funnel-root")||D.body, x=D.createElement("i");
  x.style.cssText="position:absolute;background-color:var(--lg-dyn-role-${role},var(--lg-role-${role},var(--lg-${role})))"; r.append(x); const c=D.defaultView.getComputedStyle(x).backgroundColor; x.remove(); return c; })()`);
