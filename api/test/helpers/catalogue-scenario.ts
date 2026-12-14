import type { Owner } from "../../src/admin/leadgen/inspector/types";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";
import { applyDynamicSectionRules, type LeadgenPublicConfig } from "../../src/public/leadgen/config-dto";
import { packsFor } from "../../src/public/leadgen/dynamic/registry";
import { get, sample, type Data } from "./catalogue-edits";
import { visitor, headerFrame } from "./catalogue-page";
import { projected } from "./catalogue-store";

export type Scenario = { interactive?: boolean; id: string; key: string; owner: Owner; destination: string; node: Data; record: Data };
const target = "lgs_01M99E5Y84CB1G8T114X6MBKRE";
const first = "lgs_01M99E0ZY56BKHT7B44JAP2DJN";
const other = "lgs_01M99E1RJ2A2A406MGG7TPTZ4Z";
const dialog = "lgs_01M99FK1ZPBHVYB5G1D8M3V4PQ";
const end = "lgs_01ARZ3NDEKTSV4RRFFQ69G5FAV";

function source(field: string, type = "FreeTextQuestion") {
  return { type, question_id: field, internal_field: field, question_key: field, props: { label: field } };
}
function label(text: string, id: string) {
  return { type: "TextBlock", question_id: id, props: { text } };
}
const next = { type: "ContinueButton", question_id: "advance", props: { label: "Continue" } };

