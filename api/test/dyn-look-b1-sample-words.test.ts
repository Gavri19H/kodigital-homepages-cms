// S0, 24 Dec (REQUESTS 3096): words nobody wrote never go out to a visitor. A new part's starter words stand in the
// field the person edits and nowhere else: change one, and it is gone from the markup and from the page's config.
import { expect, it, vi } from "vitest";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";

type Obj = Record<string, any>;
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
ensureDynamicRegistered();
const served = (type: string, props: Obj) => {
  const node = { type, question_id: "part", props } as unknown as LeadgenComponentNode;
  return renderSectionComponents([node], defaultFunnelDesign).replace(/<style[\s\S]*?<\/style>/g, "") + JSON.stringify(toPublicComponent(node));
};
/** Every text of the starter content a person reads: a value with a space or a capital, not a setting's own word. */
function* words(value: unknown, path: (string | number)[] = []): Generator<{ path: (string | number)[]; word: string }> {
  if (typeof value === "string") { if (/^\p{Lu}/u.test(value) && !value.includes("\n")) yield { path, word: value }; return; }
  if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) yield* words(inner, [...path, key]);
}
const CASES = Object.entries(ADD_PART_TYPES).flatMap(([id, part]) => [...words(part.defaultProps)].map(({ path, word }) => ({ id, part, path, word })));

it("the parts that come with starter words", () => {
  expect([...new Set(CASES.map(({ id }) => id))].sort()).toEqual(["part-bars-chart", "part-cycle", "part-iconlist", "part-loading-steps",
    "part-plan-stages", "part-reviews", "part-scale", "part-story"]);
});

it.each(CASES)("$id: '$word' is gone once it is changed", ({ part, path, word }) => {
  const props = structuredClone(part.defaultProps) as Obj;
  expect(served(part.type, props), "the starter word is drawn").toContain(word);
  path.slice(0, -1).reduce<Obj>((at, key) => at[key], props)[path.at(-1)!] = "Own words";
  const page = served(part.type, props);
  expect.soft(page).toContain("Own words");
  expect.soft(page).not.toContain(word);
});
