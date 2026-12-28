import { beforeAll, describe, expect, it } from "vitest";
import { editSection, until } from "./helpers/t39-stage";
import { openParents } from "./helpers/part-style";
import { editor, go, go_on, openStage, stored, text, WIDTHS,
  type Frame, type Locator, type Obj, type Stage, type Tab } from "./helpers/t41-stage";

const boots = "Bring boots", coat = "Waterproof";
const when = "When?", where = "Where?";
const items = [[when, "Friday"], [where, "Leeds"]] as const;
type Phase = 4 | 9 | 11;
const cases = [
  "Move explains why the loose text stays visible outside titled items",
  "Save stores the loose text once after both items",
  "Reload restores those three children in order",
  "Both items start closed with one loose line below",
  "When? opens alone",
  "Where? opens without closing When?",
  "Where? closes without closing When?",
  "Moving just a title explains the missing answer",
  "Save and reload keep the two lines plain, one inside and one outside",
  "Moving the answer clears the warning seen for the title",
  "Save and reload keep both direct children, with the answer closed",
  "Bring boots reveals Waterproof",
];

// Record one walk per draft. A missing warning mustn't hide evidence from Save or Play.
type Evidence = Map<number, string[]>;
function failed(log: Evidence, row: number, where: string, e: unknown) {
  const errors = log.get(row) ?? [];
  errors.push(where + " — " + (e instanceof Error ? e.message : String(e)));
  log.set(row, errors);
}
async function check(log: Evidence, row: number, where: string, read: () => Promise<void>) {
  try {
    await read();
    if (!log.has(row)) log.set(row, []);
  } catch (e) { failed(log, row, where, e); }
}

async function draft(s: Stage) {
  // Same admin writes as the stage's funnel helper, keeping Boots a local draft.
  const made = await s.send("POST", "/quotes", {
    quote_name: "Boots", funnel_name: "Boots", activity: "quote_funnel", verticals: ["finance"], status: "draft",
  });
  const quote = String(made.public_id ?? made.quote.public_id), first = made.funnels[0];
  const section = (name: string) => s.section(name, [text("t_body", name), go_on()]);
  const welcome = await section("Welcome"), details = await section("Details");
  const shared = "/quotes/" + quote + "/shared-page";
  if (!(await s.send("GET", shared)).shared_page) await s.send("POST", shared, {});
  await s.send("PUT", shared, { slots: [{ kind: "fixed", section_id: welcome }] });
  await s.pages(first.variants[0].public_id, [details]);
  const funnel = String(first.public_id);
  const path = "/dyn/looks-move/" + funnel;
  const { token } = await s.send("GET", path + "/compare");
  await s.send("POST", path, { token });
  return { section: details, quote };
}
type Draft = Awaited<ReturnType<typeof draft>>;

const texts = (p: Tab, scope: Tab | Locator = p) => scope.locator("[data-outline-row=part]")
  .filter({ has: p.locator("b").filter({ hasText: /^Text$/ }) });
const listRow = (p: Tab) => p.locator("[data-outline-row=part]")
  .filter({ has: p.locator("b").filter({ hasText: /^Fold-out list$/ }) });
const sectionRow = (p: Tab) => p.locator("[data-outline-current-section]");
async function showLayers(p: Tab) {
  await until(p, sectionRow(p), () => p.locator('[data-rail-tab="layers"]').click());
}

