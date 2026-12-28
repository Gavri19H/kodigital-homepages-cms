import { describe } from "vitest";
import type { Page } from "playwright";
import { at, check, confirm, dot, edit, line, mark, panelValues, ready, reload, row, same, save, saved, settle, type Trial, type Values } from "./helpers/dyn-t359-a";

async function history(p: Page, action: "Undo" | "Redo") {
  const button = p.getByRole("button", { name: new RegExp("^" + action + "\\b", "i") }).filter({ visible: true });
  if (!await button.count()) await at(p, "[data-studio-topbar] .builder-context > summary").click();
  check(await button.count() === 1, action + " available", await at(p, "[data-studio-topbar]").ariaSnapshot());
  check(await button.isEnabled(), action + " disabled", await button.evaluate((e: any) => e.outerHTML));
  await button.click();
}

async function exercise(t: Trial, first: Values, second: Values, mode: "button" | "key" | "immediate") {
  const { p, a } = t, both = { ...first, ...second };
  const dirty = () => at(p, "[data-studio-topbar] .studio-unsaved").isVisible();
  await edit(p, first); await mark(p);
  same("T147 top bar dot on normal edit", await dirty(), true);
  await edit(p, second); await p.keyboard.press("Tab");
  await panelValues(p, both); await mark(p);
  const act = async (action: "Undo" | "Redo", want: Values, stored: Values = both) => {
    if (mode === "key") {
      await at(p, ready).click();
      await p.keyboard.press(action === "Undo" ? "Control+z" : "Control+Shift+z");
    }
    else await history(p, action);
    await settle(p);
    if (mode === "key" && stored === both) {
      const problem = await dot(p, true, 5000);
      check(!problem && await dirty(), "Keyboard " + action + " after Save (dot visible before Save)", {
        problem, topBarDot: await dirty(), saved: await line(p, saved).isVisible(),
        canvas: await p.frameLocator("#lg-studio-canvas-frame").locator("body").innerText()
      });
    } else await mark(p);
    await panelValues(p, want);
    t.stored(stored);
  };
  // Exercise the same controls with history still present on the start version.
  if (mode !== "immediate") {
    await act("Undo", first, {});
    await act("Redo", both, {});
  }
  if (mode === "immediate") {
    await save(p).click();
    await line(p, saved).waitFor({ timeout: 20000 });
  } else {
    await confirm(t, both);
    await panelValues(p, both);
  }
  await act("Undo", first);
  await act("Undo", {});
  await act("Redo", first);
  await act("Undo", {});
  await confirm(t, {});
  await reload(p, {});
  t.stored({});
  same("two writes", a.asked.map(x => x.status), [200, 200]);
  return mode + " restored both settings, redid first, stored originals and reloaded";
}

for (const width of [390, 1280]) describe(width + "px", () => {
  row(width, 1, 1, t => exercise(t, { text: "River" }, { car: "Bus" }, "button"));
  row(width, 5, 1, t => exercise(t, { car: "Bus" }, { train: "Tram" }, "key"));
  row(width, 10, 1, t => exercise(t, { train: "Tram" }, { text: "River" }, "immediate"));
});
