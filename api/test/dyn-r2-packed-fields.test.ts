// Release 2, S0-1029: three settings that did nothing. 'Hide here' in Show when, 'Beside next part' on Checkout, and Rating's
// 'Stars'. Written from the finds alone, before any product code of the repair was read. A setting counts when it still stands
// after Save and a new load, when it is stored, and (Hide here) when a visitor sees it. Every case ends with planted faults.
import type { ElementHandle, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { until, WIDTHS } from "./helpers/dyn-r2-sight";
import { pressIn, seenRow } from "./helpers/dyn-r2-ways";
import { setUp } from "./helpers/t37-controls";
import { operator } from "./helpers/t37-operator";
import { next, words, type SetUp } from "./helpers/t37-set-up";
import { EDITOR, VISITOR, type Obj } from "./helpers/t02-nothing-lost";
import { pick } from "./helpers/t41-stage";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const T = 120_000, HIDE = "Hide here", BESIDE = "Beside next part";
/** What the editor offered before: RATING_STARS, the list that rating-inspector.ts draws. */
const STARS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const PARTS = { Rating: { id: "q_rat", there: '[aria-label$="out of 5 stars"]' }, Subheadline: { id: "q_sub", there: ':text-is("Sub words here")' } } as const;
type Name = keyof typeof PARTS;
const j = (x: unknown) => JSON.stringify(x);

/** Every key of that name with something in it, wherever it stands in what is stored. */
function keys(node: unknown, name: RegExp, at = ""): Obj {
  if (!node || typeof node !== "object") return {};
  return Object.entries(node).reduce((all: Obj, [k, v]) => {
    const full = v && !(Array.isArray(v) && !v.length);
    return { ...all, ...(name.test(k) && full ? { [`${at}${k}`]: v } : {}), ...keys(v, name, `${at}${k}.`) };
  }, {});
}
const HIDDEN = /^(hide|hidden)/i, ROW = /^(row|side_by_side|beside)/i;
const isHidden = (part: Obj, want: boolean) => (Object.keys(keys(part, HIDDEN)).length > 0) === want ? "" : `stored as ${want ? "hidden" : "not hidden"} wanted, stored is ${j(part)}`;
const isBeside = (parts: Obj[], before: Obj, want: boolean) => (j(keys(parts, ROW)) !== j(before)) === want ? "" : `${want ? "a row" : "no row"} wanted in what is stored, saw ${j(keys(parts, ROW))}, before ${j(before)}`;

/** The switch a person sees beside the words 'Hide here'; a closed fold in the way is opened. */
async function hideSwitch(p: Page): Promise<ElementHandle<any>> {
  const find = async () => (await p.evaluateHandle(name => {
    const d = (globalThis as any).document, sees = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0;
    const panel = [...d.querySelectorAll("[data-insp-entry]")].find(sees) as any; if (!panel) return null;
    const own = (e: any) => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join("").trim();
    let e = [...panel.querySelectorAll("*")].find((x: any) => sees(x) && own(x) === name) as any;
    for (let i = 0; e && e !== panel && i < 6; e = e.parentElement, i++) { const s = e.querySelector("input[type=checkbox], [role=switch]"); if (s) return s; }
    return null;
  }, HIDE)).asElement() as ElementHandle<any> | null;
  let at = await find();
  for (let i = 0; !at && i < 14; i++) {
    const fold = p.locator("[data-insp-entry]:visible details:not([open]) > summary:visible"); if (!await fold.count()) break;
    await fold.first().click(); at = await find();
  }
  if (!at) throw new Error(`no switch ${HIDE} in sight`);
  return at;
}
const isOn = (p: Page) => hideSwitch(p).then(s => s.evaluate((e: any) => e.type === "checkbox" ? !!e.checked : e.getAttribute("aria-checked") === "true"));
const stands = async (p: Page, want: boolean) => await isOn(p) === want ? "" : `${HIDE} should be ${want ? "on" : "off"}, it is ${want ? "off" : "on"}`;
/** Pressed as a person does: on the switch, or on its words when the box itself is drawn by them. */
const press = async (p: Page) => { const s = await hideSwitch(p); if (await s.evaluate((e: any) => e.getBoundingClientRect().width > 2 && (globalThis as any).getComputedStyle(e).opacity !== "0")) await s.click(); else await p.locator("[data-insp-entry]:visible").getByText(HIDE, { exact: true }).click(); };
const turned = (p: Page) => hideSwitch(p).then(s => s.evaluate((e: any) => { if (e.type === "checkbox") e.checked = !e.checked; else e.setAttribute("aria-checked", String(e.getAttribute("aria-checked") !== "true")); }));

/** What stands chosen in a row: its pressed button, or the entry of its list. */
const chosen = async (p: Page, name: string, want: string) => {
  const now = await (await seenRow(p, name)).evaluate((e: any) => [...e.querySelectorAll("button, select")].filter((x: any) => x.checkVisibility())
    .filter((x: any) => x.tagName === "SELECT" || [x.getAttribute("aria-pressed"), x.getAttribute("aria-checked")].includes("true")).map((x: any) => (x.tagName === "SELECT" ? x.selectedOptions[0]?.label ?? "" : x.innerText).trim()).join(" + "));
  // A part that never had a choice shows none pressed: that is No as well.
  return (want === "No" ? ["", "No"].includes(now) : now === want) ? "" : `${name} should stand on ${want}, it stands on ${j(now)}`;
};
const starList = async (p: Page) => { const list = await (await seenRow(p, "Stars")).$("select"); if (!list) throw new Error("Stars has no list in sight"); return list; };
const offered = (p: Page) => starList(p).then(l => l.evaluate((e: any) => ({ now: Number.parseFloat(e.selectedOptions[0]?.label ?? ""), all: [...e.options].filter((o: any) => !o.disabled && !o.hidden).map((o: any) => Number.parseFloat(o.label)).sort((a: number, b: number) => a - b) as number[] })));
const offersAll = async (p: Page) => { const got = await offered(p); return j(got.all) === j(STARS) ? "" : `Stars should offer ${j(STARS)}, saw ${j(got)}`; };
const standsOn = async (p: Page, n: number) => { const got = await offered(p); return got.now === n ? "" : `Stars should stand on ${n}, saw ${j(got)}`; };

describe.skipIf(!hasSqlite)("release 2: three settings that did nothing", () => {
  let t: SetUp, club: string, n = 0;
  beforeAll(async () => {
    t = await setUp();
    vi.mocked(globalThis.fetch).mockImplementation(async (input: any, init?: any) => { // the card company, only read
      const url = new URL(String(input?.url ?? input)), method = String(init?.method ?? input?.method ?? "GET");
      if (method === "GET" && /\/v1\/prices\/price_four_weeks$/.test(url.pathname)) return Response.json({ id: "price_four_weeks", object: "price", active: true, livemode: false, currency: "usd", type: "recurring",
        unit_amount: 900, unit_amount_decimal: "900", recurring: { interval: "week", interval_count: 4 }, product: "prod_four_weeks", metadata: {} });
      return method === "GET" ? Response.json({ object: "list", has_more: false, data: [] }) : Response.json({ error: { type: "invalid_request_error", message: "Not part of this stand-in" } }, { status: 400 });
    });
    club = String((await t.kit.send("POST", "/dyn/l8/offers", { name: "Club", provider: "stripe", mode: "test", status: "active",
      products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900, interval: { unit: "week", count: 4 }, app_plan_id: "four_weeks", provider_ref: "price_four_weeks", labels: [] }],
      price_lists: [], codes: { from_link: false, items: [] },
      settings: { wallets: { apple_pay: false, google_pay: false, paypal: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } } })).id);
  }, 120_000);
  afterAll(() => t?.close());

  /** One first screen with these parts, a line of words and Continue; the funnel is live. */
  async function open(width: number, parts: Obj[]) {
    const s = await t.screen(`Main ${++n}`, [...parts, words("Below words"), next]), q = await t.funnel(`Packed ${n}`, s, [await t.plain("Thanks")]); t.kit.live(q);
    const p: Page = await t.kit.open(width, width === 390 ? 844 : 900); p.setDefaultTimeout(10_000);
    p.removeAllListeners("dialog"); p.on("dialog", d => { d.accept().catch(() => {}); });
    const op = operator(p, EDITOR), stored = () => t.kit.stored(s.public_id), part = (id: string) => stored().find(x => x.question_id === id)!;
    const at = async (id: string, tab?: string) => { await op.go(`/sections/${s.public_id}/edit?quote_id=${q.id}`); await pick(p, id); if (tab) await op.tab(tab); };
    /** A new private window of the same width; the words below must stand there first, so an empty page never counts. */
    async function visitor(name: Name, want: boolean, planted: string) {
      const v: Page = await t.kit.open(width, width === 390 ? 844 : 900);
      try {
        await v.goto(`${VISITOR}/lg`); await v.getByText("Below words", { exact: true }).filter({ visible: true }).first().waitFor();
        const there = v.locator(PARTS[name].there).filter({ visible: true });
        const judge = async () => (await there.count() > 0) === want ? "" : `a visitor should ${want ? "see" : "not see"} ${name}`;
        expect(await until(judge), planted).toBe("");
        if (want) await there.evaluateAll(all => all.forEach((e: any) => e.style.setProperty("display", "none", "important")));
        else await v.evaluate(() => { const d = (globalThis as any).document, e = d.createElement("div"); e.setAttribute("aria-label", "4 out of 5 stars"); e.textContent = "Sub words here"; d.body.prepend(e); });
        expect(await judge(), `planted for the visitor: ${name} ${want ? "taken away" : "put there"}`).not.toBe("");
      } finally { await v.context().close(); }
    }
    /** Save. A setting that does nothing leaves nothing to save, so no write is sent: then the look after the new load says what is wrong. A refused write still throws. */
    const save = () => op.saveScreen().catch((e: Error) => { if (!/waitForResponse: Timeout/.test(e.message)) throw e; console.log("R2 | Save sent nothing at", width); });
    return { p, op, at, save, stored, part, visitor };
  }
  const both = (): Obj[] => [{ type: "Subheadline", question_id: "q_sub", props: { text: "Sub words here" } }, { type: "Rating", question_id: "q_rat", props: { stars: 4, colour: "success", show: "stars" } }];

  describe.each(WIDTHS)("%s", (_, width) => {
    it.each(["Rating", "Subheadline"] as const)("Hide here on %s: on, Save, opened again: on, stored, not at the visitor; off: back", async name => {
      const { p, at, save, part, visitor } = await open(width, both()), { id } = PARTS[name];
      try {
        await visitor(name, true, "before the switch");
        await at(id, "Show when"); expect(await until(() => stands(p, false)), "at the start").toBe("");
        for (const on of [true, false]) {
          const when = on ? "switched on" : "switched off";
          await press(p); expect(await until(() => stands(p, on)), when).toBe("");
          await save(); await at(id, "Show when");
          expect(await until(() => stands(p, on)), `${when}, opened again`).toBe("");
          expect(isHidden(part(id), on), `${when}, stored`).toBe("");
          await visitor(name, !on, `${when}, the visitor's page`);
          await turned(p); expect(await stands(p, on), "planted: the switch turned in the page").not.toBe(""); await turned(p);
          const wrong = structuredClone(part(id)); if (on) for (const o of [wrong, wrong.props, wrong.props?.dyn, wrong.dyn]) for (const k of Object.keys(o ?? {})) { if (HIDDEN.test(k)) delete o[k]; } else wrong.hidden = true;
          expect(isHidden(wrong, on), "planted: the other state stored").not.toBe("");
        }
      } finally { await p.context().close(); }
    }, T);

    it("Hide here shows the state of the part that is open", async () => {
      const { p, op, at } = await open(width, both());
      try {
        await at("q_rat", "Show when"); await press(p); expect(await until(() => stands(p, true)), "Rating switched on").toBe("");
        for (const [id, on] of [["q_sub", false], ["q_rat", true], ["q_sub", false]] as const) {
          await pick(p, id); await op.tab("Show when"); expect(await until(() => stands(p, on)), `${id} after the change of part`).toBe("");
          await turned(p); expect(await stands(p, on), "planted: the state of the other part").not.toBe(""); await turned(p);
        }
      } finally { await p.context().close(); }
    }, T);

    it("Beside next part on Checkout: Yes, Save, opened again: Yes and stored; No: taken back", async () => {
      const { p, at, save, stored } = await open(width, [{ type: "Checkout", question_id: "q_pay", props: { source: { offer: club }, mode: "buy", show: { plans: true, summary: false, payment: true, guarantee: false } } }]);
      try {
        const before = keys(stored(), ROW), go = () => at("q_pay", "Style");
        await go(); expect(await until(() => chosen(p, BESIDE, "No")), "at the start").toBe("");
        for (const choice of ["Yes", "No"]) {
          await pressIn(p, BESIDE, choice); expect(await until(() => chosen(p, BESIDE, choice)), `${choice} pressed`).toBe("");
          await save(); await go();
          expect(await until(() => chosen(p, BESIDE, choice)), `${choice}, opened again`).toBe("");
          expect(isBeside(stored(), before, choice === "Yes"), `${choice}, stored`).toBe("");
          expect(isBeside(choice === "Yes" ? [] : [{ row: "planted" }], before, choice === "Yes"), "planted: the other choice stored").not.toBe("");
          await (await seenRow(p, BESIDE)).evaluate((e: any) => e.querySelectorAll("button").forEach((b: any) => { for (const a of ["aria-pressed", "aria-checked"]) if (b.hasAttribute(a)) b.setAttribute(a, String(b.getAttribute(a) !== "true")); }));
          expect(await chosen(p, BESIDE, choice), "planted: the other button pressed").not.toBe("");
          await go();
        }
      } finally { await p.context().close(); }
    }, T);

    it("Rating's Stars offers 1 to 5 in halves; 2.5 picked, Save, opened again: still 2.5", async () => {
      const { p, at, save, part } = await open(width, both());
      try {
        await at("q_rat", "Content"); expect(await until(() => standsOn(p, 4)), "at the start").toBe("");
        expect(await until(() => offersAll(p)), "the list").toBe("");
        await (await starList(p)).selectOption({ label: "2.5" }); await save(); await at("q_rat", "Content");
        expect(await until(() => standsOn(p, 2.5)), "opened again").toBe(""); expect(await until(() => offersAll(p)), "the list, opened again").toBe("");
        expect(part("q_rat").props.stars, "stored").toBe(2.5);
        await (await starList(p)).evaluate((e: any) => { for (const o of [...e.options]) if (!["2.5", "5"].includes(o.label.trim())) o.remove(); });
        expect(await offersAll(p), "planted: only 5 and the stored one").not.toBe("");
        await (await starList(p)).evaluate((e: any) => { e.selectedIndex = [...e.options].findIndex((o: any) => o.label.trim() === "5"); });
        expect(await standsOn(p, 2.5), "planted: 5 stands in the list").not.toBe("");
      } finally { await p.context().close(); }
    }, T);
  });
});
