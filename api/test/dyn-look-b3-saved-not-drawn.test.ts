// Cards built by hand, "saved, but not drawn" (REQUESTS records 2942 and 2967): what is set under "Different here" is drawn on the
// visitor page as in the editor, at 390 and 1280.
//   card 014: a Number with the look Underline and a unit switch: number size, the field's inner space, the switch's colours;
//             and, the same mistake, the switch of an answer question with units;
//   card 025: an Icon list's "Space above" stands above the part, never inside its first row.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PROPS, ROOT, WIDTHS, closePages, measure, onPage, part, type Drawing } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const TIMEOUT = 300_000, EVERYWHERE = ["page", "canvas", "preview", "play"].flatMap(place => [390, 1280].map(width => `${place} ${width}`));
const css = (values: string[], prop: string) => values[PROPS.indexOf(prop)]!;
/** The part's elements whose name matches, in every place and width; an element that isn't drawn anywhere fails. */
async function drawn(node: Obj, name: RegExp, props: string[], shown: (values: string[]) => boolean = () => true, box?: string) {
  const beside = part("part-text", 2) as Obj; // with a second part on the screen the whole box around the first is measured
  const all = await measure([ROOT(node.question_id), ROOT(beside.question_id), ...box ? [box] : []], lookFixture({ parts: [node, beside] })) as Record<string, (Drawing | null)[]>;
  return Object.fromEntries(EVERYWHERE.map(where => {
    const found = Object.entries(all[where]?.[box ? 2 : 0] ?? {}).filter(([key]) => name.test(key)).flatMap(([, list]) => list).filter(shown);
    return [where, found.length ? found.map(values => props.map(p => css(values, p)).join(" ")) : ["not drawn"]];
  }));
}
const same = (value: string[]) => Object.fromEntries(EVERYWHERE.map(where => [where, value]));

