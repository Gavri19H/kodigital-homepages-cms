// T355, the one Save of Templates > Layout: one change in each of the six named screens, what the panel says of them, what is stored.
import { FOREIGN } from "./dyn-t125-page";
import { control, go, js, openFolds, pick, press, put, reads, says, scan, stored, type World } from "./dyn-t127-page";
import { SETTINGS, control as own, use } from "./dyn-t355-2";
export const TEXT = "Zebu words of our own", PICTURE = "https://pictures.example/a1.png";
const open = async (w: World, name: string) => { await go(w, "Layout " + name); await openFolds(w.page); };
const add = async (w: World) => { const c = (await scan(w.page)).find(c => c.kind === "button" && /^\+|^add\b/i.test(c.name) && !/theme|variable/i.test(c.name)); if (!c) throw new Error("no Add"); await press(w, c); await w.page.waitForTimeout(400); await openFolds(w.page); };
/** One change in each of tpl-background, tpl-text, tpl-images, tpl-footer, tpl-header, tpl-look; nothing saved. */
export async function six(w: World) {
  const { page } = w; await open(w, "Background"); await pick(w, await control(page, /^Style$/, /choice|list/), /^Brand$/);
  await open(w, "Free text"); await add(w); await put(w, await control(page, /text|words/i, /^text$/), TEXT);
  await open(w, "Images"); await add(w); await put(w, await control(page, /url|address|image|picture/i, /^text$/), PICTURE); await put(w, await control(page, /description|alt/i, /^text$/), "A house");
  await open(w, "Footer"); const f = (await scan(page)).find(c => c.kind === "switch" && /footer|show/i.test(c.name)); if (f && !f.on) await press(w, f); await openFolds(page); await pick(w, await control(page, /^Text size$/), /^Large$/);
  await use(w, await own(w, SETTINGS.size), "Large"); await use(w, await own(w, SETTINGS.width), "Full width"); await page.waitForTimeout(300);
}
/** Which of the six the panel doesn't show as they were left. */
export async function missing(w: World): Promise<string[]> {
  const { page } = w, out: string[] = [], ask = async (n: string, read: () => Promise<boolean>) => { if (!await read().catch(() => false)) out.push(n); }, holds = async (n: string, v: string) => { await open(w, n); return (await scan(page)).some(c => c.value === v); };
  await ask("Background", async () => { await open(w, "Background"); return reads(await control(page, /^Style$/, /choice|list/)) === "Brand"; }); await ask("Free text", () => holds("Free text", TEXT)); await ask("Images", () => holds("Images", PICTURE));
  await ask("Footer", async () => { await open(w, "Footer"); return reads(await control(page, /^Text size$/)) === "Large"; }); await ask("Logo", async () => reads(await own(w, SETTINGS.size)) === "Large"); await ask("Progress", async () => reads(await own(w, SETTINGS.width)) === "Full width"); return out;
}
const has = (re: RegExp) => (k: string) => re.test(k);
/** Where each of the six is stored. */
export const SIX: [string, (path: string, value: string) => boolean][] = [["Free text", (_, v) => v.includes(TEXT)], ["Images", (_, v) => v === JSON.stringify(PICTURE)], ["Logo size", has(/header_logo\.place\.variant$|header\.logo_size$/)], ["Progress Width", has(/row_width$|progress\.width$/)], ["Footer text size", has(/footer.*size/)], ["Background", has(/background|frame_background/)]];
/** Takes one of the six out of the store, behind the page's back (a planted fault). */
export function unstore(w: World, is: (path: string, value: string) => boolean) {
  const r = w.row() as { frame: any; theme: any }, cut = (o: any, at: string) => { for (const k of Object.keys(o ?? {})) { const v = o[k], p = at ? at + "." + k : k; if (v && typeof v === "object") cut(v, p); else if (is(p, JSON.stringify(v))) delete o[k]; } };
  cut(r.frame, ""); cut(r.theme, "theme"); w.kit.database.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?").run(JSON.stringify(r.frame), JSON.stringify(r.theme), w.funnel);
}
type Write = World["writes"][number];
/** What a request asks to store, without the stamps that change from press to press. */
export const asks = (x: Write) => { let b: any = null; try { b = JSON.parse(x.body); } catch { /* no JSON */ } return x.method + x.path.split("?")[0] + JSON.stringify(b?.frame_config_json ?? b?.theme_json ?? b ?? x.body); };
/** After the Save that ends well: nothing of `before` sent again, no line, no dot, all six stored once. */
export async function ended(w: World, before: string[], from: number, dot: (w: World) => Promise<boolean>): Promise<string[]> {
  const now = w.writes.slice(from).map(asks), again = now.filter((x, i) => before.includes(x) || now.indexOf(x) !== i), said = await lines(w);
  return [...again.map(x => "sent twice: " + x.slice(0, 120)), ...said.map(x => "the line stays: " + x), ...await dot(w) ? ["the dot stays on"] : [], ...kept(w)];
}
/** Every one of the six is stored, the words and the picture once. */
export function kept(w: World): string[] { const s = Object.entries(stored(w)), n = (v: string) => s.filter(([, x]) => x === JSON.stringify(v)).length, out: string[] = []; if (n(TEXT) + s.filter(([, x]) => x !== JSON.stringify(TEXT) && x.includes(TEXT)).length !== 1) out.push(`the words stand ${n(TEXT)} times in the store`); if (n(PICTURE) !== 1) out.push(`the picture stands ${n(PICTURE)} times in the store`); for (const [what, re] of [["Logo size", /header_logo\.place\.variant$|header\.logo_size$/], ["Progress Width", /row_width$|progress\.width$/], ["Footer text size", /footer.*size/], ["Background", /background|frame_background/]] as const) if (!s.some(([k]) => re.test(k))) out.push(what + " isn't stored"); return out; }
export const lines = async (w: World) => (await says(w.page)).filter(t => /not saved|not confirmed|try again|changed (since|elsewhere|by)|another|newer|reload/i.test(t));
export const foreign = async (w: World) => (await says(w.page)).filter(t => FOREIGN.test(t)).map(t => "a word of the server: " + t.slice(0, 120));
/** Presses the one Save and waits for the end of what it sends. */
export async function pressSave(w: World, twice = false) {
  const { page } = w; if (!await js<boolean>(page, `T125.hit(T125.press("Save").filter(e => !e.closest("dialog, [role=dialog]")).sort((a, b) => T125.box(a).top - T125.box(b).top)[0])`)) throw new Error("no Save on top");
  const at = page.locator("[data-t125-hit]"); await (twice ? at.dblclick({ timeout: 5000 }) : at.click({ timeout: 5000 })); for (let quiet = 0, i = 0; quiet < 8 && i < 160; i++) { await page.waitForTimeout(50); quiet = w.busy > 0 ? 0 : quiet + 1; } await page.waitForTimeout(500);
}
