// T323, the other ways into the five screen rows: other addresses, another funnel, another screen, half filled, quick presses, a pop-up.
// Written blind, from the batch page. Stands on test A's helper; nothing of it is copied or changed.
import type { Page } from "playwright";
import { EDITOR, type Obj } from "./t02-nothing-lost";
import { settle } from "./dyn-t247-pieces";
import { leaving, watched } from "./dyn-t323-asked";
import { Funnel, Lines, N, PANEL, type Key, type Kit, type Seen } from "./dyn-t323-screens";

export const HIDE = "Hide on this screen";
const nap = (ms: number) => new Promise(r => setTimeout(r, ms));
const seen = (p: Page, css: string) => p.locator(css).filter({ visible: true });
const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/** The addresses a person comes by. */
export const ADDRESS = {
  list: (f: Funnel, section = f.middle) => `/admin/leadgen/sections/${section}/edit`,
  number: (f: Funnel, section = f.middle) => `/admin/leadgen/sections/${section}/edit?quote_id=${f.number}&funnel=${f.q.funnel}`,
  public: (f: Funnel, section = f.middle) => `/admin/leadgen/sections/${section}/edit?quote_id=${f.q.id}&funnel=${f.q.funnel}`,
};
export async function openAt(f: Funnel, address: string) {
  f.editor ??= watched(await f.kit.open(f.width, f.width === 390 ? 844 : 900));
  const p = f.editor;
  await leaving(p, () => p.goto("about:blank")); await p.goto(EDITOR + address); await ready(f);
}
/** The editor has its parts, and its canvas shows the device this trial is about. */
export async function ready(f: Funnel) {
  const p = f.editor!;
  await seen(p, "[data-outline-row=part]").first().waitFor(); await p.waitForTimeout(1200);
  const size = seen(p, `[data-canvas-switch="${f.width === 390 ? "mobile" : "desktop"}"]`).first();
  if (await size.count() && await size.getAttribute("aria-pressed") !== "true") { await f.press(size); await settle(p); await p.waitForTimeout(400); }
}
/** Screen settings, Look. "" = this row is offered there; else what the panel says instead. */
export async function panel(f: Funnel, key: Key): Promise<string> {
  const p = f.editor!, look = seen(p, `${PANEL} [role=tab][aria-selected="true"]`).filter({ hasText: /^\s*Look\s*$/ });
  const there = async () => { for (const end = Date.now() + 2000; Date.now() < end; await nap(150)) if (await f.row(key).count()) return true; return false; };
  // Open at Look already: no second wait of 10 s for a row this address doesn't offer.
  let why = ""; if (!await look.count()) await f.settings().catch(e => { why = String(e).split("\n")[0]!.slice(0, 140); });
  if (await there()) return "";
  const box = seen(p, PANEL).first();
  return `the row is not offered; ${await box.count() ? "the panel says: " + flat(await box.innerText()).slice(0, 500) : "Screen settings did not open: " + why}`;
}

/** The ⋯ of the top bar, open or closed. */
async function menu(f: Funnel, open: boolean) {
  const p = f.editor!, top = seen(p, ".builder-menu summary").first();
  if (await top.evaluate((e: any) => !!e.closest("details")?.open) !== open) { await f.press(top); await p.waitForTimeout(300); }
}
/** ⋯, Funnel: the canvas's choice. "" = chosen; else what was found. */
export async function chooseFunnel(f: Funnel, funnel: string): Promise<string> {
  const p = f.editor!; await menu(f, true);
  const list = seen(p, "select[data-preview-in]").first(); let offers = "nothing";
  try {
    if (!await list.count()) return "looked for 'Funnel' in the ⋯ of the top bar: not in sight";
    for (const end = Date.now() + 5000; Date.now() < end; await nap(150)) {
      const all = await list.evaluate((e: any) => [...e.options].map((o: any) => ({ value: o.value, words: o.textContent.trim() }))) as Obj[];
      offers = N(all.map(o => o.words));
      if (!all.some(o => o.value === funnel)) continue;
      await list.selectOption(funnel); await settle(p); await p.waitForTimeout(900); return "";
    }
    return `'Funnel' in the ⋯ of the top bar offers only ${offers}`;
  } finally { await menu(f, false).catch(() => {}); }
}
/** Another screen of the funnel, by its link in the list that ⋯, Funnel screens shows in Layers. "" = opened. */
export async function otherScreen(f: Funnel, section: string): Promise<string> {
  const p = f.editor!, link = () => seen(p, `[data-outline-screen] a[href*="/sections/${section}/edit"]`).first(), tried: string[] = [];
  const layers = async () => {
    const tab = p.getByText("Layers", { exact: true }).filter({ visible: true }).first();
    if (!await link().count() && await tab.count()) { tried.push("Layers"); await f.press(tab).catch(() => {}); await p.waitForTimeout(500); }
  };
  await layers();
  for (let i = 0; i < 2 && !await link().count(); i++) { // the entry shows the list or puts it away
    tried.push("⋯, Funnel screens"); await menu(f, true);
    await f.press(p.getByText("Funnel screens", { exact: true }).filter({ visible: true }).first()); await p.waitForTimeout(700); await layers();
  }
  if (!await link().count()) return `no link to the screen in sight after ${tried.join("; ")}`;
  await leaving(p, async () => { await f.press(link()); await p.waitForURL(u => u.pathname.includes(section)); }); await ready(f); return "";
}

