// Compound editors write through a widget's declared ownership, not a scalar
// path. Supply the same structured values at that boundary and let collect
// apply the row targeting, pruning and field ownership used by Studio.
import { isDeepStrictEqual } from "node:util";
import { collect, load, touch } from "../../src/admin/leadgen/inspector/binder";
import type { WidgetBinding } from "../../src/admin/leadgen/inspector/types";
import { productField, leadField, connectionField, trafficField } from "./catalogue-offers";
import { get, type Data } from "./catalogue-edits";

export function set(obj: Data, path: string, value: unknown) {
  const keys = path.split(".");
  const last = keys.pop()!;
  const parent = keys.reduce((target, key) => target[key] ??= {}, obj);
  parent[last] = value;
}

function accountComponents() {
  return [
    { type: "FreeTextQuestion", question_id: "password", internal_field: "password", props: { label: "Password", dyn: { secret: true, hidden_typing: { min_length: 8 } } } },
    { type: "TwoButtonYesNo", question_id: "terms", internal_field: "terms", props: { yesLabel: "Agree", dyn: { tick_box: { must_tick: true } } } },
    { type: "ContinueButton", question_id: "next", props: { label: "Create" } },
    { type: "FreeTextQuestion", question_id: "repeat", internal_field: "repeat", props: { label: "Repeat",
      dyn: { secret: true, hidden_typing: { must_match: "password" } } } },
    { type: "EmailInputQuestion", question_id: "mail", internal_field: "email", props: { label: "Email" } },
  ];
}

