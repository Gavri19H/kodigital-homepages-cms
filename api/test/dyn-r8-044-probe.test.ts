// R8-044 (P07 WI-07, F4b): the action menus make the pop-up they open. In the real Studio at 1280 and 390, through the
// real save and a reload. Design: prototype, Button › Content › Action ("Open checkout sheet", "Open scratch card") and
// Scratch card › After reveal ("Open reward sheet", "Open checkout sheet"). On 70f2bc50 none of these entries exists.
import { mkdirSync } from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";

const TAP = '[data-insp-control="part-button/action/on-tap"]';
import { studioControl } from "./helpers/part-style";
// 1faf9b5db and T115: Content > After reveal can collapse to a list.
const revealSheet = (name: string) => studioControl(editor.page.locator(REVEAL)).pick(name);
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
/** A visitor's press on the Button, which floats without end: as soon as it has come in and its place differs between two frames,
 *  the mouse presses where it is at that moment. Only the button itself may lie there. */
const press = async (page: Awaited<ReturnType<typeof visitor>>) => {
  const button = page.locator('[data-question-id="q_allparts_1"]').first();
  const floating = await page.waitForFunction((el: any) => { // asked once a frame
    const floats = el.getAttribute("data-lg-motion") === "done" && el.getAnimations().some((run: any) => run.animationName === "lg-dyn-float" && run.playState === "running");
    const box = el.getBoundingClientRect(), before = el.topBefore;
    el.topBefore = floats ? box.top : undefined;
    return before !== undefined && floats && box.top !== before ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null;
  }, await button.elementHandle(), { polling: "raf", timeout: 10_000 });
  const at = (await floating.jsonValue())!;
  expect(await button.evaluate((el: any, { x, y }) => el.contains((globalThis as any).document.elementFromPoint(x, y)), at), "the button lies under the press").toBe(true);
  await page.mouse.click(at.x, at.y);
};

