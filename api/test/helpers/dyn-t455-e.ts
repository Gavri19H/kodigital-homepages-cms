// T455.3-13: one quote with a shared first question and two funnels that look different, walked in Play, in Preview and as a visitor.
// Everything is made through the real admin routes; the visitor's page and the editor run in Chromium (T39's and T41's stage).
import { createHash } from "node:crypto";
import type { Frame } from "playwright";
import { editSection } from "./t39-stage";
import { EDITOR, closePreview, editor, go, go_on, openStage, preview, play as developerPlay, title, visitor, type Obj, type Page, type Stage, type Tab } from "./t41-stage";
import { markNewerEngine, markOlderEngine } from "./dyn-look-engine-marker";

export const CASE = "T455.3-13";
export const N = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);
/** All checks of a case run and print before it fails. */
export function checks(width: number) {
  const wrong: string[] = [];
  return {
    is(what: string, saw: unknown, wanted: unknown) {
      const ok = JSON.stringify(saw) === JSON.stringify(wanted);
      process.stdout.write(`T455 | ${CASE} | ${what} ${width} | wanted ${N(wanted).slice(0, 700)} | saw ${N(saw).slice(0, 700)} | ${ok ? "ok" : "WRONG: " + what}\n`);
      if (!ok) wrong.push(what);
    },
    note(what: string, saw: unknown) { process.stdout.write(`T455 | ${CASE} | ${what} ${width} | NOTE | saw ${N(saw).slice(0, 900)} | ok\n`); },
    notHere(why: string) { process.stdout.write(`NOT HERE: ${CASE} ${width} ${why}\n`); },
    done() { if (wrong.length) throw new Error(`${wrong.length} WRONG: ${wrong.join(" / ")}`); },
  };
}
export type Checks = ReturnType<typeof checks>;

const COLOURS = { accent: "#2E6BB0", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" };
const theme = (brand_primary: string, page_bg: string) => ({ roles: { ...COLOURS, brand_primary, page_bg },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } });

export interface World { quote: string; slug: string; engine: string; goal: string; screens: Record<string, string>; A: { funnel: string; variant: string }; B: { funnel: string; variant: string } }
let count = 0;
const themes = new WeakMap<object, [string, string]>();
export async function twoFunnels(s: Stage, engine: "older" | "newer"): Promise<World> {
  const slug = `c${++count}`, mark = `${engine} ${count}`;
  if (!themes.has(s)) {
    const make = async (name: string, look: Obj) => String((await s.send("POST", "/themes", { name, ...look })).item.id);
    themes.set(s, [await make("Navy C", theme("#1B3A5C", "#F5F7FA")), await make("Orange C", theme("#C2410C", "#FFF4E5"))]);
  }
  const [navy, orange] = themes.get(s)!;
  const goal = await s.section(`Goal ${mark}`, [title("h_goal", "SCREEN GOAL of the start"),
    { type: "ButtonAnswerGroup", question_id: "q_goal", question_key: "goal", internal_field: "goal", answer_type: "enum", required: true, props: { label: "Which way?", auto_advance: false },
      choices: ["Stay", "Switch"].map(v => ({ label: v, value: v, analytics_id: "goal_" + v.toLowerCase() })) }, go_on("b_goal")]);
  const screens: Record<string, string> = {};
  for (const name of ["A1", "A2", "B1", "B2", "B3"]) screens[name] = await s.section(`Screen ${name} ${mark}`,
    [title("h_" + name, `SCREEN ${name} of Funnel ${name[0]}`), { type: "TextBlock", question_id: "t_" + name, props: { role: "body", text: `Words of ${name}` } }, go_on("b_" + name)]);
  const a = await s.funnel(`Funnel A ${mark}`, goal, [screens.A1!, screens.A2!]);
  const made = await s.send("POST", `/quotes/${a.id}/funnels`, { funnel_name: `Funnel B ${mark}` });
  const b = made.public_id ? made : made.funnel, B = { funnel: String(b.public_id), variant: String(b.variants[0].public_id) };
  await s.pages(B.variant, [screens.B1!, screens.B2!]);
  await s.send("PUT", `/quotes/${a.id}/default-funnel`, { funnel_id: a.funnel });
  await s.send("POST", `/quotes/${a.id}/routing-rules`, { status: "active", match_mode: "all", priority: 1, rule_name: "Switch opens B", conditions_json: { groups: [{ field: "goal", op: "eq", value: "Switch" }] }, target_funnel_id: B.funnel });
  for (const f of [a.funnel, B.funnel]) await (engine === "newer" ? markNewerEngine : markOlderEngine)(s.db as never, f);
  await s.send("PUT", `/funnels/${a.funnel}/theme`, { theme_json: { theme_id: navy } });
  await s.send("PUT", `/funnels/${B.funnel}/theme`, { theme_json: { theme_id: orange } });
  for (const f of [a.funnel, B.funnel]) await (engine === "newer" ? markNewerEngine : markOlderEngine)(s.db as never, f);
  s.link("one", a.id, slug);
  return { quote: a.id, slug, engine, goal, screens, A: { funnel: a.funnel, variant: a.variant }, B };
}