const screen = "lgs_01M99E5Y84CB1G8T114X6MBKRE";
function fields(id: string, b: WidgetBinding, before: Data): [string, unknown] | undefined {
  const leaf = id.split("/").at(-1)!;
  const path = b.owns[0]!;
  const key = String(before.props?.choice_source === "vehicle" && before.props?.vehicle_asks === "make" ? before.props.vehicle_featured_makes[0] : before.choices?.[0]?.value ?? (before.type === "TwoButtonYesNo" ? true : "*"));
  const dyn = () => before.props.dyn ??= {};
  const choice = { label: "Other option", value: "extra", analytics_id: "extra" };
  const message = { then: "message_stay", messages: { [key]: { text: "Received" } } };
  if (b.owner === "quote-area:popup-rule" || b.owner === "quote-area:popups") {
    const prefix = b.owner === "quote-area:popups" ? "rules.0." : "rule.";
    const field: Data = {
      shape: ["shape", "toast"], "panel-colour": ["panel", "button_primary_bg"],
      "opens-when": ["trigger", { kind: "time_on_screen", seconds: 7 }], "how-often": ["once", true],
      "if-another-pop-up-is-open": ["if_another_open", "replace"], "on-screens": ["where", [screen]],
      "look-for-the-whole-funnel": ["shape", "full"], "raw-part-data": ["shape", "toast"],
    };
    const pair = field[leaf] ?? ["show_when", { when: "motivation", op: "eq", value: "community" }];
    return [prefix + pair[0], pair[1]];
  }
  switch (b.widget) {
    case "account-messages":
    case "offers-legacy":
      if (b.owner === "quote-area:connectors") return connectionField(leaf, before);
      if (id.startsWith("scr-traffic-split/")) return trafficField(leaf, path, before);
      if (id.startsWith("scr-product-offer/")) return productField(leaf, before);
      if (id.startsWith("scr-lead-offer/")) return leadField(path, leaf, before);
      return;
    case "r6-p13-2":
      if (leaf === "new-price") return ["summary_look.new_price", "count_down_old_price"];
      return [path, true];
    case "r6-p14-3":
      return [path, path === "report_name" ? "Registration" :
        { match: "all", conditions: [{ when: "motivation", op: "eq", value: "community" }] }];
    case "r6-p15-2": {
      const picks: Data = { quote_name: "Test quote", verticals_json: ["auto"], activity: "survey", kind: "theme",
        lander_hero_media_url: "/media/hero.webp", theme_id: "thm_inspector", frame_template_id: 1 };
      return [path, picks[path]];
    }
    case "ai-pictures":
      if (before.choices?.length) return ["choices.0.imageMediaId", "forest.webp"];
      return;
    case "r6-p04-2":
      if (leaf === "questions-in-this-group") return ["children", [...before.children].reverse()];
      if (leaf === "show-how-many-when") return ["children.1.conditional", { when: "answer1", op: "eq", value: "yes" }];
      return ["children.0.props.label", "Updated question"];
    case "r6-p06-2": {
      const span = { var: "answer:age", format: "whole" };
      if (path === "props.rows") return ["props.rows.0.0", { text: "{{v:a}}", spans: { a: span } }];
      if (path.endsWith("rows_under_pictures")) return [path, [{ label: "Price", shown_as: "text", left: "Old", right: "New" }]];
      if (path === "dyn.vars_section") return [path, { spans: { a: span } }];
      if (path.endsWith("compare.spans")) {
        dyn().compare.left_caption = "{{v:a}}";
        return [path, { a: span }];
      }
      if (path === "props.dyn.legal.links") {
        before.props[before.type === "LegalNote" ? "html" : "text"] = "Our partners";
        return [path, [{ label: "partners", to: "text_popup", text: "Our policy" }]];
      }
      return;
    }
    case "r6-p12-2":
      if (path === "props.step_seconds") return [path, before.props.steps.map(() => 2.7)];
      if (path === "props.fill.show") return [path, "percent"];
      return [path, "hours_minutes"];
    case "r6-p10": return leaf === "above-the-number" ? [path, "★"] : undefined;
    case "r6-p10-2": return leaf === "answer-whose-taps-set-the-order" ? [path, "answer:habits"] : undefined;
    case "r6-p11-3":
      if (leaf === "reviews") return ["props.reviews.0.text", "Excellent"];
      return ["props.reviews.0.conditional", { when: "age", op: "gte", value: 18 }];
    case "r6-p11-2": {
      const options: Data = {
        look: { look: "solid" }, "saved-looks": { corners: "square" }, "raw-part-data": { position: "bottom" },
        "look-for-the-whole-funnel": { look: "outline" }, "events-it-sends": { events: [{ name: "seen" }] },
        "fine-tune-position-up-to-48-px-each-way": { nudge: { x: 8, y: 0 } },
        "show-when": { show_when: { match: "all", conditions: [{ when: "age", op: "gte", value: 18 }] } },
      };
      if (leaf === "after-an-answer-to" || leaf === "values-from-answers") return ["props.dyn.after_answer", message];
      if (options[leaf]) { dyn().after_answer = message; return [path, options[leaf]]; }
      return;
    }
    case "r6-p09":
      if (leaf === "buttons-in-the-pop-up") return [path, "row"];
      if (leaf === "after-an-answer") return [path, screen];
      return [path + ".close", "none"];
    case "r6-p14": {
      const components = accountComponents();
      before.content = before.content_json = { components };
      const options: Data = {
        "shortest-password": ["0.props.dyn.hidden_typing.min_length", 11], "password-hint": ["0.props.helper", "Use a longer passphrase"],
        "terms-line": ["1.props.yesLabel", "I agree to the terms"], "terms-must-be-ticked": ["1.props.dyn.tick_box.must_tick", false],
        "button-text": ["2.props.label", "Save my account"], height: ["2.design_overrides.size.height", "large"], fields: ["0.props.label", "Set password"],
      };
      const pair = options[leaf];
      if (pair) return [path + "." + pair[0], pair[1]];
      return;
    }
    case "timer-pick": return [path, "t7"];
    case "r6-p12":
      if (path.includes("timer_end")) { dyn().timer_end = { message: "Over" }; return [path, screen]; }
      if (path === "props.current") return [path, 2];
      if (path === "props.current_step_from") { delete before.props.current_step_from; return [path, "fixed"]; }
      return;
    case "r6-p10-3":
      if (path === "props.avatar") { before.props.show = "stars_avatar"; return [path, { letter: "R" }]; }
      if (path === "props.colour") return [path, "accent"];
      return [path, { do: "link", links: { other: "/reviews" } }];
    case "r6-p01-2": {
      const keys: Data = { "describe-the-set": ["description", "Daily walks"], "one-picture-per-answer-changing-only": ["variation", "hat"],
        "picture-shape": ["shape", "16_9"], "ai-style": ["preset_id", 3], background: ["background", "remove"] };
      const pair = keys[leaf];
      if (leaf === "btns-8") return ["choices.0.imageMediaId", "generated.webp"];
      if (pair) return ["props.dyn.picture_set." + pair[0], pair[1]];
      return;
    }
    case "r6-p05-2":
      if (leaf === "show") return ["props.dyn.media", { kind: "moving" }];
      if (leaf === "make") return [path, "set"];
      if (leaf === "on-tap") return [path, { do: "link", links: { other: "/profile" } }];
      if (leaf === "crop") return [path, { x: 0, y: 0.1, w: 0.5, h: 0.8 }];
      if (leaf === "picture-for-each-answer") {
        dyn().picture = { picture_changes: true };
        return [path, [{ answer: "answer:pace", value: "fast", media: "run.webp", alt: "Run" }]];
      }
      return;
    case "r6-p05-3":
      if (leaf === "items") return [path, [{ icon: { kind: "emoji", emoji: "🚶" }, title: "Step", line: "Daily walk" }]];
      return;
    case "r6-p08":
      if (leaf === "slides") return ["props.slides.0.text", "New slide"];
      return;
    case "r6-p11": {
      before.props.layout = "carousel";
      const settings: Data = {
        "move-between-cards-with": ["nav", "arrows"], "next-card-peeks-in": ["peek", true],
        "pause-while-touched": ["pause_while_touched", true], "seconds-per-slide": ["autoplay_s", 4],
        "slide-change": ["transition", "fade"], "slide-change-takes": ["transition_s", 0.5],
        "time-for-one-full-round-continuous-scroll": ["scroll_s", 15],
      };
      if (leaf === "slides") return ["props.dyn.show_as", { mode: "slides", autoplay_s: 3 }];
      if (leaf === "on-phones-visitors-can-swipe") return ["props.phone_swipe", false];
      const pair = settings[leaf];
      if (pair) {
        dyn().show_as = { mode: "slides", ...(pair[0] === "transition_s" && { transition: "up" }) };
        return ["props.dyn.show_as." + pair[0], pair[1]];
      }
      return;
    }
    case "scratch-content":
      if (leaf === "cover") return [path, "success"];
      return;
    case "list":
      if (path === "sections.segments") return [path, [{ label: "Start", screens: [screen] }]];
      if (path === "props.bars.items") return [path + ".0.label", "Goal"];
      if (path === "props.reviews") return [path + ".0.text", "Useful"];
      if (path === "props.rows") return [path + ".0.0", { text: "Row label" }];
      if (path === "props.store_badges") { before.props.show = "store_badges"; return [path, [{ store: "app_store", score: "4.9" }]]; }
      if (path === "props.step_texts") { before.props.look = "down_page"; return [path, ["Start", "End"]]; }
      if (path === "props.steps") return [path + ".0", "Loading data"];
      if (path === "props.dyn.show_as.labels") { dyn().show_as.nav = "tabs"; return [path, ["First", "Second"]]; }
      if (path.endsWith("_chips")) return [path, ["Early", "Later"]];
      if (path === "props.step_names") return [path, ["Start", "Finish"]];
      if (path === "props.fill.messages") return [path, ["Starting", "Finishing"]];
      if (path === "props.dyn.limit.tap_order") {
        dyn().limit = { ranked: true };
        return [path, "answer:activities"];
      }
      return;
    case "address":
      if (path === "props.fields") return [path, [
        { field: "city", mode: "manual", label: "Home city" },
        { field: "zip", mode: "manual", validation: { regex: "^[0-9]{5}$", message: "Use five digits" } },
      ]];
      if (leaf === "check-with-google-maps") return [path, { enabled: false }];
      return [path, { enabled: true, jobs: { validate: leaf.includes("real"), auction: leaf.includes("auction"),
        autocomplete: leaf.includes("suggest") }, ...(leaf.includes("fill-") && { fills: { city: "shipping_city" } }) }];
    case "checkout": return checkoutField(leaf, before);
    case "r6-p17":
      // #11: "Cards made" (by hand) is gone, so no card-look edit sends mode=manual.
      if (b.owner === "offer-banner") return [path, path.endsWith("logo") ? "https://example.org/logo.webp" : "New banner text"];
      return;
    case "flow-screen": {
      const values: Data = {
        header: { header: "hide" }, logo: { logo: "hide" }, "logo-alignment": { logo_align: "right" },
        "back-button": { back_button: "hide" }, "counter-number": { counter_number: 4 },
        background: { background: "role", background_role: "accent" },
        back: { stay: true }, "chosen-screen": { back: "lgs_01M99E1RJ2A2A406MGG7TPTZ4Z" },
        "name-in-reports": { report_name: "Profile" }, "address-name": { address: "profile" },
        "the-quiz-ends-after-this-screen": { quiz_end: true },
      };
      if (leaf.startsWith("show-this-")) return [path, [{ section: screen, show_when: { match: "all", conditions: [{ when: "motivation", op: "eq", value: "community" }] } }]];
      if (leaf.startsWith("keep-on-top")) return [path, [{ section: screen, keep_on_top: "timer_bar" }]];
      if (values[leaf]) return [path, [{ section: screen, ...values[leaf] }]];
      return;
    }
    case "progress-steps":
      if (leaf === "counter") return ["counter.hide_on", [screen]];
      if (leaf === "progress") return ["sections.hide_on", [screen]];
      return [path, [{ label: "Start", screens: [screen] }]];
    case "offer-map": return ["answer_maps.0.output_value_map.option_1", "Edited"];
    case "section-reveal":
      return [path, { reveal: "one_by_one", gap_s: 0.7 }];
    case "vehicle":
      if (leaf === "answers-come-from") {
        if (before.props.choice_source === "vehicle") return ["props.choice_source", "typed"];
        delete dyn().choice_look;
        before.props.vehicle_asks = "make";
        before.props.vehicle_featured_makes = [448];
        return ["props.choice_source", "vehicle"];
      }
      if (leaf.startsWith("featured-makes")) return ["props.vehicle_featured_makes", [474]];
      if (leaf === "other-card-label") return ["props.vehicle_other_label", "More makes"];
      if (leaf === "this-question-asks-for") {
        before.props.vehicle_make_field = "make";
        delete before.props.vehicle_featured_makes;
        return ["props.vehicle_asks", "year"];
      }
      if (leaf === "show-the-newest-years-as-cards") {
        before.props.vehicle_asks = "year";
        before.props.vehicle_make_field = "make";
        delete before.props.vehicle_featured_makes;
        return ["props.vehicle_year_cards", 5];
      }
      if (leaf === "the-year-comes-from" || leaf === "the-make-comes-from") {
        before.props.vehicle_asks = "model";
        before.props.vehicle_make_field = "make";
        before.props.vehicle_year_field = "year";
        delete before.props.vehicle_featured_makes;
        return [leaf.includes("-year-") ? "props.vehicle_year_field" : "props.vehicle_make_field", "previous"];
      }
      return;
    case "r6-p06-3":
      if (path === "props.icon") {
        before.props.role = "reassurance";
        return [path, "★"];
      }
      if (leaf === "badges") return [before.type === "TrustBar" ? "props.items" : "props.dyn.trust_look.badges", [{ icon: "★", text: "Verified" }]];
      if (leaf === "logos") return [before.type === "LogoStrip" ? "props.logos" : "props.dyn.trust_look.logos", [{ mediaId: "demo.webp", alt: "Site" }]];
      return;
    case "r6-p13":
      if (path === "dyn.vars_section") return [path, { spans: { a: { var: "answer:age", fallback: "Unknown" } } }];
      if (path.endsWith(".nudge")) return [path, { x: 8, y: 0 }];
      if (b.config?.use === "screen") return [path, screen];
      return;
    case "r6-p03-3": case "r6-p12-3":
      return [path, { spans: { s1: { var: "ready:today" } } }];
    case "r6-p05":
      if (leaf === "written-as") { before.props.number_to = { num: 300 }; return ["props.number_mode", "range"]; }
      if (leaf === "or-a-value") return ["props.number", { var: "answer:heightCm", format: "dec1" }];
      if (path === "props.tiles_under_number") return [path, [{ label: "Current", value: "70",
        ...(leaf.startsWith("show-") && { rule: { when: "age", op: "gte", value: 18 } }) }]];
      if (leaf === "speed") { dyn().count_up = { seconds: 2 }; return [path, "steady"]; }
      return;
    case "units":
      if (path === "props.dyn.choice_units") return [path, { pair: "custom", start: "a", custom: { a: "kg", b: "lb" }, labels: { [key]: "2 lbs" } }];
      if (path === "props.dyn.units") {
        const settings: Data = { pair: "cm_ftin", start: "a" };
        if (leaf === "start-in") settings.start = "b";
        if (leaf.startsWith("countries-")) Object.assign(settings, { start: "country", b_countries: ["US"] });
        if (leaf.startsWith("custom-pair")) Object.assign(settings, { pair: "custom", custom: { a: "kg", b: "lb", factor: 2.2 } });
        if (leaf.startsWith("follow-the-")) settings.follow = "height";
        return [path, settings];
      }
      return;
    case "rules": return [path, { when: "age", op: "gte", value: 18 }];
    case "advanced": return ["layout.width", "s"];
    case "r6-m01": return ["design_overrides.size.height", "large"];
    case "values":
      // The timer renders on entry, before the visitor has answered.
      if (id === "part-timer/content/values-from-answers") return [path, { spans: { s1: { var: "ready:today" } } }];
      if (id.startsWith("fn-values-picker/")) {
        before.props.text = "Value {{v:a}}";
        const formats: Data = { timers: { var: "timer:t1", format: "mmss" },
          calculations: { var: "calc:c1", format: "whole" }, "ready-made": { var: "ready:today" },
          "show-it-as": { var: "answer:age", format: "whole" }, "round-to": { var: "answer:age", format: "dec1" },
          "if-there-is-no-answer-show": { var: "answer:age", fallback: "Unknown" } };
        return [path, { spans: { a: formats[leaf] ?? { var: "answer:age" } } }];
      }
      return [path, { spans: { s1: { var: "answer:weight_kg", format: "dec1" } } }];
    case "r6-m06":
      if (b.config?.use === "wait") return [path, { then: "move_after", delay_ms: 1200 }];
      if (b.config?.use === "popup") return [path, { then: "popup", popup: screen }];
      if (b.config?.use === "popup-for") {
        dyn().after_answer = { then: "popup", popup: screen };
        return [path + ".popup_for", [key]];
      }
      return [path, { then: "go_to", go_to: { [b.config?.use === "next-screen" ? key : "*"]: screen } }];
    case "r6-m07-2": return [path, message];
    case "dyn-group":
      if (path === "children") return [path, [...before.children].reverse()];
      if (path === "props.avatar") { before.props.show = "stars_avatar"; return [path, { letter: "R" }]; }
      if (leaf === "hidden-answer-to-copy") { dyn().button_action = { do: "copy" }; return ["props.dyn.copy_secret", "answer:pin"]; }
      // F8 (CONTRACT §8): "When picked, set" stores per-answer ready values; price country is the one a visitor sees.
      if (b.config?.groupKey === "answer_sets") return [path, { [key]: [{ var: "ready:price_country", value: "GB" }] }];
      if (leaf === "counter-side") before.counter = { hide_on: [], place: "header", side: "right" };
      if (b.config?.groupKey === "count_up" && leaf !== "count-up-when-shown") {
        return [path, leaf === "several-numbers" ? { in_turn: true } : leaf === "count-up-time" ? { seconds: 2.7 } : { from: 7 }];
      }
      if (b.config?.groupKey === "clamp") {
        const extras: Data = { "count-by": { unit: "characters", max: 80 }, "more-label": { more: "Show" }, "less-label": { less: "Close" } };
        return [path, { max: 4, ...extras[leaf] }];
      }
      if (b.config?.groupKey === "card_colour") {
        if (before.type === "Stack") before.props.background = "card";
        return [path, { colour: "success", strength: "solid", ...(leaf.startsWith("text-") && { text: "error" }) }];
      }
      if (b.config?.groupKey === "linked_words") {
        if (before.type === "TwoButtonYesNo") before.props.yesLabel = "Sample";
        return [path, { links: [{ words: "Sample", url: "/docs" }] }];
      }
      if (b.config?.groupKey === "theme_header_counter") return leaf === "counter-side" ? ["counter.side", "left"] : ["counter.place", "header"];
      if (b.config?.groupKey === "theme_progress_sections") return leaf.startsWith("hide-") ? ["sections.hide_unmapped", true] : ["sections.count_current", false];
      if (b.config?.groupKey === "after_answer" && id.startsWith("part-answer-toast/")) {
        if (leaf.startsWith("pop-up-") || leaf.startsWith("only-after-")) return [path, { then: "popup", popup: screen, popup_for: [key] }];
        return [path, { ...message, then: "message_move", delay_ms: 1500 }];
      }

      if (b.config?.groupKey === "button_action" && leaf !== "icon") {
        const links = { do: "link", links: { other: "/base" } };
        const copy = { do: "copy", copy: { text: "Sample" } };
        const actions: Data = {
          screen: { do: "go_to", screen }, "pop-up": { do: "popup_open", popup: screen },
          "price-list": { do: "price_list", list: "sale" }, "also-close-the-pop-up": { do: "price_list", list: "sale", close_popup: true },
          "then-open-a-pop-up": { do: "price_list", list: "sale", then_popup: screen },
          "part-to-scroll-to": { do: "scroll", part: "other" },
          "value-to-copy": copy, "label-after-copying": { ...copy, copied_label: "Copied" },
          "hide-the-button-when-there-is-nothing-to-copy": { ...copy, hide_when_empty: true },
          "then-go-to": { ...copy, then_screen: screen }, "icon-position": { do: "continue", icon: { name: "check", place: "right" } },
        };
        if (actions[leaf]) return [path, actions[leaf]];
        if (leaf.includes("link") || ["opens", "open-in"].includes(leaf)) {
          const key = leaf.includes("iphone") ? "ios" : leaf.includes("android") ? "android" : "other";
          return [path, leaf.includes("open") ? { ...links, new_tab: true } : { ...links, links: { other: "/base", [key]: "/go" } }];
        }
      }
      if (b.config?.groupKey === "continue_timing") return [path, { mode: "visual", part: "ring", after: "unlock" }];
      if (path === "dyn.vars_section") return [path, { spans: { s1: { var: "answer:age" } } }];
      if (path === "header.tagline") return [path, "New tagline"];
      if (path === "dyn.popups.tap_outside_closes") return [path, false];
      if (path === "dyn.motion.reduce") return [path, true];
      if (path === "dyn.links.colour") return [path, "success"];
      if (path === "button_style.selected") return [path, "mark"];
      if (b.config?.groupKey === "after_answer" && b.covers.length === 1) {
        if (before.type === "MultiChoiceCardGroup") return [path, message];
        if (leaf === "after-an-answer") return [path, { then: "move_after", delay_ms: 1500 }];
        return [path, { then: "go_to", go_to: { "*": screen } }];
      }
      if (leaf === "left-label") return ["props.dyn.compare.left_label", "Earlier"];
      if (b.config?.groupKey === "stick" && before.type === "Timer") return [path, { to: "top" }];
      return;
    case "answers-table": {
      if (path === "props.other") return [path, { enabled: true, label: "More", choices: [choice] }];
      if (!before.choices?.length) return;
      const key = ({
        title: "title", "small-line-under-the-label": "subtitle", "longer-description": "description", badge: "badge",
        "picture-description": "image_alt", "screen-reader-label": "aria_label", "turned-off-shown-can-t-be-picked": "disabled",
        "saved-value-name-in-reports-and-saved-as-name": "analytics_id",
      } as Data)[leaf] ?? "label";
      return ["choices.0." + key, key === "disabled" ? true : "sample_choice"];
    }
    case "r6-p01":
      if (id.endsWith("/picture-description-for-screen-readers")) return ["choices.0.image_alt", "A sunset"];
      if (b.config?.use === "choice-look") {
        delete dyn().choice_look;
        return ["props.dyn.answer_style.look", "tall_cards"];
      }
      return;
    case "r6-p02": case "r6-p01-3": {
      if (leaf === "pre-picked-answers") return ["props.defaultValue", [key]];
      if (!id.includes("/units-for-these-answers/")) return;
      // The multi and single choice editors share this record.

      const base = { start: "a", pair: "custom", custom: { a: "km", b: "miles" }, labels: {} };
      const options: Data = {
        "follow-the-unit-picked-on": ["follow", "distance"], "start-in": ["start", "b"],
        "unit-switch-on-the-page": ["switch_look", "text_links"], "switch-sits": ["switch_place", "under_headline"],
        "countries-that-start-in-the-second-unit": ["b_countries", ["US", "GB"]],
      };
      const pick = options[leaf];
      if (!pick) return ["props.dyn.choice_units", base];
      dyn().choice_units = { ...base, start: pick[0] === "b_countries" ? "country" : "a" };
      return ["props.dyn.choice_units." + pick[0], pick[1]];
    }
    case "r6-p02-2": {
      if (path === "answer_maps") return ["answer_maps.0.output_value_map.option_1", "Changed"];
      if (b.config?.use === "style") {
        const styles: Data = { size: { size: "l" }, colour: { color_role: "success" }, "text-colour": { text_color_role: "error" },
          text: { emphasis: "strong" }, "text-alignment": { align: "left" }, "picked-look": { selected_marker: "mark" } };
        if (leaf === "btns-7") {
          before.choices[0].style = { color_role: "success" };
          return ["choices.0.style", undefined];
        }
        if (styles[leaf]) return ["choices.0.style", styles[leaf]];
      }
      if (b.config?.use === "media") {
        if (before.type === "IconCardAnswerGrid") return ["choices.0.icon", "check"];
        return ["choices.0.emoji", "🍎"];
      }
      if (b.config?.use === "date") return ["choices.0.value_calc", { kind: "date_ago", amount: 31, unit: "days" }];
      if (b.config?.use === "exclusive") return [path, { values: [key] }];
      if (b.config?.use === "destination") return [path, { then: "go_to", go_to: { [before.type === "MultiChoiceCardGroup" ? "*" : key]: screen } }];
      if (b.config?.use === "tools") return [path, [...before.choices].reverse()];
      return;
    }
    case "r6-p03":
      if (leaf === "kind-of-answer") return ["type", before.type === "FreeTextQuestion" ? "EmailInputQuestion" : "FreeTextQuestion"];
      if (leaf === "custom-rule") { before.props.pattern_preset = "custom"; return ["props.pattern", "^[a-z]{3}$"]; }
      if (leaf === "custom-pattern") return [path, { mask: { pattern: "3-4", message: "Check the number" } }];
      if (path.startsWith("props.dyn.live_line")) {
        dyn().live_line = { live_line_under: { title: "Result", line: "Measured" } };
        return [path, "calc:c1"];
      }
      if (path === "props.dyn.email_check.blocked_domains") return [path, ["example.org"]];
      if (leaf === "countries-offered") {
        dyn().phone_country = { country: { picker: "flag_and_code" } };
        return [path, [{ iso: "US", pattern: "nanp" }, { iso: "CA", pattern: "nanp" }]];
      }
      return;
    case "r6-p03-2": {
      dyn().secret = true;
      const settings: Data = { "hide-typing": { show_hide: true }, "show-a-show-hide-button": { show_hide: true },
        "at-least": { min_length: 8 }, "message-when-it-is-too-short": { min_length: 8, short_text: "Type at least eight" },
        "must-match": { must_match: "first" }, "message-when-they-don-t-match": { must_match: "first", mismatch_text: "Try again" } };
      return [path, settings[leaf]];
    }
    case "r6-p04":
      if (path === "props.currency") return [path, "€"];
      if (path === "props.pattern_preset" && before.type === "NameFieldsGroup") return [path, "letters"];
      if (path === "props.provider") return [path, "google"];
      return;
    case "r6-p06":
      if (path === "props.dyn.highlight") { before.props.text = "Sample text"; return [path, { words: ["Sample"], colours: { Sample: "success" } }]; }
      if (path.includes(".count_up.")) {
        dyn().count_up = { seconds: 2, from: 0, speed: "steady" };
        return [path, path.endsWith("in_turn") ? true : 4];
      }
      return;
    case "r6-p07":
      if (leaf === "scratch-cover") return [path, "brand_secondary"];
      return;
    case "r6-p07-3":
      if (path.endsWith(".transition_s") || path.endsWith(".scroll_s")) {
        const scrolling = path.endsWith(".scroll_s");
        dyn().show_as = { mode: "slides", ...(!scrolling && { transition: "fade" }) };
        return [path, scrolling ? 15 : 0.5];
      }
      return;
    case "r6-p07-2":
    case "r6-p08-2":
      if (path.endsWith(".on_reveal")) {
        if (leaf === "pop-up") return ["props.dyn.scratch.popup", screen];
        return [path, [{ do: "price_list", list: "sale" }]];
      }
      if (path === "props.dyn.scratch.popup") {
        dyn().scratch = { cover: "brand_primary" };
        return [path, screen];
      }
      if (path === "props.dyn.limit.tap_order") {
        dyn().limit = { ranked: true };
        return [path, "answer:activities"];
      }
      if (path.endsWith("gap_s")) {
        dyn().limit = { reveal: "one_by_one" };
        return [path, 0.6];
      }
      return;
    case "date": return [path, path === "props.min" ? "1999-03-05" : "2029-03-05"];
    case "r6-m08-2": return ["continue_timing", { mode: "visual", part: "ring", after: "unlock" }];
    case "r6-p09-3":
      if (leaf === "saved-looks" || leaf === "look-for-the-whole-funnel") return [path + ".width", "s"];
      if (leaf === "height") return [path + ".height", "l"];
      if (leaf.startsWith("fine-tune-")) return [path + ".nudge", { x: 8 }];
      return;
    case "r6-p14-2": {
      before.content_json.components = accountComponents();
      const option = String(b.config?.key);
      const picks: Data = { field_look: "outline", labels: "above", show_password: false, enter: "pop", start: "scroll",
        delay_s: 1, loop: "shine", width_in_row: "m", side_by_side: true, pull_up: "md", space_above_below: "l" };
      if (leaf === "after-success") return [path + ".after_success", { lgf_01ARZ3NDEKTSV4RRFFQ69G5FAA: screen }];
      if (leaf === "raw-part-data" || leaf === "saved-looks" || leaf === "look-for-the-whole-funnel") return [path + ".field_look", "filled"];
      if (option === "nudge") return ["dyn.create_account.nudge", { x: 8, y: 0 }];
      if (option in picks) return ["dyn.create_account." + option, picks[option]];
      return;
    }
    case "media":
      if (path === "typography.font_media") return [path, "fonts/head.woff2"];
      if (leaf === "describe-the-picture" || leaf === "ai-style") return ["props.logoMediaId", "created.webp"];
      if (leaf === "video-file") return ["props.dyn.media", { kind: "video", video: "demo.mp4" }];
      if (leaf === "play-in-a-loop") {
        dyn().media = { kind: "video", video: "demo.mp4" };
        return ["props.dyn.media.loop", false];
      }
      if (path === "header.logo_media_id") {
        if (leaf === "logo") return ["header.logo_source", "none"];
        before.header = { logo_source: "manual" };
        return [path, "logo.webp"];
      }
      if (path === "progress.icon_media_id") {
        before.progress = { style: "icon_on_track", icon: "custom" };
        return [path, "progress.webp"];
      }
      if (path === "props.logoMediaId" && leaf === "or-a-web-address") return [path, "https://example.org/sunset.webp"];
      return;
    case "frame": return frameField(path, leaf, before);
    case "font": return [leaf === "body-font" ? "typography.body_font" : "typography.headline_font", "Poppins"];
    case "colour": {
      const roles: Data = {
        page: "page_bg", "cards-and-pop-ups": "card", text: "text", "muted-text": "text_muted", "brand-and-buttons": "brand_primary",
        success: "success", accent: "accent", error: "error", "brand-secondary": "brand_secondary", "soft-fill": "surface_wash",
        border: "border", button: "button_primary_bg", "button-text": "button_primary_text", "secondary-button": "button_secondary_bg",
      };
      const role = b.owns.find(p => p.endsWith("." + roles[leaf]));
      if (role) return [role, "#357ABE"];
      if (leaf === "brand-and-buttons-2") return ["extra_roles.button_primary_bg", "#357ABE"];
      if (id.includes("/links/")) return ["roles.accent", "#3786BA"];
      return;
    }
    case "section-settings":
      before.content_json.components.at(-1).design_overrides = { buttonBackground: "brand_primary" };
      return [path, "#357ABE"];
  }
}

