import { ruleWhere } from "./helpers/dyn-t354-logic";
import { describe, it } from "vitest";
import { openPlace } from "./helpers/quote-tabs";
import { openKit } from "./helpers/t02-nothing-lost";
import { design, popup, settings, shared } from "./helpers/dyn-t440-editor";
import { check } from "./helpers/dyn-t440-screen";

const row = "T440.1-4 S0:CREW-D-LEFTOVERS";
for (const [piece, width] of [[6, 390], [7, 1280]] as const) describe(`piece ${piece}`, () => {
  it(`${row} Edit a copy ${width}`, async () => {
    const fixture = await shared(width);
    try {
      const editor = await fixture.world.open("T440-copy-" + width);
      try {
        const headline = "Which roof do you have today";
        await editor.write("head", headline);
        await editor.chooseA({ twice: true });
        await editor.copyOpened();
        const copy = await editor.stored();
        check("Edit a copy twice, new sections", (await editor.copies()).map(c => c.head), [headline]);
        check("Edit a copy, quiz ends only on original", [copy.copyScreen?.quiz_end === true, copy.settings.flow.screens[0].quiz_end], [false, true]);
        check("Edit a copy, retained screen settings", [copy.frameA, copy.copyScreen?.logo_align], ["2", "left"]);
        check("Edit a copy, original unchanged", copy.original, editor.before.original);
        check("Edit a copy, other funnel unchanged", copy.funnelB, editor.before.funnelB);
        await editor.changeFrame("3");
        await editor.save();
        await editor.quiet();
        check("Save copy with new counter", (await editor.stored()).frameA, "3");
        await editor.reload();
        check("Reload copied headline", await editor.shown("head"), headline);
      } finally { await editor.close(); }
    } finally { await fixture.close(); }
  }, 100_000);

  for (const fault of ["refused", "500", "offline", "stored", "window"] as const) {
    it(`${row} Pop-ups ${fault} ${width}`, async () => {
      const kit = await openKit({ seedOffers: false });
      try {
        const page = await kit.open(width, width === 390 ? 844 : 900);
        const v = await popup(kit, page, fault + width);
        const before = await v.stored();
        check("Open older rule", await v.often.inputValue(), "visitor");
        await v.often.selectOption("always");
        if (fault === "window") {
          const second = await kit.open(width);
          await second.goto(page.url());
          await openPlace(second, "dyn-popups");
          await ruleWhere(second);
          await second.locator('[data-l7-rule] select[aria-label="How often"]').selectOption("screen_visit");
          await second.locator("[data-l7-save]").click();
          await second.locator("[data-l7-status]").filter({ hasText: "Saved" }).waitFor();
          await v.press();
          check("Save stale tab, other window wins", (await v.stored())[0]?.once, "screen_visit");
          check("Save stale tab, local choice remains", await v.often.inputValue(), "always");
          check("Save stale tab, success reported", /^Saved/.test(await v.status.innerText()), false);
          return;
        }
        if (fault === "stored" || fault === "offline") {
          const pattern = "**" + settings + "**";
          let accepted = 0;
          await page.route(pattern, async route => {
            const r = route.request();
            if (fault === "stored" && r.method() === "PUT") {
              const response = await kit.ask(new URL(r.url()).pathname + new URL(r.url()).search,
                { method: "PUT", headers: r.headers(), body: r.postData() });
              if (response.ok) accepted++;
            }
            await route.abort("connectionreset");
          });
          await Promise.all([page.waitForEvent("requestfailed", r => r.method() === "PUT" && r.url().includes(settings)), v.save.click()]);
          await v.settle();
          check("Save offline, message", (await v.status.innerText()).trim(), "Save not confirmed. Try again.");
          check("Save offline, choice", await v.often.inputValue(), "always");
          check("Lost response, writes committed", accepted, fault === "stored" ? 1 : 0);
          await page.unroute(pattern);
          v.log.length = 0;
          await v.save.click();
          await v.settle();
          check("Save again, read before writing", v.log, fault === "stored" ? ["GET"] : ["GET", "PUT"]);
          check("Save again, unresolved message", /not confirmed|Try again/i.test(await v.status.innerText()), false);
        } else {
          const refused = fault === "refused";
          kit.rule.refuse = r => r.path.includes(settings) && (r.method === "PUT" || !refused)
            ? Response.json({ error: "Internal Server Error" }, { status: refused ? 422 : 500 }) : null;
          await v.press();
          check("Press Pop-ups Save after " + fault, (await v.status.innerText()).trim(),
            refused ? "Not saved. Try again." : "Save not confirmed. Try again.");
          check("Refused Save, choice", await v.often.inputValue(), "always");
          check("Refused Save, stored rules", await v.stored(), before);
          if (!refused) await design(page, "T440-longest-" + width);
          kit.rule.refuse = null;
          v.log.length = 0;
          await v.press(true);
          check("Double Save after " + fault, v.log, refused ? ["PUT"] : ["GET", "PUT"]);
        }
        check("Save again, stored How often", (await v.stored())[0]?.once, false);
        await page.reload();
        await v.popups();
        check("Reload How often", await v.often.inputValue(), "always");
      } finally { await kit.close(); kit.database.close(); }
    }, 45_000);
  }
});
