// T211. Each trial owns its Spring, including the connector, saved Start and variable request.
import { it } from "vitest";
import type { Locator, Page } from "playwright";
import type { Tab } from "./helpers/t39-stage";
import { button, cellOf, frame, keep, openStart, readStart, saveCell, shoot, showGrid, spring, standing, store, there, visible, type World } from "./helpers/dyn-t142-page";
import { checked, mark, read, seen, type, type Checks, type Win } from "./dyn-t225-page";
import { openPlace } from "./helpers/quote-tabs";

export type Place = "PLAN" | "STEPS";
// As in T142, collect evidence for the used pages separately from the changed ones.
async function used(key: string, p: Page) {
  const issue = await shoot(p, key);
  if (issue) keep("USED-" + key + "-" + p.viewportSize()!.width + ".md", issue);
}
export function trial(width: number, name: string, run: (w: World, c: Checks) => Promise<void>, setupPics = false, timeout = 90_000) {
  it(name, async () => {
    let w: World | undefined;
    try {
      await checked(name, () => w?.p, async c => {
        w = await spring(width, setupPics ? used : undefined);
        await run(w, c);
      });
    } finally { await w?.close(); }
  }, timeout);
}

export async function sendCalcs({ stage, id }: World, change?: "rename" | "delete") {
  const labels = ["Months left", "Months left", change === "rename" ? "Speed" : "Pace", "Rest"];
  const calcs = labels.slice(0, change === "delete" ? 3 : 4).map((label, i) => ({
    id: "c" + (i + 1), label, tree: { op: "div", args: [{ num: 10 }, { num: [3, 5, 1, 2][i] }] }
  }));
  await stage.send("PUT", "/dyn/l1/variables?quote_id=" + id, { v: 1, timers: [], samples: {}, calcs });
}
export async function reload(p: Page) {
  await p.reload({ waitUntil: "load" });
  await there("the funnel tabs", visible(p, ".lg-qgroups > [role=tab]"));
  await p.evaluate("document.fonts.ready");
  await frame(p);
}
async function choice(root: Locator, name: RegExp) {
  const p = root.page(), bar = button(root, name), boxes = visible(root, "select");
  const list = boxes.filter({ has: p.locator("option").filter({ hasText: name }) });
  const label = visible(root, "label").filter({ hasText: name });
  await there(String(name), bar.or(list).or(label));
  if (await bar.count()) await bar.first().click();
  else if (await list.count()) {
    const index = await list.first().locator("option").filter({ hasText: name }).first().evaluate((o: any) => o.index as number);
    await list.first().selectOption({ index });
  } else await label.first().click();
  await frame(p);
}
export const plus = (root: Locator) => button(root, /^\s*\+\s*Variable\s*$/i);
export const fields = (p: Page) => visible(cellOf(p), '[name=field_name], input[aria-label="Field"]');
export async function addField(p: Page, name = "spent") {
  const cell = await openStart(p);
  await button(cell, /^\s*\+?\s*Add field\s*$/i).click();
  await (await there("Field", fields(p))).fill(name);
  await choice(cell, /^\s*Variable\s*$/i);
  return there("+ Variable", plus(cell));
}
async function steps(p: Page, c?: Checks) {
  await openPlace(p, "themes");
  await there("Themes", visible(p, '.lg-qpanel[data-panel="themes"]'));
  await frame(p);
  if (c) await used("themes", p);
  await visible(p, '.lg-qrow .lg-qtab[data-tab="templates"]').click();
  const root = visible(p, '.lg-qpanel[data-panel="templates"]');
  await (await there("Progress", visible(root, '[data-tplbox-pick="progress"]'))).click();
  await choice(root, /^\s*Named steps\s*$/i);
  const line = await there("Step name", visible(root, "input[data-l6-label]"));
  const group = line.locator("xpath=ancestor::fieldset[1]");
  const add = await there("+ Variable under Step name", plus(group));
  await add.scrollIntoViewIfNeeded();
  await frame(p);
  if (c) await used("steps-progress", p);
  return add;
}
export async function prepare(w: World, place: Place, c?: Checks) {
  await sendCalcs(w);
  await reload(w.p);
  if (place === "STEPS") return steps(w.p, c);
  await showGrid(w.p);
  return addField(w.p);
}
export async function press(add: Locator) {
  // Every + Variable here belongs to Spring's stage tab. Locator.page() loses its added fields.
  const p = add.page() as Tab;
  await add.click();
  await p.mouse.move(2, 2);
  await frame(p);
  if (!(await read(p)).found) throw new Error("No window titled Insert a value. The page reads " + await standing(p));
  return p;
}
export async function open(add: Locator) {
  const p = await press(add);
  return seen(p, w => w.rows.some(r => r.name === "Nickname") || w.others.some(o => !/loading/i.test(o.t)), "the loaded list");
}
export async function searched(p: Tab, words: string) {
  await type(p, words);
  let old = "", same = 0;
  return seen(p, w => {
    const now = JSON.stringify([w.boxValue, w.rows.map(r => r.whole), w.others.map(o => o.t)]);
    same = old === now ? same + 1 : 0; old = now;
    return w.boxValue === words && same >= 5;
  }, "the search for " + words);
}

