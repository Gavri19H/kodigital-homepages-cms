import { afterAll, beforeAll, describe, it } from "vitest";
import * as board from "./helpers/dyn-t133-page";
import { answer, focusBack, noteWindows } from "./helpers/dyn-t229-question";
import { design } from "./helpers/dyn-t229-design";
import { settle } from "./helpers/dyn-t229-pieces";
import { addSite } from "./helpers/x06-a2-sqlite";
import { editSection } from "./helpers/t39-stage";
import { check, measure } from "./helpers/dyn-t453-screen";

const T = { timeout: 120_000 };
const NIGHT = '(e => e?.closest(T133.CLICK + ", [tabindex]") || e)(T133.q("*").find(e => T133.own(e) === "Night"))';

describe("piece 2", () => {
  for (const width of [390, 1280]) describe(String(width), () => {
    let w: board.World;
    beforeAll(async () => {
      w = await board.startWorld(width, { rule: "Night" });
      noteWindows(w.page);
      await board.enter(w);
      await board.js(w.page, '(' + NIGHT + ')?.scrollIntoView({block:"center",inline:"center"})');
      if (!await board.js(w.page, "T133.press(/^Delete$/).length > 0")) await board.hit(w.page, NIGHT, "Night");
      await board.press(w.page, /^Delete$/);
    }, T.timeout);
    afterAll(async () => { await w?.close(); });
    it("T453.1-4 S0:QUESTION-DELETE-RED " + width, T, () => check("Delete Night", async bad => {
      await measure(w.page, "night", width, bad, { title: "Delete “Night”?", action: "Delete", red: true }, true);
    }));
    it("T453.1-13 S0:WINDOW-SHADE-ONE-COLOUR " + width, T, () => check("Delete Night", async bad => {
      const color = await w.page.evaluate("getComputedStyle(document.querySelector('dialog.studio-confirm[open]'),'::backdrop').backgroundColor");
      if (color !== "rgba(26, 31, 54, 0.42)") bad.push("shade " + color + ", expected rgba(26, 31, 54, 0.42)");
    }));
  });

  for (const width of [390, 1280]) {
    it("T453.1-2 S0:ASK-DELETE-FUNNEL " + width, T, () => check("West › Delete", async bad => {
      const w = await board.startWorld(width, { versions: true });
      try {
        const p = w.page;
        noteWindows(p);
        await board.enter(w);
        await board.item(w, "Delete", "West");
        const dialog = p.locator("dialog.studio-confirm[open], [data-board-guard]:visible").first();
        await dialog.waitFor({ timeout: 4000 });
        const text = (await dialog.innerText()).replace(/\s+/g, " ");
        if (!await p.locator("dialog.studio-confirm[open]").count()) bad.push(text + " uses the board guard, expected confirmStep");
        for (const expect of [/West/, /2 versions/, /\d+ pages?\b/, /\d+ screens?\b/, /stay.*Sections/i, /Cancel/, /Delete/])
          if (!expect.test(text)) bad.push(text + " missing " + expect);
        const root = await p.locator("dialog.studio-confirm[open]").count() ? "dialog.studio-confirm[open]" : ".lg-board-guard-panel";
        bad.push(...await design(p, "t453-board", width, { root, tabs: true }));
        const del = dialog.getByRole("button", { name: /^Delete/ });
        const color = await del.evaluate((el:any) => el.ownerDocument.defaultView.getComputedStyle(el).color);
        if (color !== "rgb(192, 57, 43)") bad.push("Delete is " + color + ", expected red");
        await del.click();
        const refusal = p.getByText(/stop.*test|test.*running|running.*test|test.*first/i).filter({ visible: true }).first();
        if (!await board.until(p, () => refusal.isVisible(), Boolean, 4000)) bad.push("no reason for refusal, expected running A/B test");
        if (!w.funnels().some(f => f.public_id === w.ids.West)) bad.push("West disappeared despite the test");
      } finally { await w.close(); }
    }));

    for (const names of [["Harbour site"], ["Harbour site", "East bank"], ["Harbour site with an exceptionally long name stretching across the whole display"]]) {
      it("T453.1-5 S0:ASK-FUNNEL Draft " + names[0]!.length + "-" + names.length + " " + width, T, () => check("Launch › Activation › Status › Draft", async bad => {
        const w = await board.startWorld(width, { versions: true });
        try {
          const p = w.page, db = w.kit.database;
          noteWindows(p);
          db.prepare("UPDATE leadgen_quotes SET status = 'active' WHERE id = ?").run(w.quoteRow().id);
          names.forEach((name, i) => {
            const id = ["harbour","bank"][i]!;
            addSite(db as never, id, name, "finance");
            db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, ?, 1, 'cover')").run(id, w.quoteRow().id);
          });
          await board.enter(w);
          for (const tab of [/^Launch$/, /^Activation$/, /^Status$/]) await board.press(p, tab);
          await settle(p);
          const draft = "T133.press(/^Draft$/).filter(e => T133.box(e).top > T133.box(T133.press(/^Status$/)[0]).bottom)[0]";
          await board.hit(p, draft, "Draft");
          const line = "It turns off on " + (names.length === 2 ? "2 sites" : names[0]!.length > 30 ? "one site" : "Harbour site") + ".";
          if (await measure(p, "draft-" + names.length + "-" + names[0]!.length, width, bad, { title: "Make this funnel a draft?", line, action: "Make draft" }, true)) {
            bad.push(await answer(p, "Cancel"), await focusBack(p, draft));
            if (w.writes.length) bad.push("Cancel sent " + JSON.stringify(w.writes.map(r => r.path)) + ", expected no write");
          }
        } finally { await w.close(); }
      }));
    }
  }
});

