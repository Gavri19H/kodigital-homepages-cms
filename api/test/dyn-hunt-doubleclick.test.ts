import { expect, it } from "vitest";
import { hold, isHeld } from "./helpers/dyn-t260";
import { line, openAt } from "./helpers/dyn-t308-pieces";
import { ready } from "./helpers/page-ready";
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { API, editSection, next, openStage, words } from "./helpers/t39-stage";


for (const slow of [1, 2, 4]) it(`probe ${slow}`, async () => {
  const stage = await openStage({ seedOffers: false }); const out: string[] = [];
  try { for (let i = 1; i <= 25; i++) {
    const id = await stage.section("Before", [words("Hello"), next()]);
    const page = await openAt(stage, editSection(id), 390, "#lg-section-save");
    const cdp = await page.context().newCDPSession(page); await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
    const frame = page.frameLocator("#lg-studio-canvas-frame"), text = frame.locator('[data-question-id="t_words1"]');
    await page.evaluate(() => { const w = globalThis as any, d = w.document, f = d.querySelector("#lg-studio-canvas-frame"), log: any[] = w.zz = []; let last = "", d0: any = null, n0: any = null; const t0 = w.performance.now(), say = (x: string) => log.push(Math.round(w.performance.now() - t0) + " " + x);
      const look = () => { const fd = f.contentDocument, el = fd?.querySelector('[data-question-id="t_words1"]'), r = f.getBoundingClientRect(), t = d.querySelector("[data-preview-status]"); if (fd && fd !== d0 && fd.body) { say("NEW DOCUMENT"); d0 = fd; for (const k of ["mousedown", "click", "dblclick"]) fd.addEventListener(k, (e: any) => say(k + " on " + (e.target.dataset?.questionId ?? e.target.tagName + "." + e.target.className) + " y " + Math.round(e.clientY) + " n " + e.detail), true); for (const k of ["mousedown"]) d.addEventListener(k, (e: any) => say("PAGE " + k + " on " + (e.target.id || e.target.className || e.target.tagName)), true); }
        if (el !== n0) { say(el ? "new text element" : "text gone"); n0 = el; }
        const m = `top ${Math.round(r.top)} text ${el ? Math.round(r.top + el.getBoundingClientRect().top) : "-"} status "${t?.textContent}" vis ${w.getComputedStyle(f).visibility} typing ${!!fd?.querySelector('[contenteditable="true"]')} scroll ${Math.round(w.scrollY)}`; if (m !== last) { say(m); last = m; } w.requestAnimationFrame(look); }; look(); });
    await page.addStyleTag({ content: "body :is(button,span,label,p){letter-spacing:.6px}" }); await page.locator("#lg-section-name").fill("After"); await text.waitFor(); await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" }); await ready(page);
    const patch = await hold(page, r => r.method() === "PATCH" && new URL(r.url()).pathname === API + "/sections/" + id);
    await page.locator("#lg-section-save").click(); await isHeld(patch, "first Save"); await page.evaluate(() => { (globalThis as any).zz.push("--- double-click starts"); });
    await text.dblclick(); const ok = await frame.locator('[contenteditable="true"]').waitFor({ timeout: 6000 }).then(() => true, () => false);
    out.push(`slow ${slow} round ${i} ${ok ? "opened" : "MISSED"}`); if (!ok) { await text.dblclick(); out.push("second try " + await frame.locator('[contenteditable="true"]').waitFor({ timeout: 6000 }).then(() => "opened", () => "MISSED")); }
    if (!ok) out.push(...await page.evaluate(() => (globalThis as any).zz.slice(-26))); console.log("PROBE " + out.splice(0).join("\n")); await patch.letGo().catch(() => {}); await page.context().close(); }
  } finally { await stage.close(); }
}, 1500000);
