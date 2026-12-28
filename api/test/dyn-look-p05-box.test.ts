// P05 W27 · U25 (PLAN-P05 §5.1 W27): the "Whole funnel look" box, in the real editor.
//   - It reads "Whole funnel look" with the actions "Use for whole funnel" and "Reset to theme", and at most one hint of
//     12 words, with no funnel's name; the hint uses #8A93A3 on white, other text meets 4.5:1 and nothing in it covers anything. Every Style tab, two widths.
//   - The press writes the funnel the person picked, or the one the screen was opened from; never a funnel that does not
//     use the screen, even when the address names it. "Writes" is read from the database, wherever the press stores a look.
import { answerStudioQuestion } from "./helpers/s0-studio-question";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

// The product's list of kinds whose press carries a real look, as it is; the Card case adds one to it.
const kinds = vi.hoisted(() => [] as string[]);
vi.mock("../src/public/leadgen/look/funnel-look-roles.json", async original => {
  kinds.push(...(await original<{ default: string[] }>()).default);
  return { default: kinds };
});
const CARD_LISTED = (JSON.parse(readFileSync(new URL("../src/public/leadgen/look/funnel-look-roles.json", import.meta.url), "utf8")) as string[]).includes("info_card");

const HEADING = "Whole funnel look", USE = "Use for whole funnel", RESET = "Reset to theme";
const NAMES = { first: "All parts", second: "Quiet harbour", third: "Walk challenge" };
const ENTRIES = JSON.stringify(CATALOGUE).match(/"id":"[^"/]+\/style\/[^"]*look-for-the-whole-funnel"/g)!.map(m => m.slice(6).split("/")[0]!);
/** No box on Card until info_card is listed (S0, REQUESTS.csv line 2101): its own case is below. */
const P07S = ["part-button", ...(CARD_LISTED ? ["part-card"] : []), "part-create-account", "part-popup", "part-exit-offer"];
/** HELD, REQUESTS.csv line 1828: the boxes of these parts stand in files that are not P05's. The cases switch on by
 *  themselves when the pop-up's box gives up its old words; P05_RUN_HELD=1 and P05_FINAL=1 run them too. */
const P07_ON = process.env.P05_RUN_HELD === "1" || process.env.P05_FINAL === "1"
  || !readFileSync(new URL("../src/admin/leadgen/inspector/widgets/r6/p09.ts", import.meta.url), "utf8").includes("Use this look for every part of this kind");
const P07_CASE = P07_ON ? "" : "HELD line 1828 · ";
const words = (text: string) => text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;

/** The box as drawn: its texts from top to bottom, and what covers or leaves what. */
interface Box { texts: { text: string; aria: string | null; kind: "button" | "pick" | "text"; contrast: number | { color: string; background: number[]; size: string }; off: boolean }[]; covers: string[]; outside: string[] }

// Studio shortens the painted captions and keeps the full names for assistive technology.
// An unrelated caption with a correct aria-label must still fail.
function actionName({ text, aria }: Box["texts"][number]) {
  if (text === "Use for funnel" && aria === USE) return USE;
  if (text === "Use theme" && aria === RESET) return RESET;
  return text;
}

/** What is wrong with a box; `names` = the funnels it must not name. */
function faults(box: Box, names: string[]): string[] {
  const out: string[] = [], plain = box.texts.filter(t => t.kind === "text"), buttons = box.texts.filter(t => t.kind === "button").map(actionName);
  const [heading, ...hints] = plain.map(t => t.text);
  if (heading !== HEADING) out.push(`the heading is "${heading}"`);
  if (buttons.join(" | ") !== `${USE} | ${RESET}`) out.push(`the buttons are "${buttons.join('", "')}"`);
  for (const label of [heading ?? "", ...buttons]) if (words(label) > 4) out.push(`"${label}" has ${words(label)} words`);
  if (hints.length > 1) out.push(`${hints.length} hints: "${hints.join('", "')}"`);
  for (const hint of hints) if (words(hint) > 12) out.push(`a hint of ${words(hint)} words: "${hint}"`);
  for (const { text } of box.texts) for (const name of names) if (text.includes(name)) out.push(`names the funnel ${name}: "${text}"`);
  for (const t of box.texts) if (!t.off) {
    if (typeof t.contrast === "object") {
      const { color, background, size } = t.contrast;
      if (color !== "rgb(138, 147, 163)" || background.some(v => v !== 255) || size !== "10.5px") out.push(`"${t.text}" uses ${size} ${color} on ${background}`);
    } else if (t.contrast < 4.5) out.push(`"${t.text}" has contrast ${t.contrast.toFixed(2)}`);
  }
  return [...out, ...box.covers, ...box.outside];
}

