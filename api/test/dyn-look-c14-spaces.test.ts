// Spaces of a part, on the visitor's page and on the editor's canvas (B100, B184 and a card pulled up).
// Expected values: the page's own drawing; the Get-app part's own row gap (8 px) is no space around it.
import { afterAll, beforeAll, expect, it } from "vitest";
import { holds, next, startBoth, text, type Both, type Obj } from "./helpers/dyn-look-editor-page";

let both: Both;
beforeAll(async () => { both = await startBoth(); }, 120_000);
afterAll(async () => { await both?.stop(); });
const title: Obj = { type: "QuestionHeadline", question_id: "q_title", props: { text: "Your quote" } };
const PLACES = [["page", 390], ["page", 1280], ["canvas", 390], ["canvas", 1280]] as const;

/** The empty room between the end of the first and the start of the second. */
const room = ([a, b]: string[]) => {
  const doc = (globalThis as any).document, from = [...doc.querySelectorAll("body *")].filter((e: any) => e.textContent.trim() === a).pop() as any, to = doc.querySelector(b);
  if (!from || !to) return null;
  const box = (e: any) => e.getBoundingClientRect();
  return { px: Math.round(box(to).top - box(from).bottom) };
};
const px = async (where: "page" | "canvas" | "preview", width: 390 | 1280, a: string, b: string) => {
  const seen = await both.measure(where, width, room, [a, b]);
  return seen.px;
};

it("Get-app one under another, Space above and below None: 8 px between its rows", async () => {
  await both.show([text("q_words", "Some words"), { type: "GetApp", question_id: "q_app", props: { arrange: "stacked", buttons_shown: "both",
    dyn: { button_action: { do: "link", links: { ios: "https://example.com/i", android: "https://example.com/a", other: "https://example.com/" }, new_tab: true } } }, look: { button: { "place.above": 0, "place.below": 0 } } }, next()]);
  const gap = () => { const e = (globalThis as any).document.querySelector(".lg-get-app"); return e && [(globalThis as any).getComputedStyle(e).rowGap, (globalThis as any).getComputedStyle(e).marginTop]; };
  for (const [where, width] of PLACES) expect(await both.measure(where, width, gap, undefined), `${where} ${width}`).toEqual(["8px", "0px"]);
}, 120_000);

const pulled: Obj = { ...holds("CardPanel", "q_card", [text("q_in", "In the card")]), props: { dyn: { pull_up: { step: "md" } } } };
const empty: Obj = { type: "Subheadline", question_id: "q_sub", props: { text: "" }, bind: "section_subheadline" };
it.each([["a text", [text("q_words", "Some words")], "Some words"], ["a title", [title], "Your quote"], ["a title and an empty subtitle", [title, empty], "Your quote"],
  ["another card", [holds("CardPanel", "q_first", [text("q_words", "Some words")])], "Some words"]] as [string, Obj[], string][])(
  "a card pulled up after %s stands on the canvas where the page draws it", async (_what, first, words) => {
    await both.show([...first, pulled, next()]);
    const seen: Obj = {};
    for (const [where, width] of PLACES) seen[`${where} ${width}`] = await px(where, width, words, '.lg-card-panel[style*="calc(-1"]');
    expect([seen["canvas 390"], seen["canvas 1280"]], JSON.stringify(seen)).toEqual([seen["page 390"], seen["page 1280"]]);
  }, 120_000);

it.each([["right after the title", [title]], ["past an empty subtitle", [title, empty]]] as [string, Obj[]][])(
  "unit switch, Space above after a headline 60: %s", async (_what, first) => {
    await both.show([...first, { type: "NumberInputQuestion", question_id: "q_unit", internal_field: "weight", props: { dyn: { units: { pair: "kg_lbs", start: "a" } } },
      look: { unit_switch: { "place.above_after.headline": 60 } } }, next()]);
    const seen: Obj = {};
    for (const [where, width] of [...PLACES, ["preview", 390], ["preview", 1280]] as const) seen[`${where} ${width}`] = await px(where, width, "Your quote", "[data-l2-units]");
    expect(seen).toEqual({ "page 390": 60, "page 1280": 60, "canvas 390": 60, "canvas 1280": 60, "preview 390": 60, "preview 1280": 60 });
  }, 180_000);
