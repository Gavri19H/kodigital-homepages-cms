import { describe, expect } from "vitest";
import { trial, panel, edit, again, agree, saveStyle, funnelTheme, action, reveal, expose, section, type Room } from "./helpers/dyn-t334-page";
import { design } from "./helpers/dyn-t229-design";
import { settle, toTop } from "./helpers/dyn-t229-pieces";
import { saveSection } from "./helpers/dyn-look-section-save";
import { visitor } from "./helpers/t41-stage";
import type { Tab } from "./helpers/t39-stage";

async function checkPanel(r: Room, p: Tab) {
  const root = '[data-insp-entry="' + r.entry + '"]';
  await toTop(p.locator(root).filter({ visible: true }).first());
  await settle(p);
  for (const part of ["panel-style", "panel-names"] as const) {
    const problems = await design(p, part, r.width, { root });
    expect.soft(problems.join(" | "), r.entry + " " + part).toBe("");
  }
}

for (const [i, width] of [390, 1280].entries()) {
  for (const [j, kind] of ["foldout", "story", "scratch", "group"].entries()) {
    describe("piece " + (2 + i * 6 + j), () => {
      trial("T433.1-1 S0:FUNNEL-LOOK-LEAVES-OUT " + kind + " " + width, "part-" + kind, width, async r => {
        const p = await edit(r);
        const key = j < 2 ? "text.case" : "size.height";
        const row = p.locator(panel + ' [data-look-key="' + key + '"]').first();
        await expose(p, row);
        const list = row.locator("select").first();
        if (await list.isVisible()) {
          const option = list.locator("option").filter({hasText:j < 2 ? /upper/i : /exact/i}).first();
          await list.selectOption({label:(await option.innerText()).trim()});
        } else {
          const button = row.locator("button:visible,[role=radio]:visible").filter({hasText:j < 2 ? /upper/i : /exact/i});
          if (j < 2 || await button.count()) await button.first().click();
        }
        if (j >= 2) await row.locator("input:visible").first().fill("173");
        await p.keyboard.press("Tab");
        await settle(p);
        await saveSection(p);
        await again(r, p);
        const value = j < 2 ? "upper" : "173";
        expect(JSON.stringify(await section(r)), "Save " + key + " on " + kind).toContain(value);
        await agree(r, p, true);
        const given = JSON.stringify(funnelTheme(r).part_looks?.[r.entry] ?? {});
        expect.soft(given.includes(key) && given.includes(value),
          "Use for funnel on " + kind + " stored " + given.slice(0,240) + ", expected " + key + " " + value).toBe(true);
        await checkPanel(r, p);
      });
    });
  }
  describe("piece " + (6 + i * 6), () => {
    trial("T433.1-3 S0:USE-FOR-FUNNEL-CLEARS-TEXT-COLOUR " + width, "part-button", width, async r => {
      const ink = { "text.colour": "own_812345" };
      await r.s.send("PUT", "/funnels/" + r.east.public_id + "/theme", {
        theme_json: { theme_id:r.theme, engine:"dyn", looks:{button_text:ink} }
      });
      expect(funnelTheme(r).looks.button_text).toMatchObject(ink);
      const p = await edit(r);
      await saveStyle(r, p, ["look", "Outline"]);
      await again(r, p);
      await agree(r, p, true);
      const saved = funnelTheme(r);
      expect.soft(saved.looks?.button_text?.["text.colour"], "Use Outline without own ink must keep funnel ink").toBe("own_812345");
      const v = await visitor(r.s, "cover", width, {still:true});
      expect.soft(await v.locator(".lg-continue:visible").first().evaluate((e:any) => e.ownerDocument.defaultView.getComputedStyle(e).color),
        "Use Outline, second button should retain funnel ink").toBe("rgb(129, 35, 69)");
      await checkPanel(r, p);
    });
  });
  describe("piece " + (7 + i * 6), () => {
    trial("T433.1-5 S0:USE-FOR-FUNNEL-ASKS-TWICE " + width, "part-answer-toast", width, async r => {
      const p = await edit(r);
      await reveal(p);
      const use = action(p);
      if (await use.isDisabled()) {
        expect.soft([await use.getAttribute("title"),await p.locator(panel).innerText()].join(" ")).toMatch(/change .*style|choose .*look|no .*style/i);
      } else {
        await use.click();
        expect.soft(await p.locator(panel).innerText(), "Use without a style should explain eligibility before asking to save").not.toMatch(/save .*first/i);
      }
      await saveStyle(r, p, ["bar-colour","Success"], ["corners","Square"]);
      await agree(r, p);
      await again(r, p);
      await checkPanel(r, p);
    });
  });
}