describe("piece 3", () => {
  for (const width of [390,1280]) describe(String(width), () => {
    let w: board.World;
    beforeAll(async () => {
      w = await board.startWorld(width, { pages: 3, set: true });
      const {page:p} = w;
      noteWindows(p);
      await p.goto(w.url, { waitUntil: "domcontentloaded" });
      await p.goto(editSection(w.ids.Finish!, w.quote), { waitUntil: "domcontentloaded" });
      await p.locator('[data-outline-qid="go_finish"]').first().waitFor({state:"attached", timeout:15000});
      await settle(p);
    }, T.timeout);
    afterAll(async () => { await w?.close(); });
    async function archive() {
      const p = w.page;
      await p.locator("[data-studio-more-toggle]").click({ timeout: 4000 });
      await p.locator("#lg-section-archive").click({ timeout: 4000 });
      return p;
    }
    it("T453.1-3 S0:PRESS-LOST-700MS " + width, T, () => check("Archive › Cancel › canvas single press", async bad => {
      const p = await archive();
      // Sample synchronously, before a slow test worker can miss the 700 ms interval.
      const seen = await p.evaluate(`(() => {
        const frame = [...document.querySelectorAll('iframe')].find(e => e.offsetWidth && e.offsetHeight);
        if (!frame) { document.querySelector('dialog.studio-confirm[open] button').click(); return "no canvas"; }
        const before = getComputedStyle(frame).pointerEvents;
        document.querySelector('dialog.studio-confirm[open] button').click();
        const once = getComputedStyle(frame).pointerEvents;
        const downs = [];
        frame.addEventListener("mousedown", e => downs.push(e.detail), true);
        for (const detail of [1,2]) frame.dispatchEvent(new MouseEvent("mousedown", {bubbles:true, cancelable:true, detail}));
        return before + "/" + once + "/" + downs;
      })()`);
      if (seen !== "auto/auto/1") bad.push("pointer events before/after and delivered clicks " + seen + ", expected auto/auto/1");
      await settle(p);
    }));
    it("T453.1-10 S0:ASK-PARTS " + width, T, () => check("Archive › Cancel", async bad => {
      const p = await archive();
      if (await measure(p, "archive", width, bad, { title: "Archive this section?", action: "Archive" })) {
        bad.push(await answer(p, "Cancel"), await focusBack(p, p.locator("[data-studio-more-toggle]")));
      }
    }));
    it("T453.1-11 S0:ASK-RAW-DATA " + width, T, () => check("Finish › Continue › Advanced › Edit raw data", async bad => {
      const p = w.page, row = p.locator('[data-outline-qid="go_finish"] [data-outline-row]:visible').first();
      if (!await row.count()) await board.press(p, /^Layers$/);
      await row.click({ timeout: 5000 });
      const raw = p.locator("[data-raw-edit]").first();
      if (!await raw.isVisible()) {
        const shut = raw.locator("xpath=ancestor::details[not(@open)]/summary").filter({visible:true}).first();
        if (await shut.count()) await shut.click();
        else await board.press(p, /^Advanced$/);
      }
      await raw.click({ timeout: 4000 });
      if (await measure(p, "raw", width, bad)) {
        bad.push(await answer(p, "Cancel"));
        if (await p.locator("[data-raw-editor]:visible:not([readonly])").count()) bad.push("editor unlocked after Cancel");
      }
    }));
  });
});
