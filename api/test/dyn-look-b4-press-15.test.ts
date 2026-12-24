// The 15 controls no test could press (dyn-look-i3-editor-save, run 51570234370: "no editor save path", "no options for
// widget"). Each choice is pressed in the real editor, saved, loaded again, read from the database and measured on the
// visitor's page at 390 and 1280; then it is taken back. First rows of the one press test (contract X76, S0 row 3854).
//
// Where the expected value comes from (S0 rows 3859 and 3931 (5)): 1 typed: the typed value itself; 3 a named choice: what
// its name says, written by hand below; 4 movement: the drawing at three moments. Without any expected value: only the
// pressed setting changed in the record, and two choices of one control never draw the same. Release 1 is nobody's answer here.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { next, startBoth, WIDTHS, type Both, type Obj, type Width } from "./helpers/dyn-look-editor-page";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";

const EDITOR = "https://editor.invalid/admin/leadgen", VISITOR = "https://visitor.example/lg", QUOTE = "lgq_" + "61".padStart(26, "0");
type Press = string | number | true;
interface Control { id: string; tab?: string; rows: [Press, Obj][]; class: 1 | 3 | 4; from: string; before?: "counting" | "moving" | "steps" | "back between"; typed?: (seen: Obj, value: any, width: Width, before: Obj) => void }

const TITLE = "Save 120 dollars and 45 minutes";
const parts = (before?: string): Obj[] => [
  { type: "TextBlock", question_id: "q_above", props: { role: "body", text: "Words above" } },
  { type: "QuestionHeadline", question_id: "q_head", props: { text: TITLE, ...(before === "counting" && { dyn: { count_up: {} } }), ...(before === "moving" && { dyn: { motion: { start: "after_prev" } } }) } },
  { type: "IconCardAnswerGrid", question_id: "q_choice", internal_field: "field_a", answer_type: "enum", required: false,
    choices: ["one", "two"].map(v => ({ label: "Answer " + v, value: v, analytics_id: "id_" + v, icon: "shield" })) },
  next(),
];
const role = (name: string, look: Obj) => ({ [name]: look });
const NAME = "what the choice is called", TYPED = "the typed value itself";
const CONTROLS: Control[] = [
  { id: "part-choice/animation/extra-wait-before-it-starts", tab: "Animation", class: 1, from: TYPED, rows: [[2, role("answer_list", { "motion.in.delay_ms": 2000 })]],
    typed: (seen, value) => { expect(seen.wait, "seconds the answers wait").toBeGreaterThan(value - 0.1); expect(seen.wait).toBeLessThan(value + 0.6); } },
  { id: "part-headline/animation/count-up-from", tab: "Animation", class: 1, from: TYPED, before: "counting", rows: [[40, role("headline", { "motion.count.from": 40 })]],
    typed: (seen, value) => { expect(seen.count.first, "the first number shown").toBe(value); expect(seen.count.last, "it ends on the title").toBe(TITLE); } },
  { id: "part-headline/animation/count-up-time", tab: "Animation", class: 1, from: TYPED, before: "counting", rows: [[3, role("headline", { "motion.count.duration_ms": 3000 })]],
    typed: (seen, value) => { expect(Math.abs(seen.count.seconds - value), `it counted ${seen.count.seconds} s`).toBeLessThan(0.25); expect(seen.count.last).toBe(TITLE); } },
  { id: "part-headline/animation/several-numbers", tab: "Animation", class: 4, from: "the choice's own words", before: "counting",
    rows: [["Count one after another", role("headline", { "motion.count.in_turn": true })]],
    typed: seen => { expect(seen.count.together, "the second number waits for the first").toBe(false); expect(seen.count.last).toBe(TITLE); } },
  { id: "part-headline/style/look", tab: "Style", class: 3, from: NAME, rows: [["Plain", {}], ["In a band", {}], ["With a line under", {}]] },
  { id: "part-headline/style/more-placement/space-above-and-below-overrides-the-section-gap", tab: "Style", class: 3, from: NAME,
    rows: ([["None", 0], ["Extra small", "xs"], ["Small", "sm"], ["Medium", "md"], ["Large", "lg"], ["Extra large", "xl"]] as const).map(([p, v]) => [p, role("headline", { "place.above": v, "place.below": v })]) },
  { id: "theme-progress/look/alignment", class: 3, from: NAME, rows: [["Left", {}], ["Centre", {}], ["Right", {}]] },
  { id: "theme-progress/look/position", class: 3, from: NAME, before: "back between", rows: [["Top of page", {}], ["Under the header", {}], ["Above the question", {}], ["Inside the card", {}]] },
  { id: "theme-progress/look/position-on-phones", class: 3, from: NAME, before: "back between", rows: [["Top of page", {}], ["Under the header", {}]] },
  { id: "theme-progress/look/upcoming-steps", class: 3, from: NAME, before: "steps", rows: [["accent", {}], ["error", {}]] },
  { id: "theme-progress/look/width", class: 3, from: NAME, rows: [["Content width", {}], ["Full width", {}]] },
  { id: "theme-progress/look/width-on-desktop", class: 1, from: TYPED, rows: [[300, role("progress_row", { "size.width@desktop": "300px" })]],
    typed: (seen, value, width) => { if (width === 1280) expect(seen.region.width).toBe(value); else expect(seen.region.width, "a phone keeps its width").not.toBe(value); } },
  { id: "part-defaults/motion/speed", class: 4, from: NAME, before: "moving", rows: [["Calm", {}], ["Normal", {}], ["Quick", {}]] },
  { id: "part-defaults/motion/how-parts-appear", class: 4, from: NAME, before: "moving", rows: [["Fade up", {}], ["Slide in", {}], ["Pop", {}], ["None", {}]] },
  { id: "part-defaults/buttons/exact-sizes/border-thickness", class: 1, from: TYPED, rows: [[5, {}]],
    typed: (seen, value) => expect(seen.card.border, "the answer's border").toBe(value + "px") },
];

