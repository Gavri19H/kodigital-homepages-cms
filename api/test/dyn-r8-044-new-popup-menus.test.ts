// R8-044 (P07 WI-07, F4b): the action menus make the pop-up they open. In the real Studio at 1280 and 390, through the
// real save and a reload. Design: prototype, Button › Content › Action ("Open checkout sheet", "Open scratch card") and
// Scratch card › After reveal ("Open reward sheet", "Open checkout sheet"). On 70f2bc50 none of these entries exists.
import { mkdirSync } from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";

const TAP = '[data-insp-control="part-button/action/on-tap"]';
const REVEAL = '[data-insp-control="part-scratch/action/when-revealed"]';
const SHOTS = process.env.R8_044_SHOTS;

let editor: Editor;
beforeEach(async () => { editor = await startEditor(); }, 120_000);
afterEach(async () => { await editor?.stop(); }, 30_000);
afterAll(async () => { await closePages(); });

const shot = async (name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await editor.page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const popup = async (id: string): Promise<Obj> => JSON.parse((await editor.call("GET", `/sections/${id}`)).text);
const rules = async (): Promise<Obj[]> => JSON.parse((await editor.call("GET", `/dyn/l7/settings?quote=${editor.ids.quote}`)).text).rules;
/** Every sentence the visitor would read in the pop-up's own parts. */
const words = (parts: Obj[]): string[] => parts.flatMap(part =>
  [part.props?.text, part.props?.label, ...words(part.children ?? [])]).filter(Boolean);
const button = async (width: number) => { await editor.open("part-button", width); await editor.tab("Content"); };
const menu = () => editor.page.locator(`${TAP} select`).first();
const pick = (label: string) => menu().selectOption({ label });
const madeLine = () => editor.page.locator("[data-l4-new-popup]");
/** A Checkout with an offer on the Button's screen, as on a paywall. */
const paywall = () => {
  const id = editor.ids.sections["part-button"]!;
  const row = editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id) as Obj;
  const content = JSON.parse(row.content_json);
  content.components.push({ ...editor.part("part-checkout"), question_id: "q_plans_here" });
  editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), id);
};

/** The open screen and the funnel's pop-ups as a visitor gets them: the saved records with the visitor's own scripts
 *  (studio/play.ts visitorPage). ▶ Preview shows one screen alone and leaves every pop-up out. */
const visitor = async (width: number) => {
  const html = await editor.page.evaluate(options => (globalThis as any).__LG_INSPECTOR__.visitorPage({ ...options, signal: new AbortController().signal }) as string,
    { funnel: editor.ids.funnel, variant: editor.ids.variant, device: width === 390 ? "mobile" : "desktop" });
  const page = await editor.page.context().browser()!.newPage({ viewport: { width, height: 900 } });
  await page.route("**/*", route => new URL(route.request().url()).pathname === "/" ? route.fulfill({ contentType: "text/html", body: html }) : route.abort());
  await page.goto("https://visitor.test/");
  return page;
};

