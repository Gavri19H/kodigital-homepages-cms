// T325.2, test builder B: the steps on the funnel page. Written from the order page, the manager's decisions and what stands on the
// screen; no product code was read. Things are found by their words, inside the open place. Made-up names only.
import { appendFileSync, mkdirSync } from "node:fs";
import type { Locator, Page } from "playwright";
import { EDITOR, next, openStage, words, type Stage, type Tab } from "./t39-stage";
import { settle } from "./dyn-t325-pieces-b";

export const DIR = process.env.DESIGN_PICS ?? "/tmp/hand-pictures/design";
export function say(file: string, text: string) { mkdirSync(DIR, { recursive: true }); appendFileSync(`${DIR}/${file}`, text + "\n"); console.log(text); }
export async function picture(p: Page, name: string) { mkdirSync(DIR, { recursive: true }); await p.screenshot({ path: `${DIR}/${name}.png` }); }

export interface World { id: string; east: string; west: string; url: string; theme: string }
let made = 0;
/** One funnel with a shared first page and two funnels of its own, East and West, and one saved theme nobody uses. */
export async function world(s: Stage): Promise<World> {
  const n = ++made, name = `Cover ${n}`;
  const a = await s.section(`Welcome ${n}`, [words("Hello"), next()]), b = await s.section(`Details ${n}`, [words("More"), next(2)]);
  const q = await s.funnel(name, a, [b]);
  await s.send("PATCH", `/funnels/${q.funnel}`, { funnel_name: "East" });
  const west = await s.send("POST", `/quotes/${q.id}/funnels`, { funnel_name: "West" });
  const westId = String(west.public_id ?? west.funnel?.public_id);
  const theme = String((await s.send("POST", "/themes", { name: `Harbour ${n}`, roles: { brand_primary: "#1B3A5C", accent: "#E85D26", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#D32F2F" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } })).item.id);
  return { id: q.id, east: q.funnel, west: westId, url: `${EDITOR}/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}`, theme };
}

/** What can be pressed or changed now, as a person reads it; one line each. */
export const inventory = (p: Page): Promise<string[]> => p.evaluate(`(() => {
  const see = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0;
  const t = e => (e?.innerText ?? "").replace(/\\s+/g, " ").trim().slice(0, 60), out = [];
  for (const e of document.querySelectorAll("button, a, summary, input, select, textarea, [role=tab], [role=status], [role=alert], h1, h2, h3")) {
    if (!see(e)) continue;
    const r = e.getBoundingClientRect(), c = e.closest("[data-insp-control]"), label = e.getAttribute("aria-label") || t(e.labels?.[0]) || e.title || "";
    const more = e.tagName === "SELECT" ? " {" + [...e.options].slice(0, 6).map(o => o.text + (o.selected ? "*" : "")).join("|") + "}" : e.tagName === "INPUT" ? " <" + e.type + "=" + e.value + ">" : "";
    out.push(e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + " '" + (e.tagName === "SELECT" ? "" : t(e)) + "' [" + label + "]" + more + (c ? " @" + c.getAttribute("data-insp-control") : "") + (e.disabled ? " off" : "") + " y" + Math.round(r.top));
  }
  return out; })()`);

/** The open place of a tab row: presses the tab over it, then the one named below it. */
export async function goTo(p: Page, over: string, under?: string) {
  for (const name of under ? [over, under] : [over]) {
    const tab = p.locator("button, a, [role=tab]").filter({ visible: true, hasText: new RegExp(`^\\s*${name}\\s*$`) });
    await tab.first().click(); await settle(p); await p.waitForTimeout(250);
  }
}
export type { Locator, Stage, Tab };
export { openStage };