/** Which screen stands, its words, its look, the answer that is picked. */
export interface Shot { screen: string; words: string; look: Obj; picked: string; progress: string | null; back: boolean; frame: number }
type Place = Page | Frame;
const parts = (p: Place): Promise<Shot & { layers?: string[][] }> => p.evaluate(() => {
  const g = globalThis as any, d = g.document;
  const seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0;
  const all = (css: string, at: any = d) => [...at.querySelectorAll(css)].filter(seen) as any[];
  const box = all("[data-lg-section]").find(e => /SCREEN \w+/.test(e.innerText)), text = (box?.innerText ?? "").replace(/\s+/g, " ").trim();
  const button = box && all("button", box).find(e => /^\s*Continue\s*$/.test(e.innerText)), head = box && all("h1,h2,h3,p,div,span", box).find(e => /^SCREEN \w+/.test(e.innerText.trim()) && !e.children.length);
  // Everything that lies at a point, topmost first: a see-through layer shows what lies under it, wherever that is painted.
  const lies = (x: number, y: number) => (d.elementsFromPoint(x, y) as any[]).map(e => { const s = g.getComputedStyle(e); return s.backgroundImage === "none" ? s.backgroundColor : `${s.backgroundImage} on ${s.backgroundColor}`; });
  const r = box?.getBoundingClientRect(), low = Math.min(r?.bottom ?? 0, g.innerHeight) - 3;
  let y = Math.max(r?.top ?? 0, 0) + 3; while (r && y < low && !d.elementFromPoint(r.left + 3, y)?.children.length) y += 4;
  const layers = r ? [lies(1, Math.min((r.top + r.bottom) / 2, g.innerHeight - 2)), lies(r.left + 3, Math.min(y, low))] : [[], []];
  const css = (e: any, ...names: string[]) => e ? names.map(n => g.getComputedStyle(e)[n]).join(" ") : "none";
  const bar = all('[role="progressbar"]')[0];
  return { screen: /SCREEN (\w+)/.exec(text)?.[1] ?? "nothing", words: text,
    look: { button: css(button, "backgroundColor", "color", "borderTopLeftRadius", "fontSize", "fontWeight"), headline: css(head, "color", "fontSize", "fontFamily", "fontWeight"),
      width: button ? Math.round(button.getBoundingClientRect().width) : 0 },
    picked: [...new Set(all('[aria-checked="true"],[aria-pressed="true"],.lg-selected').map(e => e.innerText.trim()).filter(Boolean))].join("+"),
    progress: bar?.getAttribute("aria-valuenow") ?? null, back: all("[data-lg-back]").length > 0, frame: g.innerWidth, layers };
}).catch(e => ({ screen: "nothing", words: String(e).slice(0, 120), look: {}, picked: "", progress: null, back: false, frame: 0 }));
/** `page` is the colour really seen around the card, `ground` the one behind the parts: all layers one over the other, through the
 *  frames of Play and Preview down to the first one that covers, on the browser's white. */
