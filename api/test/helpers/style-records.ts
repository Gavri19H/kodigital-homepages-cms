// Representative stored records, independent of the style selector catalogue.
// Select the actual variant that draws a feature, including mutually exclusive
// inputs such as uploaded pictures vs emoji, or tab vs arrow navigation.
import type { LeadgenComponentNode } from "../../src/public/leadgen/components/content-schema";
import type { StyleRow } from "../../src/admin/leadgen/inspector/style-matrix";
import { L2_VALID_TICK_TYPES } from "../../src/public/leadgen/dynamic/l2/shared/answer-label";
import { CHOICE_UNIT_OPTIONS } from "../../src/admin/leadgen/inspector/widgets/r6/p01-ids";
import { bindings, sample, parts, type Data } from "./catalogue-edits";

const art = "hero.webp";
const choice = { label: "Extra", value: "extra", analytics_id: "extra" };
const option = { title: "One", icon: { kind: "picture", media: art }, line: "About one" };
const spans = { spans: { n: { var: "ready:questions_answered" } } };
const navRoles = ["tab", "selectedTab", "arrow", "strip", "dots", "activeDot", "slide", "track"];
const containers = ["part-group", "part-grid", "part-columns", "part-card", "part-sticky", "part-slides", "part-foldout", "part-scratch"];
const older: Record<string, string> = {
  root: "HeaderBar", back: "BackButton", cta: "HeaderBar", logo: "HeaderLogo", brand: "HeaderLogo", secure: "SecureFormBadge",
  icon: "SuccessState", step: "StepIndicator", track: "ProgressBar", fill: "ProgressBar", label: "ProgressBar",
  footerLink: "FooterBar", footerText: "FooterBar", trust: "FooterBar", disclosure: "DisclosureLink", details: "DisclosureLink",
  panel: "BackgroundPanel", picture: "BackgroundPanel", heading: "SuccessState", message: "SuccessState", autoAdvance: "AutoAdvanceButton",
};
export function representative({ entry, role, family }: StyleRow): Data {
  let type = parts(entry, {})[0]!;
  if (entry === "part-older") type = older[role]!;
  if (entry === "part-trust" && ["logo", "title"].includes(role)) type = "LogoStrip";
  if (entry === "part-dropdown" && role === "search") type = "SearchableDropdownQuestion";
  if (entry === "part-choice" && role === "badge") type = "IconCardAnswerGrid";
  if (entry === "part-answers-table" && role === "badge") type = "IconCardAnswerGrid";
  if (entry === "part-car" && ["answerImage", "badge"].includes(role)) type = parts(entry, {}).find(key => key.startsWith("IconCardAnswerGrid"))!;
  const part = sample(type, entry);
  const p = part.props, dyn = p.dyn ??= {};
  // Media and other per-choice settings use the live make ID as their
  // key. A generic typed choice would miss every rendered vehicle card.
  if (entry === "part-car" && part.choices?.length) part.choices[0].value = "448";
  if (entry === "part-get-app") Object.assign(p, { app_store_rating: "4.7", open_link_text: "Open" });
  if (entry === "part-button") Object.assign(dyn, {
    button_look: { sub_line: "Ready" }, button_action: { do: "continue", icon: { name: "apple", place: "left" } },
  });
  if (entry === "part-answer-toast") {
    dyn.after_answer = { then: "message_stay", icon: "tick", messages: { option_1: { text: "Done" } } };
  }
  if (["part-headline", "part-subheadline", "part-text", "part-legal"].includes(entry)) {
    p.text = role === "link" ? "Read" : "Read “Sample” 12\nDetails";
    if (role === "emphasis") dyn.highlight = { words: ["Read"] };
    if (role === "link" && part.type === "TextBlock") dyn.linked_words = { links: [{ words: "Read", url: "/details" }] };
    if (role === "eyebrow") p.role = "category_label";
    if (role === "value" && entry === "part-text") { p.text = "Total {{v:n}}"; dyn.vars = spans; }
  }
  if (entry === "part-highlight") Object.assign(p, {
    label: "Items", small_line: "Total", look: "number_and_tiles",
    tiles_under_number: [{ label: "First", value: "25" }, { label: "Last", value: "75" }]
  });
  if (entry === "part-iconlist") dyn.icon_list = { items: [option, { title: "Two", icon: { kind: "emoji", emoji: "⭐" } }] };
  if (type === "LogoStrip") { p.logos = [{ mediaId: art, alt: "Sample" }]; dyn.trust_look = { logos_title: "Partners" }; }
  if (entry === "part-divider") dyn.divider_look = { word_middle_line: "or" };
  if (entry === "part-picture" && role === "caption") { delete p.logoMediaId; p.source = "auto_logo"; p.siteName = "Sample"; }
  if (entry === "part-older") Object.assign(p, {
    siteName: "Sample", logoUrl: role === "logo" ? "/sample.svg" : undefined, heading: "Complete", message: "Finished",
    cta: { label: "Start", href: "/start" }, label: "Step 1", imageMediaId: art, legalHtml: "Terms", trustMessages: ["Secure"], text: "More", links: [{ label: "Terms", href: "/terms" }],
  });
  if (family === "answers-fields") {
    if (role === "label") p.label = "Question";
    if (role === "help") p.helper = "Hint";
    if (role === "icon") {
      if (entry === "part-name") p.firstIcon = "shield";
      else if (entry === "part-amount") dyn.field_appearance = { icon: "star" };
      else p.icon = "shield";
    }
    if (role === "valid" && !["part-number", "part-date", "part-dropdown", "part-address", "part-car"].includes(entry)) dyn.answer_motion = { valid: "tick_appears" };
    if (role === "secondary") {
      if (entry === "part-car") dyn.choice_look = { car_look: "list_circles", subtitles: true };
      else if (type === "ButtonAnswerGroup") dyn.choice_look = { look: "list_circles", subtitles: true };
      else part.choices[0].description = "More";
      part.choices[0].subtitle = "Details";
    }
    if (role === "badge") part.choices[0].badge = "Best";
    if (role === "marker") p.selected_marker = "mark";
    if ((role === "other" || role === "otherList") && entry !== "part-multi-select") p.other = { enabled: true, label: "More", choices: [choice] };
    if (role === "answerImage" || role === "answerIcon") {
      const key = entry === "part-yes-no" ? "true" : entry === "part-car" ? "448" : "option_1";
      dyn.answer_media = {
        place: "right", size: "m", items: {
          [key]: role === "answerImage" ? { ...option.icon, alt: "Art" } : { kind: "icon", icon: "signal-3" },
        }
      };
    }
    if (["unit", "pickedUnit", "units"].includes(role) && entry !== "part-number") {
      dyn.choice_units = { pair: "kg_lbs", start: "a", labels: {}, switch_place: "above_answers" };
    }
    if (entry === "part-number") {
      if (["unit", "pickedUnit", "units", "suffix"].includes(role)) dyn.units = { pair: "cm_ftin", start: "a" };
      if (role === "live") dyn.live_value = true;
    }
    if (entry === "part-slider") {
      p.step = 1;
      if (role === "field" || role === "bubble") p.slider_type = "from_to";
      if (role === "track" || role === "fill") p.slider_type = "radial";
      if (role === "stepper") p.slider_type = "stepper";
    }
    if (entry === "part-date" && ["option", "skip"].includes(role)) dyn.date_look = { look: "calendar_on_page", add_no_specific: true };
    if (role === "country") dyn.phone_country = {
      country: {
        picker: "flag_and_code", countries_offered:
          [{ iso: "US", pattern: "nanp" }, { iso: "CA", pattern: "nanp" }]
      }
    };
    if (entry === "part-tick-box") {
      p.yesLabel = "Terms";
      if (role === "link") dyn.linked_words = { links: [{ words: "Terms", url: "/terms" }] };
    }
    if (entry === "part-free-text" && role === "reveal") Object.assign(dyn, { hidden_typing: { show_hide: true }, secret: true });
    if (entry === "part-question-group" && role === "field") {
      part.children[0] = { ...sample("EmailInputQuestion", "part-email"), question_id: "child1" };
    }
    if (entry === "part-contact" || entry === "part-question-group") {
      delete p.label; delete p.helper; delete p.icon;
      const kid = part.children[1];
      kid.props = { ...kid.props, label: "Name", helper: "Hint", ...(entry === "part-contact" && { icon: "shield" }) };
      if (role === "valid") kid.props.dyn = { answer_motion: { valid: "tick_appears" } };
      delete dyn.answer_motion;
    }
  }
  if (containers.includes(entry)) {
    delete dyn.scratch;
    if (role === "toggle" || role === "body") {
      dyn.show_as = { mode: "collapsible", opening: "instant" };
      part.children = [{ type: "Stack", question_id: "item", children: part.children }];
    }
    if (role === "cover" || role === "hint" || entry === "part-scratch") {
      dyn.scratch = { cover: "picture", text: "Reveal", hint: true };
      part.children.push({ ...sample("ImageBlock", "part-picture"), question_id: "photo" });
    }
    if (role.startsWith("rank")) {
      dyn.limit = { ranked: true, bar_behind_label: true };
      part.children[0].props = { role: "body", text: "50%" };
      part.children[1].props = { role: "body", text: "{{v:n}}", dyn: { vars: spans } };
    }
  }
  if (entry === "part-loading-steps") {
    p.steps = ["⭐ First", "Second"];
    if (role === "complete") p.fill.seconds = 0.5;
    p.look = "bar_under_label";
    p.fill.messages = ["Please wait"];
  }
  if (part.type === "Visual") {
    Object.assign(p.fill, { show: "percent", messages: ["Working"] });
    if (p.kind === "ring") p.ring = {
      look: "dot", word: "Done", pulse_tick: "tick_replaces_number",
      ...(role === "picture" ? { picture: art } : { emoji: "⭐" })
    };
    if (role === "caption") dyn.chart = { ring_caption: "Loading" };
    if (role === "goal" || role === "halo") dyn.chart = { line_end_colour: "accent" };
    if (p.kind === "line") {
      Object.assign(p, { axis_ticks: { weeks: true }, grid_lines: "dashed", note_under_chart: "Note" });
      Object.assign(p.line, {
        point_labels: "bubble", area: true, side_label: "Side", travelling_dot: true,
        running_value: true, zone: { after: 2, label: "Zone" }, callout: { point: "end", text: "Goal" }
      });
    }
    if (p.kind === "bars") { p.bars.items[0].icon = "apple"; p.bars.icon = "circle"; p.bars.tick = true; }
    if (p.kind === "cycle") Object.assign(p.cycle, { word_middle: "Centre", arrows: true });
    if (p.kind === "scale") {
      Object.assign(p, { grid_lines_behind: "dashed", title: "Title" });
      if (role === "remainder") p.max.num = 120;
      Object.assign(p.scale, {
        show_title_page: true, track: "blocks", numbers_under_zone: true, reference_mark: "Example",
        zone_messages: [{ zone: 0, message: "First\nDetails" }, { zone: 1, message: "Last\nDetails" }]
      });
    }
  }
  if (entry === "part-rating") {
    if (role.startsWith("badge")) { p.show = "store_badges"; p.store_badges = [{ store: "app_store", score: "4.7" }]; }
    if (["leaves", "branch", "laurel"].includes(role)) { p.show = "laurel"; p.laurel_badge_text = "Best"; }
    if (["avatar", "portrait"].includes(role)) { p.show = "avatar"; p.avatar = { picture: art }; }
    p.score = "4.5"; p.stars = 4.5;
    p.line_under_stars = "Good";
  }
  if (entry === "part-reviews") {
    Object.assign(p, { fields: ["stars", "text", "name", "photo_letter", "country", "date", "verified_tag"], long_text: "more" });
    Object.assign(p.reviews[0], { stars: 4.5, country: "US", date: "Today", verified: true, photo: art, text: "Good review. ".repeat(32) });
    p.reviews.push({ stars: 4, name: "R", text: "Great" });
  }
  if (entry === "part-in-page-progress") {
    p.current = 2;
    if (role === "word") Object.assign(p, { look: "down_page", step_texts: ["First", "Last"] });
    if (role === "track" || role === "fill") { p.look = "bar"; delete dyn.limit; }
  }
  if (entry === "part-story") {
    p.slides[0].picture = art;
    p.story_bars = true;
    if (role === "logo") p.logo_photo_slides = "shown";
  }
  if ((containers.includes(entry) || entry === "part-reviews" || entry === "part-story") && navRoles.includes(role)) {
    if (entry === "part-reviews") p.layout = "carousel";
    const nav = role === "tab" || role === "selectedTab" ? "tabs" : role === "arrow" ? "arrows" : "dots";
    dyn.show_as = { mode: "slides", nav, ...(nav === "tabs" && { labels: ["One", "Two"] }) };
  }
  if (entry === "part-plan-stages") {
    p.tabs_look = ["dot", "activeDot"].includes(role) ? "dots" : "numbers";
    p.stages[0].picture = art;
    p.small_bar_fills = true;
    p.next_label = "Next";
  }
  if (entry === "part-beforeafter") Object.assign(dyn.compare, {
    left_label: "Before", right_label: "After",
    left_caption: "First", right_caption: "Second", left_chips: ["One"],
    rows_under_pictures: [{ label: "Level", left: 1, right: 4, shown_as: "level_bars" }]
  });
  if (entry === "part-table") p.heading_row = true;
  if (entry === "part-table") p.rows.push([{ text: "Last" }, { text: "Two" }]);
  if (entry === "part-timer") { dyn.timer_face = { before: "Ends", under: "Left" }; if (role === "slot") p.digits_change = "flip"; }
  if (entry === "part-timer") p.digits_look = ["track", "fill"].includes(role) ? "bar_empties" : "flip_cards";
  if (part.type === "Checkout") {
    const addon = entry === "part-addon-offer";
    p.plans_look = role === "panel" ? "tabs" : ["radio", "selectedRadio"].includes(role) ? "list" : "cards";
    p.items = { four_week: { heading: "Plan", note: "Details", badge: "Offer", media: "hero.webp", media_alt: "Cover" } };
    p.most_popular = "four_week";
    if (role === "cents") p.plan_cards_look = { price_look: "big_digits_small_cents" };
    if (role === "renewal") p.plan_cards_look = { line_under_button: "Renews at {renews_at}" };
    if (addon) {
      p.addon_look = { steps_shown: "shown", under_button: "Details" };
      if (role === "terms") p.pay_look = { legal_line_above: "Terms" };
    }
    // A saved checkout can switch to an add-on while retaining its buy
    // settings. Include them even on the negative summary/assurance probes.
    if (entry === "part-checkout" || addon) {
      p.show.summary = true;
      p.show.guarantee = true;
      p.texts = { guarantee: "Guarantee" };
      p.pay_look = { secure_line: "Secure", legal_line_above: "Terms" };
    }
  }
  return part;
}

