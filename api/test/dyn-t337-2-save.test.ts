// T337. The Save of the panel, for the sizes of a part.
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { bodyOf, say, section, SIZES, withSize } from "./helpers/dyn-t337-save";
import { settle } from "./helpers/dyn-t247-pieces";

describe.skipIf(!hasSqlite)("T337 finders", () => {
  for (const width of [390, 1280]) for (const key of ["cycle", "slider", "yes", "no"]) it(`T337-finder ${key} ${width}`, async () => {
    await withSize(SIZES[key]!, width, async r => {
      const { p } = r, F = `FIND ${key} ${width} | `;
      say(F + "count " + await r.control.count());
      say(F + await r.control.first().evaluate((e: any) => { const b = e.getBoundingClientRect(); return JSON.stringify({ text: e.innerText, box: [b.x, b.y, b.width, b.height].map(Math.round),
        parts: [...e.querySelectorAll("input,select,button")].map((x: any) => [x.tagName, x.type, x.name, x.value, x.innerText.slice(0, 60), x.getAttribute("aria-label"), x.getAttribute("aria-pressed"), x.getAttribute("aria-checked"), x.className, x.min, x.max, x.checkVisibility()].join("~")) }); }));
      say(F + "stored " + JSON.stringify(bodyOf(await r.f.read())).slice(0, 500));
      const list = r.control.locator("select").filter({ visible: true }), num = r.control.locator("input").filter({ visible: true });
      if (await list.count()) await list.first().selectOption({ index: 1 });
      else if (await num.count()) { await num.first().fill("31"); await num.first().press("Tab"); }
      else await r.control.locator("button").filter({ visible: true }).last().click();
      await settle(p); await p.waitForTimeout(500);
      say(F + "picked: " + (await r.control.first().innerText()) + " focus " + await p.evaluate("document.activeElement.outerHTML.slice(0,140)"));
      await p.route(u => u.pathname === section(r), x => x.request().method() === "PATCH" ? x.fulfill({ status: 400, json: { error: "server words" } }) : x.fallback());
      await r.saveButton.click(); await p.waitForTimeout(1200);
      say(F + "refused: " + await p.evaluate(`JSON.stringify([...document.querySelectorAll("[role=alert],[role=status],.form-error,#lg-section-error")].filter(e=>e.checkVisibility()&&e.innerText.trim()).map(e=>[e.id,e.className,e.innerText,Math.round(e.getBoundingClientRect().x),Math.round(e.getBoundingClientRect().y)]))`));
      await p.unroute(() => true).catch(() => {}); 
      if (key === "cycle") {
        const more = p.locator(`[data-outline-qid="${r.f.q}"] button`).filter({ visible: true });
        say(F + "row buttons " + JSON.stringify(await more.evaluateAll((es: any[]) => es.map(e => e.outerHTML.slice(0, 160)))));
        const kebab = more.filter({ hasText: /⋯|…|···|\.\.\./ }).or(p.locator(`[data-outline-qid="${r.f.q}"] :is(button,summary)[aria-label*="ctions"]`)).first();
        if (await kebab.count()) { await kebab.click({ force: true }); await p.waitForTimeout(300);
          say(F + "menu " + JSON.stringify(await p.locator("[role=menu],[role=menuitem],[data-outline-menu]").filter({ visible: true }).evaluateAll((es: any[]) => es.map(e => e.innerText + "~" + e.outerHTML.slice(0, 90))))); await p.keyboard.press("Escape"); }
        await p.locator(".studio-back").click({ timeout: 3000 }).catch(e => say(F + String(e).slice(0, 200))); await p.waitForTimeout(800);
        say(F + "left " + p.url() + " asked " + JSON.stringify((p as any).asked) + " said " + JSON.stringify((p as any).said) + " dialogs " + JSON.stringify(await p.locator("[role=dialog],dialog").filter({ visible: true }).allInnerTexts()));
      }
    });
  }, 80_000);
});