// The catalogue count needs neither the editor nor its browser fixture.
it("every Style tab with a whole-funnel look is tried", () => expect(new Set(ENTRIES).size).toBe(59));

describe.skipIf(!hasSqlite)("U25: the Whole funnel look box", () => {
  let editor: Editor;
  const quotes = {} as Record<keyof typeof NAMES, string>;
  beforeAll(async () => {
    editor = await startEditor();
    editor.page.on("dialog", d => { d.accept().catch(() => {}); });
    const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
      const res = await editor.call(method, path, body);
      if (res.status > 299) throw new Error(`${method} ${path}: ${res.status} ${res.text.slice(0, 300)}`);
      return JSON.parse(res.text) as Obj;
    };
    // Two more funnels on the same engine: the second also uses the five screens of the presses, the third uses another one.
    const add = async (name: string, entries: string[]) => {
      const made = await send("POST", "/quotes", { ...fixture().quote, quote_name: name, funnel_name: name });
      const [funnel] = made.funnels;
      const { token } = await send("GET", `/dyn/looks-move/${funnel.public_id}/compare`);
      await send("POST", `/dyn/looks-move/${funnel.public_id}`, { token });
      await send("PUT", `/variants/${funnel.variants[0].public_id}`, { pages: entries.map(e => ({ name: e, slots: [{ kind: "fixed", section_id: editor.ids.sections[e] }] })) });
      return String(made.public_id);
    };
    quotes.first = editor.ids.quote;
    quotes.second = await add(NAMES.second, ["part-subheadline", "part-scale", "part-slider", "part-popup", "part-create-account"]);
    quotes.third = await add(NAMES.third, ["part-divider"]);
  }, 180_000);
  afterAll(() => editor?.stop());

  const row = (entry: string) => editor.page.locator(`[data-insp-control^="${entry}/style/"][data-insp-control$="look-for-the-whole-funnel"]`).first();
  const showBox = async (entry: string) => {
    await editor.tab("Style");
    await row(entry).evaluate(el => {
      for (let up: any = el; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true;
      (el as any).scrollIntoView({ block: "center" });
    });
  };
  /** Opens the box and waits until it has read its funnels. */
  const show = async (entry: string, width: number, from?: string | null) => {
    await editor.open(entry, width, from);
    await showBox(entry);
    let last = "", same = 0;
    for (let i = 0; i < 60 && same < 3; i++) {
      const text = await row(entry).evaluate(el => (el as any).innerText as string);
      same = text === last && !/loading/i.test(text) ? same + 1 : 0;
      last = text;
      await editor.page.waitForTimeout(50);
    }
  };
  const read = (entry: string): Promise<Box> => row(entry).evaluate(el => {
    const view = (globalThis as any).window, doc = view.document, box = el as any;
    const rgba = (c: string) => { const n = (c.match(/[\d.]+/g) ?? []).map(Number); return [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0, n[3] ?? 1]; };
    const over = (top: number[], under: number[]) => [0, 1, 2].map(i => top[i]! * top[3]! + under[i]! * (1 - top[3]!)).concat(1);
    const light = (c: number[]) => { const [r, g, b] = c.slice(0, 3).map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
    const contrast = (node: any) => {
      const layers: number[][] = [];
      for (let up = node; up; up = up.parentElement) layers.push(rgba(view.getComputedStyle(up).backgroundColor));
      const back = layers.reverse().reduce((under, top) => over(top, under), [255, 255, 255, 1]);
      const { color, fontSize } = view.getComputedStyle(node);
      if (node.matches("[data-m02-note],[data-m02-pick-label]")) return { color, background: back.slice(0, 3), size: fontSize };
      const a = light(over(rgba(color), back)), b = light(back);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    // One item per button and drop-down, and one per element with text of its own.
    const items = (root: any) => [...root.querySelectorAll("*")].filter((n: any) => n.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      && !n.parentElement.closest("button, select, svg") && (n.matches("button, select, input, textarea")
        || [...n.childNodes].some((c: any) => c.nodeType === 3 && c.data.trim())));
    const pinned = (n: any) => { for (let up = n; up; up = up.parentElement) if (/sticky|fixed/.test(view.getComputedStyle(up).position)) return true; return false; };
    const area = (n: any) => {
      if (n.matches("button, select, input, textarea")) return n.getBoundingClientRect();
      const range = doc.createRange(); range.selectNodeContents(n); return range.getBoundingClientRect();
    };
    const say = (n: any) => (n.matches("select") ? "the drop-down" : n.innerText?.trim() || n.getAttribute("aria-label") || n.tagName).slice(0, 50);
    const mine = items(box), panel = box.closest("[data-insp-entry]") ?? box.parentElement, covers: string[] = [], outside: string[] = [];
    const edge = panel.getBoundingClientRect();
    for (const a of mine) {
      const ra = area(a);
      if (ra.left < edge.left - 1 || ra.right > edge.right + 1) outside.push(`"${say(a)}" leaves the panel`);
      for (const b of items(panel)) {
        if (a === b || a.contains(b) || b.contains(a) || pinned(b) !== pinned(a) || (box.contains(b) && mine.indexOf(b) < mine.indexOf(a))) continue;
        const rb = area(b), w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (w > 1 && h > 1) covers.push(`"${say(a)}" and "${say(b)}" overlap`);
      }
    }
    return {
      covers, outside,
      // A drop-down's own label belongs to the drop-down.
      texts: mine.map((n: any) => ({
        text: n.matches("select") ? "" : n.matches("button") ? n.innerText.trim() : [...n.childNodes].filter((c: any) => c.nodeType === 3).map((c: any) => c.data).join(" ").replace(/\s+/g, " ").trim(),
        aria: n.getAttribute("aria-label"),
        kind: n.matches("button") ? "button" : n.matches("select, label:has(select)") ? "pick" : "text", contrast: contrast(n), off: !!n.disabled,
      })),
    } as Box;
  });

  const wrongBoxes = async (entries: string[], width: number) => {
    const wrong: Record<string, string[]> = {};
    for (const entry of entries) {
      try {
        await show(entry, width);
        const out = await row(entry).isVisible() ? faults(await read(entry), Object.values(NAMES)) : ["the box is not shown"];
        if (out.length) wrong[entry] = out;
      } catch (e) { wrong[entry] = [String(e).split("\n")[0]!]; }
    }
    return wrong;
  };
  it.each([375, 1280])("reads and draws as designed on every Style tab at %i", async width => {
    expect(await wrongBoxes([...new Set(ENTRIES)].filter(e => !P07S.includes(e) && e !== "part-card"), width)).toEqual({});
  }, 400_000);
  it.skipIf(!P07_ON).each(P07S)(`${P07_CASE}the box of %s reads and draws as designed at 375 and 1280`, async entry => {
    expect({ 375: await wrongBoxes([entry], 375), 1280: await wrongBoxes([entry], 1280) }).toEqual({ 375: {}, 1280: {} });
  }, 60_000);

  // Today's press on a Card changes the main card of every screen and no Card part, so it is not offered there until the press
  // writes the Card's own look. Reset to theme stays (S0, answer to line 2119): it clears this Card's own style settings and works. Button and Exit offer are read the same way: a reading that finds no box anywhere would pass.
  const boxOn = async (entry: string, width: number) => {
    await editor.open(entry, width);
    await editor.tab("Style");
    await editor.page.waitForTimeout(500);
    const state = await editor.page.evaluate(entry => {
      const doc = (globalThis as any).document, panel = [...doc.querySelectorAll(`[data-insp-entry="${entry}"]`)].find((p: any) => p.checkVisibility());
      for (const group of panel.querySelectorAll("details")) group.open = true;
      const seen = (n: any) => n.checkVisibility({ visibilityProperty: true }) && n.getBoundingClientRect().height > 0;
      const rows = [...panel.querySelectorAll(`[data-insp-control^="${entry}/style/"]`)].filter(seen).map((n: any) => n.getAttribute("data-insp-control").split("/").pop());
      return { style: rows.some(r => r !== "look-for-the-whole-funnel"), row: rows.includes("look-for-the-whole-funnel") };
    }, entry);
    const { texts } = await read(entry);
    return { ...state, words: texts.filter(t => t.kind === "button" || t.text === HEADING).map(actionName) };
  };
  const BOX = { style: true, row: true, words: [HEADING, USE, RESET] }, ONLY_RESET = { style: true, row: true, words: [RESET] };
  it.skipIf(CARD_LISTED).each([390, 1280])("on Card at %i no Use for whole funnel and no heading, only Reset to theme, while info_card is not listed; Button and Exit offer have the whole box", async width => {
    expect({ card: await boxOn("part-card", width), button: await boxOn("part-button", width), exit: await boxOn("part-exit-offer", width) })
      .toEqual({ card: ONLY_RESET, button: BOX, exit: BOX });
  }, 60_000);
  it.each([390, 1280])("Reset to theme on Card at %i clears its own colour, corners and shadow and nothing else, and the save keeps it", async width => {
    const was = editor.part("part-card"), theme = await stored();
    const own = { radius: "xl", shadow: "lg", dyn: { ...was.props?.dyn, card_colour: { colour: "accent", strength: "tint" } } };
    editor.setPart("part-card", { ...structuredClone(was), props: { ...was.props, ...own, padding: "l" } });
    try {
      await show("part-card", width);
      await row("part-card").getByRole("button", { name: RESET, exact: true }).click();
      await editor.save();
      const { props } = editor.part("part-card");
      expect([props.radius, props.shadow, props.dyn?.card_colour], "its own corners, shadow and colour").toEqual([undefined, undefined, undefined]);
      expect(props.padding, "its inner space, which the button does not speak of").toBe("l");
      expect(await stored(), "the funnels and the saved theme").toEqual(theme);
    } finally { editor.setPart("part-card", was); }
  }, 60_000);
  it("the box is on Card at 390 and 1280 as soon as info_card is listed", async () => {
    if (!CARD_LISTED) kinds.push("info_card");
    try { expect([await boxOn("part-card", 390), await boxOn("part-card", 1280)]).toEqual([BOX, BOX]); }
    finally { if (!CARD_LISTED) kinds.pop(); }
  }, 60_000);

  /** Everything stored for a funnel's look, by quote; "saved theme" = the themes several funnels may share. */
  const stored = async (): Promise<Record<string, string>> => {
    const all = (sql: string, ...args: string[]) => JSON.stringify(editor.db.prepare(sql).all(...args));
    return { "the saved theme": (await editor.call("GET", `/themes/${editor.ids.theme}`)).text, ...Object.fromEntries(Object.entries(quotes).map(([key, quote]) => [NAMES[key as keyof typeof NAMES],
      all("SELECT area, json FROM leadgen_dyn_quote_settings WHERE quote_id = (SELECT id FROM leadgen_quotes WHERE public_id = ?) ORDER BY area", quote)
      + all("SELECT theme_json FROM leadgen_funnels WHERE quote_id = (SELECT id FROM leadgen_quotes WHERE public_id = ?) ORDER BY id", quote)])) };
  };
  // The inspector can mirror a select with a joined row. Read and press only
  // the visible picker. Its buttons are choices, never the Use action.
  // T334: Studio's list changes the preview by reloading. M02 has its own write destination.
  // Check the list used by the press, even when both lists are visible.
  const shared = () => editor.page.locator("[data-insp-funnel-pick] select:visible");
  const picker = (entry: string) => row(entry).locator("select:visible, select + [data-choice-bar]:visible");
  const destination = async (entry: string) =>
    await row(entry).locator("[data-m02-funnel]").count() ? picker(entry) : shared();
  const checkFunnels = async (entry: string) => {
    const list = await destination(entry);
    const choices = list.locator("option, button:visible");
    await expect.poll(async () => (await choices.allInnerTexts())
      .filter(name => name !== "Pick a funnel" && name !== "Pick the funnel…"), { timeout: 10_000 })
      .toEqual([NAMES.first, NAMES.second]);
    // User-named entries must stay a list. Still exercise the write if a bar replaced it.
    expect.soft(await list.evaluateAll(nodes => nodes.filter(node => node.tagName === "SELECT").length), "Funnel names need a visible list").toBe(1);
  };
  const useButton = (entry: string) => row(entry).getByRole("button", { name: USE, exact: true });
  /** Presses the button and names what changed. A box that asked for the funnel after a press may write as soon as it is picked. */
  const press = async (entry: string, pick?: string): Promise<string[]> => {
    const before = await stored(), changed = async (tries: number) => {
      for (let i = 0; ; i++) {
        const now = await stored(), names = Object.keys(now).filter(k => now[k] !== before[k]);
        if (names.length || i >= tries) return names;
        await editor.page.waitForTimeout(50);
      }
    };
    if (pick) {
      const select = row(entry).locator("select:visible");
      if (await shared().isVisible() && !await select.isVisible()) {
        const [id] = await shared().selectOption({ label: pick });
        await editor.page.waitForURL(url => url.searchParams.get("funnel") === id);
        const part = editor.part(entry);
        await editor.page.locator(`[data-outline-qid="${part.question_id}"] [data-outline-row]`).first().click();
        const view = editor.page.locator(`[data-outline-view="${entry}"]`);
        if (await view.count()) await view.first().click();
        // The reload closes the folds. The Use button has no accessible role until they open.
        await showBox(entry);
      } else if (await select.isVisible()) await select.selectOption({ label: pick });
      else await picker(entry).getByRole("button", { name: pick, exact: true }).click();
    }
    if (!pick || !(await changed(10)).length) {
      const use = useButton(entry);
      const m02 = await use.getAttribute("data-m02-use") !== null;
      await use.click();
      if (m02) await answerStudioQuestion(editor.page, /^Use this look for every /, "Use");
    }
    await changed(40);
    await editor.page.waitForTimeout(300);
    return changed(0);
  };

  it("the answer to Reset to theme stays when the funnel list arrives after it", async () => {
    const { page } = editor, was = editor.part("part-email"), node = structuredClone(was), list = "**/dyn/r6-m02/part-looks?**";
    let arrive = () => {};
    const held = new Promise<void>(go => { arrive = go; });
    node.props = { ...node.props, dyn: { ...node.props?.dyn, field_appearance: { border_colour: "accent" } } };
    editor.setPart("part-email", node);
    await page.route(list, async route => { await held; await route.fallback(); });
    try {
      await editor.open("part-email", 1280);
      await editor.tab("Style");
      const asked = page.waitForRequest(r => r.url().includes("/part-looks?"));
      await row("part-email").evaluate(el => {
        for (let up: any = el; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true;
        (el as any).scrollIntoView({ block: "center" });
      });
      await asked;
      const use = useButton("part-email"), reset = row("part-email").getByRole("button", { name: RESET, exact: true });
      expect(await use.isDisabled(), "the list has not arrived").toBe(true);
      await reset.click();
      expect(await row("part-email").innerText(), "the answer to the press").toMatch(/save to keep it/i);
      arrive();
      for (let i = 0; i < 100 && await use.isDisabled(); i++) await page.waitForTimeout(50);
      expect(await use.isDisabled(), "the list has arrived").toBe(false);
      expect(await row("part-email").innerText(), "the answer after the list").toMatch(/save to keep it/i);
    } finally { arrive(); await page.unroute(list); editor.setPart("part-email", was); }
  }, 60_000);

  /** The press may move the part's own values to the funnel, so each try starts from the same part and funnels. */
  const fresh = async (entry: string, go: () => Promise<void>) => {
    const part = editor.part(entry), db = editor.db;
    const settings = db.prepare("SELECT * FROM leadgen_dyn_quote_settings").all() as Obj[], funnels = db.prepare("SELECT id, theme_json FROM leadgen_funnels").all() as Obj[];
    try { await go(); } finally {
      editor.setPart(entry, part);
      for (const f of funnels) db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(f.theme_json, f.id);
      db.prepare("DELETE FROM leadgen_dyn_quote_settings").run();
      for (const s of settings) db.prepare(`INSERT INTO leadgen_dyn_quote_settings (${Object.keys(s).join()}) VALUES (${Object.keys(s).map(() => "?").join()})`).run(...Object.values(s) as string[]);
    }
  };
  const ELSEWHERE = "with the address of a funnel that does not use the screen, asks which funnel and never writes that one";
  const elsewhere = (entry: string) => fresh(entry, async () => {
    await show(entry, 1280, quotes.third);
    // The box asks at once, or as the answer to a press that writes nothing.
    const list = await destination(entry);
    await list.or(useButton(entry).and(row(entry).locator("button:enabled"))).first().waitFor();
    if (!(await list.isVisible())) expect(await press(entry), "written without asking").toEqual([]);
    await checkFunnels(entry);
    expect(await press(entry, NAMES.first)).toEqual([NAMES.first]);
  });

  // The three screens the plan names for the picture check; each is used by the first and the second funnel.
  describe.each(["part-subheadline", "part-scale", "part-slider"])("the press on %s", entry => {
    it("from the Sections list writes the funnel the person picks", () => fresh(entry, async () => {
      await show(entry, 1280, null);
      await checkFunnels(entry);
      expect(await press(entry, NAMES.second)).toEqual([NAMES.second]);
    }), 60_000);

    it(ELSEWHERE, () => elsewhere(entry), 60_000);

    it("from a funnel that uses the screen writes that funnel", () => fresh(entry, async () => {
      await show(entry, 1280, quotes.second);
      expect(await press(entry)).toEqual([NAMES.second]);
    }), 60_000);
  });

  it.skipIf(!P07_ON).each(["part-popup", "part-create-account"])(`${P07_CASE}the press on %s, ${ELSEWHERE}`, elsewhere, 60_000);

  it("planted: the old heading, the old button, a named funnel, a long hint, pale text and a covered button are each found", async () => {
    const entry = "part-subheadline";
    await show(entry, 1280);
    const draw = async (change: { heading?: string; use?: string; hint?: string; css?: string } = {}) => {
      await row(entry).evaluate((el, html) => { (el as any).innerHTML = html; }, `<div style="background:#fff;color:#1a1f36"><h4>${change.heading ?? HEADING}</h4>`
        + `<p style="${change.css ?? ""}">${change.hint ?? "Every part of this kind gets this look."}</p>`
        + `<div class="lg-insp-buttons"><button type="button" aria-label="${USE}">${change.use ?? "Use for funnel"}</button>`
        + `<button type="button" aria-label="${RESET}">Use theme</button></div></div>`);
      return faults(await read(entry), Object.values(NAMES));
    };
    expect(await draw()).toEqual([]);
    expect(await draw({ heading: "Look for the whole funnel" })).toEqual(['the heading is "Look for the whole funnel"', '"Look for the whole funnel" has 5 words']);
    expect(await draw({ use: "Use this look for every part of this kind" })).toHaveLength(2);
    expect(await draw({ hint: `${NAMES.third} has no look yet` })).toHaveLength(1);
    expect(await draw({ hint: "one two three four five six seven eight nine ten eleven twelve thirteen" })).toHaveLength(1);
    expect(await draw({ css: "color:#bbb" })).toHaveLength(1);
    expect((await draw({ css: "margin-bottom:-30px" })).join()).toContain("overlap");
  }, 60_000);
});
