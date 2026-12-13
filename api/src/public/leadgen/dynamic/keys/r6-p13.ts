import type { KeyDef } from "./index";

// Storage keys added by full-editor slice P13: ids "KR6-P13-NN" (01, 02, …), owner = the spec lane that binds them.
// All are optional Checkout settings validated by dynamic/l9/model.ts (absent = today's look and behaviour).
const checkout = "part-type:Checkout" as const;
export const KEYS_R6_P13: readonly KeyDef[] = [
  { id: "KR6-P13-01", record: checkout, path: "props.plan_cards_look.selected", type: "enum: outline / filled / tick / circle_left (absent = the theme's Selected plan)",
    owner: "9a", status: "new", backs: ["part-plan-cards/style/picked-plan"] },
  { id: "KR6-P13-02", record: checkout, path: "props.plan_cards_look.crossed", type: "enum: strike / strike_muted / strike_colour (absent = the theme's Crossed price)",
    owner: "9a", status: "new", backs: ["part-plan-cards/style/old-price"] },
  { id: "KR6-P13-03", record: checkout, path: "props.plan_cards_look.crossed_colour", type: "theme role (absent = the theme's Crossed price colour)",
    owner: "9a", status: "new", backs: ["part-plan-cards/style/old-price-colour"] },
  { id: "KR6-P13-04", record: checkout, path: "props.plan_cards_look.badge_colour", type: "theme role (absent = the theme's Badge colour)",
    owner: "9a", status: "new", backs: ["part-plan-cards/style/badge-colour", "part-addon-offer/style/badge-colour"] },
  { id: "KR6-P13-05", record: checkout, path: "props.plan_cards_look.plans_in", type: "enum: together / one_by_one (absent = together)",
    owner: "9a", status: "new", backs: ["part-plan-cards/animation/plans-come-in"] },
  { id: "KR6-P13-06", record: checkout, path: "props.addon_look.under_button", type: "string (≤ 200), shown under the one-tap button",
    owner: "9a", status: "new", backs: ["part-addon-offer/content/line-under-the-button"] },
  { id: "KR6-P13-07", record: checkout, path: "props.addon_look.lines_look", type: "enum: boxed / plain (absent = boxed)",
    owner: "9a", status: "new", backs: ["part-addon-offer/style/price-lines-look"] },
  { id: "KR6-P13-08", record: checkout, path: "props.addon_look.skip_as", type: "enum: text_link / button (absent = text_link)",
    owner: "9a", status: "new", backs: ["part-addon-offer/style/skip-as"] },
  { id: "KR6-P13-09", record: checkout, path: "props.addon_look.after_buy", type: "string: section public id (absent = the next screen)",
    owner: "9a", status: "new", backs: ["part-addon-offer/action/after-buying"] },
  { id: "KR6-P13-10", record: checkout, path: "props.addon_look.after_skip", type: "string: section public id (absent = the next screen)",
    owner: "9a", status: "new", backs: ["part-addon-offer/action/after-skipping"] },
  { id: "KR6-P13-11", record: checkout, path: "props.pay_look.load_on_open", type: "boolean (absent = true: the form loads when this screen opens)",
    owner: "9a", status: "new", backs: ["part-checkout/action/load-the-payment-form-only-when-this-screen-opens"] },
  // The Exit offer's pop-up section (section dyn_json.exit_offer, validated by dynamic/r6-p13/index.ts).
  { id: "KR6-P13-12", record: "section", path: "dyn.exit_offer.appear", type: "enum: default / none / fade_up / rise / pop (absent = the funnel's pop-up motion)",
    owner: "9a", status: "new", backs: ["part-exit-offer/animation/how-it-appears"] },
  { id: "KR6-P13-13", record: "section", path: "dyn.exit_offer.leave", type: "enum: fade / drop (absent = fade)",
    owner: "9a", status: "new", backs: ["part-exit-offer/animation/how-it-leaves"] },
  { id: "KR6-P13-14", record: "section", path: "dyn.exit_offer.name", type: "string (1–60): popup_name on the pop-up's report events",
    owner: "9a", status: "new", backs: ["part-exit-offer/action/name-in-reports"] },
  { id: "KR6-P13-15", record: "section", path: "dyn.exit_offer.nudge", type: "object { x, y }: px, multiples of 4 within ±48 (absent = no offset)",
    owner: "9a", status: "new", backs: ["part-exit-offer/style/more-placement/fine-tune-position-up-to-48-px-each-way"] },
];
