// Own saves of the inputs, the answers and every other part.
import type { Locator } from "playwright";
import type { OwnFamily } from "../dyn-look-p05-asold";

const VEHICLE = { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [1, 2] };
/** Where the pictures stand, and what each answer shows ("Icon (2)" = the second answer). */
async function answerMedia(at: Locator, option: string): Promise<(() => Promise<string | null>) | null> {
  const place = at.locator(`input[data-l2="media-place"][value="${option.toLowerCase()}"]`);
  if (await place.count()) {
    if (await place.isChecked()) return null;
    await place.check({ force: true });
    return async () => await place.isChecked() ? null : `${option} is not the picked place`;
  }
  const [, kind = "", nth = "1"] = /^(\w+)(?: \((\d)\))?$/.exec(option)!, list = at.locator('[data-l2="media-kind"]').nth(Number(nth) - 1), want = kind === "None" ? "" : kind.toLowerCase();
  if (await list.inputValue() === want) return null;
  await list.selectOption(want);
  return async () => await list.inputValue() === want ? null : `answer ${nth} shows ${await list.inputValue() || "nothing"}`;
}
export const answers: OwnFamily = {
  controls: /./,
  content: [
    [/^part-(number|date|email|phone|zip|address|free-text|amount)\/style\/look$/, { label: "Your answer" }],
    [/^part-(number|date|email|phone|zip|address|free-text)\/style\/more-style\/icon-colour$/, { icon: "user" }],
    [/^part-name\/style\/more-style\/icon-colour$/, { firstIcon: "user", lastIcon: "user" }],
    [/^part-number\/style\/(unit-|switch-|selected-unit)/, { dyn: { units: { pair: "custom", start: "a", custom: { a: "m", b: "cm", factor: 100 }, switch_label_b: "cm" } } }],
    [/^part-number\/style\/(live-value-|space-(above|below)-live-value)/, { dyn: { live_value: true } }],
    [/^part-(number|date)\/.*live-line/, { dyn: { live_line: { live_line_under: { title: "Your result", line: "It is noted" } } } }],
  ],
  set: [[/^part-(choice|multi-select)\/style\/pictures-and-icons-on-the-answers\/place$/, answerMedia], [/^part-picture\/style\/exact-height$/, async (at, option) => { const box = at.locator("input[type=number]").first();
    if (await box.inputValue() === option) return null;
    await box.fill(option);
    await box.press("Tab");
    return async () => await box.inputValue() === option ? null : `it shows ${await box.inputValue()}, not ${option}`; }]],
  whole: [/^part-(choice|multi-select)\/style\/pictures-and-icons-on-the-answers\//],
  values: [
    // The editor always stores where the pictures stand: "Left" is a value of its own once an answer has one.
    [/^part-(choice|multi-select)\/style\/pictures-and-icons-on-the-answers\/place$/, { Left: [{ path: "props.dyn.answer_media.place", value: "left" }] }],
    [/^part-(choice|multi-select)\/style\/pictures-and-icons-on-the-answers\/picture-reaches-the-card-edge$/, { off: [{ path: "props.dyn.answer_media.bleed", value: null }] }],
  ],
  first: [
    [/^part-(choice|multi-select)\/style\/pictures-and-icons-on-the-answers\//, [{ name: "an icon on an answer", press: [["style/pictures-and-icons-on-the-answers/place", "Icon"]] }]],
    [/^part-(text|trust)\/style\/box-(colour|strength|width|shape)$/, [{ name: "soft box", press: [["style/background", "Soft box in a theme colour", "soft_box_theme_colour"]] }]],
    [/^part-(choice|multi-select)\/style\/circle-(side|size)$/, [{ name: "list with circles", press: [["style/look", "List with circles"]] }]],
    [/^part-(card|group)\/style\/strength$/, [{ name: "card colour", press: [["style/card-colour", "accent", "accent"]] }]],
    [/^part-(card|group)\/style\/text-colour-on-the-card$/, [{ name: "solid card", press: [["style/card-colour", "accent", "accent"], ["style/strength", "Solid", "solid"]] }]],
    [/^part-(picture|beforeafter)\/style\/column-side-space$/, [{ name: "edge to edge", press: [["style/column-width", "Edge to edge", "edge"]] }]],
    [/^part-slides\/style\/tab-track-(colour|border)$/, [{ name: "tabs", press: [["style/move-between-slides-with", "Tabs", "tabs"]] }]],
  ],
  forms: {
    "part-car/style/look": [{ type: "ButtonAnswerGroup", props: VEHICLE }],
    "part-car/style/on-phones": [{ type: "ButtonAnswerGroup", props: { ...VEHICLE, label: "Your car" } }],
    "part-car/style/more-style/icon-colour": [{ type: "IconCardAnswerGrid", props: VEHICLE }],
    "part-car/style/more-style/answer-text-colour": [{ type: "ButtonAnswerGroup", props: VEHICLE }, { type: "DropdownQuestion", props: { choice_source: "vehicle", vehicle_asks: "make" } }],
    "part-car/style/picked-answer-looks": [{ type: "ButtonAnswerGroup", props: VEHICLE }], // offered on answer cards only (part-car.ts forTypes)
    "part-rating/style/look": [{ props: { stars: 5, colour: "success", avatar: { letter: "A" }, score: "4.8", store_badges: [{ store: "app_store", score: "4.8" }] } }],
    "part-tick-box/style/linked-words-colour": [{ props: { yesLabel: "I accept the terms", noLabel: "No", dyn: { tick_box: { must_tick: true },
      linked_words: { links: [{ words: "terms", url: "https://example.com/terms" }] } } } }],
  },
};
