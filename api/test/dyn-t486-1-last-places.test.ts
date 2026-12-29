import { describe } from "vitest";
import type { Page } from "playwright";
import { deny, line, open, raw, REFUSED, rest, row, stage, visible, widths } from "./helpers/dyn-t363-rows";
import { EDITOR, hit, picture, PRESS, type World } from "./helpers/dyn-t325";
import { C } from "./helpers/dyn-t129-page";
import { openPlace } from "./helpers/quote-tabs";

async function rules(p: Page, w: World) {
  await p.locator("#lg-frr-quote").selectOption(w.q.id);
  await rest(p);
  await p.locator("#lg-frr-funnel").selectOption({ label: "East" });
  await rest(p);
  await p.locator("#lg-frr-variant").selectOption({ label: "A" });
  await rest(p);
  const first = visible(p, "[data-frr-row]").first();
  await first.waitFor();
  return first;
}

describe("T486.1 last places", () => {
  const get = stage();
  for (const width of widths) {
    row("T486.1-1", width, "Disable and Duplicate a missing rule", async c => {
      const w = get();
      const { p } = await open(w, width, `${EDITOR}/admin/leadgen/auction/${w.auction}/edit?tab=rules&screen=scr-funnel-offer-rules`);
      try {
        const target = await rules(p, w);
        const stored = () => JSON.stringify(w.rows("SELECT * FROM leadgen_funnel_rules ORDER BY id"));
        const before = stored();
        for (const action of ["Disable", "Duplicate"]) {
          for (const status of [422, 412, 404]) {
            const press = action + " " + status;
            const done = await deny(p, { error: raw }, status);
            try {
              await hit(target, new RegExp("^" + action + "$"));
              await rest(p);
            } finally { c.is(press + " requests", await done(), 1); }
            const changed = status !== 422;
            const at = changed ? target.locator("xpath=following-sibling::tr[1]") : target;
            await line(c, p, at, press, changed ? PRESS : REFUSED);
            c.is(press + " stale message cleared", await p.getByText(changed ? REFUSED : PRESS, { exact: true }).filter({ visible: true }).count(), 0);
            c.is(press + " rules", stored(), before);
          }
        }
        await picture(p, "auction-gone");
      } finally { await p.close(); }
    });

    row("T486.1-2", width, "Save with a refused frequency", async c => {
      const w = get(), quote = w.s.rowId("leadgen_quotes", w.q.id);
      const data = JSON.stringify({ v: 1, connectors: [C.Pine], plan: [], secret_answers: [] });
      w.s.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='connectors'").run(quote);
      w.s.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)").run(quote, data);
      const { p } = await open(w, width, w.q.edit);
      try {
        await openPlace(p, "dyn-connectors");
        const moment = visible(p, '[data-l11-moment="quote_started"]');
        if (!await moment.count()) await visible(p, '[data-insp-screen="scr-event-plan"]').first().click();
        await moment.locator('[aria-label^="Add cell for Funnel started and Pine"]').first().click();
        const cell = visible(p, "[data-l11-cell]");
        const event = "MembershipApplicationCompleted";
        await visible(cell, "[name=event]").fill(event);
        await visible(cell, "[data-l11-apply-cell]").click();
        await cell.waitFor({ state: "hidden" });

        const issue = { path: "plan[0].cells[0].rules.how_often", code: "invalid_frequency", message: raw };
        const done = await deny(p, { issues: [issue] }, 400);
        try {
          await visible(p, "[data-l11-save]").first().evaluate((e: any) => e.click());
          await rest(p);
        } finally { c.is("Save requests", await done(), 1); }
        await line(c, p, cell, "How often", "Check this rule.");
        c.is("Event kept", await visible(cell, "[name=event]").inputValue(), event);
        c.is("Plan unchanged", w.rows("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='connectors'", quote), [{ json: data }]);
        // Measure before interacting again. A locator click would scroll the problem away.
        const status = cell.locator("[data-l11-cell-status]");
        c.is("Directly after How often", await status.evaluate((e: any) =>
          !!e.previousElementSibling?.matches("label:has([name=how_often])")), true);
        c.is("Whole sentence in sight above actions", await status.evaluate((e: any) => {
          const doc = e.ownerDocument, range = doc.createRange();
          range.selectNodeContents(e);
          const r = range.getBoundingClientRect();
          const actions = e.closest("[data-l11-cell]").querySelector(".table-actions").getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.bottom <= actions.top &&
            [r.left + 1, r.right - 1].every(x => [r.top + 1, r.bottom - 1].every(y => e.contains(doc.elementFromPoint(x, y))));
        }), true);
        await picture(p, "data-plan-rule");
        // How often is drawn as a bar; its select is hidden behind it.
        await hit(visible(cell, "[role=group][aria-label='How often']"), /^Once per page$/);
        c.is("Correction taken", await cell.locator("[name=how_often]").inputValue(), "page");
        c.is("Correction clears refusal", await status.textContent(), "");
      } finally { await p.close(); }
    });

    row("T486.1-3", width, "Add section blocked by the engine", async c => {
      const w = get(), { p } = await open(w, width, w.q.edit);
      try {
        const col = visible(p, "[data-funnel-col]").filter({ has: visible(p, "[data-funnel-name]").filter({ hasText: /^East$/ }) }).first();
        const card = col.locator("[data-page-card]").first();
        const pages = () => JSON.stringify(w.rows("SELECT * FROM leadgen_funnel_variants ORDER BY id"));
        const before = pages();
        await card.focus();
        await visible(col, "[data-add-section]").first().click();
        const error = "This save would switch the funnel's engine";
        const fix_url = `/admin/leadgen/quotes/${w.q.id}/edit?screen=part-defaults&move=engine#tab=templates&funnel=${w.q.funnel}`;
        const done = await deny(p, { error, funnels: [w.q.funnel], how: "Use Move to the new engine", fix_url }, 409);
        try {
          await visible(p, "[data-template-menu]").getByText("Welcome", { exact: true }).first().click();
          await rest(p);
        } finally { c.is("Add section requests", await done(), 1); }
        const alert = visible(col, ".lg-board-inline-err");
        await line(c, p, alert, "Add section", "Move to the new engine first.", error);
        const link = alert.getByRole("link", { name: "Move to the new engine", exact: true });
        c.is("Engine destination", await link.getAttribute("href"), fix_url);
        c.is("New tab", await link.getAttribute("target"), "_blank");
        c.is("Small button", await link.evaluate((e: any) => {
          const s = e.ownerDocument.defaultView.getComputedStyle(e);
          return [s.fontSize, s.fontWeight, s.borderRadius, s.padding];
        }), ["11.5px", "600", "7px", "5px 12px"]);
        const a = await alert.boundingBox(), b = await card.boundingBox();
        c.is("Gap to page card", a && b && Math.round(b.y - a.y - a.height), 6);
        c.is("Pages unchanged", pages(), before);
        await picture(p, "screens-engine");
        // The same refusal without a link keeps the same distance.
        await card.focus();
        await visible(col, "[data-add-section]").first().click();
        const plain = await deny(p, { error, funnels: [w.q.funnel], how: "Use Move to the new engine" }, 409);
        try {
          await visible(p, "[data-template-menu]").getByText("Welcome", { exact: true }).first().click();
          await rest(p);
        } finally { c.is("Add section without link requests", await plain(), 1); }
        await line(c, p, alert, "Add section without link", "Engines would switch. Check the funnel.", error);
        const d = await alert.boundingBox(), e = await card.boundingBox();
        c.is("Gap to page card without link", d && e && Math.round(e.y - d.y - d.height), 6);
      } finally { await p.close(); }
    });
  }
});
