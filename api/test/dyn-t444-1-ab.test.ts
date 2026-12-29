import { describe, it } from "vitest";
import { open, rest, tap, world } from "./helpers/dyn-t325";
import { Checks, saves, visible, widths } from "./helpers/dyn-t444-check";

for (const [i, width] of widths.entries()) describe("piece " + (9 + i), () => {
  it("T444.2-9 S0:AB-CARD-LOOK " + width, async () => {
    const c = new Checks(), w = await world();
    try {
      const { p } = await open(w, width, w.q.edit);
      const panel = '.lg-qpanel[data-panel="ab"]', shares = visible(p, "[data-alloc-input]");
      const launch = async () => {
        if (!await p.locator(panel).isVisible()) {
          await tap(p, "Launch"); await rest(p);
          await tap(p, "A/B"); await rest(p);
        }
        await shares.nth(1).waitFor();
      };
      await launch();
      await c.see(9, "Launch → A/B", "two versions, Add variant, no test settings in shares", async () => {
        const bad = [];
        const words = await p.locator(panel).innerText();
        if (await shares.count() !== 2 || !/Add variant\b/i.test(words)) bad.push("missing version or Add variant");
        if (/rev\s*\d|Add variant…|Start A\/B test|Stop A\/B test|assignment preview/i.test(words)) bad.push(words);
        if (await visible(p, "#lg-ab-preview-session").count()) bad.push("session preview in shares");
        if (await visible(p, ".lg-alloc-row .form-help").count()) bad.push("hints in rows");
        const look = await visible(p, "[data-alloc-segment]").evaluateAll((nodes: any[]) => nodes.map(n => n.ownerDocument.defaultView.getComputedStyle(n).backgroundColor as string));
        if (look.length !== 2 || new Set(look).size !== 2 || look.some(x => !["rgb(27, 58, 92)", "rgb(42, 93, 147)", "rgb(234, 240, 246)"].includes(x))) bad.push("bar " + look);
        const boxes = await shares.evaluateAll((nodes: any[]) => nodes.map(n => n.closest(".lg-alloc-row")?.getBoundingClientRect() || n.getBoundingClientRect()));
        if (boxes[1].top - boxes[0].bottom < 3) bad.push("rows " + (boxes[1].top - boxes[0].bottom) + " px apart");
        return bad;
      });
      await c.design(9, p, "Launch AB", { root: panel, panelSpacing: true });
      await c.see(9, "Launch → Test", "separate lifecycle and session preview without internal terms", async () => {
        await tap(p, "Test"); await rest(p);
        const bad = [];
        if (await shares.count()) bad.push("shares still visible");
        const preview = visible(p, "#lg-ab-preview-session");
        if (await preview.count() !== 1) bad.push("no assignment preview");
        else {
          const text = (await preview.getAttribute("placeholder")) || "";
          if (/ko_sid|session id/i.test(text)) bad.push(text);
        }
        if (!await visible(p, "[data-start-experiment],[data-stop-experiment]").count()) bad.push("missing test action");
        const words = await p.locator("body").innerText();
        if (/\brev\s*\d+|ko_sid/i.test(words)) bad.push("revision or session code");
        await visible(p, ".lg-qpanel").first().evaluate((e: any) => e.setAttribute("data-t444-test",""));
        await c.design(9, p, "Launch Test", { root: "[data-t444-test]", panelSpacing: true });
        return bad;
      });
      const reload = async () => { await p.goto(w.q.edit); await rest(p); await launch(); };
      await reload();
      const path = "/funnels/" + w.q.funnel + "/traffic";
      const versions = () => w.rows("SELECT v.public_id, v.traffic_allocation_bp AS bp FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.funnel_name='East' ORDER BY v.variant_label");
      await saves(c, 9, w.s, p, {
        path, button: visible(p, "#lg-save-allocations"), reload,
        type: async n => { await shares.first().fill(String(n)); await shares.nth(1).fill(String(100-n)); await shares.nth(1).press("Tab"); },
        value: async () => Number(await shares.first().inputValue()),
        stored: async () => Number(versions()[0]!.bp)/100,
        other: async () => { const v = versions(); await w.s.send("PUT", path, { shares: { [v[0]!.public_id]: 6000, [v[1]!.public_id]: 4000 } }); },
      });
    } finally { await w.close(); }
    c.check(9);
  }, 180000);
});
