// Own saves of the inputs, the answers and every other part.
import type { OwnFamily } from "../dyn-look-p05-asold";

const VEHICLE = { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [1, 2] };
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
