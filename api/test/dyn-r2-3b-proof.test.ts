// Release 2, lane 3b: two causes, each ON (the code as it is, the fault recorded) and OFF (the suspected line changed in the served page of that case only).
// GREEN means: ON shows the fault and OFF does not. Nothing is repaired here.
import { expect, it } from "vitest";
import type { Locator, Page, Response, Route } from "playwright";
import { ready } from "./helpers/page-ready";
import { EDITOR, editor, go, openStage } from "./helpers/t41-stage";
import { button } from "./helpers/t39-stage";
import { splitPage } from "./helpers/dyn-t444-pair";
import { windowAt } from "./helpers/dyn-t444-check";
import { toPlan, world } from "./helpers/dyn-t227-page";
import { enter } from "./helpers/dyn-t129-page";
import { more, openWorld, plans, showPlans } from "./helpers/dyn-t244-offer";

const LONG = 150_000;
const tell = (name: string, seen: unknown) => process.stdout.write(`PROOF3B-C | ${name} | ${JSON.stringify(seen)}\n`);
const rest = async (p: Page, at: string) => { if (!await ready(p)) tell("page not at rest", at); };

/* ---------- the switch: a line of the served page, for one tab ---------- */
type Swap = readonly [line: string, instead: string];
async function serve(p: Page, swaps: readonly Swap[]) {
  const hits = swaps.map(() => 0);
  if (swaps.length) await p.route("**/*", (route: Route) => {
    const fulfill = route.fulfill.bind(route);
    route.fulfill = async (o = {}) => {
      if (o.body == null || !/html|javascript/.test(Object.entries(o.headers ?? {}).find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? o.contentType ?? "")) return fulfill(o);
      const was = Buffer.from(o.body as string).toString("utf8");
      let text = was;
      swaps.forEach(([line, instead], i) => { const parts = text.split(line); hits[i]! += parts.length - 1; text = parts.join(instead); });
      if (text === was) return fulfill(o);
      const headers = Object.fromEntries(Object.entries(o.headers ?? {}).filter(([k]) => !/^content-(length|security-policy)$/i.test(k)));
      return fulfill({ ...o, headers, body: text });
    };
    return route.fallback();
  });
  return () => { if (hits.some(n => !n)) throw new Error("SET-UP: a line to switch was not served: " + JSON.stringify(hits)); };
}

/* ---------- where the keyboard is ---------- */
interface Focus { on: string; visible: boolean; successor: boolean }
const focus = (p: Page) => p.evaluate(() => {
  const d = (globalThis as any).document, e = d.activeElement, r = e?.getBoundingClientRect();
  const visible = !!e && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 0 && r.height > 0;
  const on = e ? [e.tagName, e.getAttribute("aria-label") || e.value || e.innerText?.trim().slice(0, 40)].join(" ") : "nothing";
  return { on: /^(BODY|HTML)$/.test(e?.tagName) ? e.tagName : on, visible, successor: visible && !/^(BODY|HTML)$/.test(e.tagName) };
}) as Promise<Focus>;
async function hold(p: Page, at: Locator, what: string) {
  await at.focus();
  if (!await at.evaluate((e: any) => e === e.ownerDocument.activeElement)) throw new Error("SET-UP: no focus on " + what);
}
/** Presses Enter on the button and waits for the answer of its write. */
async function pressSave(p: Page, at: Locator, what: string, path: RegExp) {
  await hold(p, at, what);
  const [answer] = await Promise.all([
    p.waitForResponse((r: Response) => r.request().method() === "PUT" && path.test(new URL(r.url()).pathname), { timeout: 20_000 }), p.keyboard.press("Enter")]);
  if (!answer.ok()) throw new Error(`SET-UP: ${what} was refused: ${answer.status()} ${(await answer.text()).slice(0, 300)}`);
  await rest(p, "after " + what);
}
function judge(name: string, on: boolean, seen: Focus, also: Record<string, unknown> = {}) {
  tell(`${name} ${on ? "ON" : "OFF"}`, { ...seen, ...also });
  expect(seen.successor, on ? "ON: the fault is not there, a visible element holds the focus" : "OFF: still no visible element holds the focus").toBe(!on);
}

const ADD: Swap[] = [
  ["var focused = dialog.contains(document.activeElement) && document.activeElement;",
    "var focused = dialog.contains(document.activeElement) && document.activeElement; var proofHead = document.activeElement && document.activeElement.closest('thead th'), proofAt = proofHead ? proofHead.cellIndex : -1;"],
  ["if (focused) focused.focus({ preventScroll: true });",
    "if (focused) focused.focus({ preventScroll: true }); else if (proofAt > 0) grid.querySelectorAll('thead th')[proofAt].querySelector('summary').focus({ preventScroll: true });"],
];
const HEADER: Swap[] = [["save.disabled = !(inspector.canSave && inspector.canSave());",
  "save.disabled = !(inspector.canSave && inspector.canSave()) && document.activeElement !== save;"]];
const AUCTION: Swap[] = [["submit.disabled = pending || shares() === savedShares;",
  "submit.disabled = (pending || shares() === savedShares) && document.activeElement !== submit;"]];

