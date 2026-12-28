// @ts-nocheck
import { it } from "vitest";
import { find, open, openStage, put } from "./helpers/dyn-t317-table";
import { openEditor } from "./helpers/dyn-t226-page";
import { THREE } from "./helpers/dyn-t317-rows";
import { mkdirSync } from "node:fs";
it("look", async () => { const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true }), dir = process.env.HAND_PICTURES; if (dir) mkdirSync(dir, { recursive: true });
  for (const [name, start] of [["card", { type: "CardPanel", props: {} }], ["group", { type: "Stack", props: {} }], ["groupcard", { type: "Stack", props: { dyn: { group_background: "card" } } }], ["groupcol", { type: "Stack", props: { dyn: { card_colour: { colour: "accent" } } } }]]) {
    try { const at = await put(s, { start, words: THREE }), p = await openEditor(s, { edit: at.edit }, 1280); await open(p, "Style");
      const out = await p.evaluate(`[...document.querySelectorAll('[data-insp-control$="/style/card-colour"],[data-insp-control$="/style/strength"],[data-insp-control$="/style/text-colour-on-the-card"]')].map(e => { const r = e.getBoundingClientRect(); const o = []; for (let a = e; a; a = a.parentElement) if (getComputedStyle(a).display === "none" || a.tagName === "DETAILS" && !a.open) o.push(a.tagName + "." + a.className + " " + (a.dataset.inspControl || a.dataset.inspTab || a.querySelector("summary")?.innerText || "")); return e.dataset.inspControl + " " + Math.round(r.width) + "x" + Math.round(r.height) + " hidden " + e.hidden + " by " + o.join(" < ") + " || " + e.outerHTML.replace(/\\s+/g, " ").slice(0, 2600); })`);
      for (const l of out) process.stdout.write("T317LOOK | " + name + " | " + l + "\n");
      const box = p.locator('[data-insp-control$="/style/card-colour"]').first(); await box.scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(300); if (dir) await p.screenshot({ path: dir + "/look-" + name + ".png" }); await p.context().close();
    } catch (e) { process.stdout.write("T317LOOK | " + name + " | " + String(e).slice(0, 300) + "\n"); } }
  await s.close(); }, 280000);
