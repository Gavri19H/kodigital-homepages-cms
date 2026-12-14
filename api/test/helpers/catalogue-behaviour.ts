import { expect } from "vitest";
import { get, type Data } from "./catalogue-edits";
import type { openVisitorBrowser } from "./catalogue-browser";
import type { Scenario } from "./catalogue-scenario";

type Browser = Awaited<ReturnType<typeof openVisitorBrowser>>;
type Trace = Awaited<ReturnType<Browser["compare"]>>;

// Each check names its interaction and its observable. A new edit cannot
// pass just because it happens to change something else on the page.
export function behaviour(test: Scenario, trace: Trace): string | undefined {
  const { destination: p, record } = test;
  const value = get(record, p);
  const { control, edited } = trace;
  const before = control as Data, after = edited as Data;
  function changed(step: string, effect: string) {
    expect(after[step][effect], step + " / " + effect).not.toEqual(before[step][effect]);
    return step + " / " + effect;
  }
  function check(step: string, effect: string, expected: unknown) {
    expect(after[step][effect], step + " / " + effect).toEqual(expected);
    return changed(step, effect);
  }
  function text(step: string, copy: string) {
    expect(after[step].text).toContain(copy);
    return changed(step, "text");
  }
  function dialog(step: string, label = "Special offer") {
    expect(after[step].dialog).toEqual([expect.stringContaining(label)]);
    return changed(step, "dialog");
  }
  const entered = after.enter, answer = after.answer;
  if (p.startsWith("choices.0.") && (test.key === "IconCardAnswerGrid" || test.key === "ImageCardAnswerGrid")) {
    const selected = (trace: Data) => JSON.parse(trace.answer.answer)[record.internal_field];
    const first = record.choices[0];
    if (p === "choices.0.disabled") {
      expect(selected(before)).toBe(first.value);
      expect(selected(after)).toBeUndefined();
      return changed("answer", "answer");
    }
    if (p === "choices.0.image_alt" && test.key === "ImageCardAnswerGrid") {
      expect(entered.media[0][1]).toBe(value);
      expect(selected(after)).toBe(first.value);
      return changed("enter", "media");
    }
    if (p === "choices.0.aria_label") {
      expect(entered.choiceNames[0]).toBe(value);
      expect(selected(after)).toBe(first.value);
      return changed("enter", "choiceNames");
    }
    if (p === "choices.0.icon" && value === "check") {
      expect(entered.cardIcon[0]).toBe("M5 12l5 5l10 -10");
      expect(selected(after)).toBe(first.value);
      return changed("enter", "cardIcon");
    }
    if (["choices.0.title", "choices.0.description", "choices.0.badge"].includes(p)) {
      expect(selected(after)).toBe(first.value);
      return text("enter", value);
    }
  }
  switch (p) {
    case "question_key": return check("scroll", "reports", [value]);
    case "props.dyn.over_picture.place": return check("enter", "overlay", [["center", "rgba(0, 0, 0, 0)"]]);
    case "props.dyn.over_picture.backing": return check("enter", "overlay", [["start", "rgb(221, 221, 221)"]]);
    case "props.dyn.choice_units.follow":
      expect(answer.text).toContain("Other miles");
      return text("answer", "Ten miles");
    case "props.dyn.choice_units.b_countries": return text("enter", "Ten miles");
    case "props.dyn.choice_units.switch_place":
      expect(entered.text).toMatch(/miles\s*Choose one/);
      return changed("enter", "text");
    case "props.dyn.live_line.live_line_under.shows":
      expect(before.answer.text).toContain("Measured");
      expect(answer.text).not.toContain("Measured");
      expect(after.early.text).toContain("Measured");
      return changed("answer", "text");
    case "props.dyn.live_line.live_line_under.title": case "props.dyn.live_line.live_line_under.line":
      expect(entered.text).not.toContain(value);
      return text("answer", value);
    case "props.order":
      expect(entered.text.indexOf("Review 4")).toBeLessThan(entered.text.indexOf("Review text"));
      return changed("enter", "text");
    case "props.dyn.after_answer":
      if (value.then === "popup") return dialog("answer");
      if (value.then === "go_to") return check(answer.screen === 2 ? "answer" : "continue", "screen", 2);
      if (value.then === "move_after") {
        expect(after.middle.screen).toBe(0);
        return check("late", "screen", 1);
      }
      if (value.message_valid) return text("answer", value.message_valid.text);
      return;
    case "props.dyn.after_answer.popup_for":
      expect(before.answer.dialog[0]).toContain("Special offer");
      return check("answer", "dialog", []);
    case "content.components.0.props.dyn.hidden_typing.min_length":
      return text("submit", "Use at least " + value + " characters.");
    case "content.components.1.props.dyn.tick_box.must_tick":
      expect(before.submit.feedback).toContain("Please tick the box to continue.");
      expect(after.submit.feedback).not.toContain("Please tick the box to continue.");
      return changed("submit", "feedback");
    case "props.dyn.tick_box.must_tick": return check("submit", "screen", 1);
    case "props.requiredWhen":
      expect(before.submit.screen).toBe(1);
      return check("submit", "screen", 0);
    case "props.dyn.email_check.blocked_domains": case "props.pattern": case "props.pattern_preset":
      expect(before.submit.screen).toBe(1);
      return check("submit", "screen", 0);
    case "props.dyn.hidden_typing":
      expect(after.submit.answer).toBe("{}");
      if (value.short_text || value.mismatch_text) return text("submit", value.short_text ?? value.mismatch_text);
      return check("submit", "screen", 0);
    case "props.error_text": case "props.dyn.messages.if_not_answered": case "props.dyn.tick_box.must_tick_text":
      expect(after.submit.screen).toBe(0);
      expect(after.submit.feedback).toContain(value);
      return changed("submit", "feedback");
    case "conditional": {
      const metric = before.enter.text === entered.text ? "inputs" : "text";
      expect(after.condition[metric]).toEqual(before.condition[metric]);
      return changed("enter", metric);
    }
    case "props.dyn.answer_motion.wrong":
      expect(before.submit.animation.length).toBeGreaterThan(after.submit.animation.length);
      return changed("submit", "animation");
    case "props.dyn.answer_motion.valid": expect(before.answer.ticks).toBe(1); return check("answer", "ticks", 0);
    case "props.dyn.linked_words": return check("enter", "links", [["Sample", "https://catalogue.invalid/docs"]]);
    case "props.defaultValue": expect(JSON.parse(entered.answer).field_conformance).toEqual(value); return changed("enter", "answer");
    case "props.dyn.only_this": expect(JSON.parse(answer.answer).field_conformance).toEqual(["option_1"]); return changed("answer", "answer");
    case "props.dyn.phone_country.country.starts_in": expect(entered.inputs[0][0]).toBe("US"); return changed("enter", "inputs");
    case "props.dyn.date_look.default_weeks":
      expect(JSON.parse(entered.answer).field_conformance).toMatch(/^\d{4}-\d\d-\d\d$/);
      return changed("enter", "answer");
    case "props.dyn.answer_order.keep_special_last":
      expect(before.enter.text).toMatch(/Option 1\s*Other option/);
      expect(entered.text).toMatch(/Other option\s*Spare 2/);
      return changed("enter", "text");
    case "props.dyn.live_line.live_line_under.band":
      expect(before.answer.text).toContain("Measured 11");
      return text("answer", "Measured 42");
    case "props.minLabel": case "props.maxLabel": return text("enter", value);
    case "props.dyn.slider_look.value_shown": {
      const distance = (at: Data) => Math.abs(at.bubble[0][0] - at.bubble[0][1]);
      expect(distance(answer)).toBeLessThan(15);
      expect(distance(before.answer)).toBeGreaterThan(30);
      return changed("answer", "bubble");
    }
    case "props.dyn.slider_look.track_thickness":
      expect(before.answer.slider[0][1]).toBe(8);
      return check("answer", "slider", [["4px", 4]]);
    case "props.dyn.date_look.date_order":
      return check("enter", "dateOrder", [["Month", "Month"], ["Day", "Day"], ["Year", "Year"]]);
    case "props.vehicle_year_cards":
      expect(answer.requests).toEqual(["/local-cars/2026-10-05/makes/448"]);
      expect(before.answer.text).toContain("20262025Older year");
      return text("answer", "20262025202420232022Older year");
    case "props.vehicle_featured_makes":
      expect(entered.text).not.toContain("Toyota");
      return text("enter", "HondaOther make");
    case "props.dyn.compare.start":
      expect(entered.handle[0][0]).toBe(String(value));
      return changed("enter", "handle");
    case "props.dyn.compare.handle_colour":
      expect(entered.handle[0][1]).toBe("rgb(255, 0, 0)");
      return changed("enter", "handle");
    case "props.dyn.compare.handle_hint":
      expect(entered.animation).toContainEqual(["lg-compare-handle-hint", 1300, 0]);
      expect(answer.handle[0][0]).toBe("55");
      expect(answer.animation).toEqual([]);
      return changed("enter", "animation");
    case "props.done_steps":
      expect(before.enter.text).toContain("✓");
      expect(entered.text).toMatch(/1\s+First/);
      return changed("enter", "text");
    case "props.bar_ends": case "props.bar_end_colour":
      expect(after.middle.bars[0][2]).toBeGreaterThan(0);
      if (p === "props.bar_ends") expect(after.middle.bars[0][0]).toBe("0px");
      else expect(after.middle.bars[0][1]).toContain("rgb(255, 0, 0)");
      return changed("middle", "bars");
    case "props.dyn.slider_look.number_format":
      expect(before.answer.text).toContain("$3,500.00");
      expect(answer.text).not.toContain("$");
      return text("answer", "3,500");
    case "props.dyn.slider_look.while_dragging":
      expect(after.drag.animation).toContainEqual(["l1-slider-grow", expect.any(Number), 0]);
      expect(answer.animation).toEqual([]);
      return changed("drag", "animation");
    case "props.vehicle_other_label": case "choices.0.subtitle": return text("enter", value);
    case "props.dyn.chart.bar_answer": case "props.bars.sort":
      expect(JSON.parse(answer.answer).habits).toEqual(["option_2", "option_1"]);
      expect(answer.text).toMatch(/Item 1\s+7\s+Progress\s+50/);
      expect(answer.text).not.toContain("Item 2");
      return changed("answer", "text");
    case "props.dyn.chart.bar_min": case "props.dyn.chart.bar_max":
      expect(before.enter.text).not.toContain("Item 7");
      return text("enter", "Item 7");
    case "props.dyn.chart.bar_gap":
      expect(before.late.text).toMatch(/Item 1\s+7/);
      expect(after.late.text).toMatch(/Item 1\s+6/);
      expect(after.finish.text).toMatch(/Item 1\s+7/);
      return changed("late", "text");
    case "props.show_at_most":
      expect(before.enter.text).toContain("Review 9");
      expect(entered.text).not.toContain("Review 8");
      return text("enter", "Review 7");
    case "props.dyn.answer_order":
      expect(entered.text.indexOf("Option 2")).toBeLessThan(entered.text.indexOf("Option 1"));
      return changed("enter", "text");
    case "props.dyn.vars":
      if (["part-rating", "part-timer", "part-scratch"].includes(test.id.split("/")[0]!)) return;
      if (value.spans.s1.var === "ready:today") expect(answer.text).toMatch(/Weight\s+\d{4}-\d\d-\d\d/);
      else expect(answer.text).toMatch(/Weight\s+72\.0/);
      return changed("answer", "text");
    case "dyn.vars_section":
      if (value.spans.a?.when_empty) return text("enter", "Unknown");
      return text("answer", "Age 24");
    case "props.dyn.compare.spans": return text("answer", "24");
    case "props.dyn.picture.picture_changes": case "props.dyn.picture.per_answer":
      expect(answer.media).toContainEqual([expect.stringContaining("run.webp"), "Run"]);
      return changed("answer", "media");
    case "props.dyn.clamp": return text("enter", "... more");
    case "props.dyn.count_up.from": return text("enter", "4 of 4");
    case "props.dyn.count_up.in_turn": expect(entered.text).not.toContain("of 0"); return changed("enter", "text");
    case "props.dyn.count_up.seconds": case "props.dyn.count_up.speed": case "props.dyn.count_up":
      expect(after.finish.text).toBe(before.finish.text);
      return changed("early", "text");
    case "props.dyn.limit.tap_order":
      expect(JSON.parse(answer.answer).activities).toEqual(["option_2", "option_1"]);
      expect(answer.text).toMatch(/Child 2\s+Child 1/);
      return changed("answer", "text");
    case "props.dyn.limit.min": case "props.dyn.limit.max":
      expect(entered.text).not.toContain("Item 8");
      return text("enter", "Item 7");
    case "props.dyn.limit.gap_s":
      if (record.type === "InPageProgress") return;
      expect(after.late.text).toContain("Item 2");
      expect(after.middle.text).not.toContain("Item 2");
      return changed("middle", "text");
    case "props.dyn.show_as.last_label": return text("continue", value);
    case "props.dyn.show_as.pause_while_touched":
      expect(after.late.text).toBe(entered.text);
      return text("late", record.type === "Reviews" ? "Review text" : "Child 1");
    case "props.dyn.show_as.single_open": return text("answer", "Child 2");
    case "props.dyn.show_as.opening": return check("answer", "animation", []);
    case "props.dyn.show_as.continue_through": return check("continue", "screen", 0);
    case "props.dyn.show_as.times": return text("middle", "Child 2");
    case "props.dyn.show_as.autoplay_s":
      if (record.type === "Reviews") {
        expect(after.late.text).toContain("Review text");
        return text("finish", "Review 1");
      }
      return text("auto", "Child 2");
    case "props.dyn.scratch.reveal_at_percent":
      expect(before.scratched.covers).toBe(1);
      return check("scratched", "covers", 0);
    case "props.dyn.scratch.on_reveal":
      expect(before.early.text).toContain("$5.00");
      return text("early", "$1.23");
    case "props.dyn.scratch.cover": {
      const colours: Data = { brand_secondary: 0xff008000, success: 0xff00ff00, error: 0xff0000ff };
      expect(entered.cover[0][0][0]).toBe(colours[value]);
      return changed("enter", "cover");
    }
    case "props.dyn.scratch.cover_pattern": return changed("enter", "cover");
    case "props.dyn.scratch.confetti":
      expect(after.reveal.animation).toContainEqual(["lg-scratch-bit", 1200, 0]);
      return changed("reveal", "animation");
    case "props.dyn.scratch.gift_appears":
      expect(after.reveal.animation).toContainEqual(["lg-scratch-fade", 300, 0]);
      return changed("reveal", "animation");
    case "props.dyn.scratch.saved_as": return check("reveal", "answer", JSON.stringify({ [value]: true }));
    case "props.dyn.scratch_stars": return text("reveal", "★");
    case "props.dyn.scratch.popup": return dialog("early");
    case "props.dyn.timer_end.action": case "props.dyn.timer_end.screen": return check("finish", "screen", 2);
    case "props.dyn.timer_end.message": return text("finish", value);
    case "props.tick_appears": expect(after.finish.animation.length).toBeGreaterThan(0); return changed("finish", "animation");
    case "props.fill.seconds": case "props.fill.curve": case "props.dyn.chart.bar_grow": case "props.dyn.chart.bar_seconds":
      // Compare the painted frame at 10 ms: width, stroke offset or translation.
      expect(answer.visual.some((style: string[], i: number) => [0,6,8].some(k => style[k] !== before.answer.visual[i]?.[k]))).toBe(true);
      return changed("answer", "visual");
    case "props.line.points_appear": expect(after.early.text).not.toContain("100"); return changed("early", "text");
    case "props.dyn.chart.running_hide_s": expect(after.middle.text).not.toContain("100"); return changed("middle", "text");
    case "props.cycle.reveal": return text("answer", "Finish");
    case "props.text_comes": case "dyn.create_account.enter": case "dyn.create_account.loop": return changed("enter", "animation");
    case "dyn.create_account.delay_s":
      expect(entered.animation.some((a: number[]) => a[2] === 1000)).toBe(true);
      return changed("enter", "animation");
    case "continue_timing": case "continue_timing.until":
      if (record.continue_timing.mode === "slides") return;
      if (p.endsWith("until")) expect(entered.text).not.toContain("Continue");
      else expect(entered.inputs.at(-1)[2]).toBe(true);
      expect(after.finish.text).toContain("Continue");
      expect(after.finish.inputs.at(-1)[2]).toBe(false);
      return changed("enter", "inputs");
    case "dyn.popup_part.go_to": return check("closed", "screen", 2);
    case "dyn.popup_sheet.exit_ms": return check("claim", "dialog", []);
    case "dyn.popup_sheet.backdrop_ms": case "dyn.popup_sheet.enter_ms":
      expect(after.open.animation.some((a: number[]) => a[1] === value)).toBe(true);
      return changed("open", "animation");
    case "rule.trigger": case "rules.0.trigger":
      if (value.kind === "time_on_screen") {
        expect(after["before timeout"].dialog).toEqual([]);
        return dialog("timeout");
      }
      if (value.kind === "back_press") return dialog("back");
      return dialog("after answer");
    case "rule.show_when": case "rules.0.show_when":
      expect(after["pointer exit"].dialog[0]).toContain("Special offer");
      return check("before answer", "dialog", []);
    case "rule.once": case "rules.0.once":
      expect(after["after answer"].dialog[0]).toContain("Special offer");
      return value ? check("repeat", "dialog", []) : dialog("repeat");
    case "rule.if_another_open": case "rules.0.if_another_open":
      expect(after["before answer"].dialog[0]).toContain("Existing dialog");
      return dialog("after answer", value === "replace" ? "Special offer" : "Existing dialog");
    case "rule.panel": case "rules.0.panel":
      expect(after["pointer exit"].panel[0][2]).toBe(value === "page_background" ? "rgb(255, 255, 255)" : "rgb(128, 0, 128)");
      return changed("pointer exit", "panel");
    case "rule.shape": case "rules.0.shape":
      if (value === "toast") return check("pointer exit", "dialog", ["Special offer"]);
      return changed("pointer exit", "animation");
    case "rules.0.where": return check("pointer exit", "dialog", []);
    case "calcs.0.tree": {
      if (value.op === "if") {
        expect(entered.text).toContain("Result " + value.args[1].num);
        return text("answer", "Result " + value.args[0].num);
      }
      if (value.lookup) {
        expect(entered.text).toContain("Result " + value.lookup.when_empty);
        return text("answer", "Result " + value.lookup.words.community);
      }
      return text("answer", "Result " + value.args[0].num.toFixed(value.digits));
    }
    case "timers.0.seconds": return text("enter", "Left " + value);
    case "timers.0.start": return text("late", "Left 64");
    case "timers.0.at_zero": expect(after.expired.text).not.toContain("Left 0"); return changed("expired", "text");
    case "show_when": return check("enter", "screen", 1);
    case "report_name": return text("enter", value);
    case "counter.place":
      expect(before.enter.counter).toEqual([]);
      return text("enter", "Step 1 of 4");
    case "counter.side":
      expect(entered.counter[0][0]).toBe("Step 1 of 4");
      expect(entered.counter[0][1]).toBeLessThan(before.enter.counter[0][1]);
      return changed("enter", "counter");
    case "sections.count_current":
      expect(before.enter.progress.at(-1)[0]).toBe("1");
      expect(entered.progress.at(-1)[0]).toBe("0");
      return changed("enter", "progress");
    case "counter.total": return changed("enter", "text");
    case "remember": case "remember.days":
      expect(before.advance.screen).toBe(1);
      expect(after.advance.screen).toBe(1);
      expect(before.returning).toMatchObject({ screen: 0, answer: "{}" });
      expect(JSON.parse(after.returning.answer)).toEqual({ motivation: "community" });
      return check("returning", "screen", 1);
    case "ads":
      expect(entered.text).toContain("Visit discovery");
      expect(after.expired.text).not.toContain("discovery");
      return text("retained", "Visit discovery");
    case "codes": return text("enter", "Visit SAMPLE");
    case "test_all":
      expect(before.enter.text).toContain("Visit false");
      return text("enter", "Visit true");
    case "screens": {
      const screen = value[0];
      if (screen.logo_align) return check("enter", "logo", ["flex-end"]);
      if (screen.stay) {
        expect(before.back.screen).toBe(0);
        expect(entered.backVisible).toBe(0);
        return check("back", "screen", 1);
      }
      if (screen.quiz_end) return check("continue", "requests", ["quote_completed/quiz"]);
      if (screen.back_button) return check("enter", "backVisible", 0);
      if (screen.background) {
        expect(entered.pageBackground).toContain("rgb(128, 0, 128)");
        return changed("enter", "pageBackground");
      }
      if (screen.address) return check("enter", "address", "?screen=profile");
      if (screen.show_when) return check("enter", "screen", 1);
      if (screen.back) return check("back", "screen", 1);
      if (screen.report_name) return text("enter", screen.report_name);
      if (screen.counter_number) return text("enter", "Step 4 of 4");
      if (screen.logo || screen.header) { expect(entered.text).not.toContain("Logo"); return changed("enter", "text"); }
      return;
    }
    case "props.plan_cards_look.tap_action": return check("pay", "focusPayment", true);
    case "props.texts.sign_in": return text("pay", value);
    case "props.pay_look.messages_show":
      expect(after["payment result"].text).toMatch(/declined[\s\S]*Card entry/);
      return changed("payment result", "text");
    case "props.pay_look.wallet_buttons":
      expect(entered.text).toMatch(/Card entry\s+Wallet entry/);
      return changed("enter", "text");
    case "props.pay_look.payment_method_picked":
      expect(entered.text).not.toContain("Card entry");
      return text("enter", "Wallet entry");
    case "props.pay_look.card_brand_logos":
      expect(before.enter.text).toContain("VISA");
      expect(entered.text).not.toContain("VISA");
      return changed("enter", "text");
    case "props.pay_look.pay_button":
      expect(entered.payment.at(-1)[4]).toBe("18px");
      return changed("enter", "payment");
    case "props.pay_look.while_paying":
      expect(after.pay.payment[0][3]).toBe("0.6");
      return changed("pay", "payment");
    case "props.pay_look.card_fields":
      expect(entered.requests).toContain("card/stripe");
      return changed("enter", "requests");
    case "props.pay_look.legal_line_above": case "props.texts.pay": return text("enter", value);
    case "props.texts.processing": return text("pay", value);
    case "props.texts.declined": return text("payment result", value);
    case "props.after_payment.after_payment_go":
      expect(after["payment result"].requests).toContain("/lg/dyn/pay/stripe/finalize");
      expect(after["payment result"].text).toContain("Receipt");
      return check("payment result", "screen", 3);
    case "props.source": return check("enter", "requests", [value.offer ?? value.auction]);
    case "props.picked_first_by_variant": return text("enter", "monthly");
    case "props.plan_cards_look.plan_picked":
      expect(answer.animation).toContainEqual(["l9-plan-glow", 320, 0]);
      return changed("answer", "animation");
    case "props.show_day_total": case "props.only_on_discount": return text("enter", "Total per day");
    case "props.show_save_line": expect(entered.text).not.toContain("You save"); return changed("enter", "text");
    case "props.texts.total": case "props.texts.discount_line": case "props.texts.save_line": case "props.texts.day_total":
    case "props.texts.guarantee": case "props.texts.load_error": case "props.texts.no_offer": return text("enter", value);
    case "connectors.0.facebook.browser":
      expect(before.excluded.requests).toContainEqual(expect.stringMatching(/^fb\/trackSingle/));
      return check("excluded", "requests", ["purchase/selected"]);
    case "connectors.0.google_ads.tag_id":
      expect(after.excluded.requests).toContain("tag/event/conversion/" + value + "/signup");
      return changed("excluded", "requests");
    case "connectors.0.applovin.event_key":
      expect(after.excluded.requests).toContain("axon/init/" + value);
      return changed("excluded", "requests");
    case "connectors.0.app_account.base_url": return check("excluded", "requests", [value + "/auth/register"]);
    case "plan.0.cells.0.event":
      if (record.connectors[0].kind !== "google_ads") return;
      expect(after.excluded.requests).toContain("tag/event/conversion/AW-123456789/" + value);
      return changed("excluded", "requests");
    case "plan.0.cells.0.op":
      if (record.connectors[0].kind !== "app_account") return;
      expect(before.excluded.requests).toContain("https://example.com/auth/register");
      return check("excluded", "requests", []);
    case "plan.0.cells.0.messages.signup_failed": return text("signup", value);
    case "plan.0.cells.0.wait_s":
      expect(after.waiting.requests).not.toContain("timeout");
      expect(after.timeout.requests).toContain("timeout");
      expect(after.timeout.text).toContain("Registration failed");
      return changed("waiting", "requests");
    case "plan.0.cells.0.rules.on_existing":
      expect(after.excluded.requests).toContain("https://example.com/auth/forgot-password");
      return changed("excluded", "requests");
    case "plan.0.cells.0.rules.how_often":
      expect(before.included.requests).toHaveLength(2);
      return check("included", "requests", ["purchase/selected"]);
    case "plan.0.cells.0.rules.browser_only":
      expect(before.excluded.requests).toContain("purchase/selected");
      expect(after.excluded.requests).toContainEqual(expect.stringMatching(/^fb\/trackSingle/));
      expect(after.excluded.requests).not.toContain("purchase/selected");
      return changed("excluded", "requests");
    case "plan.0.cells.0.rules.screens":
      return check("excluded", "requests", []);
    case "plan.0.cells.0.rules.first_purchase_only": case "plan.0.cells.0.rules.plans_only":
    case "plan.0.cells.0.rules.new_accounts_only": case "plan.0.cells.0.rules.parts": case "plan.0.cells.0.rules.popups":
      expect(after.included.requests).toHaveLength(1);
      return check("excluded", "requests", []);
    default:
      if (p.includes("limit.rank_colours")) {
        expect(answer.colours[Number(p.slice(-1)) - 1]).toBe("rgb(255, 0, 0)");
        return changed("answer", "colours");
      }
  }
}