// Only a Google Analytics connection offers its usual events (l11/usual-cells.ts): Moss.
async function onPlan(swaps: readonly Swap[], run: (p: Page) => Promise<void>) {
  const w = await world(1280, { have: ["Moss"] }), p = w.page;
  try {
    const served = await serve(p, swaps);
    await enter(w); await toPlan(p); served(); await rest(p, "Event plan");
    await run(p);
  } finally { await w.close(); }
}
/** Opens the menu of the connection and presses Add usual events, both with the keyboard. */
async function addEvents(p: Page) {
  const menu = p.locator("[data-l11-grid] thead summary:visible").first();
  await hold(p, menu, "the connection's menu"); await p.keyboard.press("Enter");
  const add = p.locator('[data-l11-grid] thead input[aria-label^="Add the usual events"]:visible').first();
  await add.waitFor(); await hold(p, add, "Add usual events"); await p.keyboard.press("Enter");
  await add.waitFor({ state: "hidden" }); await rest(p, "after Add usual events");
}

for (const on of [true, false]) {
  const how = on ? "ON" : "OFF";
  it(`focus 1 Add events ${how}`, () => onPlan(on ? [] : ADD, async p => {
    await addEvents(p);
    judge("Add events", on, await focus(p));
  }), LONG);

  it(`focus 2 header Save ${how}`, () => onPlan(on ? [] : HEADER, async p => {
    await addEvents(p);
    const save = p.locator("[data-insp-host-save]:visible");
    await save.waitFor();
    await pressSave(p, save, "header Save", /\/connectors$/);
    judge("header Save", on, await focus(p), await p.locator("[data-insp-host-save]").evaluate((e: any) => ({ saveOff: e.disabled, saveSeen: e.checkVisibility() })));
  }), LONG);

  it(`focus 3 auction Save ${how}`, async () => {
    const s = await openStage({ seedOffers: false, hasTouch: false });
    try {
      const pair = await splitPage(s), p = await editor(s, 1280);
      await p.setViewportSize(windowAt(1280)); p.setDefaultTimeout(6000);
      const served = await serve(p, on ? [] : AUCTION);
      await go(p, EDITOR + "/admin/leadgen/auction/" + pair.id + "/edit");
      await p.locator("button:visible").filter({ hasText: /^\s*Offers\s*$/ }).first().click();
      await button(p, /^Product offers/).click();
      await p.waitForURL(u => u.pathname.endsWith("/dyn/l8/auctions/" + pair.id));
      await p.locator("#l8-members-form").waitFor(); served(); await rest(p, "Offers and shares");
      const share = (id: string) => p.locator(`[data-l8-member="${id}"] input:not([type=hidden]):visible`);
      await share(pair.ids.Oak).fill("20"); await share(pair.ids.Pine).fill("80"); await p.keyboard.press("Tab");
      const save = p.locator('button[type=submit][form="l8-members-form"]:visible');
      await pressSave(p, save, "auction Save", /\/members$/);
      judge("auction Save", on, await focus(p), await save.evaluate((e: any) => ({ saveOff: e.disabled })));
    } finally { await s.close(); }
  }, LONG);
}

/* ---------- the plan's five buttons ---------- */
const RULE = "details>.l8-actions button{padding-inline:6px}";
interface Size { text: string; left: string; right: string; width: number; height: number; top: number; cut: boolean; out: boolean }
const sizes = (row: Locator) => row.locator("details>.l8-actions button:visible").evaluateAll((all: any[]) => all.map(e => {
  const w = e.ownerDocument.defaultView, c = w.getComputedStyle(e), r = e.getBoundingClientRect(), card = e.closest("[data-l8-product]").getBoundingClientRect();
  return { text: e.innerText.trim(), left: c.paddingLeft, right: c.paddingRight, width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10, top: Math.round(r.top),
    cut: e.scrollWidth > e.clientWidth + 1, out: r.right > card.right + 1 || r.right > w.innerWidth + 1 };
})) as Promise<Size[]>;

for (const width of [390, 1280] as const) for (const on of [true, false]) it(`plan buttons ${on ? "ON" : "OFF"} ${width}`, async () => {
  const w = await openWorld(width), p = w.page;
  try {
    await showPlans(p);
    if (!on) {
      const hits = await p.evaluate(rule => { let n = 0;
        for (const e of (globalThis as any).document.querySelectorAll("style")) if (e.textContent.includes(rule)) { e.textContent = e.textContent.replaceAll(rule, rule.replace("6px", "12px")); n++; }
        return n; }, RULE);
      if (hits !== 1) throw new Error("SET-UP: the rule stands in " + hits + " styles");
    }
    const row = plans(p).first();
    await more(row).click(); await row.locator('[data-l8-action="open-id-lists"]:visible').waitFor(); await rest(p, "More");
    const three = await sizes(row);
    await row.locator('[data-l8-action="open-id-lists"]:visible').click();
    await row.locator('[data-l8-action="refresh-id-lists"]:visible').waitFor(); await rest(p, "Browse IDs");
    const four = await sizes(row), all = [...new Map([...three, ...four].map(b => [b.text, b])).values()];
    const rows = new Set(three.map(b => b.top)).size;
    tell(`plan buttons ${on ? "ON" : "OFF"} ${width}`, { rowsOfTheThree: rows, three, afterBrowse: four });
    expect(three.length, "buttons beside each other").toBe(3);
    expect(all.length, "the five actions").toBe(5);
    expect([...new Set(all.flatMap(b => [b.left, b.right]))], "left and right inside").toEqual([on ? "6px" : "12px"]);
    // The other half of the ruling: with 12 px the three still share one row. A red here says: the switch alone is not enough.
    expect.soft(rows, "rows of the three").toBe(1);
    expect.soft(all.filter(b => b.cut || b.out).map(b => b.text), "cut or outside the card").toEqual([]);
  } finally { await w.close(); }
}, LONG);
