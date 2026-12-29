import { afterAll, beforeAll, describe, it } from "vitest";
import type { Stage, Tab } from "./helpers/t39-stage";
import { newStage } from "./helpers/dyn-t156-title";
import { inspect } from "./helpers/dyn-t326-design";
import { title, run } from "./helpers/dyn-t326-rows";
import { equal, frame, settle } from "./helpers/dyn-t326-destination";
import { add, boxes, chips, valueButton, field, format, layer, load, names, on, place, previews, saveValue, scope,
  select, settings, start, stored, surfaces, toggle, windowOf, type At, type Box } from "./helpers/dyn-t326-values";
import { close } from "./dyn-t225-page";

const widths = [390, 1280];
const note = "Not loaded. Reload the page.";
function piece(id: number, width: number, rows: (row: Row) => void) {
  describe("piece " + id, () => {
    let s: Stage;
    beforeAll(async () => { s = await newStage(); }, 60_000);
    afterAll(async () => { await s?.close(); });
    rows((n, step, box, alone, body) => {
      it(title(n, width, step), () => run(step, async () => {
        const at = await place(s, alone);
        if (step === "Add → popup → insert Today") await s.send("PATCH", "/sections/" + at.section, { display_mode: "popup" });
        const p = await start(s, width, at, box);
        try { await body(p, at, s); } finally { await p.context().close(); }
      }), 60_000);
    });
  });
}
type Row = (n: number, step: string, box: Box, alone: boolean,
  body: (p: Tab, at: At, s: Stage) => Promise<void>) => void;