async function add(p: Tab, part: string) {
  const piece = p.locator('[data-part-id="' + part + '"]:visible').first();
  // T118 leaves only Questions open on narrow screens. Reveal the requested tile's group.
  const group = p.locator("[data-part-group]").filter({ has: p.locator('[data-part-id="' + part + '"]') });
  const summary = group.locator("summary:visible").first();
  await until(p, summary, () => p.locator('[data-rail-tab="add"]').click());
  if (!await piece.isVisible()) await summary.click();
  await piece.click();
  const panel = p.locator('[data-insp-entry="' + part + '"]:visible').first();
  await panel.waitFor();
  const content = panel.locator('[data-insp-tab-btn="Content"]');
  if (await content.isVisible() && await content.getAttribute("aria-selected") !== "true") await content.click();
  return panel;
}
async function fill(field: Locator, value: string) {
  await field.fill(value);
  await field.press("Tab");
  expect(await field.inputValue()).toBe(value);
}
async function contents(p: Tab, titled: boolean) {
  const panel = await add(p, "part-foldout");
  // T115 leaves Items in Content and folds both opening settings into More.
  await openParents(panel.locator('[data-insp-control="part-foldout/action/first-item-starts-open"]'));
  for (const name of ["Open first item", "One open item"]) {
    const toggle = panel.getByRole("switch", { name, exact: true });
    expect(await toggle.isChecked(), name).toBe(false);
  }
  if (titled) {
    for (const [i, [q, a]] of items.entries()) {
      await panel.locator("[data-fold-add]:visible").click();
      const table = panel.locator("[data-fold-rows]:visible");
      await fill(table.getByLabel("Title " + (i + 1), { exact: true }), q);
      await fill(table.getByLabel("Opens to " + (i + 1), { exact: true }), a);
    }
  }
  for (const line of titled ? [boots] : [boots, coat]) {
    await showLayers(p);
    await sectionRow(p).click();
    const body = await add(p, "part-text");
    // T115 mirrors the seven Kind buttons in a list. Check the displayed
    // choice as well as the button that owns the value.
    const kind = body.locator('[data-insp-control="part-text/content/role"]');
    expect(await kind.locator('select[data-insp-list]:visible').inputValue()).toBe("Body");
    expect(await kind.locator('[aria-pressed=true]').getAttribute("data-insp-option")).toBe("Body");
    await fill(body.locator('[data-insp-control="part-text/content/text"] textarea:visible'), line);
  }
}

async function save(p: Tab, d: Draft) {
  // Check and drawing requests can carry the same content. Only this response acknowledges a Save.
  const redirect = p.waitForEvent("load", { timeout: 4000 }).catch(() => null);
  const [res] = await Promise.all([
    p.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === "/api/admin/leadgen/sections/" + d.section),
    p.locator("#lg-section-save").click(),
  ]);
  if (!res.ok()) throw new Error("Save " + res.status() + " " + (await res.text()).slice(0, 300));
  await res.finished();
  // A clean save redirects. With a finding the editor can stay on the same screen.
  await redirect;
  await p.waitForTimeout(500);
}

async function move(p: Tab, line: string) {
  await showLayers(p);
  const row = texts(p).filter({ hasText: line });
  await row.click();
  await p.locator('summary[aria-label="Part actions"]:visible').click();
  const picker = p.locator("[data-outline-move-into]:visible");
  const id = await listRow(p).locator("..").getAttribute("data-outline-qid");
  if (!id) throw new Error("No list in Layers");
  const dialogs = p.asked.length;
  await picker.selectOption({ value: id });
  // Let checks catch up with the move, including the removal of any previous message.
  await p.waitForTimeout(800);
  return [...p.asked.slice(dialogs), ...(await p.locator("body").innerText()).split(/\n+/)].map(t => t.trim()).filter(Boolean);
}

