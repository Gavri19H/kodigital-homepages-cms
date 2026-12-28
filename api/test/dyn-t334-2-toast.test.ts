import { describe } from "vitest";
import { FIND, find, trial, edit, saveStyle, agree, again } from "./helpers/dyn-t334-page";
import { check, settle } from "./helpers/dyn-t229-pieces";
import { visitor } from "./helpers/t41-stage";

for (const width of [390, 1280]) describe(width + "px", () => {
  const entry = "part-answer-toast";
  if (FIND) return find(entry, width);
  trial("fault:B185 green square Answer toast after reload", entry, width, async r => {
    const p = await edit(r);
    await saveStyle(r, p, ["bar-colour", "Success"], ["corners", "Square"]);
    await again(r, p);
    await agree(r, p);
    await again(r, p);
    const v = await visitor(r.s, "cover", width);
    v.setDefaultTimeout(5000);
    await v.getByText("1 m", { exact: true }).filter({ visible:true }).first().click();
    const message = v.getByText("Well done", {exact:true}).filter({visible:true}).first();
    await message.waitFor(); await settle(v);
    const seen = await message.evaluate((e: any) => {
      const rows = [];
      for (; e && e.tagName !== "BODY"; e = e.parentElement) {
        const c = e.ownerDocument.defaultView.getComputedStyle(e);
        rows.push([e.className, c.backgroundColor, c.borderRadius, c.color, c.border]);
      }
      return rows;
    });
    // The visitor starts on "second", whose toast has no local choices.
    const bar = seen.find(x => x[1] === "rgb(14, 124, 58)");
    check(bar && bar[2] !== "14px", "second toast inherits green and loses the default radius", seen);
    check(bar[2] === "4px", "Square is 4px", seen);
  });
});
