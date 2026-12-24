// C1 · App badges (S0 order 73): a button look's fill and corner are drawn on both store buttons, in every badge look, in the four places at
// 390 and 1280, from the theme and from the part itself. Read off the screen, not off the style sheet.
import { afterAll, describe, expect, it } from "vitest";
import { closePages, measureDocs, part, ROOT } from "./helpers/dyn-look-p05-draw";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

const TIMEOUT = 240_000, ID = "q_app", FILL = "#123456", RGB = "rgb(18, 52, 86)";
afterAll(closePages);

type Seen = Record<string, [{ buttons: string[][] } | null]>;
async function seen(badge_look: string | undefined, themeLook: object | undefined, own: object | undefined): Promise<Seen> {
  const n = part("part-get-app", 1) as Record<string, any>, { badge_look: _was, ...props } = n.props ?? {};
  const node = { ...n, question_id: ID, props: { ...props, ...badge_look && { badge_look } }, ...own && { look: { button: own } } };
  const fixture = lookFixture({ parts: [node], ...themeLook && { theme: { looks: { button: themeLook } as never } } });
  const read = ({ roots }: { roots: string[] }) => roots.map(root => {
    const w = globalThis as any, el = w.document.querySelector(root);
    if (!el || el.closest("[data-lg-section]")?.hidden) return null;
    return { "store buttons": [...el.querySelectorAll("[data-lg-get-app-store]")].map((b: any) => {
      const css = w.getComputedStyle(b);
      return [css.backgroundColor, css.borderTopLeftRadius, css.borderBottomRightRadius];
    }) };
  });
  return await measureDocs([ROOT(ID)], await drawFourPlaces(fixture, 390), read as never) as never;
}
const flat = (all: Seen) => Object.entries(all).map(([where, [one]]) => [where, (one as any)?.["store buttons"]] as const);
const LOOK = { "box.fill.type": "solid", "box.fill.colour": FILL, "box.corners.all": 7 };

describe.each([undefined, "store_badge", "rating", "button_look"])("badge look %s", badge => {
  it.each(["theme", "part"])("fill and corner from the %s", async level => {
    const plain = flat(await seen(badge, undefined, undefined)), drawn = flat(await seen(badge, level === "theme" ? LOOK : undefined, level === "part" ? LOOK : undefined));
    expect(drawn.map(([where]) => where).sort()).toEqual(["canvas 1280", "canvas 390", "page 1280", "page 390", "play 1280", "play 390", "preview 1280", "preview 390"]);
    for (const [where, buttons] of drawn) expect(buttons, where).toEqual([[RGB, "7px", "7px"], [RGB, "7px", "7px"]]);
    for (const [where, buttons] of plain) for (const [fill, corner] of buttons) { expect(fill, where).not.toBe(RGB); expect(corner, where).not.toBe("7px"); }
  }, TIMEOUT);
});