export const EVENT = "Event total time", DEVICE = "Device type";
const oldNames: Record<string, string> = { [EVENT]: "This moment: total time ms", [DEVICE]: "Device (mobile or desktop)" };
export const variable = (p: Page) => plus(cellOf(p));
export async function pick(p: Tab, name: string, list: Win) {
  const examples: Record<string, string> = { Pace: "10", Rest: "5", [DEVICE]: "mobile", [EVENT]: "46123" };
  const allowed = [name, oldNames[name]].filter(Boolean).flatMap(n => examples[name] ? [n, n + " · " + examples[name]] : [n]);
  const matches = list.rows.filter(r => allowed.includes(r.whole));
  if (matches.length !== 1) throw new Error("Expected one complete row for " + name + ", saw " + JSON.stringify(list.rows.map(r => r.whole)));
  await mark(p);
  await visible(p, '[data-t225-row="' + list.rows.indexOf(matches[0]!) + '"]').click();
  await p.mouse.move(2, 2);
  await seen(p, w => !w.found, "the window closed after picking " + name);
  await frame(p);
}
export async function chips(p: Page) {
  return visible(cellOf(p), "[data-l11-variable]").evaluate((root: any) => {
    const w = globalThis as any, style = (e: any) => w.getComputedStyle(e);
    const all: any[] = [...root.querySelectorAll("*")].filter((e: any) => e.checkVisibility() && e.getBoundingClientRect().width > 1);
    const own = (e: any) => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join("").trim();
    return all.filter(e => !e.closest("button,select,option") && own(e) &&
      (e.closest('[aria-label="Inserted variables"]') ||
       style(e).color === "rgb(91, 63, 214)" || style(e).backgroundColor === "rgb(239, 234, 255)"))
      .map(e => {
        const s = style(e), r = e.getBoundingClientRect(), t = w.document.createRange();
        t.selectNodeContents(e);
        const b = t.getBoundingClientRect();
        let whole = b.left >= r.left - 1 && b.right <= r.right + 1 && r.left >= -1 && r.right <= w.innerWidth + 1 && e.scrollWidth <= e.clientWidth + 1;
        for (let x = e.parentElement; x; x = x.parentElement) {
          const box = x.getBoundingClientRect();
          if (style(x).overflowX !== "visible" && (r.left < box.left - 1 || r.right > box.right + 1)) whole = false;
          if (style(x).overflowY === "hidden" && (r.top < box.top - 1 || r.bottom > box.bottom + 1)) whole = false;
        }
        return { text: own(e), font: s.fontSize, weight: s.fontWeight, inside: s.padding, colour: s.color, bg: s.backgroundColor, whole };
      });
  });
}
export async function checkChip(p: Page, c: Checks, when: string, text: string) {
  await there("+ Variable", variable(p));
  let marks = await chips(p);
  for (let i = 0; i < 24 && !marks.some(m => m.text === text || m.text === oldNames[text]); i++) {
    await p.waitForTimeout(100); marks = await chips(p);
  }
  c.is(when + " mark by + Variable" + (marks.length ? "" : " in " + await cellOf(p).innerText()), marks,
    [{ text, font: "10.5px", weight: "600", inside: "2px 8px", colour: "rgb(91, 63, 214)", bg: "rgb(239, 234, 255)", whole: true }]);
}
export async function save(w: World, c: Checks, id: string) {
  await saveCell(w.p);
  await store(w, "Save");
  await binding(w, c, id);
}
export async function binding(w: World, c: Checks, id: string) {
  const area = await w.stored();
  const bound = area.plan.flatMap(row => row.cells).filter(cell => cell.event === "Start")
    .flatMap(cell => cell.fields.filter(f => f.name === "spent").map(f => f.source));
  c.is("stored source for spent " + JSON.stringify(bound), bound.map(b => Object.values((b as { spans?: Record<string, { var: string }> }).spans ?? {}).map(span => span.var)), [[id]]);
}
export async function reopen(p: Page) {
  await reload(p); await showGrid(p); await openStart(p);
}
export async function field(p: Page) {
  return { ...await readStart(p), marks: await chips(p) };
}