// Put both sides of an edit in the same context. For example, "no shake"
// and "no tick" must be compared with a question that has that motion on.
function prerequisites(part: Data, path: string, comparison: boolean) {
  const p = part.props ??= {};
  const dyn = p.dyn ??= {};
  if (path === "props.requiredWhen") {
    delete part.required;
    if (dyn.tick_box) dyn.tick_box.must_tick = false;
  }
  if (path.includes("hidden_typing")) delete part.required;
  if (path.endsWith("error_text")) {
    if (part.type === "MultiChoiceCardGroup") p.min = 2;
    if (part.type === "FreeTextQuestion") p.pattern = "^[a-z]+$";
    if (part.type === "NameFieldsGroup") p.pattern_preset = "letters_hyphen_apostrophe";
    if (part.type === "DateQuestion") p.min = "2010-01-01";
    if (/Number|Currency/.test(part.type)) p.min = 10;
  }
  if (path.endsWith("last_label")) dyn.show_as.continue_through = true;
  if (path.endsWith("pause_while_touched")) dyn.show_as.autoplay_s = 1;
  if (path.endsWith("scratch.popup")) dyn.scratch.on_reveal = [{ do: "popup_open" }];
  if (path === "props.dyn.linked_words") {
    if (part.type === "TwoButtonYesNo") p.yesLabel = "Sample";
    if (part.type === "TextBlock") p.text = "Sample";
  }
  if (/if_not_answered|wrong$|error_text|pattern/.test(path)) {
    part.required = true;
    for (const child of part.children ?? []) child.required = true;
  }
  if (comparison && path.endsWith("motion.wrong")) dyn.answer_motion = { wrong: "shake" };
  if (comparison && path.endsWith("motion.valid")) dyn.answer_motion = { valid: "tick_appears" };
  if (path === "props.dyn.vars" && !p.line_under_stars && !dyn.timer_face && !dyn.scratch?.text) {
    const token = "Weight {{v:s1}}";
    if (part.choices) part.choices[0].label = token;
    else if (part.type === "TwoButtonYesNo") p.yesLabel = token;
    else if (part.internal_field) p.label = token;
    else if (p.stages) p.stages[0].title = token;
    else if (p.steps) p.steps[0] = token;
    else if (p.kind === "bars") p.bars.items[0].label = token;
    else if (p.kind === "line") p.line.callout = { point: "end", text: token };
    else if (p.kind === "ring" || p.kind === "scale") p.fill.messages = [token];
    else if (part.type === "Timer") p.label = token;
    else if (part.type === "Rating") p.caption = token;
    else if (dyn.scratch) dyn.scratch.hint = token;
    else if (p.items?.length) p.items[0].text = token;
    else if (p.html) p.html = token;
    else if (p.label) p.label = token;
    else p.text = token;
  }
  if (path.includes("answer_order") && part.choices) {
    while (part.choices.length < 4) part.choices.push({ label: "Spare " + part.choices.length, value: "spare" + part.choices.length });
    dyn.answer_order = { order: "shuffled", ...dyn.answer_order };
    dyn.only_this = { values: [part.choices[1].value] };
  }
  if (path.endsWith("only_this")) part.answer_type = "array";
  if (path.includes("over_picture.") && part.children) {
    part.children.unshift({ type: "ImageBlock", question_id: "backdrop", props: { logoMediaId: "sample.webp", alt: "Backdrop" } });
    delete dyn.scratch;
  }
  if (path === "props.vehicle_year_cards" && comparison) p.vehicle_year_cards = 2;
  if (path.includes("slider_look")) {
    p.max = 10000;
    p.defaultValue = 1500;
    if (comparison && path.endsWith("number_format")) dyn.slider_look = { number_format: "money" };
  }
  if (path.startsWith("choices.0.")) {
    if (path.endsWith("subtitle")) dyn.choice_look = { look: "list_circles", subtitles: true };
  }
  if (path.endsWith("keep_special_last")) p.other = { enabled: true, label: "Other option", choices: [{ label: "Extra", value: "extra" }] };
  if (path === "props.vehicle_other_label") p.vehicle_featured_makes = [448];
  if (path.includes("choice_units.")) {
    dyn.choice_units = { pair: "cm_ftin", ...dyn.choice_units, labels: { option_1: "Ten miles" } };
    if (path.endsWith("b_countries") && comparison) dyn.choice_units.b_countries = ["FR"];
  }
  if (path.includes("picture.")) dyn.picture = { picture_changes: true, per_answer: [
    { answer: "answer:pace", value: "fast", media: "run.webp", alt: "Run" },
  ], ...dyn.picture };
  if (path.endsWith("picture_changes") && comparison) dyn.picture.picture_changes = false;
  if (path.endsWith(".per_answer") && comparison) dyn.picture.per_answer = [];
  if (path.includes("count_up") && part.type !== "Visual") p.text = "Saved 123 of 456";
  if (path.includes("clamp")) p.text = "A longer line of copy ".repeat(10);
  if (path.includes("timer_end")) {
    dyn.timer_end = { action: path.endsWith("screen") ? "go_screen" : "message", screen: other, message: "Expired", ...dyn.timer_end };
    if (path.endsWith("action")) dyn.timer_end.screen = target;
  }
  if (path.includes("limit.") && part.children) {
    dyn.limit ??= {};
    if (path.endsWith("gap_s")) dyn.limit.reveal = "one_by_one";
    if (path.endsWith("tap_order")) dyn.limit.tap_rows = { child1: "option_1", child2: "option_2" };
    if (path.endsWith(".min")) {
      for (let i = 2; i < 10; i++) part.children.push({ ...label("Item " + i, "slot" + i), conditional: { when: "age", op: "gte", value: 60 } });
    }
    while (part.children.length < 10) part.children.push(label("Item " + part.children.length, "slot" + part.children.length));
  }
  if (path.includes("rank_colours")) {
    for (const child of part.children) {
      child.props = { text: "Rank {{v:n}}", dyn: { vars: { spans: { n: { var: "answer:age" } } } } };
    }
  }
  if (part.type === "Reviews") {
    while (p.reviews.length < 10) p.reviews.push({ stars: 5, text: "Review " + p.reviews.length, name: "Name " + p.reviews.length });
  }
  if (p.kind === "bars") {
    while (p.bars.items.length < 8) {
      p.bars.items.push({ label: "Item " + p.bars.items.length, value: { num: p.bars.items.length * 7 } });
    }
    p.fill.show = "number";
    if (path.endsWith("bar_max") && comparison) (dyn.chart ??= {}).bar_max = 3;
    if (path.endsWith("bar_min")) {
      for (const item of p.bars.items.slice(2)) item.conditional = { when: "age", op: "gte", value: 60 };
    }
    if (path.endsWith("bar_answer") || path.endsWith("bars.sort")) {
      if (path.endsWith("bar_answer")) p.bars.sort = "tap_order";
      else (dyn.chart ??= {}).bar_answer = "answer:habits";
      p.bars.items.forEach((item: Data, i: number) => { item.tap_value = "option_" + (i + 1); });
    }
    if (/bar_seconds|bar_gap/.test(path)) (dyn.chart ??= {}).bar_grow = "one_by_one";
  }
  if (part.type === "Checkout") {
    p.show = { ...p.show, summary: true, payment: true, guarantee: true };
    if (comparison && path.endsWith("card_brand_logos")) p.pay_look = { card_brand_logos: true };
    if (comparison && path.endsWith("payment_method_picked")) p.pay_look = { payment_method_picked: "card" };
    if (path.endsWith("only_on_discount")) { p.show_save_line = true; p.show_day_total = true; p.only_on_discount ??= true; }
    if (path.includes("save_line")) p.show_save_line ??= true;
    if (path.includes("day_total") && !path.endsWith("show_day_total")) p.show_day_total = true;
  }
  if (!Object.keys(dyn).length) delete p.dyn;
}