describe.skipIf(!hasSqlite)("what is set under Different here is drawn in the editor and on the page", () => {
  afterAll(closePages);

  describe.each([["with the look Underline", { look: "underline" }], ["without a look", {}]])("a Number with a unit switch, %s", (_name, appearance) => {
    const number = (look: Obj): Obj => {
      const node = part("part-number", 1) as Obj;
      Object.assign(node.props.dyn, { units: { pair: "kg_lbs", start: "a", switch_label_b: "lbs" }, field_appearance: appearance });
      return { ...node, look };
    };
    const visible = (values: string[]) => css(values, "display") !== "none";
    it("number size and the field's inner space", async () => {
      expect(await drawn(number({ input: { "text.size": 44, "box.pad.top": 5, "box.pad.bottom": 5 } }), /^INPUT .*lg-input/, ["font-size", "padding-top", "padding-bottom"], visible))
        .toEqual(same(["44px 5px 5px"]));
    }, TIMEOUT);
    it("the field's border, corners and fill, also in the second unit", async () => {
      const look = { input: { "box.border.width": 3, "box.border.colour": "#123456", "box.corners.all": 7, "box.fill.colour": "#fedcba" } };
      for (const start of ["a", "b"]) {
        const node = number(look); node.props.dyn.units.start = start;
        const plain = number(look); delete plain.props.dyn.units; // the same Number without a switch: the yardstick
        // The visitor page and Play put the cursor into the plain field by themselves, and a field with the cursor shows
        // the focus colour: those two places are compared at rest and after a click in the next case.
        const still = async (n: Obj) => Object.entries(await drawn(n, /^INPUT .*lg-input/, ["border-top-width", "border-top-color", "border-top-left-radius", "background-color"], visible)).filter(([where]) => /^(canvas|preview) /.test(where));
        expect.soft(await still(node), start).toEqual(await still(plain));
      }
    }, TIMEOUT);
    // P01, REQUESTS 3388: at rest, and with the cursor in it, the visible unit field is drawn as the plain field, in both units.
    it.each(["page", "play"].flatMap(place => WIDTHS.map(width => [place, width] as const)))("the field at rest and after a click into it, in both units, on the %s at %i", async (place, width) => {
      const node = number({ input: { "box.border.width": 3, "box.border.colour": "#123456", "box.corners.all": 7, "box.fill.colour": "#fedcba" } });
      const plain = structuredClone(node); delete plain.props.dyn.units;
      const states = (n: Obj) => onPage([ROOT(n.question_id)], lookFixture({ parts: [n] }), width, async page => {
        const field = page.locator("input.lg-input:visible"); // the scripts put the visible field beside the hidden one
        const look = async () => {
          await page.waitForTimeout(400); // the border colour may fade
          return field.evaluateAll(list => list.map((el: any) => {
            const s = (globalThis as any).getComputedStyle(el), cursor = (globalThis as any).document.activeElement === el;
            return <Record<string, unknown>>{ cursor, ...Object.fromEntries(["border-top", "border-right", "border-bottom", "border-left", "border-top-left-radius", "background-color", "outline", "outline-offset", "box-shadow"].map(k => [k, s.getPropertyValue(k)])) };
          }));
        };
        const both = async () => {
          await page.evaluate(() => (globalThis as any).document.activeElement?.blur());
          const rest = await look();
          await field.click({ timeout: 5_000 });
          return { rest, clicked: await look() };
        };
        const first = await both();
        if (n === plain) return [first, first];
        await page.locator('[data-l2-unit="b"]:visible').click({ timeout: 5_000 });
        return [first, await both()];
      }, place as "page" | "play");
      const usual = await states(plain);
      const rest = usual[0]!.rest[0]!;
      expect(rest.cursor).toBe(false);
      const border = String(rest["border-bottom"]);
      console.log("B3 resting border", place, width, border);
      expect(border).toMatch(/^3px solid /);
      const pixel = await onPage([ROOT(plain.question_id)], lookFixture({parts:[plain]}), width, async page =>
        page.evaluate((ink:string) => {
          const c = (globalThis as any).document.createElement("canvas").getContext("2d");
          c.fillStyle = ink;
          c.fillRect(0,0,1,1);
          return Array.from(c.getImageData(0,0,1,1).data);
        },border.slice("3px solid ".length)),place as "page"|"play");
      expect(pixel).toEqual([18,52,86,255]);
      expect(usual[0]!.clicked).toMatchObject([{ cursor: true }]);
      expect(usual[0]!.clicked[0]!["border-bottom"], "the cursor shows in the border").not.toBe(usual[0]!.rest[0]!["border-bottom"]);
      expect(await states(node)).toEqual(usual);
    }, TIMEOUT);
    it("the unit switch's fill and text colour", async () => {
      // S0 3281: a set colour is the colour of the unit that is not chosen; the chosen one (the first here) keeps its usual look.
      const usual = await drawn(number({ unit_switch: { "text.size": 15 } }), /^BUTTON /, ["background-color", "color"]);
      expect(await drawn(number({ unit_switch: { "box.fill.colour": "#123456", "text.colour": "#fedcba" } }), /^BUTTON /, ["background-color", "color"]))
        .toEqual(Object.fromEntries(EVERYWHERE.map(where => [where, [usual[where]![0], "rgb(18, 52, 86) rgb(254, 220, 186)"]])));
    }, TIMEOUT);
    it("a unit button without a set size keeps the lowest size it has today", async () => {
      const lowest = _name === "without a look" ? "auto auto" : "80px 36px";
      expect(await drawn(number({ unit_switch: { "text.colour": "#fedcba" } }), /^BUTTON /, ["min-width", "min-height"])).toEqual(same([lowest, lowest]));
    }, TIMEOUT);
    it("a unit button narrower and lower than the look's lowest size: the set value counts", async () => {
      expect(await drawn(number({ unit_switch: { "size.width": "76px", "size.height": "30px" } }), /^BUTTON /, ["width", "height", "min-width", "min-height"]))
        .toEqual(same(Array(2).fill("76px 30px 0px 0px"))); // the helper reads the set size, so the lowest one is read beside it
    }, TIMEOUT);
  });

  // The click run of w1-p07-canvas (S0 row 3281).
  it.each([["the look Underline", { look: "underline" }, "80px 36px"], ["no look", {}, "auto auto"]])("%s: auto on the computer has the lowest size again", async (_name, appearance, lowest) => {
    const node = part("part-number", 1) as Obj;
    Object.assign(node.props.dyn, { units: { pair: "kg_lbs", start: "a" }, field_appearance: appearance });
    const got = await drawn({ ...node, look: { unit_switch: { "size.width": "76px", "size.height": "30px", "size.width@desktop": "auto", "size.height@desktop": "auto" } } }, /^BUTTON /, ["min-width", "min-height"]);
    // The editor's own drawing without scripts shows no switch for a Number without an appearance.
    expect(got).toEqual(Object.fromEntries(EVERYWHERE.map(where => [where, _name === "no look" && !/^(page|play)/.test(where) ? ["not drawn"]
      : Array(2).fill(where.endsWith("1280") ? lowest : "0px 0px")])));
  }, TIMEOUT);
  it.each(["above_answers", "under_headline"])("the switch of an answer question with units, %s: fill and text colour", async switch_place => {
    const node = part("part-choice", 1) as Obj;
    Object.assign(node.props.dyn ??= {}, { choice_units: { pair: "kg_lbs", start: "a", labels: {}, switch_place } });
    // The switch stands before the question, not in it. The editor's own drawings show no such switch.
    const got = await drawn({ ...node, look: { unit_switch: { "box.fill.colour": "#123456", "text.colour": "#fedcba" } } }, /^BUTTON $/, ["background-color", "color"], undefined, "[data-l2-choice-units]");
    for (const where of EVERYWHERE) {
      if (!/^(page|play)/.test(where)) { expect(got[where], where).toEqual(["not drawn"]); continue; }
      expect(got[where]![1], where).toBe("rgb(18, 52, 86) rgb(254, 220, 186)");
      expect(got[where]![0], where).not.toContain("rgb(18, 52, 86)"); // the chosen unit keeps its usual look
    }
  }, TIMEOUT);

  it("the country picker of a Phone: the field's border and fill, and it keeps its own width", async () => {
    const node = part("part-phone", 1) as Obj, props = ["border-top-width", "border-top-color", "background-color", "width"];
    Object.assign((node.props ??= {}).dyn ??= {}, { phone_country: { country: { picker: "flag_and_code", starts_in: "united_states", countries_offered: [{ iso: "US", pattern: "nanp" }, { iso: "IL", pattern: "il" }] } } });
    const plain = await drawn(node, /^SELECT /, props);
    const all = await drawn({ ...node, look: { input: { "box.border.width": 3, "box.border.colour": "#123456", "box.fill.colour": "#fedcba", "size.width": "384px", "place.right": 16 } } }, /^SELECT /, [...props, "margin-right"]);
    for (const where of EVERYWHERE) if (plain[where]![0] !== "not drawn") expect.soft(all[where]![0], where).toBe(`3px rgb(18, 52, 86) rgb(254, 220, 186) ${plain[where]![0]!.split(" ").at(-1)} 0px`);
  }, TIMEOUT);

  it.each([["without a look", {}], ["with the look Cards", { icon_list_style: { look: "cards" } }]])("an Icon list's Space above changes no row, %s", async (_name, style) => {
    const list = (look?: Obj): Obj => { const node = part("part-iconlist", 1) as Obj; Object.assign(node.props.dyn, style); return { ...node, ...(look && { look }) }; };
    const rows = (node: Obj) => drawn(node, /^SPAN .*lg-text-li/, ["margin-top", "padding-top", "padding-bottom"]), box = (node: Obj) => drawn(node, /^DIV .*lg-el( |$)/, ["margin-top"]);
    const spaced = list({ slot: { "place.above": 40 } }), before = await rows(list()), after = await rows(spaced), above = await box(spaced);
    console.log("ICON LIST", _name, JSON.stringify({ before, after, above }));
    expect({ rows: after, above }).toEqual({ rows: before, above: same(["40px"]) });
  }, TIMEOUT);

  // The click run of w1-p07-canvas (S0 row 3281): the page with its scripts, typed and clicked in, at real sizes.
  type Box = { x: number; right: number; width: number; bg: string; colour: string; border: string; weight: string; on: boolean };
  const boxesIn = (css: string) => [...(globalThis as any).document.querySelectorAll(css)].filter((el: any) => el.checkVisibility()).map((el: any) => {
    const b = el.getBoundingClientRect(), c = (globalThis as any).getComputedStyle(el), r = (n: number) => Math.round(n * 10) / 10;
    return { x: r(b.x), right: r(b.right), width: r(b.width), bg: c.backgroundColor, colour: c.color, border: c.borderBottomColor, weight: c.fontWeight,
      on: el.getAttribute("aria-pressed") === "true" || el.getAttribute("aria-checked") === "true" };
  }) as Box[];
  const visit = <T,>(node: Obj, width: (typeof WIDTHS)[number], run: Parameters<typeof onPage<T>>[3]) => onPage([ROOT(node.question_id)], lookFixture({ parts: [node] }), width, run);
  const units = (look?: Obj, more: Obj = {}, dyn: Obj = {}): Obj => {
    const node = part("part-number", 1) as Obj;
    Object.assign(node.props, more); Object.assign(node.props.dyn, { units: { pair: "kg_lbs", start: "a" }, field_appearance: { look: "underline" } }, dyn);
    return { ...node, ...(look && { look }) };
  };
  const phone = (look?: Obj): Obj => {
    const node = part("part-phone", 1) as Obj;
    Object.assign((node.props ??= {}).dyn ??= {}, { phone_country: { country: { picker: "flag_and_code", starts_in: "united_states", countries_offered: [{ iso: "US", pattern: "nanp" }, { iso: "IL", pattern: "il" }] } } });
    return { ...node, ...(look && { look }) };
  };

  describe.each(WIDTHS)("on the page with its scripts, %i", width => {
    it("only a fill set on the unit switch: the chosen unit differs from the other, before and after a click", async () => {
      const BUTTONS = "[data-l2-units] > button", read = (node: Obj) => visit(node, width, async page => {
        const before = await page.evaluate(boxesIn, BUTTONS);
        await page.locator(`${BUTTONS}[aria-pressed="false"]:visible`).first().click();
        return [before, await page.evaluate(boxesIn, BUTTONS)];
      });
      const usual = await read(units()), got = await read(units({ unit_switch: { "box.fill.colour": "#123456" } }));
      got.forEach((boxes, i) => {
        expect(boxes.map(b => b.on)).toEqual(i ? [false, true] : [true, false]);
        for (const [n, b] of boxes.entries()) expect(b.bg, `${i ? "after" : "before"} the click, ${b.on ? "chosen" : "other"}`).toBe(b.on ? usual[i]![n]!.bg : "rgb(18, 52, 86)");
      });
      const picked = await read(units({ unit_switch: { "box.fill.colour": "#123456", "state.picked.fill": "#654321" } }));
      expect(picked.flat().filter(b => b.on).map(b => b.bg)).toEqual(["rgb(101, 67, 33)", "rgb(101, 67, 33)"]);
    }, TIMEOUT);
    it("answer buttons with only a fill set: one colour for both, and the chosen one stays marked by border and bold text", async () => {
      const node: Obj = { ...part("part-yes-no", 1) as Obj, look: { answer_card: { "box.fill.colour": "#123456" } } }, CARDS = `${ROOT(node.question_id).split(",")[0]} [data-lg-choice]`;
      const marked = await visit(node, width, page => page.evaluate(css => {
        const all = [...(globalThis as any).document.querySelectorAll(css)]; // marked by hand: a real click leaves the screen
        all[0].classList.add("lg-selected"); all[0].setAttribute("aria-checked", "true");
        for (const el of all) el.style.transition = "none";
      }, CARDS).then(() => page.evaluate(boxesIn, CARDS)));
      console.log("ANSWERS", width, JSON.stringify(marked));
      expect(marked.map(b => b.bg)).toEqual(["rgb(18, 52, 86)", "rgb(18, 52, 86)"]);
      expect(marked[0]!.border).not.toBe(marked[1]!.border);
    }, TIMEOUT);
    it("the country picker keeps its width and touches the field, with a width or a side space set", async () => {
      const read = (node: Obj) => visit(node, width, async page => {
        const [select] = await page.evaluate(boxesIn, "select.lg-input"), [field] = await page.evaluate(boxesIn, 'input.lg-input[type="tel"]');
        return { width: select!.width, gap: Math.round(field!.x - select!.right) };
      });
      const plain = await read(phone({ input: { "text.size": 16 } }));
      for (const look of [{ "size.width": "384px" }, { "size.width": "100%" }, { "place.right": 16 }, { "place.left": 16 }]) {
        const got = await read(phone({ input: { "text.size": 16, ...look } }));
        console.log("PICKER", width, JSON.stringify({ look, plain, got }));
        expect.soft(got, JSON.stringify(look)).toEqual(plain);
      }
    }, TIMEOUT);
    it.each([["beside", { look: "underline", unit_position: "beside" }], ["in a row", {}]])("feet and inches at width 100 %%, units %s: both fields stay inside the screen", async (_name, field_appearance) => {
      const boxes = await visit(units({ input: { "size.width": "100%" } }, {}, { units: { pair: "cm_ftin", start: "b" }, field_appearance }), width, page => page.evaluate(boxesIn, "[data-l2-proxy]"));
      console.log("FTIN", width, _name, JSON.stringify(boxes.map(b => [b.x, b.right])));
      expect(boxes).toHaveLength(2);
      expect(boxes[0]!.x).toBeGreaterThanOrEqual(0); expect(boxes[1]!.right).toBeLessThanOrEqual(width); expect(boxes[0]!.right).toBeLessThanOrEqual(boxes[1]!.x);
    }, TIMEOUT);
    it.each([["nothing set", undefined], ["a border colour set", { input: { "box.border.colour": "#123456" } }],
      ["a border colour and its own for a wrong answer set", { input: { "box.border.colour": "#123456", "state.wrong.border_colour": "#ff0000" } }]])("a value out of range marks the field the visitor sees, as on a Number without a switch, %s", async (_name, look) => {
      const read = (node: Obj, field: string) => visit(node, width, async page => {
        await page.locator(`${field}:visible`).first().fill("7");
        await page.evaluate(() => (globalThis as any).p05Engine.next?.());
        await page.locator("[data-lg-continue]:visible, .lg-continue:visible").first().click({ timeout: 2_000 }).catch(() => {});
        await page.waitForTimeout(500);
        const [seen] = await page.evaluate(boxesIn, field);
        return { invalid: await page.locator(`${field}:visible`).first().getAttribute("aria-invalid"), border: seen!.border };
      });
      const limits = { min: 30, max: 300 }, plain = units(look, limits); delete plain.props.dyn.units;
      const want = await read(plain, 'input[data-component-type="NumberInputQuestion"]'), got = await read(units(look, limits), "[data-l2-proxy]");
      console.log("ERROR", width, _name, JSON.stringify({ want, got }));
      expect(want.invalid).toBe("true");
      expect(got).toEqual(want);
      if (_name.includes("wrong")) expect(got.border).toBe("rgb(255, 0, 0)");
    }, TIMEOUT);
  });
});