function frameField(path: string, leaf: string, before: Data): [string, unknown] | undefined {
  const target = { mode: "list", pages: [1, 3] };
  const logo = { type: "logo", logo_source: "manual", logo_media_id: "badge.webp", logo_alt: "Badge" };
  const links = { type: "link_row", links_source: "manual", links: [{ label: "Home", href: "/home" }] };
  const list = { type: "list", list_style: "check", items: ["Fast", "Daily"] };
  const social = { type: "socials", socials_source: "manual", socials: [{ platform: "App", url: "https://example.org" }] };
  const brand = { enabled: true, layout: "grid", slot: "below_section", align: "right", items: [{ media_id: "brand.webp", alt: "Brand" }] };
  switch (path) {
    case "redirect.background_role": return [path, "success"];
    case "redirect": return [path, { background_role: "accent" }];
    case "back.position": return [path, "beside_progress"];
    case "background.image_media_id": return [path, "clouds.webp"];
    case "disclosure.entries": return [path, [{ mode: "full", location: "top", text: "Read this" }]];
    case "brand_logos": return [path, { ...brand, ...(leaf === "show-on" && { pages: target }) }];
    case "images": return [path, [{ id: "photo", slot: "above_section", media_id: "picture.webp", alt: "Park", align: "right",
      tooltip: "Photo", ...(leaf === "show-on" && { pages: target }) }]];
    case "footer.blocks": {
      const block = leaf.includes("list") ? list : leaf.includes("social") ? social : leaf.includes("link") && !leaf.includes("bold") && leaf !== "link" ? links :
        leaf === "image-address" ? { type: "logo", logo_source: "manual", logo_url: "https://example.org/a.webp" } :
        leaf.includes("logo") || ["link", "alt-text"].includes(leaf) ? { ...logo, logo_href: "/about" } :
        { type: "heading", level: 3, html: "More <strong>details</strong>" };
      return [path, [block]];
    }
    case "footer.hide_on_mobile": return [path, true];
    case "footer.typography_scope.font_family": return [path, "Poppins"];
    case "cta_slots": return [path, [{ id: "call", slot: "footer", label: "Call", tel: "+1234",
      ...(leaf.startsWith("show-") && { condition: { when: "__state", op: "eq", value: "NY" } }) }]];
    case "free_text": return [path, [{ id: "note", slot: "above_section", blocks: [{ type: "heading", level: 3, text: "More" }],
      align: "right", typography: { size: "l" }, ...(leaf === "show-on" && { pages: target }) }]];
  }
}