let unread = 0; // two colours that couldn't be read are never the same
export async function shot(p: Place): Promise<Shot> {
  const { layers, ...now } = await parts(p);
  if (!layers) return now;
  const under: string[] = [];
  for (let f: Frame | null = ("mouse" in p) ? null : p; f?.parentFrame(); f = f.parentFrame()) under.push(...await f.frameElement().then(e => e.evaluate((at: any) => {
    const g = globalThis as any, out: string[] = []; for (let n = at; n; n = n.parentElement) out.push(g.getComputedStyle(n).backgroundColor); return out; })).catch(() => []));
  const [page, ground] = await p.evaluate(all => all.map(whole => {
    // Down to the first layer that covers: what lies under that one, a picture too, nobody sees.
    const covers = whole.findIndex(x => !/^(transparent|rgba\(.*|.*\/.*)$/.test(x.split(" on ").at(-1)!)), list = covers < 0 ? whole : whole.slice(0, covers + 1);
    if (list.some(x => / on /.test(x))) return list.filter(x => !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(x)).join(" over ");
    const c = Object.assign((globalThis as any).document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d");
    for (const colour of ["#fff", ...list.reverse()]) { c.fillStyle = colour; c.fillRect(0, 0, 1, 1); }
    return "rgb " + [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).join(" ");
  }), layers.map(l => [...l, ...under])).catch(e => ["page", "ground"].map(x => `${x} unread ${++unread} ${String(e).slice(0, 80)}`));
  return { ...now, look: { ...now.look, page, ground } };
}
/** The screen the page rests on, `not` being the one that is left. */
export async function rests(p: Place, not?: string): Promise<Shot> {
  // The mouse still rests on the pressed button: away with it, so that no hover colour is read, and let the colour settle.
  await ("mouse" in p ? p : p.page()).mouse.move(1, 1);
  await p.waitForTimeout(350);
  let last = "", now = await shot(p);
  for (let i = 0; i < 22; i++) {
    const same = JSON.stringify(now);
    if (now.screen !== "nothing" && now.screen !== not && same === last) return now;
    last = same; await p.waitForTimeout(180); now = await shot(p);
  }
  return now;
}
export const tap = (p: Place, words: string) => p.locator("button:visible, label:visible, [role=radio]:visible").filter({ hasText: new RegExp(`^\\s*${words}\\s*$`) }).first().click({ timeout: 4000 });
/** One step: "Switch" = pick and Continue; "Stay>Switch" = pick one, then the other, then Continue; "on" = Continue; "back" = Back. */
export async function step(p: Place, does: string): Promise<Shot> {
  const from = (await shot(p)).screen;
  // What a visitor can't press there is written down as such: the same must hold in Play.
  const can = async (what: string, l: ReturnType<Place["locator"]>) => await l.first().waitFor({ state: "visible", timeout: 2000 }).then(() => "", () => `no ${what} on ${from}`);
  const none = does === "back" ? await can("Back", p.locator("[data-lg-back]:visible")) : does === "on" ? "" : await can("choice", p.locator("button:visible, label:visible, [role=radio]:visible").filter({ hasText: /^\s*(Stay|Switch)\s*$/ }));
  if (none) return { ...(await rests(p)), screen: none };
  try {
    if (does === "back") await p.locator("[data-lg-back]:visible").first().click({ timeout: 4000 });
    else { if (does !== "on") for (const pick of does.split(">")) await tap(p, pick); await tap(p, "Continue"); }
  } catch (e) { return { ...(await shot(p)), screen: `stuck on ${from}: ${String(e).split("\n")[0]!.slice(0, 90)}` }; }
  return rests(p, from);
}
export async function walk(p: Place, steps: readonly string[]) {
  const shots = [await rests(p)];
  for (const does of steps) shots.push(await step(p, does));
  return shots;
}

/* ---------- the three places ---------- */

const jump = (p: Page, sel: string) => p.locator(sel).first().evaluate((e: any) => e.click());
export async function pickFunnel(p: Page, funnel: string) {
  await p.locator(`[data-preview-in] option[value="${funnel}"]`).waitFor({ state: "attached" });
  await p.locator("[data-preview-in]").evaluate((e: any, id: string) => { if (e.value !== id) { e.value = id; e.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true })); } }, funnel);
  await p.waitForTimeout(700);
}
export const playing = async (p: Page): Promise<Frame> => {
  const outer = await (await p.locator(".studio-play-surface iframe").first().elementHandle({ timeout: 12000 }))!.contentFrame();
  const inner = await (await outer!.locator('iframe[title="Playing screen"][srcdoc]').first().elementHandle({ timeout: 12000 }))!.contentFrame();
  await inner!.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached", timeout: 12000 });
  return inner!;
};
/** The editor of one screen, its Timing view open and funnel A picked: the bar with ▶ Play. */
export async function openTiming(p: Page, w: World, section: string, width: number, funnel = w.A.funnel) {
  await go(p, editSection(section, w.quote));
  await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" });
  await pickFunnel(p, funnel);
  await jump(p, `[data-canvas-switch="${width === 390 ? "mobile" : "desktop"}"]`);
  const tab = p.locator('[data-insp-entry="section-settings"] [data-insp-tab-btn="Timing"]').first();
  for (let i = 0; i < 25 && !await tab.count(); i++) { await jump(p, "[data-outline-current-section]").catch(() => {}); await p.waitForTimeout(250); }
  await tab.evaluate((e: any) => e.click());
  await jump(p, "[data-timing-open]");
  await p.locator("[data-timing-play]").waitFor({ state: "visible" });
}
export async function pressPlay(p: Page): Promise<Frame> { await p.locator("[data-timing-play]").click(); return playing(p); }
/** ▶ Preview, waited for by its own signs, never by a time or a colour: the funnel is still the picked one, the overlay is done loading
 *  (it puts the page in only then), and the page's script has started. */