function warning(screen: string[], titled: boolean) {
  return screen.find(line => titled
    ? /visible|always (?:shows?|shown|displayed)|stays? (?:open|shown|on (?:the )?page)|won[’']t (?:hide|fold)/i.test(line)
      && /outside|titled|item|separate|own title/i.test(line)
    : /title|bring boots|heading/i.test(line) && /answer|opens to|body|nothing to (?:open|show|reveal)/i.test(line)
      && /need|add|missing|without|no |requires?|give|follow|must|hasn[’']t|nothing|doesn[’']t have/i.test(line));
}

function tree(s: Stage, d: Draft, titled: boolean, count: number) {
  const parts: Obj[] = stored(s, d.section).components;
  const lists = parts.filter(x => x.props?.dyn?.show_as?.mode === "collapsible");
  expect(lists).toHaveLength(1);
  const list = lists[0]!;
  const describePart = (x: Obj): unknown => x.type === "TextBlock" ? x.props.text : x.children?.map(describePart);
  expect((list.children ?? []).map(describePart)).toEqual([...(titled ? items : []), ...[boots, coat].slice(0, count)]);
  const all = (xs: Obj[]): Obj[] => xs.flatMap(x => [x, ...all(x.children ?? [])]);
  const lines = all(parts).filter(x => x.type === "TextBlock").map(x => x.props.text);
  expect(lines.filter(x => x === boots || x === coat).sort()).toEqual(titled ? [boots] : [boots, coat]);
  for (const line of [boots, coat].slice(count, titled ? 1 : 2)) {
    expect(parts.filter(x => x.type === "TextBlock" && x.props?.text === line)).toHaveLength(1);
  }
}
async function expanded(p: Tab, titled: boolean, count: number) {
  await showLayers(p);
  const list = listRow(p);
  if (await list.getAttribute("aria-expanded") === "false") await list.locator("..").locator("[data-outline-toggle]").click();
  // The list and the groups repeat child words in summaries. Count only actual Text rows.
  const inside = list.locator("xpath=ancestor::li[1]/ul");
  const labels = async (rows: Locator) => rows.locator("[data-outline-words]").allTextContents();
  expect(await inside.locator("xpath=./li[@data-outline-path]").count()).toBe(titled ? 3 : count);
  expect(await labels(texts(p, inside).filter({ visible: true }))).toEqual(titled ? [...items.flat(), boots] : [boots, coat].slice(0, count));
  expect((await labels(texts(p))).filter(t => t === boots || t === coat).sort()).toEqual(titled ? [boots] : [boots, coat]);
}

async function settle(f: Frame) {
  // Let the click's style changes land before asking Chromium about transitions.
  await f.waitForTimeout(350);
  await f.evaluate(async () => {
    const animations = (globalThis as any).document.getAnimations().filter((a: any) => a.effect?.getComputedTiming().endTime !== Infinity);
    await Promise.race([Promise.allSettled(animations.map((a: any) => a.finished)), new Promise(resolve => setTimeout(resolve, 1500))]);
  });
}

const words = [...items.flat(), boots, coat];
async function render(f: Frame, expected: string[]) {
  await settle(f);
  const actual: string[] = [];
  const tops = new Map<string, number>();
  for (const word of words) {
    const ys = await f.getByText(word, { exact: true }).evaluateAll((nodes: any[]) =>
      nodes.filter(n => n.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        && n.getBoundingClientRect().height > 0).map(n => n.getBoundingClientRect().top as number));
    for (const y of ys) { actual.push(word); tops.set(word, y); }
  }
  expect(actual).toEqual(expected);
  if (expected.includes(where)) {
    expect(tops.get(boots)).toBeGreaterThan(tops.get(where)!);
    expect(tops.get(where)).toBeGreaterThan(tops.get(when)!);
    for (const [question, answer] of items) {
      const control = f.getByText(question, { exact: true }).filter({ visible: true });
      expect(await control.evaluate((e: any) => e.closest("[aria-expanded]")?.getAttribute("aria-expanded")))
        .toBe(String(expected.includes(answer)));
    }
  }
}
async function initial(f: Frame, phase: Phase, width: number) {
  await f.getByText(boots, { exact: true }).first().waitFor();
  expect(await f.evaluate(() => (globalThis as any).innerWidth)).toBe(width);
  await render(f, phase === 4 ? [when, where, boots] : phase === 9 ? [boots, coat] : [boots]);
  if (phase === 9) {
    for (const line of [boots, coat]) {
      expect(await f.getByText(line, { exact: true }).filter({ visible: true })
        .evaluate((e: any) => !!e.closest('summary,button,[role=button],[aria-expanded]'))).toBe(false);
    }
  }
}

async function inside(box: Locator): Promise<Frame> {
  await box.waitFor({ state: "attached" });
  const frame = await (await box.elementHandle())?.contentFrame();
  if (!frame) throw new Error("Missing drawing");
  return frame;
}

async function timingPlay(p: Tab, width: number) {
  const size = p.locator('[data-canvas-switch="' + (width === 390 ? "mobile" : "desktop") + '"]');
  await size.click();
  await showLayers(p);
  await sectionRow(p).click();
  await p.locator('[data-insp-entry="section-settings"]:visible [data-insp-tab-btn="Timing"]').click();
  await p.locator("[data-timing-open]:visible").click();
  await p.locator("[data-timing-play]:visible").click();
  await p.locator("[data-play-status]").filter({ hasText: /^Playing$/ }).waitFor();
  const shell = await inside(p.locator(".studio-play-surface iframe"));
  return inside(shell.locator("iframe[srcdoc]"));
}

async function drawings(p: Tab, d: Draft, log: Evidence, phase: Phase) {
  // Preview opens two inert frames together. Only Play accepts the taps.
  await p.locator("[data-preview-show]:visible").click();
  for (const width of WIDTHS) {
    await check(log, phase, "Preview " + width, async () => {
      const device = width === 390 ? "phone" : "desktop";
      await p.locator('[data-overlay-show="' + device + '"]').click();
      const box = p.locator('[data-overlay-page="' + device + '"] iframe');
      await box.scrollIntoViewIfNeeded();
      await initial(await inside(box), phase, width);
    });
  }
  await p.locator("[data-overlay-close]:visible").click();

  for (const width of WIDTHS) {
    const at = "Play " + width;
    let f: Frame;
    try {
      if (width === 1280) await go(p, editSection(d.section, d.quote));
      f = await timingPlay(p, width);
    } catch (e) {
      for (const row of phase === 4 ? [4, 5, 6, 7] : phase === 9 ? [9] : [11, 12]) {
        failed(log, row, at, e);
      }
      continue;
    }
    await check(log, phase, at, () => initial(f, phase, width));
    const tap = (row: number, line: string, answer: string, expected: string[]) => check(log, row, at, async () => {
      const wasVisible = await f.getByText(answer, { exact: true }).first().isVisible();
      await f.getByText(line, { exact: true }).filter({ visible: true }).click();
      await render(f, expected);
      expect(wasVisible, answer + " before the tap").toBe(!expected.includes(answer));
    });
    if (phase === 4) {
      await tap(5, when, "Friday", [when, "Friday", where, boots]);
      await tap(6, where, "Leeds", [when, "Friday", where, "Leeds", boots]);
      await tap(7, where, "Leeds", [when, "Friday", where, boots]);
    } else if (phase === 11) {
      await tap(12, boots, coat, [boots, coat]);
    }
  }
}

async function walk(s: Stage, width: number, titled: boolean, log: Evidence, progress: { row: number }) {
  const d = await draft(s), p = await editor(s, width);
  const reopen = () => go(p, editSection(d.section, d.quote));
  await reopen();
  await contents(p, titled);
  await save(p, d);
  tree(s, d, titled, 0);
  const before = stored(s, d.section);
  const screen = await move(p, boots);
  const first = warning(screen, titled);
  await check(log, titled ? 1 : 8, "Move", async () => {
    expect(first, screen.slice(-50).join("\n")).toBeTruthy();
  });
  const row = titled ? 2 : 9;
  progress.row = row;
  await check(log, row, "before Save", async () => {
    expect(stored(s, d.section)).toEqual(before);
    await expanded(p, titled, 1);
  });
  await save(p, d);
  await check(log, row, "Save", async () => tree(s, d, titled, 1));
  progress.row = titled ? 3 : 9;
  await reopen();
  await check(log, titled ? 3 : 9, "Reload", async () => {
    tree(s, d, titled, 1);
    await expanded(p, titled, 1);
  });
  progress.row = titled ? 4 : 9;
  await drawings(p, d, log, titled ? 4 : 9);
  if (titled) return;
  progress.row = 10;
  await reopen();
  const beforeAnswer = stored(s, d.section);
  const second = await move(p, coat);
  await check(log, 10, "Move Waterproof", async () => {
    expect(first, "row 8 warning was never shown").toBeTruthy();
    expect(warning(second, false)).toBeUndefined();
  });
  progress.row = 11;
  await check(log, 11, "before Save", async () => {
    expect(stored(s, d.section)).toEqual(beforeAnswer);
    await expanded(p, false, 2);
  });
  await save(p, d);
  await reopen();
  await check(log, 11, "Reload", async () => {
    tree(s, d, false, 2);
    await expanded(p, false, 2);
  });
  await drawings(p, d, log, 11);
}

for (const width of WIDTHS) for (const titled of [true, false]) {
  describe("T88.1 editor " + width + (titled ? " with items" : " empty list"), () => {
    const log: Evidence = new Map();
    const rows = titled ? [1, 2, 3, 4, 5, 6, 7] : [8, 9, 10, 11, 12];
    beforeAll(async () => {
      const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true });
      const progress = { row: titled ? 1 : 8 };
      try { await walk(s, width, titled, log, progress); }
      catch (e) {
        // A failed setup or Save leaves the following rows unproved. Keep earlier observations.
        for (const row of rows) if (row >= progress.row) failed(log, row, "Walk stopped", e);
      }
      finally { await s.close(); }
    }, 120_000);
    for (const row of rows) it(row + " " + cases[row - 1], () => {
      expect(log.get(row), "missing observation for row " + row).toEqual([]);
    });
  });
}