// Some look tiles change the component type in Studio before the widget
// collects the remaining settings. Exercise both the retype and the payload.
function lookEdit(entry: string, option: string, before: Data): [string, unknown] {
  const dyn = before.props.dyn ??= {};
  const looks: Data = {
    "List with tick boxes": "list_ticks", "List with circles": "list_circles", "Picture on the right": "picture_right", Pills: "pills",
    "Photo with label bar": "photo_band", "Round photo rising above": "round_pop", "Label on the photo": "label_over",
    "Label under the photo": "label_under", "Small icon": "small_icon", "Tall cards": "tall_cards",
    "Box with sign": "sign", "Label above": "above", "Closed box": "closed", "Box with arrow": "arrow",
    "Tick list": "tick_list", "Tiles, 2 across": "tiles", Cards: "cards", "Rows with lines": "lines",
    Soft: "soft", Solid: "solid", Outline: "outline",
  };
  const look = looks[option];
  if (entry === "part-choice" || entry === "part-picture-answers" || entry === "part-multi-select") {
    delete dyn.choice_look;
    delete dyn.answer_style;
    delete dyn.multi_style;
    if (["list_ticks", "list_circles", "pills", "picture_right"].includes(look)) return ["props.dyn.choice_look.look", look];
    if (entry !== "part-multi-select") return ["props.dyn.answer_style.look", look];
    if (option === "Buttons") return ["props.dyn.multi_style.buttons", true];
    if (option === "Icon cards") { before.design_overrides = { columns: 3 }; return ["design_overrides.columns", undefined]; }
    before.design_overrides = { columns: 1 };
    return ["design_overrides.columns", Number(option[0])];
  }
  if (entry === "part-tick-box") {
    if (option === "Yes / No buttons") return ["props.dyn.tick_box", undefined];
    dyn.tick_box = { must_tick: true, ...(option === "Tick box" && { look: "switch" }) };
    return ["props.dyn.tick_box", { must_tick: true, ...(option === "Switch" && { look: "switch" }) }];
  }
  if (entry === "part-answer-toast") {
    dyn.after_answer = { then: "message_stay", messages: { option_1: { text: "Thank you" } } };
    return ["props.dyn.answer_toast.look", look];
  }
  if (entry === "part-iconlist") return ["props.dyn.icon_list_style.look", look];
  if (option === "Big number") return ["props.dyn.number_look.look", "big"];
  if (option === "Scroll wheel") return ["props.dyn.choice_look.dropdown_look", "scroll_wheel"];
  return ["props.dyn.field_appearance.look", look];
}