for (const [i,width] of widths.entries()) {
  for (const [j,box] of boxes.entries()) piece(9 + i * 3 + j, width, row => {
    for (const alone of [false, true]) for (const name of names) {
      const n = alone ? 14 : name === "City" && box === "Title" ? 20 : name === "Device type" ? 19 : 12;
      const step = box + " → " + name + (alone ? " outside a funnel" : " in a funnel");
      row(n, step, box, alone, async (p, at, s) => {
        if (alone && name === "Motivation") {
          // No prior page and therefore no earlier answers on a detached section.
          const w = await windowOf(p, box);
          equal(step, w.rows.filter(r => /^earlier answers$/i.test(r.group)).map(r => r.name), []);
          await close(p);
          return;
        }
        const chosen = await add(p, box, name);
        const draft = await field(p, box).inputValue();
        const key = draft.match(/\{\{v:(\w+)\}\}/)?.[1] ?? "";
        const spans = JSON.parse(await field(p, box).getAttribute("data-dyn-spans") || "{}");
        const expected = spans[key]?.var;
        await surfaces(p, box, chosen, "before Save");
        await saveValue(p);
        await load(p, at, box);
        const kept = stored(s, at, box);
        equal(step + " stored once", kept.length, 1);
        equal(step + " stored identity", !!expected && kept[0] === expected, true);
        await surfaces(p, box, chosen, "reloaded");
      });
    }
  });

  piece(15 + i, width, row => {
    row(13, "Title → Today → Show off → Device type → Save → reload", "Title", false, async (p, at, s) => {
      await add(p, "Title", "Today");
      await select(p, "Title");
      if (await on(p)) await toggle(p).click();
      await settle(p);
      equal("Show before adding", await on(p), false);
      await add(p, "Title", "Device type");
      await saveValue(p);
      await load(p, at, "Title");
      equal("Show after Save", await on(p), false);
      equal("both stored", stored(s, at, "Title").sort(), ["ready:device_type", "ready:today"]);
    });

    for (const id of ["choice", "yes-no", "text", "legal", "number", "popup"]) {
      row(15, "Add → " + id + " → insert Today", "Title", true, async p => {
        // The fixture is already a pop-up. Its Question shares the section Title.
        // Insert through Title, then open the pop-up view and check both places.
        if (id === "popup") {
          await add(p, "Title", "Today");
          const labels = (await chips(p, "Title").allTextContents()).map(t => t.replace(/^\{|\}$/g, "").split(/\s*·\s*/)[0]!.trim());
          equal("pop-up title value", labels, ["Today"]);
          equal("Title after pick", (await scope(p, "Title").innerText()).match(/Pick a quote above[^\n]*/gi) ?? [], []);
        }
        await p.locator("[data-rail-tab=add]").click();
        const tile = p.locator('[data-part-id="part-' + id + '"]').first();
        const group = tile.locator("xpath=ancestor::details[1]");
        if (!(await tile.isVisible())) await group.locator("summary").first().click();
        await tile.click();
        const panel = p.locator("[data-insp-entry=part-" + id + "]:visible").first();
        await panel.locator("[data-insp-tab-btn=Content]:visible").first().click();
        if (id !== "popup") {
          if (id === "number") {
            await panel.locator("details:not([open]) > summary:visible").evaluateAll(es => es.forEach((e: any) => e.click()));
            await settle(p);
          }
          const button = panel.locator("button:visible").filter({hasText:valueButton}).first();
          await button.click();
          await p.locator("[data-dyn-var-list] button:visible").filter({hasText:/Today/}).first().click();
          await settle(p);
        }
        await panel.locator("details:not([open]) > summary:visible").evaluateAll(es => es.forEach((e: any) => e.click()));
        await settle(p);
        equal(id + " after pick", (await panel.innerText()).match(/Pick a quote above[^\n]*/gi) ?? [], []);
      });
    }
    for (const alone of [false,true]) {
      row(16, "Text → Today → previews " + (alone ? "alone" : "linked"), "Text", alone, async p => {
        await add(p, "Text", "Today");
        const lines = (await scope(p,"Text").innerText()).split("\n").filter(t => /^(Preview$|Shows as:)/i.test(t.trim()));
        equal("one preview " + JSON.stringify(lines), lines.length, 1);
        equal("under the box", await previews(p,"Text").count(), 1);
      });
      row(17, "Today → More formats " + (alone ? "alone" : "linked"), "Text", alone, async p => {
        await add(p, "Text", "Today");
        await format(p, "Text");
        const area = settings(p).first();
        const fold = area.locator("details").filter({hasText:/More formats/}).first();
        if (await fold.getAttribute("open") === null) await fold.locator("summary").click();
        const labels = await area.locator(".form-label:visible").allInnerTexts();
        equal("last input label", labels.at(-1)?.trim(), "If empty, show");
        const repeated = await area.evaluate((e: any) => {
          const words = (n: any) => n.textContent.trim().toLowerCase().replace(/’/g,"'");
          const above = [...e.querySelectorAll("button,option,[role=radio]")].filter(n => !n.closest("details")).map(words);
          return [...e.querySelectorAll("details option")].map(words).filter(t => above.includes(t));
        });
        equal("More formats already above", repeated, []);
      });
    }
    row(19, "Text → Device type → before Save", "Text", false, async p => {
      await add(p, "Text", "Device type");
      equal("one mark", await chips(p, "Text").count(), 1);
      equal("no second description", await scope(p, "Text").locator('[aria-label="Inserted variables"]:visible').count(), 0);
    });
    row(19, "Text → Device type → type after mark", "Text", false, async p => {
      await add(p, "Text", "Device type");
      const text = field(p, "Text");
      await text.press("End");
      await text.press("a");
      await text.press("b");
      await settle(p);
      await surfaces(p, "Text", "Device type", "after typing");
    });
    for (const box of ["Title", "Subtitle"] as const) {
      row(21, box + " → long text → Layers", box, false, async p => {
        await field(p, box).fill("Your permanent residential mailing address including street, city, state and ZIP code ".repeat(2));
        await add(p, box, "Device type");
        await layer(p, box).click();
        await settle(p);
        const cover = p.locator("[data-l1-box-chips]:visible");
        equal(box + " Layers name", await cover.locator("span").allTextContents(), ["Device type"]);
        equal(box + " Layers inset and lines", await cover.evaluate((el: any) => {
          const css = el.ownerDocument.defaultView.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          const range = el.ownerDocument.createRange();
          range.selectNodeContents(el);
          return [css.paddingLeft, css.paddingTop, Array.from(range.getClientRects()).every((r: any) =>
            r.left >= rect.left && r.right <= rect.right && r.top >= rect.top && r.bottom <= rect.bottom)];
        }), ["8px", "6px", true]);
      });
    }
    row(21, "Title → Today → Layers → Headline", "Title", false, async p => {
      await add(p, "Title", "Today");
      await layer(p, "Title").click();
      await settle(p);
      const color = await p.locator("[data-l1-box-chips]:visible > span").filter({ hasText: "Today" }).evaluate((el: any) => {
        const css = el.ownerDocument.defaultView.getComputedStyle(el);
        return [css.color, css.backgroundColor];
      });
      equal("Headline mark", color, ["rgb(91, 63, 214)", "rgb(239, 234, 255)"]);
    });
    for (const box of boxes) row(21, box + " → long copy → Device type", box, false, async p => {
      const f = field(p, box);
      await f.fill((await f.inputValue()) + " — Your permanent residential mailing address including street, city, state and ZIP code");
      await add(p, box, "Device type");
      if (box === "Text") {
        const phone = p.frameLocator(frame);
        const grip = await phone.locator("[data-m04-height-handle]").boundingBox();
        const chip = await phone.locator('[data-component-type="TextBlock"] [data-l1-chip]').boundingBox();
        if (!grip || !chip) throw Error("Missing height handle or variable");
        equal("handle clears the whole mark", grip.x >= chip.x + chip.width || chip.x >= grip.x + grip.width ||
          grip.y >= chip.y + chip.height || chip.y >= grip.y + grip.height, true);
        return;
      }
      const inset = await chips(p, box).evaluate((el: any) => {
        const cover = el.parentElement!;
        const rect = cover.getBoundingClientRect();
        const css = el.ownerDocument.defaultView.getComputedStyle(cover);
        const range = el.ownerDocument.createRange();
        range.selectNodeContents(cover);
        const inside = Array.from(range.getClientRects()).every((r: any) => r.left >= rect.left && r.right <= rect.right &&
          r.top >= rect.top && r.bottom <= rect.bottom);
        return [css.paddingLeft, css.paddingTop, css.paddingRight, inside];
      });
      equal(box + " inset and all lines inside", inset, ["8px", "6px", "8px", true]);
    });
    for (const box of boxes) row(21, box + " → Today → purple on lavender", box, false, async p => {
      await add(p, box, "Today");
      const marks = chips(p, box).or(previews(p,box).locator("[data-l1-chip]"));
      const colors = await marks.evaluateAll(es => es.map((e: any) => {
        const css = e.ownerDocument.defaultView.getComputedStyle(e);
        return [css.color, css.backgroundColor];
      }));
      equal("painted marks " + JSON.stringify(colors), colors.length > 0, true);
      for (const color of colors) equal("Today", color, ["rgb(91, 63, 214)", "rgb(239, 234, 255)"]);
    });
  });

  piece(17 + i, width, row => {
    for (const error of ["answers", "names", "sample", "saved"]) {
      const box = error === "answers" ? "Title" : "Text";
      row(error === "answers" ? 11 : 18, box + " → unavailable " + error + " → type", box, false, async (p,at) => {
        await add(p, box, error === "answers" ? "Motivation" : "Today");
        if (error === "answers") await add(p, box, "Motivation");
        await saveValue(p);
        const url = error === "sample" ? /\/dyn\/l1\/variables\/example\?/ :
          error === "answers" ? /\/dyn\/l1\/variables\?answer_refs=/ : /\/dyn\/variables\?/;
        let asked = 0;
        if (error !== "saved") await p.route(url, async r => {
          asked++;
          await r.fulfill({status:503, json:{error:"internal catalogue failure"}});
        });
        await load(p,at,box);
        if (error === "saved") {
          await windowOf(p,box);
          await field(p,box).evaluate(e => e.setAttribute("data-dyn-spans","{"));
          await p.locator("[data-dyn-var-list] button:visible").filter({hasText:/Today/}).first().click();
        }
        await p.waitForTimeout(500);
        if (error !== "saved") equal("request exercised " + url, asked > 0, true);
        const check = async () => {
          const area = scope(p,box);
          const words = await area.innerText();
          const reports = words.split("\n").filter(t => /not loaded|could not|can't load|cannot load|couldn't|reopen|failed to load/i.test(t));
          equal("one message under " + box, reports.map(t => t.trim()), [note]);
          // The closed picker keeps its own hidden sample message beside the field.
          const msg = await area.getByText(note,{exact:true}).filter({visible:true}).boundingBox({timeout:500}).catch(() => null);
          const b = await field(p,box).boundingBox();
          equal("below " + box, !!msg && !!b && msg.y >= b.y + b.height - 1, true);
        };
        await check();
        if (error === "saved") await p.keyboard.press("Escape");
        const before = asked;
        await field(p,box).press("End");
        await field(p,box).pressSequentially("abc",{delay:25});
        await p.waitForTimeout(500);
        equal("typed abc, repeat requests", asked - before, 0);
        await check();
      });
    }
  });
}

for (const [j,box] of (["Title","Text","Subtitle"] as const).entries()) {
  const screen = ["panel-variable","panel-text","panel-subtitle"][j]!;
  for (const [i,width] of [...widths,641,768,900,1024].entries()) {
    piece(19 + j * 6 + i, width, row => row(31 + j, screen + " → longest value and formats", box, false, async p => {
      const f = field(p,box);
      await f.fill((await f.inputValue()) + " — Your permanent residential mailing address including street, city, state and ZIP code");
      await add(p,box,"Device type");
      if (j === 0) await format(p,box);
      // Format selects the bound part. Only Subtitle is still in Section here.
      if (i < 2) equal(screen, await inspect(p,screen,box,box === "Subtitle"), []);
      if (j !== 0) await format(p,box);
      const area = settings(p).first();
      const fallback = area.locator("input:visible").last();
      if (await fallback.count()) await fallback.fill("The device you use most often when you visit this page");
      await area.locator("details:not([open]) > summary:visible").evaluateAll(es => es.forEach((e:any) => e.click()));
      equal("expanded", await inspect(p,screen + "-long",box,false,true), []);
    }));
  }
}