export function scenario(test: Scenario, comparison: boolean) {
  const { owner, destination: path } = test;
  const value = structuredClone(comparison ? test.node : test.record);
  const field = get(test.record, path);
  const flow = owner === "quote-area:flow" || owner === "quote-area:r6-p14";
  const popupRule = owner === "quote-area:popups" || owner === "quote-area:popup-rule";
  const popupSection = owner === "section" && test.record.display_mode === "popup";
  const start = flow || path === "timers.0.start" ? target : first;
  const quote: Data = {};
  let content: Data = { components: [] }, popup: Data = { components: [label("Special offer", "special")] };
  let section: Data = {};
  let popupId = dialog;
  let mode = path;
  if (owner === "part" || owner === "quote-area:p13-paywall-checkout") {
    const part = owner === "part" ? value : { ...sample("Checkout", ""), props: value };
    prerequisites(part, path, comparison);
    content.components.push(part);
    if (test.record.props?.dyn?.after_answer?.then === "popup" || path.endsWith("scratch.popup")) popupId = target;
  } else if (owner === "section") {
    if (popupSection) popup = { ...value, ...value.content_json };
    else {
      section = value;
      content = value.content ?? value.content_json;
      if (path.startsWith("continue_timing")) {
        const question = content.components.find((part: Data) => part.internal_field);
        question.required = true;
        if (path.endsWith("until")) section.continue_timing = { ...value.continue_timing, part: "ring" };
      }
      if (path === "dyn.vars_section") {
        section.headline_text = "Age {{v:a}} {{v:s1}}";
        section.subheadline_text = section.headline_text;
      }
    }
  } else if (popupRule) {
    const rule = value.rule ?? value.rules[0];
    popupId = rule.popup;
    if (path.endsWith("panel") && comparison) rule.panel = "text_primary";
    if (path.endsWith("if_another_open")) {
      rule.trigger = { kind: "after_answer", question: "motivation" };
      rule.if_another_open ??= "replace";
      if (comparison && field === "replace") rule.if_another_open = "skip_time";
    }
    if (path.endsWith(".once")) {
      rule.trigger = { kind: "after_answer", question: "motivation" };
      if (comparison) rule.once = !field;
    }
    quote.popups = projected("quote-area:popups", { rules: [rule] });
    if (!quote.popups.rules.length) throw Error("Unprojectable rule " + test.id);
  } else if (owner === "quote-area:variables") {
    quote.variables = projected("quote-area:variables", value);
    if (path.startsWith("timers")) {
      content.components.push({ ...label("", "countdown"), props: { text: "Left {{v:n}}", dyn: { vars: { spans: { n: { var: "timer:t1" } } } } } });
      if (!path.endsWith("start")) quote.variables.timers[0].start = first;
      if (path.endsWith("start")) mode = "timer-start";
      content.components.push(sample("Timer", ""));
    } else {
      content.components.push({ ...label("Result {{v:n}}", "result"),
        props: { text: "Result {{v:n}}", dyn: { vars: { spans: { n: { var: "calc:c1" } } } } } });
    }
  } else if (owner === "quote-area:connectors") {
    const connector = value.connectors[0];
    if (["facebook", "google_ads", "applovin", "app_account"].includes(connector.kind) && !value.plan.length) {
      const signup = connector.kind === "app_account";
      value.plan = [{ moment: signup ? "email_given" : "purchase", cells: [{ key: "selected", connector_id: connector.id,
        event: "signup", ...(signup && { op: "register" }), fields: [{ name: "transaction_id", source: { event: "event_id" } }], rules: {} }] }];
    }
    if (connector.kind === "applovin") {
      const cell = value.plan[0].cells[0];
      cell.event = "page_view";
      cell.fields = [{ name: "currency", source: { const: "USD" } }, { name: "value", source: { const: 1 } }];
    }
    if (connector.kind === "app_account") {
      const cell = value.plan[0].cells[0];
      cell.fields = [{ name: "email", source: { const: "member@example.org" } }];
      if (path.endsWith("on_existing") && comparison) cell.rules.on_existing = "none";
      content.components.push(source("email", "EmailInputQuestion"));
    }
    quote.connectors = projected(owner, value);
    content.components.push(source("motivation"));
  } else if (flow) {
    if (comparison && path === "remember.days") value.remember = { days: 3 };
    const row = value.screens?.[0] ?? value;
    quote.flow = projected("quote-area:flow", owner === "quote-area:r6-p14"
      ? { v: 1, screens: [{ section: target, ...(row[path] !== undefined && { [path]: row[path] }) }] } : value);
  } else if (owner === "quote-area:progress") {
    if (path === "counter.place" || path === "counter.side") value.counter.format = "step_words";
    if (path === "sections.count_current") value.sections.segments[0].screens = [first];
    quote.progress = projected(owner, value);
  }
  if (path.endsWith("if_another_open")) quote.popups.rules.push({
    id: "existing", trigger: { kind: "manual" }, where: [], once: false, popup: target,
  });
  if (path.includes("after_answer") || path.includes("scratch.popup") || popupSection) quote.popups = {
    rules: [{ id: "open", trigger: { kind: "manual" }, where: [], once: false, popup: popupId }],
  };
  if (/Timer|live_line|timed_list/.test(test.key + path)) quote.variables ??= {
    timers: [{ id: "t1", start, seconds: 3 }], calcs: [{ id: "c1", tree: { num: 42 } }],
  };
  if (path.endsWith("live_line_under.band")) {
    const under = value.props.dyn.live_line.live_line_under;
    under.line = "Measured {{v:band}}";
    if (comparison) under.band = "calc:c2";
    quote.variables.calcs.push({ id: "c2", tree: { num: 11 } });
  }
  if (path.endsWith("live_line_under.shows")) {
    quote.variables.calcs = [{ id: "c1", tree: { var: "answer:age" } }];
    content.components.push(source("age", "NumberInputQuestion"));
  }
  if (path === "conditional" || path.includes("requiredWhen") || path.includes("spans") || path.includes("vars")) {
    content.components.unshift(source("age", "NumberInputQuestion"), source("weight_kg", "NumberInputQuestion"));
  }
  if (/pay_look|after_payment|texts\.(pay|declined|processing|sign_in)|tap_action/.test(path)) {
    content.components.unshift(source("email", "EmailInputQuestion"));
  }
  if (path === "question_key") {
    quote.connectors = { m: { part_seen: [{ c: "s", k: "watch", v: [], r: { parts: ["conformance"] } }] } };
  }
  if (path.includes("choice_units.")) {
    if (path.endsWith("follow")) {
      const partner = sample("ButtonAnswerGroup", "part-choice");
      partner.question_id = partner.question_key = partner.internal_field = "distance";
      partner.props.dyn = { choice_units: { start: "a", pair: "custom", custom: { a: "km", b: "miles" }, labels: { option_1: "Other miles" } } };
      content.components.unshift(partner);
    }
    if (path.endsWith("switch_place")) {
      section.headline_text = "How far?";
      content.components.unshift({ type: "QuestionHeadline", question_id: "heading", bind: "section_headline" }, label("Choose one", "hint"));
    }
  }
  if (path.includes("rank_colours") || path.endsWith("limit.min")) content.components.unshift(source("age", "NumberInputQuestion"));
  if (/bar_answer|bars.sort/.test(path)) content.components.unshift({ ...sample("MultiChoiceCardGroup", "part-multi-select"),
    answer_type: "array", question_id: "habits", question_key: "habits", internal_field: "habits" });
  if (path.endsWith("tap_order")) content.components.unshift({ ...sample("MultiChoiceCardGroup", "part-multi-select"),
    answer_type: "array", question_id: "activities", question_key: "activities", internal_field: "activities" });
  if (path === "props.vehicle_year_cards") content.components.unshift({
    ...sample("ButtonAnswerGroup?props.choice_source=vehicle", "part-car"), question_id: "maker", internal_field: "make",
  });
  if (path.includes("picture.")) content.components.unshift(source("pace"));
  if (path === "props.dyn.hidden_typing") content.components.unshift({ ...source("first"), props: { dyn: { secret: true } } });
  if (path.endsWith("scratch.on_reveal") || path.includes("button_action.list")) {
    const plans = sample("Checkout", "part-plan-cards");
    plans.question_id = "plan";
    plans.props.show = { plans: true, summary: true, payment: false, guarantee: false };
    plans.props.source = { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" };
    plans.props.price_shown = "total";
    content.components.push(plans);
  }
  if (flow) {
    if (["ads", "codes", "test_all"].includes(path)) {
      const ref = path === "ads" ? "ready:ad_first_source" : path === "codes" ? "ready:link_discount_code" : "ready:test_visit";
      content.components.push({ ...label("", "visit"), props: {
        text: "Visit {{v:v}}", dyn: { vars: { spans: { v: { var: ref } } } },
      } });
    }
    if (path === "screens") {
      quote.connectors = { m: { quote_completed: [{ c: "s", k: "quiz", v: [], r: {} }] } };
      content.components.push(sample("Timer", ""));
    }
    quote.progress = { counter: { place: "header", hide_on: [], format: "step_words", side: "right" } };
    content.components.push({ ...label("", "report"), props: { text: "Screen {{v:n}}", dyn: { vars: { spans: { n: { var: "ready:screen_report_name" } } } } } });
  }
  if (path.startsWith("dyn.popup_sheet.")) {
    popup = { ...section, components: content.components };
    section = {};
    content = { components: [next] };
    quote.popups = { rules: [{ id: "sheet", trigger: { kind: "manual" }, where: [], once: false, popup: popupId, shape: "sheet" }] };
  }
  if (popupRule || flow || owner === "quote-area:variables") content.components.unshift(source("motivation"));
  if (!content.components.some((p: Data) => p.type === "ContinueButton")) content.components.push(next);
  const interaction = test.interactive ? test.id.split("/")[0] : undefined;
  if (interaction) {
    const part = content.components.find((p: Data) => p.question_id === "conformance");
    if (part?.type === "Checkout" && !/pay_look|paypro_wait/.test(path) && interaction !== "part-addon-offer") part.props.show.payment = false;
    if (path === "calcs.0.unit_from") {
      const question = source("motivation", "NumberInputQuestion");
      Object.assign(question.props, { dyn: { units: { pair: "kg_lbs", start: "a" } } });
      content.components[0] = question;
      content.components[1].props.dyn.vars.spans.n.format = "unit_visitor";
    }
    if (path === "props.bars.number_headline_follows") {
      content.components.unshift({ ...label("", "count"), props: { text: "Visible {{v:n}}", dyn: { vars: {
        spans: { n: { var: "ready:bars_shown_" + first + "_q_conformance" } } } } } });
    }
    if (path.endsWith("turns")) {
      section.continue_timing = { mode: "visual", part: "ring", after: "unlock" };
      content.components.unshift({ ...sample("Visual:ring", ""), question_id: "ring" });
    }
    if (path.endsWith("hidden_question_appears")) part.children[1].conditional = { when: "answer1", op: "eq", value: "true" };
    if (path.endsWith("redraw")) {
      content.components.unshift(source("age", "NumberInputQuestion"));
      part.props[part.props.kind === "line" ? "end" : "start"] = { var: "answer:age" };
      part.props.fill.show = "number";
    }
    if (path === "continue_timing") {
      content.components.unshift({ type: "Stack", question_id: "deck", children: [label("Morning", "am"), label("Evening", "pm")],
        props: { dyn: { show_as: { mode: "slides", autoplay_s: 1 } } } });
    }
    if (path.endsWith("pause_for_popup")) quote.popups = {
      rules: [{ id: "pause", trigger: { kind: "manual" }, where: [], once: false, popup: popupId }],
    };
    if (path.endsWith("never_right_after")) {
      quote.popups.rules[0].once = false;
    }
    if (path.endsWith("existing_fields")) {
      const cell = value.plan[0].cells[0];
      cell.fields = [...field.map((name: string) => ({ name, source: { const: "Allowed" } })), { name: "city", source: { const: "Private" } }];
      quote.connectors = projected(owner, value);
    }
    if (interaction === "part-create-account") {
      content.components.push(label("Alongside", "beside"));
      if (path.endsWith("after_success")) quote.connectors = { app: { base_url: "https://catalogue.invalid" },
        m: { button_tapped: [{ c: "app", k: "set", v: [], r: { parts: ["next"] }, op: "set_password",
          f: [{ n: "password", s: { template: "{{v:p}}", spans: { p: { var: "answer:password" } } } }] }] } };
    }
    if (interaction === "part-exit-offer" && popupSection && path.endsWith("then_screen")) {
      const plans = sample("Checkout", "part-plan-cards");
      plans.question_id = "plans";
      plans.props.show = { plans: true, payment: false, summary: true };
      plans.props.price_shown = "total";
      content.components.unshift(plans);
    }
    if (owner === "quote-area:p13-paywall-checkout") {
      quote.popups = { rules: [{ id: "exit", trigger: { kind: "manual" }, where: [], once: false, popup: popupId }] };
      popup.components.push({ ...next, props: { label: "Claim", dyn: { button_action: { do: "price_list", list: "sale" } } } });
    }
    if (interaction === "part-addon-offer") {
      const final = { ...label("", "final"), props: { text: "Forecast {{v:n}}", dyn: { vars: { spans: { n: { var: "ready:final_predicted_value" } } } } } };
      section.receipt = final;
    }
    if (path === "screens") quote.variables = { timers: [{ id: "t1", start, seconds: 90 }] };
  }
  const sections: Data[] = [];
  const html: string[] = [];
  function add(id: string, record: Data, children: Data[], isPopup = false) {
    const view = visitor("section", { ...record, display_mode: isPopup ? "popup" : "screen", content_json: { components: children } });
    const i = sections.length;
    sections.push({ section_public_id: id, headline: record.headline_text ?? "Sample", ...view.data as Data });
    html.push('<section data-lg-section data-lg-section-id="' + id + '" data-lg-index="' + i + '"' + (i ? " hidden" : "") + '>' + view.html + '</section>');
  }
  if (path === "screens" && (field[0].back_button || field[0].stay)) {
    add(first, {}, [label("Intro", "intro"), next]);
    mode = "screens-back";
  }
  if (interaction === "part-addon-offer") {
    const buy = sample("Checkout", "");
    buy.question_id = "buy";
    add("lgs_01ARZ3NDEKTSV4RRFFQ69G5FAA", {}, [source("email", "EmailInputQuestion"), buy, next]);
  }
  if (interaction && path.endsWith("load_on_open")) add(target, {}, [label("Intro", "intro"), next]);
  add(start, section, content.components);
  add(other, {}, [label("Standard destination", "ordinary"), ...(path === "screens" ? [source("second")] : section.receipt ? [section.receipt] : []), next]);
  if (!(interaction && /never_right_after|load_on_open/.test(path)) && !path.endsWith("if_another_open") && popupId !== target && start !== target) add(target, {}, [label("Chosen destination", "chosen"), next]);
  add(end, {}, [label("Receipt", "receipt")]);
  if (quote.popups || popupSection || path.includes("popup")) add(popupId, popup, popup.components, true);
  if (path.endsWith("if_another_open") || (interaction && path.endsWith("never_right_after"))) add(target, {}, [label("Existing dialog", "prior")], true);
  const config = { quote_id: "quiz", funnel_id: "funnel", funnel_variant_id: "version", variant_label: "A",
    content_version: 1, section_order_hash: "catalogue", sections, dyn: { quote } } as unknown as LeadgenPublicConfig;
  if (interaction === "part-create-account") config.funnel_id = "lgf_01ARZ3NDEKTSV4RRFFQ69G5FAA" as LeadgenPublicConfig["funnel_id"];
  if (path === "props.vehicle_year_cards" || interaction === "part-car") config.vehicle = { snapshot: "2026-10-05", base: "/local-cars" };
  applyDynamicSectionRules(config.sections, config.dyn);
  const packs = packsFor(config);
  for (const url of Object.values(quote.flow ?? {})) {
    if (typeof url !== "string" || !url.startsWith("/lg/runtime/dyn/")) continue;
    const name = Object.keys(LG_DYN_PACKS).find(key => url.endsWith("/" + LG_DYN_PACKS[key]!.file));
    if (!name) throw Error("Unknown deferred pack");
    if (!packs.first.includes(name) && !packs.later.includes(name)) packs.later.push(name);
  }
  const urls = Object.fromEntries(Object.entries(LG_DYN_PACKS).filter(([key]) => key.startsWith("l10-") || !!interaction)
    .map(([key, pack]) => [key, "/lg/runtime/dyn/" + pack.file]));
  const full = interaction && /motion|create_account|photo|logo_photo|popup_sheet|screens/.test(path) || /slider_look|show_at_most/.test(path) || (path === "screens" && field[0].logo_align) || path === "counter.side" ||
    path === "counter.place" || path === "sections.count_current";
  return { interaction, html: full ? headerFrame(html.join(""), config, quote.progress) : html.join(""), full: !!full, urls, config, moment: value.plan?.[0]?.moment, names: ["engine", ...packs.first, ...packs.later], path: mode, popupId, popupSection: popupSection || path.includes("popup_sheet"), popupRule, target };
}