export function exitPlan() {
  const plan = sample("Checkout", "part-plan-cards");
  plan.props.show.payment = false;
  plan.props.summary_look = { show_old_new: true };
  return plan as LeadgenComponentNode;
}

// Start with unstyled catalogue parts. Exercise option states independently
// of the style edit, including a saved look on a control that is now off.
export function fieldVariants(row: StyleRow) {
  const cases: { mode: string; record: Data; count: number }[] = [];
  if (row.role === "valid" && row.owner === "part") {
    const entry = row.entry === "part-contact" ? "part-email" : row.entry;
    const binding = bindings[entry + "/animation/when-the-answer-is-valid"];
    if (binding?.kind !== "scalar" || !binding.valueMap) throw Error("Missing valid choices " + entry);
    for (const valid of [undefined, ...binding.valueMap.map(option => option.stored)]) {
      const record = representative(row);
      const field = row.entry === "part-contact" ? record.children[1] : record;
      if (!L2_VALID_TICK_TYPES.includes(field.type)) throw Error("Not a valid-tick input");
      const dyn = field.props.dyn;
      if (valid) dyn.answer_motion = { valid };
      else delete dyn.answer_motion;
      cases.push({ mode: String(valid ?? "unset"), record,
        count: !valid || valid === "none" ? 0 : field.type === "NameFieldsGroup" ? 2 : 1 });
    }
  }
  if (row.family === "answers-fields" && ["units", "unit", "pickedUnit"].includes(row.role)) {
    const number = row.entry === "part-number";
    const key = number ? "units" : "choice_units";
    const plain = representative(row);
    delete plain.props.dyn[key];
    cases.push({ mode: "unset", record: plain, count: 0 });
    for (const pair of ["kg_lbs", "cm_ftin", "custom"] as const) {
      for (const switch_look of [undefined, ...Object.values(CHOICE_UNIT_OPTIONS["unit-switch-on-the-page"].labels)]) {
        const record = representative(row);
        const alternate = switch_look === "text_links";
        record.props.dyn[key] = {
          pair, start: alternate ? "b" : "a", switch_look,
          ...(pair === "custom" && { custom: { a: "km", b: "mi", ...(number && { factor: 0.621371 }) } }),
          ...(!number && { labels: {}, switch_place: alternate ? "under_headline" : "above_answers" }),
        };
        cases.push({ mode: pair + "/" + (switch_look ?? "default"), record, count: switch_look === "hidden" ? 0 : 1 });
      }
    }
  }
  return cases;
}
