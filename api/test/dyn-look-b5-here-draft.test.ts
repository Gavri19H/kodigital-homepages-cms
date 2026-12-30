import * as S941 from "./helpers/s941";
import { exactWait } from "./helpers/page-ready";
import { chooseElement, studioControl } from "./helpers/part-style";
// S0 row 3995 (P10 row 3992): what is typed in "Different here" is part of the open section. One Save, one unsaved mark, one
// question when leaving; Undo takes it back, the canvas draws it before saving. Pressed in the real editor in Chromium.
import { headlineStyle, revealSetting, sizeRefusal, colourRefusal, stoppedAt } from "./helpers/dyn-look-style-fields";
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import "../src/admin/router";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Request } from "playwright";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { SECTION_CHANGED_MESSAGE } from "../src/admin/leadgen/section-revision";
import { CHANGED_ELSEWHERE } from "../src/admin/leadgen/save-fetch";
import { addSite, hasSqlite } from "./helpers/x06-a2-sqlite";

const PART = "part-headline", ROLE = "headline", KEY = "text.size";
describe.skipIf(!hasSqlite).each([390, 1280])("Different here is part of the section, at %i", width => {
  let editor: Editor;
  const asked: string[] = [];
  beforeAll(async () => {
    editor = await startEditor();
    editor.page.on("dialog", d => { asked.push(d.type()); d.accept().catch(() => {}); });
  }, 180_000);
  afterAll(() => editor?.stop());

  const panel = () => headlineStyle(editor.page);
  const box = (key = KEY) => panel().locator(`[data-look-key="${key}"] [data-look-input] input[type="number"]`).first();
  const ready = async () => { await revealSetting(box()); await expect.poll(() => panel().locator("[data-look-status]").textContent()).toBe(""); };
  const open = async () => {
    await editor.open(PART, width);
    const part = editor.part(PART); delete part.look; editor.setPart(PART, part);
    await editor.open(PART, width);
    await editor.tab("Style");
    await ready();
    expect(await panel().locator("[data-here-role]").inputValue()).toBe(ROLE);
    asked.length = 0; // Opening the fixture may dismiss the previous draft.
    editor.writes.length = 0;
  };
  /** Typed as a person does; the tab that holds the row is opened first. */
  const type = async (value: string, leave = true, key = KEY) => {
    const field = box(key);
    await revealSetting(field);
    await field.click(); // A real gesture also arms Chromium’s beforeunload prompt.
    await field.fill(value);
    if (leave) await field.blur();
  };
  const patches = () => editor.writes.filter(w => w.method === "PATCH");
  const stored = () => editor.part(PART).look?.[ROLE]?.[KEY];
  // The words of this part are the section's own headline.
  const headline = () => (editor.db.prepare("SELECT headline_text FROM leadgen_sections WHERE public_id = ?").get(editor.ids.sections[PART]!) as { headline_text: string }).headline_text;
  const saveOn = () => editor.page.locator("#lg-section-save").isEnabled();

  it("has no Save of its own; a value alone turns the Save at the top on, and that one stores it", async () => {
    await open();
    expect(await panel().locator("[data-look-save]").count()).toBe(0);
    expect(await saveOn()).toBe(false);
    await type("31");
    await expect.poll(saveOn).toBe(true);
    await editor.save();
    expect([stored(), patches().length]).toEqual([31, 1]);
    await editor.open(PART, width); await editor.tab("Style"); await ready();
    expect(await box().inputValue()).toBe("31");
  }, 90_000);

  it("Save pressed straight from the field, nothing left it yet: stored", async () => {
    await open();
    await type("33", false);
    await expect.poll(saveOn).toBe(true);
    await editor.save();
    expect(stored()).toBe(33);
  }, 90_000);

  // From dyn-look-p01-save-keep ("press straight after typing", Different here), with the Save that is left.
  it("Save pressed straight after a number: nothing moves under the pointer, one request, one write", async () => {
    await open();
    await type("12", false);
    const save = editor.page.locator("#lg-section-save");
    await save.scrollIntoViewIfNeeded(); // on a phone the top bar has scrolled away
    // The responsive panel fits lists and bars after the scroll. Take the
    // baseline after layout, before the press, keeping the full DOM comparison.
    await save.evaluate((el: any) => new Promise<void>(resolve => {
      const win = el.ownerDocument.defaultView;
      win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve()));
    }));
    const at = (await save.boundingBox())!;
    const under = () => editor.page.evaluate(([x, y]) => (globalThis as any).document.elementFromPoint(x, y)?.closest("button")?.id, [at.x + at.width / 2, at.y + at.height / 2] as const);
    const plans = () => editor.writes.filter(w => w.path.endsWith("/looks/plan") && JSON.parse(w.body).changes);
    // Everything in the panel but the row's dot and Reset (S0 4151), with its status line. A closed tab's hover text
    // (look-panel/shell.ts summary) draws nothing: it names the typed value, checked below.
    // The typed row's own choices tell the same as its dot: 12 is none of them, so "Theme" goes with the dot's coming. Read below.
    const choice = `[data-look-key="${KEY}"] [data-look-control="chips"] > button`;
    const drawn = () => panel().evaluate((el: any, choice) => { const copy = el.cloneNode(true); copy.querySelectorAll("[data-here-dot],[data-look-reset]").forEach((x: any) => x.remove()); copy.querySelectorAll("[data-look-tab-toggle][title]").forEach((x: any) => x.removeAttribute("title"));
      copy.querySelectorAll(choice).forEach((x: any) => x.removeAttribute("aria-pressed")); return copy.innerHTML as string; }, choice);
    const before = await drawn(), said = await panel().locator("[data-look-status]").textContent();
    expect(await save.isEnabled(), "the first press must reach Save").toBe(true);
    await editor.page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await editor.page.mouse.down();
    await editor.page.waitForTimeout(400);
    // The Save that is left stands in the top bar: it stays where it was, and nothing is worked out or redrawn until it is let go.
    expect([await save.boundingBox(), await under(), plans().length]).toEqual([at, "lg-section-save", 0]);
    expect([await save.isEnabled(), patches().length]).toEqual([true, 0]);
    expect(await drawn() === before, "nothing but the dot and Reset changed under the pointer").toBe(true);
    expect(await panel().locator(choice).evaluateAll((all: any[]) => [all.length > 1, all.filter(b => b.getAttribute("aria-pressed") !== "false").map(b => b.textContent)])).toEqual([true, []]);
    expect(await panel().locator("[data-look-tab-toggle][title]").evaluateAll((all: any[]) => all.map(e => e.title).join(" "))).toMatch(/\bSize 12 px\b/);
    expect([await panel().locator("[data-look-status]").textContent(), await editor.page.evaluate(() => (globalThis as any).document.activeElement?.id)]).toEqual([said, "lg-section-save"]);
    const loaded = waitForSectionSaved(editor.page), all = editor.page.locator("[data-insp-save-all]");
    await editor.page.mouse.up();
    if (await Promise.race([loaded.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
    await loaded;
    expect(plans().map(w => JSON.parse(w.body).changes)).toEqual([{ [KEY]: 12 }]);
    expect([patches().length, stored()]).toEqual([1, 12]);
    await editor.open(PART, width); await editor.tab("Style"); await ready();
    const row = panel().locator(`[data-look-key="${KEY}"]`);
    expect([await box().inputValue(), await row.locator("[data-look-reset]").evaluate((el: any) => el.hidden), await row.locator("[data-here-dot]").count()]).toEqual(["12", false, 1]);
  }, 90_000);

  const pickPart = (which: "first" | "last") => editor.page.locator("[data-outline-qid] [data-outline-row]")[which]().evaluate((el: any) => el.click());
  it("a refused value, then two other parts: Save is stopped, says why, goes back to it, and the right one is stored", async () => {
    await open();
    await type("999", false);
    await pickPart("last");
    await editor.page.waitForTimeout(500);
    await pickPart("first");
    await editor.page.waitForTimeout(500);
    expect(await saveOn()).toBe(true);
    await editor.page.locator("#lg-section-save").click();
    await stoppedAt(editor.page, sizeRefusal);
    await editor.tab("Style");
    await expect.poll(() => box().inputValue()).toBe("999");
    expect([patches(), stored()]).toEqual([[], undefined]);
    await type("27");
    await editor.save();
    expect(stored()).toBe(27);
    await editor.page.locator("[data-insp-save-status]").filter({ hasText: /^Saved\.$/ }).waitFor();
  }, 90_000);

  it("Undo pressed straight from the field takes the number back, not the words before it", async () => {
    await open();
    await editor.tab("Content");
    const words = editor.page.locator(`[data-insp-entry="${PART}"]:visible`).locator("textarea:visible, input[type=text]:visible").first();
    await words.fill("Kept words");
    await words.blur();
    await editor.tab("Style"); await ready();
    const was = await box().inputValue();
    await type("31", false);
    await editor.page.locator('[data-studio-act="undo"], [data-studio-undo], [data-act="undo"]').first().evaluate((el: any) => { el.ownerDocument.activeElement.blur(); el.click(); });
    await expect.poll(() => box().inputValue()).toBe(was);
    await editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.redo());
    await expect.poll(() => box().inputValue()).toBe("31");
    await editor.save();
    expect([stored(), headline()]).toEqual([31, "Kept words"]);
  }, 90_000);

  // S0 4137: beside values already stored, twice and back, back to the theme, and a request that breaks.
  it("beside stored values: twice, Undo, reload, Reset, a broken request; the neighbours stay", async () => {
    await open();
    const whole = editor.part(PART), others = { "text.weight": 700, "text.italic": true };
    editor.setPart(PART, { ...whole, look: { [ROLE]: { ...others, [KEY]: 20 } } });
    const look = () => editor.part(PART).look?.[ROLE], again = async () => { await editor.open(PART, width); await editor.tab("Style"); await ready(); };
    await again();
    expect(await box().inputValue()).toBe("20");
    await type("25"); await expect.poll(saveOn).toBe(true);
    await type("26"); await editor.page.waitForTimeout(500);
    await editor.page.locator('[data-studio-act="undo"]').first().evaluate((el: any) => el.click());
    await expect.poll(() => box().inputValue()).toBe("25");
    await editor.save();
    expect(look()).toEqual({ ...others, [KEY]: 25 });
    await again();
    expect(await box().inputValue()).toBe("25");
    // A request that breaks: said, the value stays, Save is not locked, and the next Save takes it along.
    await editor.page.route("**/looks/plan", route => route.abort());
    await type("28");
    await panel().locator("[data-look-status]").filter({ hasText: /\S/ }).waitFor();
    await editor.page.locator("#lg-section-save").click();
    await refusedSave();
    expect([await box().inputValue(), await saveOn(), look()]).toEqual(["28", true, { ...others, [KEY]: 25 }]);
    await editor.page.unroute("**/looks/plan");
    await editor.save();
    expect(look()).toEqual({ ...others, [KEY]: 28 });
    await again();
    await panel().locator(`[data-look-key="${KEY}"] [data-look-reset]`).first().evaluate((el: any) => el.click());
    await expect.poll(saveOn).toBe(true);
    await editor.save();
    expect(look()).toEqual(others);
  }, 120_000);

  it("Edit a copy asks the same: a refused value stops it, and no copy is made", async () => {
    // Only a section of a live funnel has the button.
    if (!editor.db.prepare("SELECT 1 FROM sites WHERE id = 'here-live'").get()) {
      addSite(editor.db, "here-live", "Example", "finance");
      editor.db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('here-live', 'here-live.example', 'active')").run();
      editor.db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) SELECT 'here-live', id, 1 FROM leadgen_quotes WHERE public_id = ?").run(editor.ids.quote);
    }
    await open();
    await type("999");
    const copies = () => editor.writes.filter(w => w.path.endsWith("/duplicate"));
    await editor.page.locator("[data-insp-edit-copy]").waitFor();
    await editor.page.locator("[data-insp-edit-copy]").evaluate((el: any) => el.click());
    const choice = editor.page.locator("[data-insp-copy-variants] button").first();
    if (await choice.count()) await choice.evaluate((el: any) => el.click());
    await editor.page.locator("[data-insp-save-status]").filter({ hasText: sizeRefusal }).waitFor();
    expect(copies()).toEqual([]);
  }, 90_000);

  it("a section saved elsewhere meanwhile: Save sends the opened version, is refused and the value stays", async () => {
    await open();
    await type("25");
    await expect.poll(saveOn).toBe(true);
    const opened = await editor.page.evaluate(async url => (await fetch(url)).headers.get("etag"), `/api/admin/leadgen/sections/${editor.ids.sections[PART]}`);
    expect(opened).toMatch(/^"s-[0-9a-f.]+"$/);
    const other = editor.part(PART); other.props = { ...other.props, dyn: { ...other.props?.dyn } }; other.look = { [ROLE]: { [KEY]: 19 } };
    editor.setPart(PART, other);
    const sent = editor.page.waitForResponse(res => res.request().method() === "PATCH");
    await editor.page.locator("#lg-section-save").click();
    const all = editor.page.locator("[data-insp-save-all]");
    if (await Promise.race([sent.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
    const reply = await sent;
    expect([reply.status(), reply.request().headers()["if-match"]]).toEqual([412, opened]);
    // T118 gives the operator the Studio conflict message. The API keeps the section-specific reason.
    expect(await reply.json()).toMatchObject({ code: "section_changed", error: SECTION_CHANGED_MESSAGE });
    await editor.page.locator("#lg-section-error").filter({ hasText: CHANGED_ELSEWHERE }).waitFor();
    expect([stored(), await box().inputValue()]).toEqual([19, "25"]);
  }, 90_000);

  it("a number typed and taken back leaves nothing to save and asks nothing", async () => {
    await open();
    const was = await box().inputValue();
    await type("33", false);
    await expect.poll(saveOn).toBe(true);
    await type(was);
    await expect.poll(saveOn).toBe(false);
    await editor.page.locator("#lg-section-save").evaluate((el: any) => el.click());
    await editor.page.waitForTimeout(300);
    expect([stored(), editor.writes.filter(w => w.method === "PATCH" || JSON.parse(w.body || "{}").changes)]).toEqual([undefined, []]);
  }, 90_000);

  it("words changed above and a value here, typed as a person does: both stored", async () => {
    await open();
    await editor.tab("Content");
    const words = editor.page.locator(`[data-insp-entry="${PART}"]:visible`).locator("textarea:visible, input[type=text]:visible").first();
    await words.fill("Other words");
    await words.blur();
    await editor.tab("Style");
    await ready();
    await type("29");
    await editor.save();
    expect([stored(), headline(), patches().length]).toEqual([29, "Other words", 1]);
  }, 90_000);

  it("a setting of the panel above and a value here, one Save: both stored", async () => {
    await open();
    const row = editor.page.locator(`[data-insp-control="${PART}/style/alignment"]:visible`);
    await row.locator("[data-insp-option]").last().click();
    await type("35");
    await editor.save();
    const part = editor.part(PART);
    expect([stored(), JSON.stringify(part).match(/"(right|end)"/)?.[1] !== undefined, patches().length]).toEqual([35, true, 1]);
  }, 90_000);

  it("another element, then another part, one Save: every value stored", async () => {
    await open();
    await type("37");
    const roles = await panel().locator("[data-here-role] option").evaluateAll((els: any[]) => els.map(el => el.value as string));
    await chooseElement(panel(), roles.find(role => role !== ROLE)!);
    await expect.poll(() => panel().locator("[data-look-key]").count()).toBeGreaterThan(0);
    await chooseElement(panel(), ROLE);
    await ready();
    expect(await box().inputValue()).toBe("37");
    const other = await editor.page.locator("[data-outline-qid] [data-outline-row]").count();
    expect(other).toBeGreaterThan(1);
    await editor.page.locator("[data-outline-qid] [data-outline-row]").last().evaluate((el: any) => el.click());
    await editor.page.waitForTimeout(500);
    await editor.save();
    expect(stored()).toBe(37);
  }, 90_000);

  it("the canvas draws it before saving, Undo takes it back there and in the panel, and leaving asks", async () => {
    await open();
    const drawn = () => editor.page.frames().filter(frame => frame !== editor.page.mainFrame()).length
      ? Promise.all(editor.page.frames().map(frame => frame.locator("h1, h2, .lg-headline").evaluateAll((els: any[]) => els.map(el => (globalThis as any).getComputedStyle(el).fontSize)).catch(() => [] as string[]))).then(all => all.flat())
      : editor.page.locator("h1, h2, .lg-headline").evaluateAll((els: any[]) => els.map(el => (globalThis as any).getComputedStyle(el).fontSize));
    await type("41");
    await expect.poll(drawn, { timeout: 15_000 }).toContain("41px");
    await editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.undo());
    await expect.poll(() => box().inputValue()).not.toBe("41");
    await expect.poll(drawn, { timeout: 15_000 }).not.toContain("41px");
    await type("43");
    await expect.poll(saveOn).toBe(true);
    await editor.page.goto("https://studio.test/admin/leadgen/sections").catch(() => {});
    expect([asked, patches()]).toEqual([["beforeunload"], []]);
  }, 90_000);

  // C-0100, S0 4166. All 15 orders of actions run without a browser in dyn-look-s6-here-studio; here the ones that lost work, by hand.
  const act = (name: string) => editor.page.locator(`[data-studio-act="${name}"]`).first().evaluate((el: any) => el.click());
  const rows = () => editor.page.locator("[data-outline-qid]").count();
  const press = () => editor.page.locator("#lg-section-save").click();
  const refusedSave = () => stoppedAt(editor.page, "Not changed. Try again.");
  /** The page gives a request up after 15 s (looks-copy/studio.ts, save-fetch.ts): a later answer shows nothing. */
  const alive = (asked: Request[]) => expect(asked.map(r => r.failure()), "the held answer was given up by the page before it was let go").toEqual(asked.map(() => null));
  describe.each(["slow", "broken"])("server %s", server => {
    let answer = () => {}; const asked: Request[] = [];
    const cut = async () => {
      asked.length = 0; const open = new Promise<void>(done => { answer = done; });
      await editor.page.route("**/looks/plan", async route => {
        if (!JSON.parse(route.request().postData() ?? "{}").changes) return route.fallback();
        if (server === "broken") return route.abort();
        asked.push(route.request()); S941.held("cut", "b5 cut", route.request()); await open;
        return route.fallback();
      });
    };
    const mend = async () => { await S941.slow("cut"); S941.said("cut"); alive(asked); answer(); await editor.page.unroute("**/looks/plan"); };
    /** Stopped with its reason, or waiting and saying so; stored once the server answers again. */
    const storedAtLast = async (value: number) => {
      if (server === "broken") {
        await press(); await refusedSave();
        expect([await box().inputValue(), stored(), patches()]).toEqual([String(value), undefined, []]);
        await mend();
        await editor.save();
      } else {
        const loaded = waitForSectionSaved(editor.page), all = editor.page.locator("[data-insp-save-all]");
        await press();
        await editor.page.locator("[data-insp-save-status]").filter({ hasText: /^Waiting for Different here: .+…$/ }).waitFor();
        expect([stored(), patches()]).toEqual([undefined, []]);
        await mend();
        if (await Promise.race([loaded.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
        await loaded;
      }
      expect(stored()).toBe(value);
    };

    it("a value here, another part changed, Undo: only that change goes, the value stays and is stored", async () => {
      await open(); await cut();
      await type("28");
      await pickPart("last");
      const was = await rows();
      await act("duplicate");
      await expect.poll(rows).toBe(was + 1);
      await act("undo");
      await expect.poll(rows).toBe(was);
      await editor.page.locator(`[data-outline-qid="${editor.part(PART).question_id}"] [data-outline-row]`).first().evaluate((el: any) => el.click());
      await editor.tab("Style");
      await expect.poll(() => box().inputValue()).toBe("28");
      await storedAtLast(28);
    }, 90_000);

    it("a value here, the part deleted, Undo in the notice: the part is back with its value", async () => {
      await open(); await cut();
      await type("28");
      const was = await rows();
      await act("delete");
      await expect.poll(rows).toBe(was - 1);
      if (server === "slow") { await S941.slow("cut"); S941.said("cut"); }
      if (server === "slow") { alive(asked); answer(); await exactWait(editor.page, 300); }
      await editor.page.locator("[data-studio-undo-toast] button").click();
      await expect.poll(rows).toBe(was);
      await editor.page.locator(`[data-outline-qid="${editor.part(PART).question_id}"] [data-outline-row]`).first().evaluate((el: any) => el.click());
      await editor.tab("Style");
      await expect.poll(() => box().inputValue()).toBe("28");
      if (server === "slow") { await mend(); await editor.save(); expect(stored()).toBe(28); } else await storedAtLast(28);
    }, 90_000);

    it("a value here, another part and back at once: the field shows the value, before and after the answer", async () => {
      await open(); await cut();
      await type("28");
      await pickPart("last");
      await editor.page.locator(`[data-outline-qid="${editor.part(PART).question_id}"] [data-outline-row]`).first().evaluate((el: any) => el.click());
      await editor.tab("Style");
      await expect.poll(() => box().inputValue()).toBe("28");
      await storedAtLast(28);
      await editor.open(PART, width); await editor.tab("Style"); await ready();
      expect(await box().inputValue()).toBe("28");
    }, 90_000);

    it("a stopped or waiting value taken back: the red sentence goes and there is nothing to save", async () => {
      await open(); await cut();
      const was = await box().inputValue();
      await type("28");
      if (server === "broken") { await press(); await refusedSave(); }
      await act("undo");
      await expect.poll(() => box().inputValue()).toBe(was);
      await mend();
      await editor.page.waitForTimeout(400);
      expect([await box().inputValue(), stored(), patches(), await editor.page.locator("#lg-section-error").textContent()]).toEqual([was, undefined, [], ""]);
    }, 90_000);
  });

  it("a server that never answers: Save gives up after a time, says so and keeps the value", async () => {
    await open();
    await editor.page.route("**/looks/plan", route => { if (!JSON.parse(route.request().postData() ?? "{}").changes) return route.fallback(); });
    await type("28");
    await press();
    await stoppedAt(editor.page, "Not changed. Try again.", 40_000);
    expect([await box().inputValue(), await saveOn(), patches()]).toEqual(["28", true, []]);
    await editor.page.unroute("**/looks/plan");
    await editor.save();
    expect(stored()).toBe(28);
  }, 120_000);

  it("half a colour is named beside the field, kept, stops Save and is asked about when leaving", async () => {
    await open();
    const hex = panel().locator('[data-look-key="text.colour"] [data-look-input] input[type="text"]').first();
    const half = async () => {
      await revealSetting(panel().locator('[data-look-key="text.colour"]').first());
      await hex.click();
      await hex.fill("#12");
    };
    await half();
    await expect.poll(saveOn).toBe(true);
    await hex.blur();
    await panel().locator("[data-look-status]").filter({ hasText: colourRefusal }).waitFor();
    await press(); await stoppedAt(editor.page, colourRefusal);
    expect([await hex.inputValue(), patches()]).toEqual(["#12", []]);
    await hex.fill("#123456"); await hex.blur();
    await editor.save();
    expect(editor.part(PART).look?.[ROLE]?.["text.colour"]).toBe("#123456"); // the rest of the band it wears is written out beside it
    await open();
    await half(); await hex.blur();
    await editor.page.goto("https://studio.test/admin/leadgen/sections").catch(() => {});
    expect([asked, patches()]).toEqual([["beforeunload"], []]);
  }, 120_000);

  it.each(["a list's pick", "a move without a button"])("a press whose release is swallowed ends with %s", async how => {
    await open();
    const fire = (name: string, on: string) => editor.page.locator(on).first().evaluate((el: any, type) => {
      const win = el.ownerDocument.defaultView;
      el.dispatchEvent(type === "change" ? new win.Event(type, { bubbles: true }) : new win.PointerEvent(type, { bubbles: true, buttons: type === "pointerdown" ? 1 : 0 }));
    }, name);
    const sent = () => editor.writes.filter(w => w.path.endsWith("/looks/plan") && JSON.parse(w.body).changes).length;
    await revealSetting(box());
    await fire("pointerdown", "#lg-section-save");
    await box().evaluate((el: any) => { el.value = "28"; el.dispatchEvent(new el.ownerDocument.defaultView.Event("input", { bubbles: true })); el.dispatchEvent(new el.ownerDocument.defaultView.Event("change", { bubbles: true })); });
    await editor.page.waitForTimeout(300);
    expect(sent()).toBe(0);
    if (how === "a list's pick") await fire("change", "select:visible"); else await fire("pointermove", "body");
    await expect.poll(sent).toBe(1);
    await editor.save();
    expect(stored()).toBe(28);
  }, 90_000);

  // S0 4228: the crossings with the neighbours. (panel above changed / Save running / an answer arriving) x (typing / Undo / Save).
  describe("crossing with its neighbours", () => {
    // Each case starts from the alignment of the fixture, not from the one the case before it stored.
    const fresh = async () => { const part = editor.part(PART); part.layout = { ...part.layout, align: "center" }; editor.setPart(PART, part); await open(); };
    const align = () => editor.page.locator(`[data-insp-control="${PART}/style/alignment"]:visible [data-insp-option]`).last().click();
    const aligned = () => /"(right|end)"/.test(JSON.stringify(editor.part(PART)));
    const status = () => editor.page.locator("[data-insp-save-status]").textContent();
    /** Holds back the answers to values typed here, or the section's own save, until let go. */
    const hold = async (what: "answer" | "save") => {
      let go = () => {}; const gate = new Promise<void>(done => { go = done; }), url = what === "answer" ? "**/looks/plan" : "**/sections/lgs_*";
      let held = 0; const asked: Request[] = [];
      await editor.page.route(url, async route => {
        const req = route.request();
        if (what === "save" ? req.method() === "PATCH" : JSON.parse(req.postData() ?? "{}").changes) { held++; asked.push(req); await gate; }
        return route.fallback();
      });
      return { held: () => held, go: async () => { alive(asked); go(); await editor.page.waitForTimeout(600); await editor.page.unroute(url); } };
    };
    const startSave = async () => {
      const save = await hold("save");
      await press();
      const all = editor.page.locator("[data-insp-save-all]");
      await expect.poll(async () => { if (await all.isVisible()) await all.click(); return save.held(); }).toBe(1);
      return save;
    };

    it("alignment above, then 999, then 28, Undo: 999 is back, the alignment stays and is stored", async () => {
      await fresh();
      await align();
      await type("999");
      await panel().locator('[data-look-status][role="alert"]').filter({ hasText: sizeRefusal }).waitFor();
      await type("28");
      await expect.poll(() => panel().locator("[data-look-status]").textContent()).toBe("");
      await act("undo");
      await expect.poll(() => box().inputValue()).toBe("999");
      await type("27");
      await editor.save();
      expect([stored(), aligned()]).toEqual([27, true]);
    }, 90_000);

    it.each(["before", "after"])("a value on its way, the alignment above, Undo %s the answer: only the alignment goes", async when => {
      await fresh();
      const answer = await hold("answer");
      await type("28");
      await align();
      if (when === "after") await answer.go();
      await act("undo");
      if (when === "before") await answer.go();
      await expect.poll(() => box().inputValue()).toBe("28");
      await editor.save();
      expect([stored(), aligned()]).toEqual([28, false]);
    }, 90_000);

    it.each([["the alignment", "still in the field"], ["the alignment", "the field left"], ["only words", "still in the field"], ["only words", "the field left"]])(
      "typed while a Save of %s runs, %s when it ends: the page stays, the value stays, the next Save stores it", async (saved, how) => {
      await fresh();
      const text = saved + ", " + how, there = () => saved === "only words" ? headline() === text : aligned();
      if (saved === "only words") {
        await editor.tab("Content");
        const words = editor.page.locator(`[data-insp-entry="${PART}"]:visible`).locator("textarea:visible, input[type=text]:visible").first();
        await words.fill(text); await words.blur();
        await editor.tab("Style"); await ready();
      } else await align();
      const save = await startSave();
      await type("28", how !== "still in the field");
      await save.go();
      await expect.poll(there).toBe(true);
      await expect.poll(saveOn).toBe(true);
      expect([await box().inputValue(), stored(), await status()]).toEqual(["28", undefined, expect.not.stringMatching(/^Saved/)]);
      await editor.save();
      expect([stored(), there()]).toEqual([28, true]);
    }, 90_000);

    it("typed and taken back while a Save runs: saved, and nothing of the value", async () => {
      await fresh();
      await align();
      const save = await startSave(), loaded = waitForSectionSaved(editor.page);
      await type("28");
      await act("undo");
      await save.go();
      await loaded;
      expect([stored(), aligned()]).toEqual([undefined, true]);
    }, 90_000);

    // S0 4246: the Save is written and only its answer is late. A question asked then is worked out on the row that already
    // holds the Save, so a setting just stored looks like no change there and its value would go with the answer.
    const bold = () => studioControl(panel().locator('[data-look-preset="part-headline/style/weight"] [data-look-control="chips"]')).pick("Bold");
    const weight = () => editor.part(PART).look?.[ROLE]?.["text.weight"];
    const plans = () => editor.writes.filter(w => w.path.endsWith("/looks/plan") && JSON.parse(w.body).changes);
    // T115 routes Bold through the same look planner. Check its plan separately
    // from the questions asked while its section Save is in flight.
    const questions = () => plans().length - 1;
    /** The words as the canvas draws them: size and weight. */
    const drawnAs = async () => (await Promise.all(editor.page.frames().map(frame => frame.locator("h1, h2, .lg-headline").evaluateAll((els: any[]) => els.map(el => { const css = (globalThis as any).getComputedStyle(el); return css.fontSize + " " + css.fontWeight; })).catch(() => [] as string[])))).flat();
    /** One Save whose answer is held back until let go; then it is the server's own, a refusal (nothing written) or none at all. */
    const lateAnswer = async (ends: "stored" | "refused" | "lost before it was written" | "lost after it was written") => {
      let go = () => {}, held = 0; const gate = new Promise<void>(done => { go = done; }), late: Request[] = [];
      await editor.page.route("**/sections/lgs_*", async route => {
        if (held || route.request().method() !== "PATCH") return route.fallback();
        if (ends === "refused" || ends === "lost before it was written") {
          held++; S941.held("late", "b5 lateAnswer " + ends, route.request()); late.push(route.request()); await gate;
          return ends === "refused" ? route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"Busy. Try again."}' }) : route.abort();
        }
        const fulfill = route.fulfill.bind(route); // the server has written by the time it answers
        route.fulfill = async options => { held++; S941.held("late", "b5 lateAnswer " + ends, route.request()); late.push(route.request()); await gate; return ends === "stored" ? fulfill(options) : route.abort(); };
        return route.fallback();
      });
      await press();
      const all = editor.page.locator("[data-insp-save-all]");
      await expect.poll(async () => { if (await all.isVisible()) await all.click(); return held; }).toBe(1);
      expect(plans().map(w => JSON.parse(w.body).changes)).toEqual([{ "text.weight": 700 }]);
      /** Lets the answer go 600 ms later; gives the number of questions asked until then. */
      return async () => { await S941.slow("late"); await exactWait(editor.page, 600); S941.said("late"); const asked = questions(); alive(late); go(); return asked; };
    };
    const reopened = async () => { await editor.open(PART, width); await editor.tab("Style"); await ready(); };

    it("typed while the answer of a written Save is late: what that Save stored stays, the next stores both", async () => {
      await fresh(); await bold();
      const answered = await lateAnswer("stored");
      const first = weight();
      await type("28");
      const asked = await answered();
      await expect.poll(saveOn).toBe(true);
      await expect.poll(questions).toBe(1);
      expect(await box().inputValue()).toBe("28");
      await editor.save();
      expect({ first, weight: weight(), size: stored() }).toEqual({ first: 700, weight: 700, size: 28 });
      expect(asked, "questions while the Save ran").toBe(0);
      await reopened();
      expect([await box().inputValue(), await box("text.weight").inputValue()]).toEqual(["28", "700"]);
      await expect.poll(drawnAs, { timeout: 15_000 }).toContain("28px 700");
    }, 90_000);

    it.each(["refused", "lost before it was written"] as const)("typed while a Save runs whose answer is %s: the value stands, the next Save stores both", async ends => {
      await fresh(); await bold();
      const answered = await lateAnswer(ends);
      await type("28");
      expect(await answered(), "questions while the Save ran").toBe(0);
      await expect.poll(saveOn).toBe(true);
      expect([await box().inputValue(), weight(), stored()]).toEqual(["28", undefined, undefined]);
      await editor.save();
      expect([weight(), stored()]).toEqual([700, 28]);
    }, 90_000);

    // T336 reads the section on retry. An exact match confirms Bold, but a
    // different writer's change to the same column must still stop the Save.
    it.each(["unchanged", "changed elsewhere"])("lost reply after writing Bold, section %s: retry keeps the typed size", async version => {
      await fresh(); await bold();
      const answered = await lateAnswer("lost after it was written");
      await type("28");
      expect(await answered(), "questions while the Save ran").toBe(0);
      await expect.poll(saveOn).toBe(true);
      expect([await box().inputValue(), weight()]).toEqual(["28", 700]);
      expect(stored()).toBeUndefined();
      await editor.page.locator("#lg-section-error").filter({ hasText: "Save not confirmed. Try again." }).waitFor();
      if (version === "unchanged") {
        await editor.save();
        expect([weight(), stored(), patches().length]).toEqual([700, 28, 2]);
        return;
      }
      const other = editor.part(PART);
      other.look[ROLE]["text.italic"] = true;
      editor.setPart(PART, other);
      await press();
      const all = editor.page.locator("[data-insp-save-all]"), said = editor.page.locator("#lg-section-error:visible").filter({ hasText: CHANGED_ELSEWHERE });
      await expect.poll(async () => { if (await all.isVisible()) await all.click(); return said.count(); }).toBe(1);
      expect([await box().inputValue(), weight(), stored()]).toEqual(["28", 700, undefined]);
      expect(editor.part(PART).look[ROLE]["text.italic"]).toBe(true);
    }, 90_000);

    it("typed and taken back with Undo while the answer of a written Save is late: nothing is asked, Bold stays", async () => {
      await fresh(); await bold();
      const answered = await lateAnswer("stored"), loaded = waitForSectionSaved(editor.page);
      await type("28");
      await act("undo");
      await answered();
      await loaded;
      expect([weight(), stored(), questions()]).toEqual([700, undefined, 0]);
    }, 90_000);

    it("the answer for one field arrives while the person types in the next: focus and digits stay, both are stored", async () => {
      await fresh();
      const answer = await hold("answer");
      await type("28");
      const key = "text.weight"; // not the scale: it and the size exclude each other
      const field = box(key);
      await revealSetting(field);
      await field.click(); await field.press("ControlOrMeta+a"); await editor.page.keyboard.type("7");
      await answer.go();
      await editor.page.keyboard.type("00");
      expect([await field.inputValue(), await field.evaluate((el: any) => el.ownerDocument.activeElement === el), await box().inputValue()], key).toEqual(["700", true, "28"]);
      await editor.save(); // straight from the field
      expect(stored()).toBe(28);
      expect(String(editor.part(PART).look[ROLE][key])).toBe("700");
    }, 90_000);
  });
});