for (const width of [1280, 390]) describe(`at ${width}`, () => {
  it("a Button's menu makes a checkout sheet that sells this screen's plans", async () => {
    paywall();
    const before = await rules();
    await button(width);
    await shot(`button-menu-${width}`);
    await pick("Open checkout sheet");
    await madeLine().getByText("Checkout sheet made").waitFor();
    expect(await menu().locator("option:checked").textContent()).toBe("Open · Checkout sheet");
    await shot(`button-checkout-made-${width}`);
    await editor.save();

    const action = editor.part("part-button").props.dyn.button_action;
    expect(action).toMatchObject({ do: "popup_open", popup: expect.any(String) });
    const sheet = await popup(action.popup);
    expect(sheet).toMatchObject({ section_name: "Checkout sheet", display_mode: "popup", status: "active" });
    const parts: Obj[] = sheet.content_json.components;
    expect(parts.map(part => part.type)).toEqual(["Checkout"]);
    expect(parts[0]!.props).toMatchObject({ source: editor.part("part-checkout").props.source, products: ["plan_a", "plan_b"],
      picked_first: "plan_b", show: { plans: false, summary: true, payment: true, guarantee: false } });
    // The funnel's other rules stand, and one "from a button" rule names the sheet.
    expect(await rules()).toEqual([...before, expect.objectContaining({ popup: action.popup, trigger: { kind: "manual" }, shape: "sheet_card" })]);

    // Opened again, the menu still names it.
    await button(width);
    await editor.page.waitForFunction(sel => (globalThis as any).document.querySelector(sel)?.selectedOptions[0]?.textContent === "Open · Checkout sheet", `${TAP} select`);
    // And a tap opens it, over the page.
    const page = await visitor(width);
    await page.locator('[data-lg-dyn-id="q_plans_here"]').getByText("Option A").click();
    await page.locator('[data-question-id="q_allparts_1"]').first().click();
    const sheetOpen = page.getByRole("dialog");
    await sheetOpen.locator("[data-l9-summary]").waitFor();
    await page.waitForTimeout(800); // it slides in
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/visitor-sheet-${width}.png` });
    // The plan picked on the page, once; the plans themselves stay on the page.
    expect(await sheetOpen.locator("[data-l9-line]").allTextContents()).toEqual(["Option A$10.00"]);
    expect(await sheetOpen.getByText("Option B").count()).toBe(0);
    // A sheet at the bottom on a phone, a centre card on a wide screen.
    expect(await sheetOpen.getAttribute("class")).toContain(width === 390 ? "lg-dyn-popup--sheet" : "lg-dyn-popup--card");
    await page.close();
    expect(editor.errors).toEqual([]);
  }, 90_000);

  it("a Scratch card's menu makes a reward sheet with nothing written for the visitor", async () => {
    await editor.open("part-scratch", width);
    await editor.tab("Content");
    await shot(`scratch-menu-${width}`);
    await editor.page.locator(REVEAL).getByRole("button", { name: "Open reward sheet" }).click();
    await editor.page.locator(REVEAL).getByText("Reward sheet made").waitFor();
    await shot(`scratch-reward-made-${width}`);
    await editor.save();
    const sheet = await popup(editor.part("part-scratch").props.dyn.scratch.popup);
    expect(sheet).toMatchObject({ section_name: "Reward sheet", display_mode: "popup" });
    const parts: Obj[] = sheet.content_json.components;
    expect(parts.map(part => part.type)).toEqual(["TextBlock", "TextBlock", "ContinueButton"]);
    expect(words(parts)).toEqual(["Continue"]);
    expect(parts[2]!.props.dyn.button_action).toEqual({ do: "popup_close" });
    expect((await rules()).at(-1)).toMatchObject({ popup: sheet.public_id, trigger: { kind: "manual" } });

    await editor.open("part-scratch", width);
    await editor.tab("Content");
    const shown = editor.page.locator('[data-insp-control="part-scratch/action/pop-up"] select');
    await editor.page.waitForFunction(() => (globalThis as any).document.querySelector('[data-insp-control="part-scratch/action/pop-up"] select')?.selectedOptions[0]?.textContent === "Reward sheet");
    expect(await shown.inputValue()).toBe(sheet.public_id);
    expect(editor.errors).toEqual([]);
  }, 90_000);
});

describe("the rest of the menu", () => {
  it("makes an empty scratch card, once, and removes it when the button points elsewhere", async () => {
    const before = await rules();
    await button(1280);
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
    const made = (await rules()).at(-1)!.popup;
    const card = (await popup(made)).content_json.components as Obj[];
    expect(card.map(part => part.type)).toEqual(["Stack"]);
    expect(card[0]!.props.dyn.scratch).toMatchObject({ cover: "brand_primary" });
    expect(words(card)).toEqual([]);

    await pick("Go to the next screen");
    await madeLine().getByText("Scratch card is still in this funnel").waitFor();
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
    expect((await rules()).length, "the same card again, not a second one").toBe(before.length + 1);

    await pick("Go to the next screen");
    await madeLine().getByRole("button", { name: "Remove it" }).click();
    await madeLine().getByText("Scratch card removed").waitFor();
    expect(await rules()).toEqual(before);
    expect((await popup(made)).status).toBe("archived");
    expect(editor.errors).toEqual([]);
  }, 90_000);

  it("without plans on the screen the sheet sells the only offer; with two it asks which", async () => {
    await button(1280);
    await pick("Open checkout sheet");
    await madeLine().getByText("Checkout sheet made").waitFor();
    const offer = editor.ids.offers["plans"];
    expect((await popup((await rules()).at(-1)!.popup)).content_json.components[0].props.source).toEqual({ offer });

    expect((await editor.call("POST", `/dyn/l8/offers/${offer}/duplicate`)).status).toBeLessThan(300);
    await editor.open("part-scratch", 1280);
    await editor.tab("Content");
    await editor.page.locator(REVEAL).getByRole("button", { name: "Open checkout sheet" }).click();
    const which = editor.page.locator(`${REVEAL} [data-new-popup-offer]`);
    await which.waitFor();
    await shot("scratch-which-offer-1280");
    await which.selectOption(offer!);
    await editor.page.locator(REVEAL).getByText("Checkout sheet 2 made").waitFor();
    expect((await popup((await rules()).at(-1)!.popup)).content_json.components[0].props.source).toEqual({ offer });
    expect(editor.errors).toEqual([]);
  }, 90_000);

  it("a refused rule leaves no pop-up behind and no dead button", async () => {
    await button(1280);
    await editor.page.route("**/dyn/l7/settings?*", route => route.request().method() === "PUT"
      ? route.fulfill({ status: 409, json: { error: "This funnel can't take it now." } }) : route.fallback());
    await pick("Open scratch card");
    await madeLine().getByText("This funnel can't take it now.").waitFor();
    expect(await menu().inputValue()).toBe("continue");
    const left = editor.db.prepare("SELECT status FROM leadgen_sections WHERE section_name = 'Scratch card'").all() as Obj[];
    expect(left).toEqual([{ status: "archived" }]);
  }, 90_000);
});

// The pop-up made here is taken back only when nothing opens it: asked at the press, by the editor of its draft and by the
// server of everything stored.
describe.each([1280, 390])("Remove it, at %i", width => {
  const status = async (id: string) => (await popup(id)).status;
  /** Makes the card, then points the button elsewhere, so the line offers to remove it. */
  const madeAndLeft = async () => {
    await button(width);
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
    const id = (await rules()).at(-1)!.popup as string;
    await pick("Go to the next screen");
    await madeLine().getByRole("button", { name: "Remove it" }).waitFor();
    return id;
  };

  it("a link that came back since the line was drawn keeps it", async () => {
    const id = await madeAndLeft(), before = await rules();
    // Undo puts the link back; the press comes from the line as it stood.
    const held = await madeLine().getByRole("button", { name: "Remove it" }).elementHandle();
    await editor.page.locator('[data-studio-act="undo"]').first().evaluate((el: any) => el.click());
    await editor.page.waitForFunction(sel => (globalThis as any).document.querySelector(sel)?.value === "popup_open", `${TAP} select`);
    await held!.evaluate((el: any) => el.click());
    await madeLine().getByText(/removed|stays|made/).waitFor();
    expect([await status(id), await rules()]).toEqual(["active", before]);
    await editor.save();
    expect(editor.part("part-button").props.dyn.button_action).toMatchObject({ do: "popup_open", popup: id });
    const page = await visitor(width);
    await page.locator('[data-question-id="q_allparts_1"]').first().click();
    await page.getByRole("dialog").waitFor();
    await page.close();
  }, 90_000);

  it("a link that is stored keeps it, though the draft has none", async () => {
    const id = await madeAndLeft(), before = await rules();
    // Stored meanwhile, as by the same section open in a second tab.
    const part = editor.part("part-button");
    editor.setPart("part-button", { ...part, props: { ...part.props, dyn: { ...part.props.dyn, button_action: { do: "popup_open", popup: id } } } });
    await madeLine().getByRole("button", { name: "Remove it" }).click();
    await madeLine().getByText(/“Scratch card” stays\. The section ".+" opens it\. Save this section first\./).waitFor();
    expect([await status(id), await rules()]).toEqual(["active", before]);
  }, 90_000);

  const REMOVE = "**/dyn/l7/new-popup/remove";
  const active = () => (editor.db.prepare("SELECT public_id FROM leadgen_sections WHERE section_name LIKE 'Scratch card%' AND status = 'active'").all() as Obj[]).map(row => row.public_id);

  it("removed, but the answer is lost: the same entry makes a new one and never links the one that is gone", async () => {
    const id = await madeAndLeft();
    let done = false;
    await editor.page.route(REMOVE, async route => {
      if (done) return route.fallback();
      done = true;
      expect((await editor.call("POST", "/dyn/l7/new-popup/remove", JSON.parse(route.request().postData()!))).status).toBe(200);
      await route.abort();
    });
    await madeLine().getByRole("button", { name: "Remove it" }).click();
    await madeLine().getByText("No answer from the server. Press again to remove Scratch card.").waitFor();
    expect(await status(id)).toBe("archived");
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
    await editor.save();
    const linked = editor.part("part-button").props.dyn.button_action.popup;
    expect([linked === id, active()]).toEqual([false, [linked]]);
  }, 90_000);

  it("the entry picked while the removal waits: the line ends on one pop-up that is there", async () => {
    await madeAndLeft();
    let go = () => {};
    const waits = new Promise<void>(resolve => { void editor.page.route(REMOVE, route => { resolve(); return new Promise<void>(end => { go = () => { void route.fallback().then(end); }; }); }, { times: 1 }); });
    await madeLine().getByRole("button", { name: "Remove it" }).click();
    await waits;
    await pick("Open scratch card");
    go();
    await madeLine().getByText("Scratch card made").waitFor();
    await editor.save();
    expect(active()).toEqual([editor.part("part-button").props.dyn.button_action.popup]);
  }, 90_000);

  it("a pop-up rule that opens it by itself keeps it", async () => {
    const id = await madeAndLeft();
    const list = (await rules()).map(rule => rule.popup === id ? { ...rule, trigger: { kind: "leave" } } : rule);
    expect((await editor.call("PUT", `/dyn/l7/settings?quote=${editor.ids.quote}`, { rules: list })).status).toBe(200);
    await madeLine().getByRole("button", { name: "Remove it" }).click();
    await madeLine().getByText("“Scratch card” stays. A pop-up rule of this funnel opens it.").waitFor();
    expect([await status(id), await rules()]).toEqual(["active", list]);
  }, 90_000);
});

// No answer is no refusal: the rule may be stored. A rule that names a pop-up that is gone makes the server refuse every
// later save of the funnel's pop-ups.
describe.each([1280, 390])("no answer while a pop-up is made, at %i", width => {
  const SETTINGS = "**/dyn/l7/settings?*";
  const saveAll = async () => (await editor.call("PUT", `/dyn/l7/settings?quote=${editor.ids.quote}`, { rules: await rules() })).status;
  const cards = () => editor.db.prepare("SELECT public_id, status FROM leadgen_sections WHERE section_name LIKE 'Scratch card%'").all() as Obj[];
  /** Answers one write of the page with silence; `stored` = the server took it before the line broke. */
  const silent = async (path: string, method: string, stored: boolean) => {
    let done = false;
    await editor.page.route(path, async route => {
      const req = route.request();
      if (req.method() !== method || done) return route.fallback();
      done = true;
      if (stored) {
        const url = new URL(req.url());
        const res = await editor.call(method, url.pathname.replace("/api/admin/leadgen", "") + url.search, JSON.parse(req.postData()!));
        if (res.status >= 300) throw new Error(res.text);
      }
      await route.abort();
    });
  };

  it("the rule was stored: the pop-up stays and the button opens it", async () => {
    const before = await rules();
    await button(width);
    await silent(SETTINGS, "PUT", true);
    await pick("Open scratch card");
    await madeLine().getByText(/made|answer|saved|fetch/i).filter({ hasNotText: "Making" }).waitFor();
    expect.soft(await saveAll(), "the pop-up rules can still be saved").toBe(200);
    const list = await rules();
    expect(list.length).toBe(before.length + 1);
    expect(cards()).toEqual([{ public_id: list.at(-1)!.popup, status: "active" }]);
    await editor.save();
    expect(editor.part("part-button").props.dyn.button_action).toMatchObject({ do: "popup_open", popup: list.at(-1)!.popup });
  }, 90_000);

  it("the rule was not stored: nothing is left, the line says so, and the next pick makes one", async () => {
    const before = await rules();
    await button(width);
    await silent(SETTINGS, "PUT", false);
    await pick("Open scratch card");
    await madeLine().getByText("No answer from the server. Nothing was made. Try again.").waitFor();
    expect([await rules(), cards().map(card => card.status), await saveAll()]).toEqual([before, ["archived"], 200]);
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
    expect(cards().map(card => card.status)).toEqual(["archived", "active"]);
  }, 90_000);

  it("the pop-up itself was stored without an answer: it is found again, not made twice", async () => {
    await button(width);
    await silent("**/api/admin/leadgen/sections", "POST", true);
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
    expect(cards()).toEqual([{ public_id: (await rules()).at(-1)!.popup, status: "active" }]);
  }, 90_000);

  it("a colleague's pop-up of the same name, made in the same moment, is left alone", async () => {
    await button(width);
    let theirs = "";
    await editor.page.route("**/api/admin/leadgen/sections", async route => {
      if (route.request().method() !== "POST" || theirs) return route.fallback();
      const body = JSON.parse(route.request().postData()!);
      expect((await editor.call("POST", "/sections", body)).status).toBeLessThan(300);
      body.content_json.components[0].question_id = "q_colleague";
      theirs = JSON.parse((await editor.call("POST", "/sections", body)).text).public_id;
      await route.abort();
    });
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
    expect((await rules()).at(-1)!.popup).not.toBe(theirs);
    expect(cards().map(card => card.status)).toEqual(["active", "active"]);
  }, 90_000);

  it("the line stays dead after the rule was stored: nothing is taken back, the same pick goes on with it", async () => {
    const before = await rules();
    await button(width);
    await silent(SETTINGS, "PUT", true);
    let dead = false;
    await editor.page.route(/\/dyn\/l7\/(settings|new-popup)/, route => dead ? route.abort() : route.fallback());
    editor.page.on("requestfailed", () => { dead = true; });
    await pick("Open scratch card");
    await madeLine().getByText("No answer from the server. Pick it again when you are back online.").waitFor();
    expect(await saveAll()).toBe(200);
    dead = false;
    editor.page.removeAllListeners("requestfailed");
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
    expect((await rules()).length).toBe(before.length + 1);
    expect(cards().length).toBe(1);
  }, 90_000);
});