/** What is stored for these funnels, byte for byte: every settings row of their quotes, and the funnel's own frame. */
export async function bytes(kit: Kit, ...all: Funnel[]): Promise<string> {
  const out: unknown[] = [];
  for (const f of all) {
    out.push(kit.database.prepare("SELECT * FROM leadgen_dyn_quote_settings WHERE quote_id = ? ORDER BY area").all(f.number));
    out.push(await kit.send("GET", `/funnels/${f.q.funnel}/frame`));
  }
  return JSON.stringify(out);
}
export async function kept(say: Lines, kit: Kit, before: string, from: number, ...all: Funnel[]) {
  const now = await bytes(kit, ...all); let at = 0; while (at < now.length && now[at] === before[at]) at++;
  say.is("without a Save the funnel's stored settings are byte for byte as before", "the same", now === before ? "the same" : `other from byte ${at}: ${before.slice(at, at + 120)} -> ${now.slice(at, at + 120)}`);
  const wrote = kit.sent.slice(from).filter(s => !/preview|render|resolve|check|validate/.test(s.path)).map(s => `${s.method} ${s.path.split("?")[0]} ${s.status}`);
  say.note("other requests than GET, drawings aside", N([...new Set(wrote)]));
}

/** Holds the next drawing or other POST of the page for `ms`, so that its answer comes after a newer one's. */
export async function holdNext(p: Page, ms: number) {
  const held = { path: "" }; let armed = true;
  await p.route(u => u.pathname.startsWith("/api/admin/"), async r => {
    if (armed && r.request().method() === "POST") { armed = false; held.path = new URL(r.request().url()).pathname; await nap(ms); }
    await r.fallback().catch(() => {});
  });
  return held;
}

/** ▶ Preview: what each of its pages draws, once it stands still. */
const DRAWN = `(()=>{ const D=document, vis=e=>!!e&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1&&e.getBoundingClientRect().height>1;
  const one=q=>[...D.querySelectorAll(q)].find(vis), R=e=>{ if(!e) return "-"; const b=e.getBoundingClientRect(); return [b.left,b.top,b.width,b.height].map(Math.round).join(","); };
  const h=one(".lg-frame-header"), logo=h&&[...h.querySelectorAll("img")].find(vis), back=one("[data-lg-back]"), sections=[...D.querySelectorAll("[data-lg-section-id]")].filter(vis);
  return "header "+R(h)+"; logo "+R(logo)+"; back "+R(back)+"; sections "+sections.map(R).join(" ")+"; pop-up "+R(one(".lg-dyn-popup-host"))+"; ground "+getComputedStyle(D.body).backgroundColor+"; words "+(D.body.innerText||"").replace(/\\s+/g," ").trim().slice(0,160); })()`;
export async function previewed(f: Funnel): Promise<Record<string, string>> {
  const p = f.editor!; await f.press(seen(p, "[data-preview-show]").first()); await seen(p, "[data-preview-overlay]").first().waitFor();
  const read = async () => {
    const out: Record<string, string> = {};
    for (const frame of p.frames()) {
      if (frame === p.mainFrame()) continue;
      const page = await frame.frameElement().then(e => e.evaluate((e: any) => e.checkVisibility() ? e.closest("[data-overlay-page]")?.getAttribute("data-overlay-page") ?? "" : "")).catch(() => "");
      if (page) out[page] = await frame.evaluate(DRAWN).then(String).catch(() => "unread");
    }
    return out;
  };
  let last = "", since = Date.now(), out: Record<string, string> = {};
  for (const end = Date.now() + 15_000; Date.now() < end; await nap(150)) {
    out = await read(); const now = N(out); if (now !== last) { last = now; since = Date.now(); }
    if (Object.keys(out).length && !/unread|words "/.test(now) && Date.now() - since >= 1500) break;
  }
  await f.press(seen(p, "[data-overlay-close]").first()); return out;
}
/** A pop-up that a rule of this funnel opens over the middle screen, and its row in the funnel's screens. Seeds only.
 *  The store takes a screen row for a pop-up only while a valid rule of the funnel opens it; a rule's id takes no underscore. */
export async function popup(f: Funnel, row: Obj): Promise<string> {
  const made = await f.kit.send("POST", "/sections", { section_name: `Pop-up of ${f.q.funnel}`, activity: "quote_funnel", vertical: "life", headline_text: "A pop-up", status: "active", display_mode: "popup", continue_mode: "button",
    content_json: { components: [{ type: "QuestionHeadline", question_id: "title", bind: "section_headline" }, { type: "TextBlock", question_id: "words", props: { role: "body", text: "Words of the pop-up" } }, { type: "ContinueButton", question_id: "next", props: { label: "Continue" } }] } });
  const id = String(made.public_id), rules = [{ id: "rule-1", popup: id, trigger: { kind: "time_on_screen", seconds: 600 }, where: [f.middle], once: false }];
  await f.kit.send("PUT", `/dyn/l7/settings?quote=${f.q.id}`, { rules });
  await f.kit.send("PUT", `/dyn/l12/flow?quote_id=${f.q.id}`, { v: 1, screens: [{ section: f.middle, ...f.mine() }, { section: id, ...row }] });
  return id;
}
/** The look a saw screen has once these draws lie over it. */
export const over = (s: Seen, w: Partial<Seen>): Seen => ({ ...s, ...w });
