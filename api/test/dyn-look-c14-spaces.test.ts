// Spaces of a part, on the visitor's page and on the editor's canvas (B100, B184 and a card pulled up).
// Expected values: the stored number stands above the part; the Get-app part's own row gap (8 px) is no space around it.
import { afterAll, beforeAll, expect, it } from "vitest";
import { holds, next, startBoth, text, type Both, type Obj } from "./helpers/dyn-look-editor-page";

let both: Both;
beforeAll(async () => { both = await startBoth(); }, 120_000);
afterAll(async () => { await both?.stop(); });
const title: Obj = { type: "QuestionHeadline", question_id: "q_title", props: { text: "Your quote" } };
const PLACES = [["page", 390], ["page", 1280], ["canvas", 390], ["canvas", 1280]] as const;

/** The empty room between the end of the first and the start of the second, and what stands above the second (to read a failure). */
const room = ([a, b]: string[]) => {
  const doc = (globalThis as any).document, from = [...doc.querySelectorAll("body *")].filter((e: any) => e.textContent.trim() === a).pop() as any, to = doc.querySelector(b);
  if (!from || !to) return null;
  const box = (e: any) => e.getBoundingClientRect(), style = (e: any) => (globalThis as any).getComputedStyle(e);
  const way: string[] = [];
  for (let e = to; e && !e.contains(from); e = e.parentElement) {
    const s = style(e), p = e.previousElementSibling;
    way.push(`${e.tagName}.${e.className}[${s.display}] mt ${s.marginTop} pt ${s.paddingTop} top ${Math.round(box(e).top)} h ${Math.round(box(e).height)} after ${p ? p.tagName + "." + p.className + " " + Math.round(box(p).height) + " mb " + style(p).marginBottom : "-"}`);
  }
  return { px: Math.round(box(to).top - box(from).bottom), way };
};
const px = async (where: "page" | "canvas", width: 390 | 1280, a: string, b: string) => {
  const seen = await both.measure(where, width, room, [a, b]);
  console.log(where, width, JSON.stringify(seen));
  return seen.px;
};

const units = (above: number): Obj => ({ type: "NumberInputQuestion", question_id: "q_unit", internal_field: "weight", props: { label: "Weight", dyn: { units: { pair: "kg_lbs", start: "a" } } },
  look: { unit_switch: { "place.above": above } } });
it.each([["a title", title, "Your quote"], ["a text", text("q_words", "Some words"), "Some words"]] as [string, Obj, string][])(
  "a unit switch 60 px after %s", async (_what, first, words) => {
    await both.show([first, units(60), next()]);
    const seen: Obj = {};
    for (const [where, width] of PLACES) seen[`${where} ${width}`] = await px(where, width, words, "[data-l2-units]");
    expect(seen).toEqual({ "page 390": 60, "page 1280": 60, "canvas 390": 60, "canvas 1280": 60 });
  }, 120_000);

it("Get-app one under another, Space above and below None: 8 px between its rows", async () => {
  await both.show([text("q_words", "Some words"), { type: "GetApp", question_id: "q_app", props: { arrange: "stacked", buttons_shown: "both",
    dyn: { button_action: { do: "get_app", iphone: "https://example.com/i", android: "https://example.com/a" } } }, look: { button: { "place.above": 0, "place.below": 0 } } }, next()]);
  const gap = () => { const e = (globalThis as any).document.querySelector(".lg-get-app"); return e && [(globalThis as any).getComputedStyle(e).rowGap, (globalThis as any).getComputedStyle(e).marginTop]; };
  for (const [where, width] of PLACES) expect(await both.measure(where, width, gap, undefined), `${where} ${width}`).toEqual(["8px", "0px"]);
}, 120_000);

it("a card pulled up stands on the canvas where the page draws it", async () => {
  await both.show([text("q_words", "Some words"), { ...holds("CardPanel", "q_card", [text("q_in", "In the card")]), props: { dyn: { pull_up: { step: "md" } } } }, next()]);
  const seen: Obj = {};
  for (const [where, width] of PLACES) seen[`${where} ${width}`] = await px(where, width, "Some words", ".lg-card-panel");
  expect([seen["canvas 390"], seen["canvas 1280"]]).toEqual([seen["page 390"], seen["page 1280"]]);
}, 120_000);