export function formEdit(id: string, binding: WidgetBinding, before: Data, option?: string) {
  const entry = id.split("/")[0]!;
  if (id === "part-tick-box/style/card-around-it") {
    // The Studio command inserts a parent, leaving the tick box unchanged.
    const record = { type: "CardPanel", question_id: "wrap", children: [structuredClone(before)] };
    return { record, destination: "children", expected: record.children };
  }
  if (option && entry === "part-choice") {
    const type = option === "Icon cards" ? "IconCardAnswerGrid" : "ButtonAnswerGroup";
    if (option === "Buttons" || option === "Icon cards") {
      before.type = option === "Buttons" ? "IconCardAnswerGrid" : "ButtonAnswerGroup";
      for (const c of before.choices) c.icon = "★";
      return { record: { ...before, type }, destination: "type", expected: type };
    }
    before.type = type;
  }
  const pair: [string, unknown] | undefined = option && entry === "part-yes-no"
    ? ["props.dyn.binary_look." + (id.includes("yes-button") ? "yes_fill" : "no_fill"), option === "Text link" ? "link" : option.toLowerCase()]
    : option ? lookEdit(entry, option, before) : fields(id, binding, before);
  if (!pair) return;
  const [destination, expected] = pair;
  const state = load(before, { live: false });
  // The Studio swap command owns choice_look independently of the
  // answer_style widget, which normally only toggles Tall cards.
  if (entry === "part-choice" && option && destination.includes("choice_look")) {
    const record = structuredClone(before);
    set(record, destination, expected);
    return { record, destination, expected };
  }
  // Account fields describe a selector in the plan. Use the record owner's
  // concrete cell after resolving that selector against this one-cell sample.
  const owns = binding.widget === "account-messages" ? [destination] : binding.owns;
  const row = { [binding.covers[0]!]: { ...binding, owns, row: 0 } };
  const unexpected = (): never => { throw Error("Untouched widget read"); };
  if (collect(state, row, unexpected, unexpected).changed) throw Error("Untouched write");
  touch(state, id);
  const edit = collect(state, row, unexpected, (_, scratch) => set(scratch as Data, destination, expected));
  const record = edit.record as Data;
  if (!edit.changed || !isDeepStrictEqual(get(record, destination), expected)) throw Error("Binder lost " + destination);
  return { record, destination, expected };
}