export async function previewStands(p: Page, width: number, funnel: string): Promise<Frame> {
  const f = await preview(p, width, undefined, '#lg-funnel-root[data-lg-ready="1"]');
  await p.waitForFunction(id => { const d = (globalThis as any).document; return d.querySelector("[data-preview-in]")?.value === id && !d.querySelector("[data-preview-overlay]")?.hasAttribute("aria-busy"); }, funnel);
  return f;
}
export const status = (p: Page) => p.locator("[data-play-status]").allInnerTexts().then(t => t.join(" ").trim());
export { developerPlay, closePreview, editor, editSection, EDITOR, go, openStage, preview, visitor, type Obj, type Page, type Frame, type Stage, type Tab };

/** Everything that is stored, table by table, and everything that left: to be compared before and after Play. */
export function marks(s: Stage, p: Tab) {
  const tables = (s.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Obj[]).map(r => String(r.name));
  const stored = () => Object.fromEntries(tables.map(t => [t, createHash("sha1").update(JSON.stringify(s.db.prepare(`SELECT * FROM "${t}"`).all())).digest("hex")]));
  const before = stored(), sent = p.sent.length, partner = s.partner.length, visitorSide: string[] = [];
  const hear = (r: any) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && !/^\/(api\/)?admin\//.test(u.pathname) && (r.method() !== "GET" || /\/lg\/(?!runtime\/)/.test(u.pathname))) visitorSide.push(`${r.method()} ${u.pathname}`); };
  p.on("request", hear);
  return () => {
    p.off("request", hear);
    const after = stored();
    return { stored: tables.filter(t => before[t] !== after[t]), partner: s.partner.slice(partner).map(x => x.slice(0, 160)), visitor: visitorSide,
      saves: p.sent.slice(sent).filter(x => /^\/(api\/)?admin\//.test(x.path) && !/preview|\/plan\b|check-save|double-count|compare/.test(x.path)).map(x => `${x.method} ${x.path}`) };
  };
}
/** The look of both; the button's width counts only where both frames are equally wide. */
export const looks = (saw: Shot, page: Shot): [Obj, Obj] => saw.frame === page.frame ? [saw.look, page.look] : [{ ...saw.look, width: "-" }, { ...page.look, width: "-" }];
/** The sandbox's own words about the service worker stand on the start version already and are no part of this row. */
export function noErrors(c: Checks, what: string, said: string[]) {
  const known = said.filter(x => /'serviceWorker' property.*sandboxed/.test(x));
  if (known.length) c.note(what + ": the sandbox's words about the service worker", `${known.length} times`);
  c.is(what, said.filter(x => !known.includes(x)), []);
}
export const NOTHING = { stored: [], partner: [], visitor: [], saves: [] };
