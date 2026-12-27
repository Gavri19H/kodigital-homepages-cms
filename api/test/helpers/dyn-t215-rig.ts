// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types.
// T215 set-up, from the order page alone: Welcome with Continue and a grouped Gift, the manual Help, the real editor and the
// real Preview overlay in Chromium over T39's stage. Everything is pressed as a person does.
import { expect } from "vitest";
import { editSection, openStage, until, type Obj } from "./t39-stage";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
export const LINE = "Could not load the preview. Close it and try again.", THEMES = "Could not load themes. Close and retry.";
const TAP = '[data-insp-control="part-button/action/on-tap"]';
const FRAME = { version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "inside_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } };
const line = (text: string): Obj => ({ type: "TextBlock", question_id: "t_line", props: { role: "body", text } });
const button = (id: string, label: string, act?: Obj): Obj => ({ type: "ContinueButton", question_id: id, props: { label, ...(act && { dyn: { button_action: act } }) } });
/** `long`: 45 lines of text more: "above" = Gift stands above them, "last" = under them, "plain" = no Gift at all. */
const welcome = (act: Obj, long?: string): Obj[] => {
  const top = [line("Welcome"), button("b_go", "Continue")], gift = { type: "Stack", question_id: "group", props: {}, children: [button("b_gift", "Gift", act)] };
  const more = long ? Array.from({ length: 45 }, (_, i) => ({ ...line(`Line ${i + 1}`), question_id: `t_${i + 1}` })) : [];
  return long === "last" ? [...top, ...more, gift] : long === "plain" ? [...top, ...more] : [...top, gift, ...more];
};

export const shown = (l) => l.filter({ visible: true });
export const overlay = (p) => p.getByRole("dialog", { name: "Preview" });
export const pageIn = (p, i: number) => overlay(p).locator("iframe").nth(i).contentFrame();

/** Puts a wall before the editor's requests. `rule(q)` answers {status, body}, "hold", or nothing; `log` keeps what was asked. */
export async function wall(p) {
  const w = { rule: null, log: [] as string[], all: [] as string[], sent: [] as string[], held: [] as Obj[], refused: [] as string[] };
  await p.route("**/*", async route => {
    const r = route.request(), url = new URL(r.url()), q = { method: r.method(), path: url.pathname + url.search, only: url.pathname, body: r.postData() ?? "", headers: r.headers() };
    w.all.push(`${q.method} ${q.path}`); if (/\/preview$/.test(q.only)) w.sent.push(`${q.only.split('/').slice(-3).join('/')} ${q.body.replace(/\\"/g, '"').slice(0, 1600)}`);
    if (!/\/admin\//.test(url.pathname)) return route.fallback();
    w.log.push(`${q.method} ${q.path}`);
    const a = await w.rule?.(q);
    if (!a) return route.fallback();
    w.refused.push(`${q.method} ${q.path}`);
    if (a === "hold") return void w.held.push(route);
    await route.fulfill({ status: a.status, contentType: a.type ?? "application/json", body: a.body }).catch(() => {});
  });
  p.on("console", m => { if (m.type() === "error") w.all.push(`CONSOLE ${m.text().slice(0, 200)}`); });
  p.on("pageerror", e => w.all.push(`PAGEERROR ${String(e).slice(0, 200)}`));
  return w;
}
/** Prints what settles a guess: every request since the press, and the overlay without its pages' source. */
export async function tell(p, w, what: string) {
  const html = await overlay(p).evaluate(d => { const c = d.cloneNode(true); c.querySelectorAll("iframe").forEach(f => f.removeAttribute("srcdoc")); c.querySelectorAll("style, script, svg").forEach(e => e.remove()); return c.outerHTML.replace(/\s+/g, " ").slice(0, 3500); }).catch(e => String(e).slice(0, 200));
  console.log(`T215TELL ${what} ASKED ${w.all.join(" | ")}\nT215TELL ${what} OVERLAY ${html}`);
}
/** Does this request ask for that section? A link to it inside a button ("popup") is no read of it. */
export const asksFor = (q, ids: (string | number)[]) => {
  const parts = q.path.split(/[/?&=,]/);
  if (parts.includes(String(ids[0])) || ids[1] !== undefined && new RegExp(`/sections/${ids[1]}(/|$|\\?)`).test(q.path)) return true;
  if (!/\/preview$/.test(q.only)) return false;
  const walk = (v, key = "") => typeof v === "string" ? v === ids[0] && key !== "popup" || /^[[{]/.test(v) && (() => { try { return walk(JSON.parse(v), key); } catch { return false; } })()
    : Array.isArray(v) ? v.some(x => walk(x, key)) : v && typeof v === "object" ? Object.entries(v).some(([k, x]) => walk(x, k)) : false;
  try { return walk(JSON.parse(q.body)); } catch { return false; }
};

export async function stage(width: number, long?: string) {
  const s = await openStage({ seedOffers: false, runtimeAssets: true });
  s.site("one");
  const first = await s.section("Welcome", welcome({ do: "skip" }, long)), next = await s.section("Next", [line("Next"), button("b_go", "Continue")]);
  const frame = async (f) => { await s.send("PUT", `/funnels/${f.funnel}/frame`, { frame_config_json: FRAME }); };
  const rules = async (quote: string) => (await s.send("GET", `/dyn/l7/settings?quote=${quote}`)).rules as Obj[];
  const setRules = (quote: string, list: Obj[]) => s.send("PUT", `/dyn/l7/settings?quote=${quote}`, { rules: list });
  const f = await s.funnel("Gift funnel", first, [next]); await frame(f);
  const help = String((await s.send("POST", "/sections", { section_name: "Help", activity: "quote_funnel", vertical: "finance", headline_text: "Help", status: "active", display_mode: "popup", continue_mode: "button",
    content_json: { components: [line("Help"), button("y", "Continue")] } })).public_id);
  await setRules(f.id, [{ id: "r0", popup: help, trigger: { kind: "manual" }, where: [first], once: true }]);
  const p = await s.open(width, 900); p.setDefaultTimeout(10_000);
  const w = await wall(p), me = { s, p, w, f, first, next, help, card: "", width, rules, setRules,
    async load() {
      await p.goto(`${editSection(first, f.id)}&funnel=${f.funnel}`); await p.waitForLoadState("load");
      await p.locator("[data-outline-qid]").first().waitFor({ state: "attached" }); await p.waitForTimeout(1200);
    },
    /** The row Button Gift in Layers, pressed until its panel stands. */
    async pick() {
      const row = shown(p.locator('[data-outline-qid="b_gift"] [data-outline-row]')).first();
      if (!await row.isVisible()) await shown(p.getByRole("tab", { name: "Layers" }).or(p.getByRole("button", { name: "Layers", exact: true }))).first().click();
      if (!await row.isVisible()) await shown(p.locator('[data-outline-qid="group"] [data-outline-row]')).first().click();
      const panel = shown(p.locator("[data-insp-entry=part-button]")).first();
      await until(p, panel, () => row.click({ timeout: 2000 }), 12);
      const tab = shown(p.locator("[data-insp-tab-btn]").filter({ hasText: /^\s*Content\s*$/ })).first();
      await until(p, shown(p.locator(TAP)).first(), () => tab.click({ timeout: 2000 }), 12);
    },
    /** The list Action opened; true = the page draws the list itself, false = the browser does. */
    async menu() {
      const box = shown(p.locator(TAP)).first();
      if (await shown(box.locator("select")).count()) { await shown(box.locator("select")).first().focus(); return false; }
      await shown(box.locator("button, [role=combobox], summary")).first().click();
      await shown(p.getByText("Open scratch card", { exact: true })).first().waitFor();
      return true;
    },
    async make() {
      await me.pick();
      if (await me.menu()) await shown(p.getByText("Open scratch card", { exact: true })).first().click();
      else await shown(p.locator(`${TAP} select`)).first().selectOption({ label: "Open scratch card" });
      await shown(p.getByText(/Scratch card made/)).first().waitFor();
      const list = await rules(f.id), mine = list.filter(r => r.popup !== help);
      if (mine.length !== 1) throw new Error(`set-up: rules ${JSON.stringify(list)}`);
      me.card = String(mine[0].popup);
      await fill(me.card);
      me.made = mine[0]; me.rule = { ...mine[0], shape: "sheet" };
      await setRules(f.id, list.map(r => r.popup === me.card ? me.rule : r));
      w.rule = q => asksFor(q, [help, s.rowId("leadgen_sections", help)]) ? { status: 404, body: '{"error":"not found"}' } : null;
    },
    async preview(ready = true) {
      const b = shown(p.locator("[data-studio-topbar] [data-preview-show]").or(p.locator("[data-studio-topbar]").getByRole("button", { name: /Preview$/ }))).first();
      w.log.length = 0; w.all.length = 0; w.sent.length = 0; w.refused.length = 0;
      await b.click(); await overlay(p).waitFor();
      if (ready) await me.stands("Welcome");
    },
    /** What the box Action says now, in the unsaved draft. */
    action: () => shown(p.locator(TAP)).first().evaluate(e => { const l = e.querySelector("select"); return l ? l.selectedOptions[0]?.textContent.trim() : e.textContent.replace(/\s+/g, " ").trim(); }).catch(() => "no Action box"),
    stands: (word: string) => stands(p, word),
    close: () => close(p),
    /** The same Welcome, card and rule as a visitor gets them: a second quote, made last, with Gift's link stored. */
    async visitor(w1: number, h1: number) {
      if (!me.live) await me.second();
      const v = await s.open(w1, h1); await v.goto("https://one.test/lg/gift"); await shown(v.getByRole("button", { name: "Gift", exact: true })).first().waitFor(); await v.waitForTimeout(900);
      return v;
    },
    async second() {
      const sec = await s.section("Welcome", welcome({ do: "popup_open", popup: me.card }, long)), q = await s.funnel("Visitor funnel", sec, [next]);
      await frame(q); await setRules(q.id, [{ ...me.rule, where: (me.rule.where ?? []).map(x => x === first ? sec : x) }]);
      s.link("one", q.id, "gift"); me.live = q.id;
    },
    /** "sheet", or the Centre card the editor itself stored; for the editor's funnel and the visitor's alike. */
    async shape(kind: string) {
      const shape = kind === "sheet" ? "sheet" : me.made.shape;
      for (const q of [f.id, me.live].filter(Boolean)) await setRules(q, (await rules(q)).map(r => { if (r.popup !== me.card) return r; const { shape: _, ...rest } = r; return shape === undefined ? rest : { ...rest, shape }; }));
    } };
  async function fill(id: string) {
    const now = await s.send("GET", `/sections/${id}`), c = typeof now.content_json === "string" ? JSON.parse(now.content_json) : now.content_json;
    const cover = c.components.find(x => x.props?.dyn?.scratch); if (!cover) throw new Error(`set-up: no cover in ${JSON.stringify(c)}`);
    cover.children = [...(cover.children ?? []), { ...line("Your prize"), question_id: "t_prize" }];
    await s.send("PATCH", `/sections/${id}`, { content_json: JSON.stringify(c) });
  }
  return me;
}
/** Both pages of the overlay show this word. */
export async function stands(p, word: string) {
  await shown(overlay(p).locator("iframe")).nth(1).waitFor();
  for (const i of [0, 1]) await shown(pageIn(p, i).getByText(word, { exact: true })).first().waitFor();
  await p.waitForTimeout(700);
}
export async function close(p) {
  await shown(overlay(p).getByRole("button", { name: /^(×|✕|Close|Close preview)$/ })).first().click();
  await overlay(p).waitFor({ state: "hidden" });
}
/** What a person sees in one page: a preview's iframe or the visitor's own window. */
export const look = (at): Promise<Obj> => at.locator("body").evaluate((body) => {
  const win = body.ownerDocument.defaultView, seen = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim(), all = [...body.querySelectorAll("*")].filter(e => !e.matches("script, style, template") && seen(e));
  const covers = all.filter(e => /^Scratch to reveal$/i.test(e.getAttribute("aria-label") ?? "") || /^Scratch to reveal$/i.test(own(e))).filter((e, i, l) => !l.some(o => o !== e && o.contains(e)));
  const pops = all.filter(e => e.matches("dialog, [role=dialog], [aria-modal=true]")).filter((e, i, l) => !l.some(o => o !== e && o.contains(e)));
  const r = covers[0]?.getBoundingClientRect(), hosts = all.filter(e => /lg-dyn-popup--/.test(String(e.className)));
  return { words: all.map(own).filter(Boolean), covers: covers.length, pops: Math.max(pops.length, hosts.length ? 1 : 0), shape: hosts.map(e => /lg-dyn-popup--([\w-]+)/.exec(String(e.className))[1]),
    cover: r && { fromBottom: Math.round(win.innerHeight - r.bottom), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) }, inside: !r || r.left >= 0 && r.top >= 0 && r.right <= win.innerWidth + 1 && r.bottom <= win.innerHeight + 1,
    window: [win.innerWidth, win.innerHeight] };
});
export async function settled(p, at) { let was = "", now = await look(at); for (let i = 0; i < 20 && JSON.stringify(now) !== was; i++) { was = JSON.stringify(now); await p.waitForTimeout(250); now = await look(at); } return now; }
/** The wheel turned over the edge of the overlay until this page stands whole in it, as a person does before pressing there. */
export async function bring(p, at) {
  if (!at.owner) return; // the visitor's own window
  const room = shown(overlay(p).locator("[data-overlay-pages]")).first();
  for (let i = 0; i < 12; i++) {
    const r = await room.boundingBox(), f = await at.owner().boundingBox(), low = Math.min(r.y + r.height, p.viewportSize().height) - 6, top = Math.max(r.y, 0);
    const by = f.y + f.height > low ? f.y + f.height - low : f.y < top ? f.y - top : 0;
    if (Math.abs(by) < 1) return;
    await p.mouse.move(r.x + 4, (top + low) / 2); await p.mouse.wheel(0, by); await p.waitForTimeout(200);
  }
  console.log(`T215TELL the wheel does not bring the page whole into view: ${JSON.stringify([await room.boundingBox(), await at.owner().boundingBox()])}`);
}
/** A person's press on a button of a page; false = the press never reached that button (a page that lets no press in). Counted at
 *  the window from the pointer going down: a page may keep the click itself from its buttons. */
export async function press(p, at, name: string) {
  await bring(p, at);
  const b = shown(at.getByRole("button", { name, exact: true })).first();
  await b.evaluate(e => { const w = e.ownerDocument.defaultView; w.__came = []; for (const k of ["pointerdown", "click"]) w.addEventListener(k, v => { if (v.isTrusted && v.composedPath().includes(e)) w.__came.push(k); }, { capture: true }); });
  const no = await b.click({ timeout: 5000 }).then(() => "", e => String(e).slice(0, 80)), came = await at.locator("body").evaluate(x => x.ownerDocument.defaultView.__came ?? []);
  console.log(`T215TELL press ${name}: came ${JSON.stringify(came)} ${no}`);
  return came.includes("pointerdown");
}
/** Gift pressed, and at once again if nothing lies over it yet; then what stands there (a card that never comes is a finding). */
export async function pressGift(p, at) {
  const gift = shown(at.getByRole("button", { name: "Gift", exact: true })).first();
  const landed = await press(p, at, "Gift");
  const open = await gift.evaluate(e => { const r = e.getBoundingClientRect(), t = e.ownerDocument.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!t && (e === t || e.contains(t)); }).catch(() => false);
  if (open) await gift.click({ timeout: 700 }).catch(() => {});
  for (let i = 0; i < 24 && !(await look(at)).covers; i++) await p.waitForTimeout(250);
  const v = await settled(p, at);
  if (!v.covers) console.log(`T215TELL no cover after Gift, press landed ${landed}: ${JSON.stringify(v)} BODY ${await at.locator("body").evaluate(b => { const c = b.cloneNode(true); c.querySelectorAll("style, script, svg").forEach(e => e.remove()); return c.innerHTML.replace(/\s+/g, " ").slice(0, 3000); })}`);
  return { ...v, landed };
}
export const closeCard = async (p, at) => { await bring(p, at); await shown(at.getByRole("button", { name: /^(×|✕|Close.*)$/ })).first().click(); for (let i = 0; i < 16 && (await look(at)).pops; i++) await p.waitForTimeout(250); return settled(p, at); };
/** The lines a person reads in the overlay itself (never the pages in it). */
export const lines = (p): Promise<string[]> => overlay(p).evaluate(d => [...d.querySelectorAll("*")].filter(e => !e.matches("script, style, option") && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 1).map(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim()).filter(Boolean));
/** All findings of a row at once, so that one red says everything. */
export const verdict = (bad: string[]) => expect(bad, JSON.stringify(bad)).toEqual([]);
export const shot = async (p, name: string) => { const dir = process.env.DESIGN_PICS; if (dir) await p.screenshot({ path: `${dir}/${name}.png` }); };
