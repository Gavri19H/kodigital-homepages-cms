import { expect, it } from "vitest";
import { hold, isHeld } from "./helpers/dyn-t260";
import { API, editSection } from "./helpers/t39-stage";
import { editor, go_on, openStage, text, WIDTHS } from "./helpers/t41-stage";

// The world as measured live on 30 Dec 2026: 30 quotes, the last of the reads in after about 4 s, a drawing in 1.3 s.
// Slow is not failed: what does a person see, every 100 ms, on opening and on Save?
const READS = /\/quotes\?|\/funnels(\/|$|\?)|\/usage$|\/activation$|\/structure$/;
type Look = { page: number; at: number; words: string; role: string; canvas: "none" | "bare" | "framed"; gap: number; retry: boolean };

function watch() {
  const w = globalThis as any;
  if (w !== w.top) return;
  const began = w.Date.now();
  w.setInterval(() => {
    const doc = w.document, status = doc.querySelector("[data-preview-status]"), box = doc.querySelector(".studio-cell-canvas");
    if (!status || !box) return;
    const frame = doc.querySelector("#lg-studio-canvas-frame"), card = frame?.contentDocument?.querySelector(".lg-card-panel");
    const shown = card?.getBoundingClientRect().width && frame.checkVisibility({ checkVisibilityCSS: true });
    w.looked({ page: began, at: w.Date.now() - began, words: status.textContent, role: status.getAttribute("role"),
      canvas: !shown ? "none" : card.closest(".lg-frame-slot") ? "framed" : "bare",
      gap: Math.round(box.getBoundingClientRect().top - doc.querySelector(".studio-canvas-controls").getBoundingClientRect().bottom),
      retry: !doc.querySelector("[data-preview-retry]").hidden });
  }, 100);
}
const runs = (list: Look[], of: (l: Look) => unknown) => list.map(of).filter((x, i, all) => x !== all[i - 1]);

for (const width of WIDTHS) it(`slow reads are no failure, on opening and on Save ${width}`, async () => {
  const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
  try {
    const quote = await stage.quote("Slow world", [{ headline: "Opening", parts: [
      { type: "CardPanel", question_id: "picked", props: { padding: "s" }, children: [text("inside", "Details")] }, go_on(),
    ] }]);
    await stage.send("PUT", `/funnels/${quote.funnel}/frame`, { frame_config_json: { version: 1, template: "centered" } });
    for (let n = 1; n < 30; n++) await stage.send("POST", "/quotes", { quote_name: `Other ${n}`, funnel_name: `Other ${n}`, activity: "quote_funnel", verticals: ["finance"], status: "active" });
    const page = await editor(stage, width), looks: Look[] = [], reads: number[] = [], drawn: { at: number; body: string }[] = [];
    await page.exposeFunction("looked", (look: Look) => { looks.push(look); });
    await page.addInitScript(watch);
    await page.route(url => url.pathname.startsWith(API), async route => {
      const r = route.request(), url = new URL(r.url()), draws = url.pathname.endsWith("/sections/preview");
      if (draws) drawn.push({ at: Date.now(), body: r.postData() ?? "" });
      if (draws || r.method() === "GET" && READS.test(url.pathname + url.search)) await new Promise(done => setTimeout(done, draws ? 1300 : 400));
      if (!draws && r.method() === "GET" && READS.test(url.pathname + url.search)) reads.push(Date.now());
      await route.fallback().catch(() => {});
    });
    const canvas = page.frameLocator("#lg-studio-canvas-frame"), words = page.locator("[data-preview-status]");
    const rest = async () => {
      await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor();
      await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
      await page.waitForTimeout(300);
    };
    // No line of failure, no jump of the canvas, and the canvas never goes away or loses its frame once it stands.
    const calm = (what: string, list: Look[], drawings: string[][]) => {
      const said = JSON.stringify(list.filter((l, i) => !i || JSON.stringify({ ...l, at: 0 }) !== JSON.stringify({ ...list[i - 1], at: 0 })));
      console.log(`SEEN ${width} ${what} ${said}`);
      expect(list.filter(l => l.role === "alert" || l.retry || /could not/i.test(l.words)), what + said).toEqual([]);
      expect(drawings, what + said).toContainEqual(runs(list, l => l.canvas));
      // From the first moment the canvas is seen; before that the page itself is still being laid out (0, then 12 px).
      expect(runs(list.filter(l => l.canvas !== "none"), l => l.gap), what + said).toHaveLength(1);
    };

    await page.goto(editSection(quote.sections[0]!, quote.id));
    await rest();
    const opening = [["none", "bare", "framed"], ["none", "framed"], ["framed"], ["bare", "framed"]];
    expect(reads.at(-1)! - reads[0]!, "the last read is as late as live").toBeGreaterThan(3000);
    calm("opening", looks, opening);

    // A Save that stays on the page: the hand types on the canvas while it runs.
    const patch = await hold(page, r => r.method() === "PATCH" && new URL(r.url()).pathname === `${API}/sections/${quote.sections[0]}`);
    await page.locator("#lg-section-name").fill("Renamed");
    await rest();
    await page.locator("#lg-section-save").click();
    const everyone = page.locator("[data-insp-save-all]").filter({ visible: true }).first();
    await everyone.waitFor({ timeout: 1500 }).then(() => everyone.click(), () => {});
    await isHeld(patch, "the first Save");
    await canvas.locator('[data-question-id="inside"]').dblclick();
    await canvas.locator('[contenteditable="true"]').waitFor();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("Typed while saving");
    looks.length = reads.length = drawn.length = 0;
    await patch.letGo();
    await page.locator("#lg-section-save:not(:disabled)").waitFor();
    await page.keyboard.press("Enter");
    await expect.poll(() => words.innerText()).toMatch(/updating page frame/i);
    await rest();
    calm("Save on the page", looks, [["framed"]]);
    expect(await canvas.locator(".lg-frame-slot").getByText("Typed while saving").count()).toBeGreaterThan(0);
    // The edit was drawn in the frame that stood, before the last read was in.
    const edit = drawn.find(d => { const b = JSON.parse(d.body); return b.picture_editor && b.frame_context && d.body.includes("Typed while saving"); });
    expect(edit!.at, "the edit waits for no read").toBeLessThan(reads.at(-1)!);

    // A Save with nothing left to type opens the whole page again.
    looks.length = 0;
    const again = page.waitForEvent("domcontentloaded");
    await page.locator("#lg-section-save").click();
    await everyone.waitFor({ timeout: 1500 }).then(() => everyone.click(), () => {});
    await again;
    await rest();
    const old = looks[0]!.page;
    calm("Save, before the page opens again", looks.filter(l => l.page === old), [["framed"]]);
    calm("Save, the page opens again", looks.filter(l => l.page !== old), opening);
  } finally { await stage.close(); }
}, 90_000);