const middle = (b: Obj) => b.left + b.width / 2;
const HAND: Record<string, NonNullable<Control["typed"]>> = {
  "part-headline/style/look": (seen, value) => {
    const clear = "rgba(0, 0, 0, 0)", line = seen.head.border.startsWith("2px solid");
    expect({ filled: seen.head.fill !== clear, line }).toEqual({ filled: value === "In a band", line: value === "With a line under" });
  },
  "theme-progress/look/alignment": (seen, value, width) => {
    const off = middle(seen.row) - width / 2;
    if (value === "Centre") expect(Math.abs(off), "from the middle").toBeLessThanOrEqual(1);
    else if (width === 1280) expect(value === "Left" ? off : -off, `${value}: ${off} px from the middle`).toBeLessThan(-1);
  },
  "theme-progress/look/position": (seen, value) => expect(seen.place).toBe(value),
  "theme-progress/look/position-on-phones": (seen, value, width, before) => expect(seen.place).toBe(width === 390 ? value : before.place),
  "theme-progress/look/upcoming-steps": (seen, value) => expect(seen.later.colour, "the later step's words").toBe(seen.colours[value]),
  "theme-progress/look/width": (seen, value, width) => value === "Full width" ? expect(seen.row.width).toBe(width) : expect(seen.row.width).toBeLessThan(width),
  "part-defaults/motion/speed": seen => expect(seen.moves.some((m: Obj) => m.part === "q_head"), "the title moves").toBe(true),
  "part-defaults/motion/how-parts-appear": (seen, value) => {
    const moves = seen.moves.filter((m: Obj) => m.part === "q_head" && new Set(m.moments).size > 1), first = String(moves[0]?.moments[0] ?? "");
    const m = first.match(/matrix\(([^)]+)\)/)?.[1]!.split(",").map(Number) ?? [1, 0, 0, 1, 0, 0];
    expect({ moves: moves.length > 0, grows: m[0] !== 1, across: m[4] !== 0, up: m[5]! > 0 }).toEqual({ moves: value !== "None", grows: value === "Pop", across: value === "Slide in", up: value === "Fade up" });
    if (moves.length) expect(moves[0].moments[2], "it ends whole and in place").toMatch(/^1\.00 (none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  },
  "part-headline/style/more-placement/space-above-and-below-overrides-the-section-gap": (seen, value) => {
    if (value === "None") expect([seen.head.gapAbove, seen.head.gapBelow]).toEqual([0, 0]); else { expect(seen.head.gapAbove).toBeGreaterThan(0); expect(seen.head.gapBelow).toBe(seen.head.gapAbove); }
  },
};
/** Choices whose names have an order: each draws more than the one before. */
const GROWS: Record<string, (seen: Obj) => number> = {
  "part-headline/style/more-placement/space-above-and-below-overrides-the-section-gap": seen => seen.head.gapAbove,
  "part-defaults/motion/speed": seen => -(seen.moves.find((m: Obj) => m.part === "q_head")?.ms ?? NaN),
};

let both: Both;
beforeAll(async () => { both = await startBoth(); await both.page.addInitScript(watch); }, 120_000);
afterAll(async () => { await both?.stop(); });
const box = (id: string) => both.editor.locator(`[data-insp-control="${id}"]`).first();
const record = () => {
  const f = both.db.prepare("SELECT theme_json, frame_config_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  const s = both.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as Obj;
  return { theme: JSON.parse(f.theme_json ?? "{}"), frame: JSON.parse(f.frame_config_json ?? "{}"), parts: JSON.parse(s.content_json).components as Obj[] };
};
const restore = async (r: ReturnType<typeof record>) => {
  both.db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ? WHERE public_id = ?").run(JSON.stringify(r.theme), JSON.stringify(r.frame), FUNNEL);
  await both.stored(r.parts);
};
const PART: Obj = { "part-choice": "q_choice", "part-headline": "q_head" };

/** Everything the rows look at, read on the visitor's page while it opens. */
async function visit(width: Width): Promise<Obj> {
  const page = both.page;
  await page.setViewportSize({ width, height: 844 });
  await page.goto("about:blank");
  await page.goto(VISITOR);
  await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
  await page.waitForFunction(() => { const w = (globalThis as any).__press; return w.moves.every((m: any) => m.done) && performance.now() - w.last > 1500 && performance.now() > 3500; }, undefined, { timeout: 20_000 });
  return page.evaluate(title => {
    const w = globalThis as any, d = w.document, at = (el: any) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; };
    const q = (id: string) => d.querySelector(`[data-question-id="${id}"], [data-lg-dyn-id="${id}"]`), css = (el: any) => w.getComputedStyle(el);
    const bar = d.querySelector('[data-frame-region="progress"]'), head = q("q_head"), words = head.querySelector("h1,h2,h3") ?? head, card = d.querySelector("button[data-lg-choice]"), look = css(words);
    const wait = w.__press.moves.filter((m: any) => m.part === "q_choice"), counts = w.__press.counts as [number, string][];
    const one = counts.filter(([, t]) => t !== title), n = (t: string) => (t.match(/\d+/g) ?? []).map(Number);
    const inner = [...bar.querySelectorAll("*")].map((e: any) => at(e)).find((b: any) => b.height > 0 && b.height <= 12) ?? at(bar), header = d.querySelector('.lg-frame-header');
    const under = (a: any, b: any) => !!(a.compareDocumentPosition(b) & 4), probe = d.createElement("i"); d.body.append(probe);
    const colours = Object.fromEntries(["accent", "error"].map(name => { probe.style.color = `var(--lg-dyn-role-${name})`; return [name, css(probe).color]; })); probe.remove();
    const inCard = !!bar.closest(".lg-frame-slot"), between = d.querySelector(".lg-frame-back"), later = [...bar.querySelectorAll("*")].find((e: any) => !e.children.length && e.textContent.trim() === "Later") as any;
    return {
      row: inner, region: at(bar), header: header && at(header), colours, later: later ? { colour: css(later).color, opacity: css(later).opacity } : null,
      place: inCard ? "Inside the card" : at(bar).top + at(bar).height <= at(header).top ? "Top of page" : between && under(between, bar) ? "Above the question" : "Under the header",
      labels: [...bar.querySelectorAll("[data-lg-progress-label],.lg-frame-progress-label,li,span")].map((e: any) => [e.textContent.trim().slice(0, 20), css(e).color, css(e).opacity]).filter((x: any) => x[0]),
      head: { ...at(words), fill: look.backgroundColor, colour: look.color, pad: look.padding, corners: look.borderRadius, border: look.borderBottom, gapAbove: at(words).top - at(q("q_above")).top - at(q("q_above")).height, gapBelow: at(q("q_choice")).top - at(words).top - at(words).height },
      card: { border: css(card).borderTopWidth },
      wait: wait.length ? (wait[0].at - w.__press.ready) / 1000 : null,
      moves: w.__press.moves.map(({ part, name, ms, moments }: any) => ({ part, name, ms, moments })),
      count: { first: one.length ? n(one[0]![1])[0] ?? null : null, last: words.textContent.trim(), seconds: one.length ? (counts[counts.length - 1]![0] - one[0]![0]) / 1000 : 0,
        together: one.some(([, t]) => { const a = n(t); return a.length > 1 && a[0] !== 120 && a[1] !== a[0] && a[1]! > 0; }), shown: one.filter((_, i) => i % 12 === 0).map(([t, x]) => [Math.round(t), x]).slice(0, 12) },
    };
  }, TITLE);
}
/** Runs before the page's own scripts: every movement at three moments, and every text the title shows. */
const watch = () => {
  const w = globalThis as any, press = w.__press = { moves: [] as any[], counts: [] as any[], last: 0, ready: 0 };
  w.document.addEventListener("animationstart", (e: any) => {
    const el = e.target, a = el.getAnimations().find((x: any) => x.animationName === e.animationName); if (!a) return;
    const t = a.effect.getComputedTiming(), now = a.currentTime, seen = () => { const c = w.getComputedStyle(el); return `${Number(c.opacity).toFixed(2)} ${c.transform}`; };
    const moments = [0, 0.5, 0.999].map(f => { a.currentTime = t.delay + t.duration * f; return seen().replace(/-?\d+(\.\d+)?e-\d+/g, "0"); }); a.currentTime = now;
    const move: any = { part: el.closest("[data-question-id],[data-lg-dyn-id]")?.getAttribute("data-question-id") ?? el.className, name: e.animationName, ms: t.duration, at: w.performance.now(), delay: t.delay, moments, done: t.iterations === Infinity };
    press.moves.push(move); a.finished.then(() => { move.done = true; }, () => { move.done = true; });
  }, true);
  const read = () => { if (!press.ready && w.document.querySelector('#lg-funnel-root[data-lg-ready="1"]')) press.ready = w.performance.now(); const h = w.document.querySelector('[data-question-id="q_head"]'); if (h) { const t = (h.querySelector("h1,h2,h3") ?? h).textContent.trim(); if (press.counts.at(-1)?.[1] !== t) { press.counts.push([w.performance.now(), t]); press.last = w.performance.now(); } } w.requestAnimationFrame(read); };
  w.requestAnimationFrame(read);
};

/** The screen that holds a control, with that control in view. */
async function openAt(c: Control) {
  const editor = both.editor, entry = c.id.split("/")[0]!;
  await editor.goto("about:blank");
  if (PART[entry]) {
    await editor.goto(`${EDITOR}/sections/${SEC.a}/edit?quote_id=61`);
    await editor.locator("#lg-studio-canvas-frame").waitFor();
    await expect.poll(async () => { await editor.locator(`[data-outline-qid="${PART[entry]}"] [data-outline-row]`).first().evaluate((e: any) => e.click()); return box(c.id).count(); }, { timeout: 10_000 }).toBeGreaterThan(0);
    await editor.locator(`[data-insp-entry="${entry}"] [data-insp-tab-btn="${c.tab}"]:visible`).first().click();
  } else {
    await editor.goto(`${EDITOR}/quotes/${QUOTE}/edit#tab=templates`);
    const screen = editor.locator(`[data-insp-screen="${entry}"]`).first();
    await screen.waitFor({ state: "attached" });
    await expect.poll(async () => { if (!await screen.isVisible()) await editor.locator('button:has-text("Settings"):visible').first().click(); return screen.isVisible(); }).toBe(true);
    await expect.poll(async () => { await screen.click(); return box(c.id).evaluate((e: any) => !!e.closest("[data-insp-entry]:not([hidden])")); }).toBe(true);
    await editor.waitForLoadState("networkidle");
    for (const tab of await editor.locator(`[data-insp-entry="${entry}"] [data-insp-tab-btn]:visible`).all()) { if (await box(c.id).isVisible()) break; await tab.click(); await open(c.id); }
  }
  await open(c.id);
}
const open = (id: string) => box(id).evaluate((el: any) => { for (let d = el.closest("details"); d; d = d.parentElement.closest("details")) d.open = true; });
async function press(id: string, value: Press | null) {
  const row = box(id), input = row.locator("input[data-insp-input], input").first(), list = row.locator("select").first();
  if (value === null || typeof value === "number") { await input.fill(value === null ? "" : String(value)); await input.blur(); }
  else if (await list.count()) await list.selectOption(value as string);
  else await row.locator(`[data-insp-option="${value}"]`).first().click();
}
async function save(c: Control) {
  const editor = both.editor, section = !!PART[c.id.split("/")[0]!];
  const sent = editor.waitForResponse(r => ["PATCH", "PUT"].includes(r.request().method())), all = editor.locator("[data-insp-save-all]:visible");
  sent.catch(() => {});
  await (section ? editor.locator("#lg-section-save") : editor.locator("[data-insp-host-save]:visible").first()).click();
  await Promise.race([sent, all.waitFor().then(() => all.click())]).catch(() => {});
  const res = await sent;
  if (!res.ok()) throw new Error(`the save was refused (${res.status()}): ${(await res.text()).slice(0, 300)}`);
  await editor.waitForLoadState("networkidle");
}
async function fresh(c: Control) {
  both.db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (61, 'progress', ?)").run(JSON.stringify(c.before === "steps"
    ? { sections: { segments: [{ label: "Now", screens: [SEC.a] }, { label: "Later", screens: [SEC.b] }], hide_on: [], hide_unmapped: false } } : {}));
  await both.show(parts(c.before));
  both.db.prepare("UPDATE leadgen_funnels SET theme_json = '{\"engine\":\"dyn\"}', frame_config_json = ? WHERE public_id = ?")
    .run(JSON.stringify(c.before === "steps" ? { progress: { style: "dyn_sections" } } : c.before === "back between" ? { back: { position: "under_header_left" } } : {}), FUNNEL);
}
const chosen = (id: string) => box(id).evaluate((el: any) => [...el.querySelectorAll('[aria-pressed="true"]')].map((b: any) => b.getAttribute("data-insp-option")).join() || el.querySelector("select,input")?.value || "");