describe.skipIf(!hasSqlite)("the same parts in the real editor", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); });
  const read = async (entry: string, change: (node: Obj) => void, css: string) => {
    const node = editor.part(entry) as Obj; change(node); editor.setPart(entry, node);
    await editor.open(entry, 1440);
    const frame = (await (await editor.page.waitForSelector("#lg-studio-canvas-frame")).contentFrame())!;
    await frame.locator(css).first().waitFor({ state: "visible", timeout: 20_000 });
    await editor.page.waitForTimeout(500);
    return frame.evaluate(css => [...(globalThis as any).document.querySelectorAll(css)].filter((el: any) => el.checkVisibility()).map((el: any) => {
      const b = el.getBoundingClientRect(), c = (globalThis as any).getComputedStyle(el);
      return { x: Math.round(b.x), right: Math.round(b.right), width: Math.round(b.width), bg: c.backgroundColor, on: el.getAttribute("aria-pressed") };
    }), css);
  };
  it("the country picker keeps its width beside a wide field", async () => {
    const country = { picker: "flag_and_code", starts_in: "united_states", countries_offered: [{ iso: "US", pattern: "nanp" }, { iso: "IL", pattern: "il" }] };
    const at = (look: Obj) => read("part-phone", node => { ((node.props ??= {}).dyn ??= {}).phone_country = { country }; node.look = { input: { "text.size": 16, ...look } }; }, 'select.lg-input, input.lg-input[type="tel"]');
    const pair = (boxes: Awaited<ReturnType<typeof at>>) => ({ picker: boxes[0]!.width, gap: boxes[1]!.x - boxes[0]!.x }); // the editor draws the picker above the field
    const plain = await at({});
    for (const look of [{ "size.width": "384px" }, { "size.width": "100%" }, { "place.right": 16 }, { "place.left": 16 }]) {
      const got = await at(look);
      console.log("EDITOR PICKER", JSON.stringify({ look, plain, got }));
      expect.soft(pair(got), JSON.stringify(look)).toEqual(pair(plain));
    }
  }, TIMEOUT);
  it.each(["part-choice", "part-multi-select"])("%s: the switch's set colour is drawn on the unit that is not chosen", async entry => {
    const got = await read(entry, node => { ((node.props ??= {}).dyn ??= {}).choice_units = { pair: "kg_lbs", start: "a", labels: {}, switch_place: "above_answers" }; node.look = { unit_switch: { "box.fill.colour": "#123456" } }; }, "[data-l2-units] > button");
    console.log("EDITOR SWITCH", entry, JSON.stringify(got));
    expect(got.map(b => [b.on, b.bg === "rgb(18, 52, 86)"])).toEqual([["true", false], ["false", true]]);
  }, TIMEOUT);
});
