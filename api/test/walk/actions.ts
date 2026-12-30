import type { Locator, Page } from "playwright";
import { labels, subjects, urls, type Part, type Walk } from "./server";
import { canvas, drawn, playing, target } from "./observe";
import type { Span } from "./timing";

export const groups: Record<string, Walk[]> = { editing: ["a", "b"], answers: ["c"], canvas: ["d", "e", "f"], way: ["a"] };
export const wayTimeout = 45_000;
export type Step = {
  action: string;
  run: () => Promise<void>;
  after?: () => Promise<void>;
  rows?: Locator;
  part?: Part;
  quick?: boolean;
  pressed?: number;
  painted?: number;
  pauses: { start: number; end: number }[];
  reloaded?: boolean;
};

// One fixed plan per walk. The two editors put some of the same fields in
// different folds and turn selects into bars depending on the space available.
export function plan(page: Page, walk: Walk, wayRequests?: Span[]) {
  const steps: Step[] = [];
  const limit = wayRequests ? wayTimeout : 15_000;
  let current: Step, deadline: number;
  function left(cap = limit) {
    const ms = Math.ceil(deadline - performance.now());
    if (ms <= 0) throw Error(limit / 1000 + " s timeout");
    return Math.min(cap, ms);
  }
  async function pause(ms: number) {
    const start = performance.now(), delay = left(ms);
    current.pauses.push({ start, end: start + delay });
    await page.waitForTimeout(delay);
  }
  // Report the first stable sample, excluding the 500 ms confirmation.
  async function settle(part: Part, field?: "width" | "borderColour", before?: string) {
    let last = "", since = 0;
    while (true) {
      const view = await drawn(page, part);
      // The old drawing can stay unchanged through several slow replies.
      const waiting = wayRequests?.some(req => req.end === undefined);
      const value = view && !waiting && (!field || view[field] !== before) ? JSON.stringify([wayRequests?.length, view]) : "";
      if (last !== value) { last = value; since = performance.now(); }
      if (value && performance.now() - since >= 500) {
        current.painted = since;
        return;
      }
      await page.waitForTimeout(left(65));
    }
  }
  function step(action: string, run: Step["run"], part?: Part, rows?: Locator, quick = false) {
    const item: Step = { action, part, rows, quick, pauses: [], run: async () => {
      current = item;
      deadline = performance.now() + limit;
      await run();
      if (wayRequests && part) await settle(part);
      if (!quick && item.painted === undefined) {
        // The preview waits 200 ms before asking for a new drawing. Leave the
        // height field focused and switch elements without that delay.
        await pause(rows && part ? 550 : 220);
        if (rows && part) {
          let previous = await drawn(page, part);
          for (let i = 0; i < 6; i++) {
            await pause(160);
            const next = await drawn(page, part);
            if (next && JSON.stringify(next) === JSON.stringify(previous)) break;
            previous = next;
          }
        }
      }
    } };
    steps.push(item);
    return item;
  }
  const show = (loc: Locator, cap = limit) => loc.first().waitFor({ timeout: left(wayRequests ? limit : cap) });
  const visible = (loc: Locator) => loc.filter({ visible: true }).first();
  const click = async (loc: Locator, measure = true) => {
    await show(loc, 4500);
    if (await loc.first().isDisabled({ timeout: left() })) throw Error("Disabled control");
    if (measure) current.pressed ??= performance.now();
    await loc.first().click({ timeout: left() });
  };
  const inspector = page.locator(".studio-cell-inspector");
  const entry = inspector.locator("[data-insp-entry]:visible");
  const role = inspector.locator("select[data-here-role]");
  const roleRow = role.locator("..");
  const key = (name: string) => inspector.locator('[data-look-key="' + name + '"]').first();
  const size = key("text.size"), height = key("size.height"), colour = key("box.border.colour");
  const scale = inspector.locator('[data-look-preset$="/answer-text-size"]').first();
  const number = (row: Locator) => row.getByRole("spinbutton").first();
  const exact = (word: string) => new RegExp("^\\s*" + word + "\\s*$", "i");
  const button = (scope: Page | Locator, name: string) => visible(scope.getByRole("button", { name: exact(name) }));

  async function reveal(row: Locator) {
    await row.waitFor({ state: "attached", timeout: left(wayRequests ? limit : 5000) });
    for (let i = 0; i < 7 && !await row.isVisible(); i++) {
      const closed = visible(row.locator("xpath=ancestor::details[not(@open)]/summary"));
      const tab = visible(row.locator("xpath=ancestor::*[@data-look-tab]/*[@data-look-tab-toggle and @aria-expanded='false']"));
      if (await closed.isVisible()) await click(closed, false);
      else if (await tab.isVisible()) await click(tab, false);
      else await pause(110);
    }
    await show(row, 3500);
  }

  async function choice(row: Locator, word: string, measure = true) {
    await reveal(row);
    const name = exact(word);
    // Live picture buttons include preview text (e.g. "Helper hint") before the label.
    const chip = visible(row.locator("button,[role=radio],label:has(input[type=radio])").filter({ hasText: name })
      .or(row.getByRole("button", { name })));
    const list = visible(row.locator("select").filter({ has: page.locator("option").filter({ hasText: name }) }));
    await show(chip.or(list).first(), 3500);
    if (await chip.isVisible()) {
      await chip.scrollIntoViewIfNeeded({ timeout: left() });
      await click(chip, measure);
    } else {
      const label = await list.locator("option").filter({ hasText: name }).first().evaluate((o: HTMLOptionElement) => o.label, undefined, { timeout: left() });
      await list.scrollIntoViewIfNeeded({ timeout: left() });
      if (measure) current.pressed ??= performance.now();
      await list.selectOption({ label }, { timeout: left() });
    }
  }

  async function type(row: Locator, value: string, leave = true) {
    await reveal(row);
    const box = number(row);
    if (!await box.isVisible()) await choice(row, "px", false);
    await click(box);
    await box.press("ControlOrMeta+a", { timeout: left() });
    await box.pressSequentially(value, { delay: 35, timeout: left() });
    if (leave) await page.keyboard.press("Tab");
  }

  async function ready(part: Part) {
    await show(page.locator(canvas));
    await show(target(page, part));
    if (!wayRequests) await pause(400);
  }
  const open = () => step("Open section · Synthetic 0", async () => {
    await page.goto(urls.section, { waitUntil: "domcontentloaded", timeout: left() });
    await ready(subjects[walk][0]!);
  }, subjects[walk][0]);
  const reload = (part: Part) => step("Reload section", async () => {
    await page.reload({ waitUntil: "domcontentloaded", timeout: left() });
    await ready(part);
  }, part);
  const visitor = (part: Part) => step("Open visitor page", async () => {
    await page.goto(urls.visitor, { waitUntil: "domcontentloaded", timeout: left() });
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached", timeout: left() });
    await show(target(page, part));
    await pause(450);
  }, part);
  const kind = (part: Part) => ({ text: "Text", picture: "Picture cards", multi: "Multi-select" } as Record<string,string>)[part] ?? "Choice";
  const layer = (part: Part) => page.locator('[data-outline-row="part"]').filter({
    visible: true, has: page.getByText(part === "text" ? /^(Small text|Text)$/ : kind(part), { exact: true }),
  }).nth(part === "saved" ? 1 : 0);
  function select(part: Part, inCanvas = false) {
    step(inCanvas ? "Canvas · " + labels[part] : "Layers · " + kind(part), async () => {
      if (!inCanvas) {
        const title = layer(part).locator("b").first();
        if (await title.isVisible()) current.action = "Layers · " + await title.innerText({ timeout: left() });
      }
      await click(inCanvas ? target(page, part) : layer(part));
      await show(entry, 4500);
    }, part, part === "text" ? entry.locator('[data-insp-control$="/content/role"]') : undefined);
  }
  function style(part: Part) {
    step("Style · " + kind(part), async () => {
      // Reopen the changed text layer so Style does not retain the old Headline picker.
      if (part === "text") await click(layer(part), false);
      const tab = visible(entry.getByRole("tab", { name: "Style", exact: true }));
      if (!await tab.isVisible()) {
        // On a card press the inspector can open the answer subview.
        const back = visible(inspector.getByRole("button", { name: /Back/i }));
        if (await back.isVisible()) await click(back, false);
        if (!await tab.isVisible()) await click(layer(part), false);
      }
      await click(tab);
      await inspector.locator("select[data-here-role]:enabled").waitFor({ state: "attached", timeout: left() });
      const wanted = part === "text" ? "Helper text" : "Answer card";
      if (await role.locator("option:checked").textContent({ timeout: left() }) !== wanted) await choice(roleRow, wanted);
    }, part, roleRow);
  }
  function answerText(part: Part) {
    const item = step("Different here · Answer text", () => choice(roleRow, "Answer text"), part, roleRow.or(size).or(scale));
    item.after = () => reveal(size); // Photograph the fold, but do not time opening it.
  }
  function save(part: Part) {
    step("Save", async () => {
      const saveButton = page.getByRole("button", { name: "Save", exact: true }).and(page.locator("#lg-section-save"));
      await show(page.locator('#lg-section-save:enabled:not([aria-disabled=true])'), 4000);
      const sent = page.waitForResponse(res => res.request().method() === "PATCH" &&
        new URL(res.url()).pathname === "/api" + new URL(urls.section).pathname.replace(/\/edit$/, ""), { timeout: left() }).catch(() => null);
      const saving = current;
      saving.reloaded = false;
      const loaded = page.waitForEvent("domcontentloaded", { timeout: left() }).then(() => saving.reloaded = true, () => false);
      const all = button(page, "Save for all");
      await click(saveButton);
      if (await Promise.race([sent.then(() => false), all.waitFor({ timeout: left() }).then(() => true, () => false)])) {
        current.action += " · Save for all";
        await click(all);
      }
      const reply = await sent;
      if (!reply) throw Error("Save timed out");
      if (!reply.ok()) throw Error("Save returned HTTP " + reply.status());
      const saved = page.locator("[data-insp-save-status]").filter({ hasText: /^Saved\./ });
      const ok = await Promise.race([loaded, saved.waitFor({ timeout: left() }).then(() => true, () => false)]);
      if (!ok) throw Error("Save did not finish");
      await ready(part);
    }, part);
  }

  // The stopwatch starts at the choice, after opening the fold. Report when
  // the final paint first appeared, excluding the time used to confirm it held.
  function timed(part: Part, row: Locator, title: string, word: string, field: "width" | "borderColour") {
    step(labels[part] + " · " + title + " · " + word, async () => {
      await reveal(row);
      const before = await drawn(page, part);
      if (!before) throw Error("Canvas part missing");
      await choice(row, word);
      await settle(part, field, before[field]);
    }, part, row);
  }

  if (walk !== "e") open();
  switch (walk) {
    case "a":
      select("choice", true);
      style("choice");
      step("Border colour · Accent", () => choice(colour, "Accent"), "choice", colour);
      step("Border colour · Reset", async () => {
        await reveal(colour);
        await click(button(colour, "Reset"));
      }, "choice", colour);
      if (!wayRequests) {
        step("Height · 94 px", () => type(height, "94", false), "choice", height, true);
        answerText("choice");
        step("Answer text size · 21 px", () => type(size, "21"), "choice", size.or(scale));
      } else {
        // Reset takes the change away again; without a new one there is nothing to save.
        step("Border colour · Accent, second time", () => choice(colour, "Accent"), "choice", colour);
      }
      save("choice");
      reload("choice");
      break;
    case "b": {
      const roleField = entry.locator('[data-insp-control="part-text/content/role"]').first();
      select("text");
      step("Kind · Heading → Helper", async () => {
        if (!await roleField.isVisible()) await click(entry.getByRole("tab", { name: "Content", exact: true }), false);
        await choice(roleField, "Helper");
      }, "text", roleField);
      style("text");
      step("Size · 23 px", () => type(size, "23"), "text", size);
      save("text");
      reload("text");
      select("text");
      visitor("text");
      break;
    }
    case "c":
      for (const part of ["picture", "multi"] as const) {
        select(part);
        style(part);
        answerText(part);
        step("Answer text size · 21 px", () => type(size, "21"), part, size.or(scale));
        for (const word of ["Small", "Medium", "Large"]) {
          step("Answer text size · " + word, () => choice(scale, word), part, scale.or(size));
        }
      }
      for (const name of ["List with circles", "List with tick boxes"]) {
        const look = entry.locator('[data-insp-control="part-multi-select/style/look"]').first();
        step("Look · " + name, () => choice(look, name), "multi", look);
      }
      save("multi");
      visitor("multi");
      break;
    case "d":
      for (const part of ["plain", "saved"] as const) {
        select(part, true);
        style(part);
        timed(part, key("size.width"), "Width", "Fit", "width");
        timed(part, colour, "Border colour", "Accent", "borderColour");
      }
      break;
    case "e":
      step("Open funnel · Synthetic", async () => {
        await page.goto(urls.funnel, { waitUntil: "domcontentloaded", timeout: left() });
        await show(page.locator("#lg-quote-editor"));
      });
      step("Themes", async () => {
        const look = page.getByRole("tab", { name: "Look", exact: true });
        if (await look.isVisible()) { current.action = "Look · Themes"; await click(look); }
        await click(page.locator(".lg-qtab").filter({ hasText: exact("Themes") }));
        await show(page.locator('.lg-qtab.active[data-tab="themes"]'));
      });
      step("Back to Board", async () => {
        const screens = page.getByRole("tab", { name: "Screens", exact: true });
        if (await screens.isVisible()) { current.action = "Screens"; await click(screens); }
        else await click(page.locator(".lg-qtab").filter({ hasText: exact("Board") }));
        // Under Screens the active Board tab itself is hidden.
        await page.locator('.lg-qtab.active[data-tab="builder"]').waitFor({ state: "attached", timeout: left() });
      });
      step("Open Developer tools · Synthetic 0", async () => {
        await page.goto(urls.developer, { waitUntil: "domcontentloaded", timeout: left() });
        await show(page.getByRole("button", { name: /▶\s*Play$/ }));
        await page.locator("[data-preview-in] option").filter({ hasText: "Synthetic" }).first()
          .waitFor({ state: "attached", timeout: left() });
        await show(page.frameLocator(canvas).getByText(labels.choice));
        await pause(450);
      });
      step("▶ Play", async () => {
        await click(visible(page.getByRole("button", { name: /▶\s*Play$/ })));
        await show(page.locator(playing));
        await show(target(page, "choice"));
      }, "choice");
      break;
    case "f": {
      const menu = page.locator("[data-studio-drawer-panel=validation]");
      step("Checks", async () => {
        await click(visible(page.getByRole("button", { name: /^Checks/ })));
        await show(menu);
      });
      step("Read checks", async () => {
        await show(menu);
        await show(menu.locator("[data-studio-check-panel]"));
        await menu.getByText(/Checking…/).first().waitFor({ state: "hidden", timeout: left() });
        await pause(600);
      });
      step("Close", async () => {
        await click(button(page.locator("[data-studio-drawer]"), "Close"));
        await menu.waitFor({ state: "hidden", timeout: left() });
      });
      break;
    }
  }
  return steps;
}
