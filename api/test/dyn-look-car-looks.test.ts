// The car question's looks Logo tiles, Buttons and Dropdown each have a drawing of their own on the page.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { closePages, onPage, part, put, ROOT, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { setup } from "./helpers/dyn-look-check7-pages";
import { lookFixture } from "./helpers/dyn-look-places";

const LOGO = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/%3E";
beforeAll(async () => {
  const { today } = await setup() as any, page = today.page, makes = ["Alpha", "Bravo", "Carro", "Delta", "Extra"]
    .map((name, i) => ({ make_id: i + 1, name, slug: name.toLowerCase() }));
  today.page = (a: any, b: any, c: any) => page(a, b, c, { snapshot: "2026-10-05", logos: { alpha: LOGO }, default_featured: [1, 2, 3, 4], sample: null, makes });
}, 200_000);
afterAll(closePages);
let serial = 9100;

describe.each(WIDTHS)("car looks, at %i", width => {
  const drawn = (type: string, look?: string) => {
    const n = part("part-car", serial++) as any; n.type = type; delete n.props.dyn;
    if (type === "DropdownQuestion") delete n.choices;
    if (look) put(n, "props.dyn.choice_look.car_look", look);
    return onPage([ROOT(n.question_id)], lookFixture({ parts: [n] }), width, page => page.evaluate(root => {
      const w = globalThis as any, el = w.document.querySelector(root), seen = (sel: string) => [...el.querySelectorAll(sel)].filter((e: any) => e.getClientRects().length);
      const makes = seen("[data-lg-choice]"), box = makes[0]?.getBoundingClientRect();
      return { tiles: el.hasAttribute("data-lg-vlogos"), logos: seen("img").length, words: makes.map((e: any) => e.textContent.trim()).join(" "), first: box ? `${Math.round(box.width)}x${Math.round(box.height)}` : "",
        list: seen("select").length ? seen("select")[0].options.length : 0 };
    }, ROOT(n.question_id)));
  };
  for (const type of ["IconCardAnswerGrid", "ButtonAnswerGroup", "DropdownQuestion"]) it(`from ${type}`, async () => {
    const tiles = await drawn(type, "logo_tiles"), buttons = await drawn(type, "buttons"), list = await drawn(type, "dropdown");
    console.log(width, type, JSON.stringify({ tiles, buttons, list }));
    expect(tiles).toMatchObject({ tiles: true, words: "Alpha Bravo Carro Delta", list: 0 }); expect(tiles.logos).toBeGreaterThan(0);
    expect(buttons).toMatchObject({ tiles: false, logos: 0, words: "Alpha Bravo Carro Delta", list: 0 }); expect(buttons.first).not.toBe(tiles.first);
    expect(list).toMatchObject({ tiles: false, words: "", list: 6 });
  }, 120_000);
  it("no look picked stays the part's own drawing", async () => {
    expect((await drawn("IconCardAnswerGrid")).tiles).toBe(true); expect((await drawn("ButtonAnswerGroup")).tiles).toBe(false); expect((await drawn("DropdownQuestion")).list).toBe(6);
  }, 120_000);
});