for (const width of [1280, 390]) describe(`at ${width}`, () => {
  it("a Button's menu makes a checkout sheet that sells this screen's plans", async () => {
    paywall();
    const before = await rules();
    await button(width);
    await shot(`button-menu-${width}`);
    await pick("Open checkout sheet");
    await madeLine().getByText("Checkout sheet made").waitFor();
    // The list of pop-ups is read again after the line: the menu has its name when that answer is there.
    await expect.poll(() => menu().locator("option:checked").textContent()).toBe("Open · Checkout sheet");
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
    await press(page);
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
    await revealSheet("Open reward sheet");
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
    await editor.save(); // left without saving, this sheet would go again
    await editor.open("part-scratch", 1280);
    await editor.tab("Content");
    await revealSheet("Open checkout sheet");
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
    await press(page);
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

// A pop-up made here goes with the edits that made it: after Undo the line offers to remove it, and leaving without
// saving removes it. Crossed with typing, Undo and Save, and with answers that come late.
describe.each([1280, 390])("a new pop-up and Undo, Save and leaving, at %i", width => {
  const cards = () => (editor.db.prepare("SELECT public_id, status FROM leadgen_sections WHERE section_name LIKE 'Scratch card%' ORDER BY id").all() as Obj[]);
  const history = (act: "undo" | "redo") => editor.page.locator(`[data-studio-act="${act}"]`).first().evaluate((el: any) => el.click());
  const made = async () => {
    await button(width);
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
    return (await rules()).at(-1)!.popup as string;
  };
  const checks = async () => JSON.stringify(JSON.parse((await editor.call("GET", `/quotes/${editor.ids.quote}/activation`)).text));

  it("Undo: no untrue “made”, an offer to remove it; Redo: made again", async () => {
    const before = await rules(), id = await made();
    await history("undo");
    await madeLine().getByText("Scratch card is still in this funnel.").waitFor();
    expect(await madeLine().innerText()).not.toContain("made");
    await history("redo");
    await madeLine().getByText("Scratch card made. Save this section to keep the link.").waitFor();
    await history("undo");
    await madeLine().getByRole("button", { name: "Remove it" }).click();
    await madeLine().getByText("Scratch card removed.").waitFor();
    expect([await rules(), cards()]).toEqual([before, [{ public_id: id, status: "archived" }]]);
    expect(await checks()).not.toContain("popup_never_opens." + id);
  }, 90_000);

  it("Undo on a Scratch card part", async () => {
    await editor.open("part-scratch", width);
    await editor.tab("Content");
    const reveal = editor.page.locator(REVEAL);
    await revealSheet("Open reward sheet");
    await reveal.getByText("Reward sheet made").waitFor();
    await history("undo");
    await reveal.getByText("Reward sheet is still in this funnel.").waitFor();
    expect(await reveal.getByText("Reward sheet made").count()).toBe(0);
    await reveal.getByRole("button", { name: "Remove it" }).click();
    await reveal.getByText("Reward sheet removed.").waitFor();
  }, 90_000);

  it("typed text, then the pick, then Undo and Redo: the text goes and comes as with every other pick, the offer comes", async () => {
    await button(width);
    const label = editor.page.locator('[data-insp-control="part-button/content/label"] input, [data-insp-control="part-button/content/label"] textarea').first();
    const plain = await label.inputValue();
    await label.fill("See my card");
    await pick("Open a link");
    await history("undo");
    await expect.poll(() => menu().evaluate((el: any) => el.selectedOptions[0].textContent)).not.toBe("Open a link");
    const kept = await label.inputValue();
    if (kept === plain) await label.fill("See my card");
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
    await history("undo");
    await madeLine().getByText("Scratch card is still in this funnel.").waitFor();
    expect(await label.inputValue()).toBe(kept);
    await history("redo");
    await madeLine().getByText("Scratch card made").waitFor();
    expect(await label.inputValue()).toBe("See my card");
  }, 90_000);

  it("Undo after it was removed: Save says that the link leads nowhere, and works after the action is picked again", async () => {
    const id = await made();
    await pick("Go to the next screen");
    await madeLine().getByRole("button", { name: "Remove it" }).click();
    await madeLine().getByText("Scratch card removed.").waitFor();
    await history("undo");
    await madeLine().getByText("Scratch card was removed. This section opens it again: pick the action once more.").waitFor();
    await editor.page.locator("#lg-section-save").click();
    await editor.page.getByText("This section opens “Scratch card”, which was removed. Pick that action once more, then save.").waitFor();
    expect(editor.writes.filter(row => row.method === "PATCH")).toEqual([]);
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
    await editor.save();
    const linked = editor.part("part-button").props.dyn.button_action.popup;
    expect([linked === id, cards().map(card => card.status)]).toEqual([false, ["archived", "active"]]);
  }, 90_000);

  it("a dead link stored before this visit stops no other edit", async () => {
    const id = await made();
    await editor.save();
    editor.db.prepare("DELETE FROM leadgen_sections WHERE public_id = ?").run(id);
    await button(width);
    await editor.page.locator('[data-insp-control="part-button/content/label"] input, [data-insp-control="part-button/content/label"] textarea').first().fill("Another label");
    // Stored, and the page stays to name the dead link: no reload to wait for.
    await editor.page.locator("#lg-section-save").click();
    await editor.page.getByText("worth checking:").first().waitFor();
    expect(editor.part("part-button").props).toMatchObject({ label: "Another label", dyn: { button_action: { popup: id } } });
  }, 90_000);

  it("Remove it while a save runs: nothing is removed under the save", async () => {
    const id = await made();
    let go = () => {};
    await editor.page.route(`**/sections/${editor.ids.sections["part-button"]}`, route => route.request().method() !== "PATCH" ? route.fallback()
      : new Promise<void>(end => { go = () => { void route.fallback().then(end); }; }));
    await editor.page.locator("#lg-section-save").click();
    await expect.poll(() => editor.page.locator("#lg-section-save").isDisabled()).toBe(true);
    await pick("Go to the next screen");
    await madeLine().getByRole("button", { name: "Remove it" }).click();
    await madeLine().getByText("Scratch card stays while this section is being saved. Press again after that.").waitFor();
    go();
    // The page doesn't load again after this save: the pick made meanwhile is still unsaved on it.
    await expect.poll(() => editor.part("part-button").props.dyn?.button_action?.popup).toBe(id);
    expect([editor.part("part-button").props.dyn.button_action.popup, cards()]).toEqual([id, [{ public_id: id, status: "active" }]]);
  }, 90_000);

  it("leaving without saving leaves nothing behind", async () => {
    const before = await rules(), id = await made();
    editor.page.on("dialog", dialog => { void dialog.accept(); });
    const seen: string[] = [], t0 = Date.now(), note = (x: string) => { seen.push(Date.now() - t0 + " " + x); };
    editor.page.context().on("request", q => { if (/new-popup|\/sections$/.test(q.url())) note("request " + q.method() + " " + q.url().slice(-40)); });
    editor.page.context().on("requestfailed", q => { if (/new-popup|\/sections$/.test(q.url())) note("failed " + q.url().slice(-40) + " " + q.failure()?.errorText); });
    editor.page.context().on("requestfinished", q => { if (/new-popup|\/sections$/.test(q.url())) note("finished " + q.url().slice(-40)); });
    note("page before " + JSON.stringify(await editor.page.evaluate(() => { const b = document.querySelector("#lg-section-save") as any; return { save: b?.disabled, aria: b?.getAttribute("aria-disabled"), busy: (window as any).__LG_INSPECTOR__?.studio?.sectionSaveBusy?.() }; })));
    await editor.page.goto("https://studio.test/admin/leadgen/sections"); note("there");
    await expect.poll(() => cards(), { timeout: 15_000 }).toEqual([{ public_id: id, status: "archived" }]).catch(e => { throw Error("PROBE044 " + JSON.stringify({ seen, writes: editor.writes.slice(-6).map((w: any) => [w.method, w.path, String(w.body).slice(0, 200), w.status]) }) + e.message); });
    expect(await rules()).toEqual(before);
  }, 90_000);

  it("saved: it stays, and what the saved section doesn't open goes", async () => {
    const id = await made();
    await editor.save();
    expect(cards()).toEqual([{ public_id: id, status: "active" }]);
    await editor.page.goto("https://studio.test/admin/leadgen/sections");
    await editor.page.waitForTimeout(500);
    expect(cards()).toEqual([{ public_id: id, status: "active" }]);
  }, 90_000);
});

describe.each([1280, 390])("Which offer does it sell?, at %i", width => {
  // A short list becomes a bar when all offer names fit.
  const offers = () => madeLine().locator("select[data-new-popup-offer]");
  const which = () => madeLine().locator("[data-new-popup-offer]:visible, [data-new-popup-offer] + [data-choice-bar]:visible");
  const twoOffers = async () => { expect((await editor.call("POST", `/dyn/l8/offers/${editor.ids.offers["plans"]}/duplicate`)).status).toBeLessThan(300); };

  it("Cancel makes nothing, gives the menu back, and every entry works", async () => {
    await twoOffers();
    const before = await rules();
    await button(width);
    await pick("Open checkout sheet");
    await which().waitFor();
    await shot(`button-which-offer-${width}`);
    await madeLine().getByRole("button", { name: "Cancel" }).click();
    await expect.poll(() => menu().isEnabled()).toBe(true);
    expect([await madeLine().isVisible(), await menu().inputValue(), await rules()]).toEqual([false, "continue", before]);
    expect(await menu().evaluate(el => el === (globalThis as any).document.activeElement)).toBe(true);
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
  }, 90_000);

  it("another part picked while it asks: the question goes and the menus work", async () => {
    await twoOffers();
    await button(width);
    const own = await editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.selected().question_id as string);
    await pick("Open checkout sheet");
    await which().waitFor();
    const select = (id: string | null) => editor.page.evaluate(qid => { (globalThis as any).__LG_INSPECTOR__.studio.select(qid); }, id);
    await select(null);
    await select(own);
    await expect.poll(() => menu().isEnabled()).toBe(true);
    expect(await which().count()).toBe(0);
    await pick("Open checkout sheet");
    await studioControl(offers()).select(editor.ids.offers["plans"]!);
    await madeLine().getByText("Checkout sheet made").waitFor();
  }, 90_000);

  it("the offers come late, after another part was picked: nothing is asked there", async () => {
    await twoOffers();
    await button(width);
    let go = () => {};
    await editor.page.route("**/dyn/l8/checkout-sources", route => new Promise<void>(end => { go = () => { void route.fallback().then(end); }; }));
    await pick("Open checkout sheet");
    await expect.poll(() => menu().isDisabled()).toBe(true);
    await editor.page.evaluate(() => { (globalThis as any).__LG_INSPECTOR__.studio.select(null); });
    go();
    await editor.page.waitForTimeout(300);
    expect(await editor.page.locator("[data-new-popup-offer]").count()).toBe(0);
  }, 90_000);
});

describe.each([1280, 390])("the Exit offer's settings and a new pop-up, at %i", width => {
  // The reader's case of 12-24: the settings read the rules first, then a menu adds one, then one Save stores both.
  it("“How often” changed, a scratch card made from its button, one Save: both rules stand and the button names the card", async () => {
    const id = editor.ids.sections["part-exit-offer"]!, more = "q_more_here";
    const content = (await popup(id)).content_json;
    content.components.push({ ...editor.part("part-button"), question_id: more });
    editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), id);
    const before = await rules(), mine = before.find(rule => rule.popup === id)!;
    expect(mine).toBeTruthy();
    await editor.open("part-exit-offer", width);
    const often = editor.page.locator('[data-insp-control="part-exit-offer/action/how-often"] [data-insp-option="Once per screen visit"]');
    await editor.tab("Content");
    await studioControl(editor.page.locator('[data-insp-control="part-exit-offer/action/how-often"]')).pick("Once per screen visit");
    await expect.poll(() => often.getAttribute("aria-pressed")).toBe("true");
    await editor.page.evaluate(qid => { (globalThis as any).__LG_INSPECTOR__.studio.select(qid); }, more);
    await editor.tab("Content");
    await pick("Open scratch card");
    await madeLine().getByText("Scratch card made").waitFor();
    await shot(`exit-offer-both-${width}`);
    await editor.save();
    const now = await rules(), card = now.at(-1)!;
    expect(now.slice(0, -1)).toEqual(before.map(rule => rule.id === mine.id ? { ...rule, once: "screen_visit" } : rule));
    expect(card).toMatchObject({ trigger: { kind: "manual" } });
    const saved = (await popup(id)).content_json.components as Obj[];
    expect(saved.find(part => part.question_id === more)!.props.dyn.button_action).toMatchObject({ do: "popup_open", popup: card.popup });
    expect(editor.errors).toEqual([]);
  }, 90_000);
});
