// T31.1: the section editor of a section of an invented live funnel. first = its Text part, without a look of its own;
// second = its Choice part, with 5 as the number for all corners. Headline = the field of that name in Section settings.
import type { Route } from "playwright";
import { API, EDITOR, openKit, type Obj } from "./t02-nothing-lost";
import { MOST, answers, happens, openTab, pressUntil, typeOver, type Kit, type Tab } from "./dyn-t31-page";

let kit: Kit, made = 0;
type Which = "first" | "second";
const PART = { first: { row: /^\W*Text/, entry: "part-text", at: 0 }, second: { row: /^\W*Choice/, entry: "part-choice", at: 1 } } as const;
const cornerIn = (part?: Obj): unknown => Object.values((part?.look ?? {}) as Obj).map(l => l["box.corners.all"]).find(v => v !== undefined);

export interface HeldSave { arrived: Promise<void>; release(): Promise<void>; corner(): unknown; headline(): unknown }
export type SectionBench = Awaited<ReturnType<typeof openSectionBench>>;

export async function startSectionBench() {
  kit = await openKit();
  await (await openSectionBench()).close(); // the first page of a fresh machine is the slow one
}
export async function closeSectionBench() { await kit?.close(); }

export async function openSectionBench(width?: number) {
  const q = await kit.quote(`Made up ${++made}`, [1, 2].map(i => ({ headline: `Screen ${i}`, parts: [
    { type: "TextBlock", question_id: `t${i}`, props: { role: "body", text: "Words" } },
    answers(`k${i}`, { answer_card: { "box.corners.all": 5 } }),
    { type: "ContinueButton", question_id: `b${i}`, props: { label: "Continue" } }] })));
  kit.live(q);
  const id = q.sections[1]!, t: Tab = await openTab(kit, width), page = t.page;
  const module = page.locator('[data-studio-module="different-here"]:visible');
  const corner = () => module.locator('[data-look-key="box.corners.all"] input[type="number"]').first();
  const border = () => module.locator('[data-look-key="box.border.width"] input[type="number"]').first();
  const headline = page.locator("#lg-section-headline"), save = page.locator("#lg-section-save"), yes = page.locator("[data-insp-save-all]:visible");
  const isSave = (method: string, url: string) => method === "PATCH" && new URL(url).pathname === `${API}/sections/${id}`;
  const undo = page.locator('[data-studio-act="undo"]');
  let picked: Which = "first";

  const tab = (name: string) => page.locator(`[data-insp-tab-btn="${name}"]:visible`).first();
  const ready = () => page.locator("[data-outline-row=part]").first().waitFor();
  const pick = async (which: Which) => {
    const { row, entry } = PART[which];
    picked = which;
    await pressUntil(`the panel of the ${which} part opens`, () => page.locator("[data-outline-row=part]").filter({ hasText: row }).first().click(),
      () => page.locator(`[data-insp-entry="${entry}"]`).first().isVisible());
  };
  /** The picked part, its tab Style, the number in sight. */
  const openStyle = async () => {
    await pick(picked);
    await pressUntil("the number of 'Different here' stands in the tab Style", () => tab("Style").click(), () => corner().isVisible());
  };
  const openHeadline = async () => {
    await pressUntil("the Headline of Section settings opens", async () => {
      await page.locator("[data-outline-row=section]").first().click();
      if (!await headline.isVisible()) await tab("Content").click({ timeout: 2000 });
    }, () => headline.isVisible());
  };
  const pressSave = async () => { await save.click(); await yes.click(); };

  await page.goto(`${EDITOR}/admin/leadgen/sections/${id}/edit?quote_id=${q.id}&funnel=${q.funnel}`);
  await ready();
  await t.settled();

  return {
    page, corner, border, pick, openStyle, pressSave, secondCorner: "5",
    /** What a person types, one key after the other, wherever the cursor stands. */
    keys: (words: string) => page.keyboard.type(words, { delay: 15 }),
    async typeHeadline(words: string) { await openHeadline(); await typeOver(page, headline, words); },
    async headlineEnd() { await openHeadline(); await headline.click(); await page.keyboard.press("End"); },
    async headlineShown() { await openHeadline(); return headline.inputValue(); },
    /** The server stores the next save at once; its answer waits for release(). */
    async holdNextSave(): Promise<HeldSave> {
      let open!: () => void, body: Obj = {}, used = false, sent = false;
      const gate = new Promise<void>(r => { open = r; });
      const hold = async (route: Route) => {
        const r = route.request(), u = new URL(r.url());
        if (used || !isSave(r.method(), r.url())) return route.fallback();
        used = true;
        body = JSON.parse(r.postData() ?? "{}") as Obj;
        const res = await kit.ask(u.pathname + u.search, { method: "PATCH", headers: r.headers(), body: r.postData() });
        const bytes = Buffer.from(await res.arrayBuffer());
        sent = true;
        await gate;
        await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: bytes });
      };
      await page.route("**/*", hold);
      const content = () => (typeof body.content_json === "string" ? JSON.parse(body.content_json) : body.content_json) as Obj | undefined;
      return {
        arrived: happens("the save is sent and stored", async () => sent),
        async release() { const answer = page.waitForResponse(r => isSave(r.request().method(), r.url())); open(); await answer; },
        corner: () => cornerIn(content()?.components?.[0]), headline: () => body.headline_text,
      };
    },
    /** The editor has taken the held answer in: Save, off while a save runs, is on again for what was typed since. */
    async saveAnswered(_save: HeldSave) {
      await happens("Save is on again after the answer", () => save.isEnabled());
      await t.settled();
    },
    canSave: () => happens("Save is on", () => save.isEnabled(), 10_000).then(() => true, () => false),
    /** A save with nothing changed after the press: the editor loads the page again when it is stored. */
    async pressSaveAndWait() {
      const answer = page.waitForResponse(r => isSave(r.request().method(), r.url())), again = page.waitForEvent("load", { timeout: MOST });
      again.catch(() => {});
      await pressSave();
      const status = (await answer).status();
      if (status !== 200) throw new Error(`the save was answered with ${status}`);
      await again.catch(() => { throw new Error("never happened: the editor loads the page again after the save"); });
      await ready();
      await t.settled();
    },
    async reload() { await page.reload(); await ready(); await t.settled(); },
    async stored() {
      const row = kit.database.prepare("SELECT headline_text AS h FROM leadgen_sections WHERE public_id = ?").get(id) as Obj;
      return { corner: cornerIn(kit.stored(id)[0]), headline: row.h as string };
    },
    storedBorder: async () => Object.values((kit.stored(id)[0]!.look ?? {}) as Obj).map(l => l["box.border.width"]).find(v => v !== undefined) as unknown,
    storedSecondCorner: async () => cornerIn(kit.stored(id)[1]),
    canUndo: () => undo.isEnabled(),
    /** Undo stands in the menu 'More actions' at the top. */
    async pressUndo() {
      await pressUntil("Undo stands in the menu 'More actions'", () => page.locator('summary[title="More actions"]').click(), () => undo.isVisible());
      await undo.click({ timeout: 10_000 });
      await t.settled();
      await openStyle();
    },
    /** Every other field of 'Different here' as it stands. */
    otherValues: () => module.first().evaluate((m: any) => [...m.querySelectorAll("input,select,textarea")]
      .filter((e: any) => e.closest("[data-look-key]")?.dataset.lookKey !== "box.corners.all")
      .map((e: any) => `${e.closest("[data-look-key]")?.dataset.lookKey ?? ""}/${e.getAttribute("aria-label") ?? e.name}=${e.type === "checkbox" ? e.checked : e.value}`)) as Promise<string[]>,
    close: () => page.context().close(),
  };
}
