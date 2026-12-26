// throwaway probe: what a refused Save does to the scroll places inside the canvas
import { afterEach, describe, it } from "vitest";
import { W38, j, js, startWorld, type World } from "./helpers/dyn-t119-menu";
let w: World;
afterEach(async () => { await w?.close(); });
describe("probe", () => { for (const width of [1280, 390]) for (const empty of [true, false]) it(`probe ${width} ${empty}`, async () => {
  w = await startWorld(width); await w.open(W38); await w.page.waitForTimeout(1200);
  const read = () => js<string>(w.page, `(() => { const out = []; const look = (d, n) => { [...d.querySelectorAll("iframe")].forEach((f, i) => { try { const s = f.contentDocument.scrollingElement; f.contentWindow.__t119 = f.contentWindow.__t119 || Math.random().toString(36).slice(2, 6); out.push(n + i + " top " + s.scrollTop + " of " + (s.scrollHeight - s.clientHeight) + " h " + s.clientHeight + " seen " + f.checkVisibility() + " id " + f.contentWindow.__t119); look(f.contentDocument, n + i + "/"); } catch (e) { out.push("x"); } }); }; look(document, "f"); return out.join(" ; "); })()`);
  await js(w.page, `(() => { const look = d => d.querySelectorAll("iframe").forEach(f => { try { f.contentDocument.scrollingElement.scrollTop = 37; look(f.contentDocument); } catch {} }); look(document); })()`); await w.page.waitForTimeout(400);
  const log = async (s: string) => console.log(`PROBE ${width} ${empty} ${s}: ${await read()}`);
  await log("start"); if (empty) { await js(w.page, "(() => { const e = document.querySelector('#lg-section-name'); e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()"); await w.page.waitForTimeout(900); await log("name emptied"); }
  await js(w.page, "document.querySelector('#lg-section-save').click()"); await w.page.waitForTimeout(900); await log("Save pressed");
  await js(w.page, "(() => { const b = document.querySelector('[data-insp-save-all]'); if (b && b.checkVisibility()) b.click(); })()"); await w.page.waitForTimeout(1200); await log("saved for all");
  void j;
}, 120_000); });