function checkoutField(leaf: string, node: Data): [string, unknown] | undefined {
  const labels: Data = { "unit-text": "unit", "plans-label-read-aloud-by-screen-readers": "plans_label", "buttons-and-labels": "pay",
    "card-and-bank-problems": "declined", "loading-problems": "load_error", "account-problems": "sign_in",
    "plan-and-price-problems": "no_offer", "busy-please-wait": "processing", paypro: "paypro_wait",
    "add-on-messages": "addon_owned" };
  if (labels[leaf]) return ["props.texts." + labels[leaf], "New wording"];
  if (leaf === "offer-from") return ["props.source", { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAA" }];
  if (leaf === "show") return ["props.show.summary", true];
  node.props.products = ["weekly", "monthly"];
  switch (leaf) {
    case "compare-at-price": return ["props.items.weekly.compare_at_cents", 4567];
    case "plans-shown": case "add-on": return ["props.products", ["monthly"]];
    case "order": return ["props.products", ["monthly", "weekly"]];
    case "picked-first": case "visitor-picks": return ["props.picked_first", "monthly"];
    case "most-popular": return ["props.most_popular", "monthly"];
    case "most-popular-text": node.props.most_popular = "weekly"; return ["props.popular_text", "Popular"];
    case "heading-above-the-card": return ["props.items.weekly.badge", "Sale"];
    case "name-in-the-order-summary": return ["props.items.weekly.name", "A week"];
    case "picture": return ["props.items.weekly.media", "offer.webp"];
    case "picture-description":
      node.props.items = { weekly: { media: "offer.webp" } };
      return ["props.items.weekly.media_alt", "Weekly plan"];
    case "show-the-line-under-the-name-only-after-the-visitor-picks-an":
    case "another-plan-than":
    case "hide-the-line-while":
      node.props.items = { weekly: { note: "Share" } };
      return ["props.items.weekly.note_when", { other_than: "monthly" }];
    case "versions": return ["props.picked_first_by_variant", [{ label: "A", product: "monthly" }]];
    case "discount-while-a-timer-runs": return ["props.timed_list", { list: "timer_discount", timer: "t1" }];
  }
}
