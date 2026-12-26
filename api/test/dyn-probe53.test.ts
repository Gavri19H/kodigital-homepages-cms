import type { Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
let kit: Awaited<ReturnType<typeof openKit>>;
beforeAll(async () => { kit = await openKit(); }, 120_000);
afterAll(() => kit?.close());
let n = 0;
type Toast = Obj | null;
/** theme: the saved theme's dyn.toast (undefined = no dyn at all); own: theme_json's own values. */
async function place(theme?: Obj, own?: Obj) {
  const name = `Probe ${++n}`;
  const id = String((await kit.send("POST", "/themes", { name, roles: { brand_primary: "#1B3A5C", accent: "#E85D26", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#D32F2F" },
    extra_roles: { brand_secondary: "#2A5080", surface_wash: "#E8EEF4", border: "#D2D9E5", text_muted: "#4A5568", button_primary_bg: "#1B3A5C", button_primary_text: "#FFFFFF", button_secondary_bg: "#F2F6FA" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    ...(theme && { dyn: { toast: theme } }) })).item.id);
  const q = await kit.quote(name, [1, 2].map(i => ({ headline: `S${i}`, parts: [{ type: "TextBlock", question_id: `t${i}`, props: { role: "body", text: "Words" } },
    { type: "ButtonAnswerGroup", question_id: `q${i}`, question_key: `k${i}`, internal_field: `k${i}`, answer_type: "enum", required: true,
      props: { label: "Question", auto_advance: false, dyn: { after_answer: { then: "message_stay", messages: { Yes: { text: "Thanks" }, No: { text: "Thanks" } } } } },
      choices: ["Yes", "No"].map(l => ({ label: l, value: l, analytics_id: `k${i}_${l}` })) },
    { type: "ContinueButton", question_id: `b${i}`, props: { label: "Continue" } }] })));
  await kit.send("PUT", `/funnels/${q.funnel}/theme`, { theme_json: { theme_id: id } });
  const put = (json: Obj) => kit.database.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?").run(JSON.stringify(json), q.funnel);
  if (own) put({ theme_id: id, ...own, engine: "dyn" });
  return { id, funnel: q.funnel, section: `${EDITOR}/admin/leadgen/sections/${q.sections[1]}/edit?quote_id=${q.id}&funnel=${q.funnel}`, page: `${EDITOR}/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}`,
    async theme(): Promise<Obj> { return (await kit.send("GET", `/themes/${id}`)).item; },
    own(): Obj { const { theme_id: _, looks: __, engine: ___, ...rest } = JSON.parse((kit.database.prepare("SELECT theme_json j FROM leadgen_funnels WHERE public_id=?").get(q.funnel) as Obj).j); return rest; } };
}
type Place = Awaited<ReturnType<typeof place>>;
const go = (p: Page, s: string) => p.locator(`${s}:visible`).first().click({ timeout: 2000 });
async function until(p: Page, sel: string, press: () => Promise<unknown>) {
  for (let i = 0; i < 25 && !await p.locator(sel).first().isVisible(); i++) { await press().catch(() => {}); await p.waitForTimeout(200); }
  await p.locator(sel).first().waitFor();
}
class Win {
  replies: string[] = []; gates: Array<Promise<void>> = [];
  constructor(readonly p: Page, readonly funnelPage: boolean) {}
  base = () => this.funnelPage ? "part-defaults/short-messages/" : "part-choice/action/message-after-an-answer/";
  sel(k: string) { return `[data-insp-control="${this.base()}${k === "style" && !this.funnelPage ? "message-look" : k}"]`; }
  async show() {
    if (this.funnelPage) return until(this.p, this.sel("style"), async () => { await go(this.p, "[data-tab=templates]"); await go(this.p, "[data-template-view=settings]"); await go(this.p, "[data-insp-screen=part-defaults]");
      await this.p.locator('[data-insp-entry=part-defaults] [data-insp-tab-btn]:visible').filter({ hasText: /message/i }).first().click({ timeout: 500 }).catch(() => {});
      await this.p.locator('[data-insp-entry=part-defaults] summary:visible').filter({ hasText: /short messages/i }).first().click({ timeout: 500 }).catch(() => {}); });
    await until(this.p, this.sel("style"), async () => { await this.p.locator("[data-outline-row=part]").filter({ hasText: /^\W*Choice/ }).first().click({ timeout: 2000 }); await go(this.p, '[data-insp-tab-btn="Content"]');
      if (!await this.p.locator(this.sel("style")).isVisible()) await this.p.locator("[data-insp-entry=part-choice] summary:visible").filter({ hasText: /^Message after an answer$/ }).first().click({ timeout: 2000 }); });
  }
  async pick(k: string, v: string) { await this.show(); await go(this.p, `${this.sel(k)} [data-insp-option="${v}"]`); await this.p.waitForTimeout(250); }
  async type(v: string) { await this.show(); const b = this.p.locator(`${this.sel("stays-for")} input`); await b.click(); await this.p.keyboard.press("ControlOrMeta+a"); await this.p.keyboard.press("Backspace"); if (v) await this.p.keyboard.type(v); await this.p.keyboard.press("Tab"); await this.p.waitForTimeout(250); }
  async press(times = 1): Promise<string> {
    const from = this.replies.length, b = this.p.locator(this.funnelPage ? "#lg-variant-save" : "#lg-section-save");
    if (times > 1) { await b.dblclick({ timeout: 4000, delay: 10 }).catch(() => {}); if (!this.funnelPage) await this.p.locator("[data-insp-save-all]:visible").dblclick({ timeout: 900 }).catch(() => {}); }
    else { await b.click({ timeout: 4000 }).catch(() => {}); if (!this.funnelPage) await this.p.locator("[data-insp-save-all]:visible").click({ timeout: 900 }).catch(() => {}); }
    await this.p.waitForTimeout(2200);
    const text = await this.p.evaluate(() => [...(globalThis as Obj).document.querySelectorAll("body *")].filter((e: Obj) => !/^(SCRIPT|STYLE|TEMPLATE)$/.test(e.tagName) && !e.children.length && e.checkVisibility() && /someone else|save again|could not|reload the page|must|can't keep/i.test(e.textContent ?? "")).map((e: Obj) => e.textContent.trim()).filter((t: string) => t.length < 400).join(" / "));
    return `${this.replies.slice(from).join(",")} ${text ? `SAYS ${text}` : "ok"}`;
  }
}
async function win(at: Place, funnelPage = false) {
  const p = await kit.open(1280, 1000), w = new Win(p, funnelPage);
  p.on("response", r => { const m = r.request().method(); if (/PUT|PATCH/.test(m) && /\/theme/.test(r.url())) w.replies.push(`${m}${r.status()}`); });
  await p.goto(funnelPage ? at.page : at.section);
  await w.show();
  return w;
}
const done = async (name: string, ws: Win[], at: Place, notes: unknown[], want?: { toast?: Toast; own?: Obj; refused?: boolean; last?: string }) => {
  const toast = (await at.theme()).dyn?.toast ?? null, own = at.own();
  for (const w of ws) await w.p.context().close();
  const got = { toast, own }, said = String(notes.at(want?.last ? notes.length - 1 : -1) ?? "");
  console.log(`P53 ${name} | theme ${JSON.stringify(toast)} own ${JSON.stringify(own)} | ${notes.join(" || ")}`);
  if (want && "toast" in want) expect(got.toast).toEqual(want.toast);
  if (want && "own" in want) expect(got.own).toEqual(want.own);
  if (want && "refused" in want) expect(/Someone else/.test(said)).toBe(want.refused);
};
const T = 90_000;
it("1 stays for", async () => { const at = await place(), a = await win(at, true); await a.type("5"); const x = await a.press(), mid = JSON.stringify(at.own()); await a.type(""); const y = await a.press(); await done("1", [a], at, [x, mid, y], { own: {}, refused: false }); }, T);
const useLook = async (w: Win) => { const r = '[data-insp-control="part-button/style/look-for-the-whole-funnel"] [data-insp-action="look-funnel-default"]';
  await until(w.p, r, async () => { await w.p.locator("[data-outline-row=part]").filter({ hasText: /Continue|Button/ }).last().click({ timeout: 2000 }); await go(w.p, '[data-insp-tab-btn="Style"]'); });
  await w.p.locator(r).first().click(); await w.p.waitForTimeout(2000); };
for (const other of [true, false]) it(`2 look press, other window saves: ${other}`, async () => { const at = await place({ style: "soft" }), a = await win(at), b = await win(at);
  await b.pick("style", "Outline"); const x = other ? (await a.pick("style", "Solid"), await a.press()) : "-"; await useLook(b); const own = JSON.stringify(at.own()); const y = await b.press();
  await done(`2 ${other}`, [a, b], at, [x, own, y], { refused: other, toast: { style: other ? "solid" : "outline" } }); }, T);
it("2 third press stores", async () => { const at = await place({ style: "soft" }), a = await win(at), b = await win(at); await b.pick("style", "Outline"); await a.pick("style", "Solid"); await a.press(); await useLook(b); const x = await b.press(), y = await b.press();
  await done("2 again", [a, b], at, [x, y], { toast: { style: "outline" }, refused: false }); }, T);
const cards = '[data-look-kind="column"]';
const reset = async (w: Win) => { await until(w.p, `${cards} [data-look-key="box.border.width"] [data-look-reset]`, async () => { await go(w.p, '[data-insp-entry=part-defaults] [data-insp-tab-btn="Answers"]').catch(() => {}); if (await w.p.locator(`${cards} [data-look-kind-toggle]`).getAttribute("aria-expanded") !== "true") await go(w.p, `${cards} [data-look-kind-toggle]`); await w.p.waitForTimeout(700);
  for (const s of await w.p.locator(`${cards} [data-look-tab-toggle][aria-expanded="false"]:visible`).all()) if (!await w.p.locator(`${cards} [data-look-key="box.border.width"] [data-look-reset]`).isVisible()) await s.click({ timeout: 500 }).catch(() => {}); });
  await w.p.locator(`${cards} [data-look-key="box.border.width"] [data-look-reset]`).click(); await go(w.p, `${cards} [data-look-save]`); await w.p.waitForTimeout(1800); return w.p.locator(`${cards} [data-look-status]`).textContent(); };
for (const other of [true, false]) it(`2 panel reset, other window saves: ${other}`, async () => { const at = await place({ style: "soft" }, { card_defaults: { border_width_px: 4 }, dyn: { toast: { style: "soft" } } }), a = await win(at, true), b = await win(at, true);
  await b.pick("style", "Outline"); const x = other ? (await a.pick("style", "Solid"), await a.press()) : "-"; const r = await reset(b), own = JSON.stringify(at.own()), y = await b.press();
  await done(`2 reset ${other}`, [a, b], at, [x, r, own, y], { refused: other, own: { dyn: { toast: { style: other ? "solid" : "outline" } } } }); }, T);
it("3 follow the theme, then Soft; 4 the sentence", async () => { const at = await place({ style: "outline" }, { dyn: { toast: { style: "solid" } } }), a = await win(at), b = await win(at);
  await go(a.p, "[data-insp-toast-theme] button"); await a.p.waitForTimeout(1500); const gone = JSON.stringify(at.own()); await b.pick("style", "Soft"); const x = await b.press(), mid = JSON.stringify(at.own()), y = await b.press();
  expect.soft(x).toContain("Someone else"); expect.soft(x.match(/save again/gi)?.length).toBe(1); await done("3+4", [a, b], at, [gone, x, mid, y], { own: { dyn: { toast: { style: "soft" } } }, refused: false }); }, T);
// The table in the starting states: s = section editor (shared theme), f = funnel page (own values).
const starts: Array<[string, Obj | undefined, Obj | undefined]> = [["theme set", { style: "soft", corner: "rounded" }, undefined], ["theme holds nothing", undefined, undefined], ["own group empty", { style: "soft", corner: "rounded" }, { dyn: {} }], ["own toast empty", { style: "outline", corner: "pill" }, { dyn: { toast: {} } }]];
for (const [label, theme, own] of starts) for (const f of [false, true]) {
  const get = async (at: Place) => ({ ...(await at.theme()).dyn?.toast, ...at.own().dyn?.toast }), tag = `${label} ${f ? "f" : "s"}`;
  const two = async () => { const at = await place(theme, own); return [at, await win(at, f), await win(at, f)] as const; };
  it(`row1 ${tag}`, async () => { const [at, a, b] = await two(); await a.pick("style", "Solid"); await b.pick("corners", "Square"); const x = await a.press(), y = await b.press(); expect.soft(await get(at)).toMatchObject({ style: "solid", corner: "square" }); await done(`row1 ${tag}`, [a, b], at, [x, y], { refused: false }); }, T);
  it(`row2+3 ${tag}`, async () => { const [at, a, b] = await two(); await a.pick("style", "Solid"); await b.pick("style", "Outline"); const x = await a.press(), y = await b.press(2); expect.soft(await get(at)).toMatchObject({ style: "solid" }); await done(`row2+3 ${tag}`, [a, b], at, [x, y], { refused: true }); }, T);
  it(`row4 both at once ${tag}`, async () => { const [at, a, b] = await two(); await a.pick("style", "Solid"); await b.pick("corners", "Square"); let free!: () => void; const gate = new Promise<void>(r => { free = r; }); let held = false;
    await b.p.route("**/theme*/**", async r => { if (/PUT|PATCH/.test(r.request().method()) && !held) { held = true; await gate; } return r.fallback(); }); await b.p.route("**/theme", async r => { if (r.request().method() === "PUT" && !held) { held = true; await gate; } return r.fallback(); });
    const pb = b.press(); await b.p.waitForTimeout(1500); const x = await a.press(); free(); await pb; await b.p.waitForTimeout(1500); expect.soft(held).toBe(true); expect.soft(await get(at)).toMatchObject({ style: "solid", corner: "square" }); await done(`row4 ${tag}`, [a, b], at, [x, b.replies.join(",")]); }, T);
  it(`row5 ${tag}`, async () => { const [at, a, b] = await two(); await a.pick("style", "Solid"); await b.pick("style", "Solid"); const x = await a.press(), y = await b.press(); expect.soft(await get(at)).toMatchObject({ style: "solid" }); if (f) { await a.pick("corners", "Square"); await a.press(); expect.soft(await get(at)).toMatchObject({ corner: "square" }); } await done(`row5 ${tag}`, [a, b], at, [x, y], { refused: false }); }, T);
}
// A setting being cleared: Soft and Rounded are stored as no value on the shared theme; on the funnel page an emptied number.
for (const f of [false, true]) { const tag = f ? "f" : "s", full = { style: "solid", corner: "square" };
  const two = async () => { const at = await place(full, f ? { dyn: { toast: full, answer_messages: { seconds: 5 } } } : undefined); return [at, await win(at, f), await win(at, f)] as const; };
  const clear = (w: Win) => f ? w.type("") : w.pick("style", "Soft");
  const secs = async (at: Place) => f ? at.own().dyn?.answer_messages?.seconds : (await at.theme()).dyn?.toast?.style;
  it(`clear row1 ${tag}`, async () => { const [at, a, b] = await two(); await clear(a); await b.pick("corners", f ? "Pill" : "Rounded"); const x = await a.press(), y = await b.press(); expect.soft([undefined, "soft"]).toContain(await secs(at)); await done(`clear1 ${tag}`, [a, b], at, [x, y], { refused: false }); }, T);
  it(`clear row2+3 ${tag}`, async () => { const [at, a, b] = await two(); await clear(a); await (f ? b.type("7") : b.pick("style", "Outline")); const x = await a.press(), y = await b.press(2); expect.soft([undefined, "soft"]).toContain(await secs(at)); await done(`clear2 ${tag}`, [a, b], at, [x, y], { refused: true }); }, T);
  it(`clear second ${tag}`, async () => { const [at, a, b] = await two(); await (f ? a.type("7") : a.pick("style", "Outline")); await clear(b); const x = await a.press(), y = await b.press(); expect.soft(await secs(at)).toBe(f ? 7 : "outline"); const z = await b.press(); expect.soft([undefined, "soft"]).toContain(await secs(at)); await done(`clear2b ${tag}`, [a, b], at, [x, y, z], { refused: false }); }, T);
  it(`clear row5 ${tag}`, async () => { const [at, a, b] = await two(); await clear(a); await clear(b); const x = await a.press(), y = await b.press(); expect.soft([undefined, "soft"]).toContain(await secs(at)); await done(`clear5 ${tag}`, [a, b], at, [x, y], { refused: false }); }, T);
}