/** Every stored value by its path. */
const flat = (v: any, path = ""): [string, unknown][] => v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => flat(x, path + (path && ".") + k)) : [[path, v]];
/** What of a drawing a control is there to change. */
const share = (id: string, drawn: Obj) => id.startsWith("theme-progress") ? [drawn.row, drawn.place, drawn.later] : id.includes("/motion/") ? drawn.moves.filter((m: Obj) => m.part === "q_head") : drawn.head;

describe.each(CONTROLS)("$id", c => {
  let before: { record: ReturnType<typeof record>; drawn: Record<number, Obj> };
  const drawn: Record<string, Record<number, Obj>> = {};
  const visits = async () => ({ 390: await visit(390), 1280: await visit(1280) }) as Record<number, Obj>;
  beforeAll(async () => { await fresh(c); before = { record: record(), drawn: await visits() }; console.log("BEFORE", c.id, JSON.stringify(before.drawn)); }, 60_000);
  it.each(c.rows)("%s: pressed, saved, loaded again, and the page draws it", async (value, stored) => {
    await fresh(c); await openAt(c);
    // Pressed already before anybody pressed: another choice goes first, so this is the way back too.
    if (typeof value === "string" && (await chosen(c.id) === value || ["Centre", "Plain", "Content width"].includes(value))) { await press(c.id, c.rows.find(([v]) => v !== value)![0]); await save(c); await openAt(c); }
    await press(c.id, value); await save(c);
    const now = record(), entry = c.id.split("/")[0]!, looks = PART[entry] ? now.parts.find(p => p.question_id === PART[entry])!.look : now.theme.looks;
    const was = new Map(flat(before.record)), changed = flat(now).filter(([k, v]) => was.get(k) !== v);
    console.log("PRESS", c.id, value, JSON.stringify(changed));
    if (Object.keys(stored).length) expect(looks).toMatchObject(stored);
    await openAt(c);
    // The whole way once with a page that ignores the press: PRESS_PLANT=ignored must turn every pressed row red.
    if (process.env.PRESS_PLANT === "ignored") await restore(before.record);
    expect.soft(await chosen(c.id), "shown after loading again").toBe(String(value));
    const seen = drawn[String(value)] = await visits();
    console.log("DRAWN", c.id, value, JSON.stringify(seen));
    if (c.id.startsWith("theme-progress")) for (const width of WIDTHS) expect.soft(seen[width]!.row.width, `the bar can be seen, ${width}`).toBeGreaterThan(40);
    for (const width of WIDTHS) (c.typed ?? HAND[c.id]!)(seen[width]!, value, width, before.drawn[width]!);
  }, 90_000);
  if (c.rows.length > 1) it("no two choices draw the same", () => {
    expect(Object.keys(drawn), "every choice was drawn").toHaveLength(c.rows.length);
    const width = c.id.endsWith("on-phones") ? 390 : 1280, all = c.rows.map(([v]) => JSON.stringify(share(c.id, drawn[String(v)]![width]!)));
    expect(new Set(all).size, all.join("\n")).toBe(all.length);
    const order = GROWS[c.id]; if (!order) return;
    const sizes = c.rows.map(([v]) => order(drawn[String(v)]![width]!)); sizes.forEach((n, i) => { if (i) expect(n, sizes.join(" < ")).toBeGreaterThan(sizes[i - 1]!); });
  });
  it("a page that ignores the press, or draws another choice, is red", () => {
    const width = c.id.endsWith("on-phones") ? 390 : 1280, check = c.typed ?? HAND[c.id]!, seen = (v: Press) => drawn[String(v)]?.[width];
    const passes = (page: Obj, v: Press) => { try { check(page, v, width, before.drawn[width]!); return true; } catch { return false; } };
    const blind: string[] = [];
    if (c.class !== 3 && !GROWS[c.id]) for (const [v] of c.rows) if (v !== "None" && passes(before.drawn[width]!, v)) blind.push(`${v}: the untouched page passes`);
    if (!GROWS[c.id]) for (const [v] of c.rows) for (const [u] of c.rows) if (u !== v && (!seen(u) || passes(seen(u)!, v))) blind.push(`${v}: the page of ${u} passes`);
    expect(blind).toEqual([]);
  });
  if (typeof c.rows[0]![0] === "number") it("emptied again: record and page as before", async () => {
    await fresh(c); await openAt(c); await press(c.id, c.rows[0]![0]); await save(c); await openAt(c); await press(c.id, null);
    console.log("EMPTIED", c.id, await box(c.id).evaluate((el: any) => el.innerText.replace(/\s+/g, " ") + " | " + [...el.querySelectorAll("input")].map((x: any) => x.value + " " + x.min + ".." + x.max)), "save button off:", await both.editor.locator("#lg-section-save").first().isDisabled().catch(() => "other screen"));
    await save(c);
    expect(flat(record())).toEqual(flat(before.record));
    const again = await visits(); for (const width of WIDTHS) expect([again[width]!.row, again[width]!.head, again[width]!.card]).toEqual([before.drawn[width]!.row, before.drawn[width]!.head, before.drawn[width]!.card]);
  }, 90_000);
});
