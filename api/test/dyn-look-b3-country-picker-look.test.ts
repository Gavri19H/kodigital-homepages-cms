// Asked by the builder of the country picker's width (w1-p07-canvas, 24 December): the phone field with a label, and a width that is not the
// field's own look but the saved theme's or the funnel's. Such a width also hit the country list, which grew to its limit of 48 %.
// Picker and field together are as wide as chosen; the list is as wide as with no width stored.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FUNNEL } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, WIDTHS, type Both, type Obj, type Where, type Width } from "./helpers/dyn-look-editor-page";

const PX = 300, LOOK = { input: { "size.width": PX + "px" } };
const COUNTRY = { dyn: { phone_country: { country: { picker: "flag_and_code", starts_in: "united_states", countries_offered: [{ iso: "IL", pattern: "il" }, { iso: "US", pattern: "nanp" }] } } } };
const phone = (id: string, label: boolean, more: Obj = {}): Obj => ({ type: "PhoneInputQuestion", question_id: id, internal_field: id + "_value", required: false, answer_type: "string", props: { ...COUNTRY, ...(label && { label: "Your phone" }) }, ...more });
const IDS = ["q_labelled", "q_bare"], PLACES: readonly Where[] = ["canvas", "preview", "other screen"];
const THEME = { name: "Country picker", roles: { brand_primary: "#1D4ED8", accent: "#0EA5E9", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#111827", success: "#15803D", error: "#B91C1C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } };
/** The box, the list and the field of each phone, and the label that stands above it. */
const read = (ids: string[]) => {
  const d = (globalThis as any).document, seen: Record<string, { box: number; list: number; field: number; label: boolean }> = {}, shown = (e: any) => e.getClientRects().length > 0;
  for (const id of ids) {
    const parts = ([...d.querySelectorAll(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`)] as any[]).filter(shown);
    const input = parts.flatMap(p => p.matches("input") ? [p] : [...p.querySelectorAll("input")]).find(shown);
    if (!input) return null;
    const box = input.closest(".l1-phone-country"), list = box?.querySelector("select"), wide = (e: any) => e ? Math.round(e.getBoundingClientRect().width) : 0;
    seen[id] = { box: wide(box ?? input), list: wide(list), field: wide(input), label: ([...d.querySelectorAll("label,.lg-label")] as any[]).some(e => shown(e) && e.innerText.trim() === "Your phone") };
  }
  return seen;
};
type Seen = NonNullable<ReturnType<typeof read>>;

describe("a country picker whose width is a look", () => {
  let both: Both, id: string;
  const bare = {} as Record<Width, Seen>;
  const use = async ({ own = false, theme = false, funnel = false }) => {
    await both.theme({ looks: { input: theme ? LOOK.input : { "size.width": null } } }, id);
    both.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ engine: "dyn", theme_id: id, ...(funnel && { looks: LOOK }) }), FUNNEL);
    await both.show([phone("q_labelled", true, own ? { look: LOOK } : {}), phone("q_bare", false, own ? { look: LOOK } : {}), next()]);
  };
  beforeAll(async () => {
    both = await startBoth();
    id = await both.theme(THEME);
    await use({});
    for (const width of WIDTHS) bare[width] = await both.measure("page", width, read, IDS);
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  describe.each([["the field", { own: true }], ["the saved theme", { theme: true }], ["the funnel", { funnel: true }]] as const)("stored on %s", (name, where) => {
    beforeAll(async () => { await use(where); }, 60_000);
    it.each(WIDTHS)("the page: picker and field as wide as chosen, the list as without a width, %s", async width => {
      const page = await both.measure("page", width, read, IDS);
      console.log("B3 picker look", name, width, JSON.stringify({ without: bare[width], page }));
      expect(page.q_labelled!.label, "the label is there, or this case says nothing").toBe(true);
      for (const part of IDS) {
        const was = bare[width][part]!, is = page[part]!, wanted = PX;
        expect(was.box, "the place is wider than the width, or this case says nothing").toBeGreaterThan(PX);
        expect(was.list, "the list is there, or this case says nothing").toBeGreaterThan(0);
        expect.soft(Math.abs(is.box - wanted), `${part}: picker and field ${is.box}, wanted ${wanted}`).toBeLessThanOrEqual(1);
        expect.soft(Math.abs(is.list - was.list), `${part}: list ${is.list}, without a width ${was.list}`).toBeLessThanOrEqual(1);
      }
    }, 120_000);
    for (const width of WIDTHS) it.each(PLACES)(`%s, ${width}: as on the page`, async place => {
      const page = await both.measure("page", width, read, IDS), editor = await both.measure(place, width, read, IDS);
      console.log("B3 picker look", name, place, width, JSON.stringify(editor));
      for (const part of IDS) for (const what of ["box", "list", "field"] as const)
        expect.soft(Math.abs(editor[part]![what] - page[part]![what]), `${part}, ${what}: page ${page[part]![what]}, ${place} ${editor[part]![what]}`).toBeLessThanOrEqual(2);
    }, 120_000);
  });
});

// Asked by the same builder: an icon puts the field in a box of its own inside the picker's box; and S0 (row 3555): a colour on a phone field without a label.
/** Where the picker's box, the list, the field and the icon stand, and the two colours. */
const edges = (ids: string[]) => {
  const w = globalThis as any, d = w.document, shown = (e: any) => e.getClientRects().length > 0, out: Record<string, { box: number[]; list: number[] | null; field: number[]; icon: number[] | null; colours: (string | null)[] }> = {};
  for (const id of ids) {
    const input = ([...d.querySelectorAll(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`)] as any[]).filter(shown).flatMap(p => p.matches("input") ? [p] : [...p.querySelectorAll("input")]).find(shown);
    if (!input) return null;
    const at = (e: any) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }, fill = (e: any) => w.getComputedStyle(e).backgroundColor as string;
    const box = input.closest(".l1-phone-country"), list = box?.querySelector("select"), icon = input.closest(".lg-field-box")?.querySelector(".lg-field-icon");
    out[id] = { box: at(box ?? input), list: list ? at(list) : null, field: at(input), icon: icon ? at(icon) : null, colours: [list ? fill(list) : null, fill(input)] };
  }
  return out;
};
const DRAWN: readonly Where[] = ["page", "canvas"];
describe("a country picker, more of its looks", () => {
  let both: Both, id: string;
  const ICON = ["q_icon", "q_icon_labelled"], COLOUR = ["q_colour", "q_colour_labelled"], FILL = { input: { "box.fill.colour": "#FEDCBA" } };
  const icon = (part: Obj): Obj => ({ ...part, props: { ...part.props, icon: "phone" } });
  beforeAll(async () => {
    both = await startBoth();
    id = await both.theme(THEME);
    both.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ engine: "dyn", theme_id: id }), FUNNEL);
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  describe.each(["the field", "the saved theme"])("with an icon, width stored on %s", name => {
    beforeAll(async () => {
      const own = name === "the field" ? { look: LOOK } : {};
      await both.theme({ looks: { input: { "size.width": name === "the saved theme" ? PX + "px" : null } } }, id);
      await both.show([icon(phone("q_icon", false, own)), icon(phone("q_icon_labelled", true, own)), next()]);
    }, 60_000);
    for (const width of WIDTHS) it.each(DRAWN)(`%s, ${width}: the field ends where the picker's box ends`, async place => {
      const seen = await both.measure(place, width, edges, ICON);
      console.log("B3 picker icon", name, place, width, JSON.stringify(seen));
      for (const part of ICON) {
        const { box, list, field, icon: sign } = seen[part]!;
        expect(sign, `${part}: the icon is drawn, or this case says nothing`).not.toBeNull();
        expect.soft(Math.abs(field[1]! - box[1]!), `${part}: field ends at ${field[1]}, the box at ${box[1]}`).toBeLessThanOrEqual(1);
        expect.soft(Math.abs(box[1]! - box[0]! - PX), `${part}: picker and field ${box[1]! - box[0]!}, wanted ${PX}`).toBeLessThanOrEqual(1);
        expect.soft(list && [Math.abs(list[0]! - box[0]!) <= 1, Math.abs(field[0]! - list[1]!) <= 1], `${part}: the list starts the box and the field follows it, ${JSON.stringify(seen[part])}`).toEqual([true, true]);
        expect.soft(sign![0]! >= field[0]! && sign![1]! <= field[1]!, `${part}: the icon stands in the field`).toBe(true);
      }
    }, 120_000);
  });

  describe("a colour stored on the field", () => {
    beforeAll(async () => {
      await both.theme({ looks: { input: { "size.width": null } } }, id);
      await both.show([phone("q_colour", false, { look: FILL }), phone("q_colour_labelled", true, { look: FILL }), next()]);
    }, 60_000);
    for (const width of WIDTHS) it.each(DRAWN)(`%s, ${width}: the country list shows it too, without a label as with one`, async place => {
      const seen = await both.measure(place, width, edges, COLOUR);
      console.log("B3 picker colour", place, width, JSON.stringify(seen));
      for (const part of COLOUR) expect.soft(seen[part]!.colours, `${part}: list, field`).toEqual(["rgb(254, 220, 186)", "rgb(254, 220, 186)"]);
    }, 120_000);
  });
});
