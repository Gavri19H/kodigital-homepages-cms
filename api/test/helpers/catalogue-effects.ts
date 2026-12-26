import { expect } from "vitest";
import type { Scenario } from "./catalogue-scenario";
import type { Data } from "./catalogue-edits";
import type { openVisitorBrowser } from "./catalogue-browser";

type Trace = Awaited<ReturnType<Awaited<ReturnType<typeof openVisitorBrowser>>["compare"]>>;

// Each pair has the same answers, clock, viewport and provider responses.
// Assert the result at the point the setting actually takes effect.
export function checkEffect({ id, destination, key }: Scenario, trace: Trace) {
  const a: Data = trace.control, b: Data = trace.edited;
  function changed(step: string, field: string) {
    expect(b[step][field], step + "/" + field).not.toEqual(a[step][field]);
    return "Chromium " + step + " / " + field;
  }
  function contains(step: string, text: string) {
    expect(b[step].text).toContain(text);
    return changed(step, "text");
  }
  function motion(step: string, name: string, duration: number, delay = 0) {
    expect(b[step].animation).toContainEqual([name, duration, delay]);
    return changed(step, "animation");
  }
  function move(step: string, index: number) {
    expect(b[step].screen).toBe(index);
    return changed(step, "screen");
  }
  function total(step: string, expected: string) {
    expect(b[step].totals).toEqual(["Total today:\n$" + expected]);
    return changed(step, "totals");
  }
  if (id.startsWith("part-addon-offer/")) {
    expect(b["payment result"].requests).toContain("/lg/dyn/pay/stripe/finalize");
    const accepted = b.decision.requests.includes("/lg/dyn/pay/stripe/one-tap");
    expect(accepted).toBe(!/after_skip|final_value_base/.test(destination));
    switch (destination) {
      case "props.addon_look.after_buy": case "props.addon_look.after_skip": return move("decision", 3);
      case "props.final_value_base": return contains("decision", "Forecast 15");
      case "props.value_multiplier": return contains("decision", "Forecast 20");
      case "props.texts.addon_owned": return contains("decision", "New wording");
      case "props.addon_look.steps_shown":
        expect(a["payment result"].current).toEqual(["Add offer\n2"]);
        expect(b["payment result"].current).toEqual([]);
        return changed("payment result", "current");
    }
  }
  switch (destination) {
    case "calcs.0.unit_from": return contains("enter", "Result 5 kg");
    case "props.maps": case "props.provider":
      expect(JSON.parse(b.answer.answer)).toEqual(id.endsWith("check-with-google-maps") ? {} : { conformance_street: "10 Example St" });
      return changed("answer", "answer");
    case "props.dyn.answer_motion.lookup_fills_boxes":
      expect(JSON.parse(b.answer.answer).conformance_street).toBe("10 Example St");
      return motion("answer", "motion", 200);
    case "props.bars.number_headline_follows":
      expect(a.enter.text).toContain("Visible 8");
      expect(b.enter.text).not.toContain("Visible 8");
      return changed("enter", "text");
    case "props.dyn.motion": return motion("middle", "lg-dyn-pulse", 2000);
    case "props.dyn.motion.turns": return motion("late", "lg-dyn-turn-glow", 400);
    case "props.dyn.after_answer":
      expect(JSON.parse(b.answer.answer).field_conformance).toBe("448");
      expect(b.answer.feedback).toEqual(["Received"]);
      return changed("answer", "feedback");
    case "props.pay_look.load_on_open":
      expect(b.enter.preloads).toEqual(["https://js.stripe.com/v3/"]);
      expect(a.enter.preloads).toEqual([]);
      return changed("enter", "preloads");
    case "props.summary_look.total_changes":
      expect(b.finish.totals).toEqual(["Total today:\n$7.00"]);
      return total("answer", "5.00");
    case "props.texts.paypro_wait":
      expect(a.enter.text).toContain("awaiting confirmation");
      return contains("enter", "New wording");
    case "dyn.create_account.after_success":
      expect(b.created.requests).toContain("profile/password");
      expect(b.created.answer).not.toContain("demo-example");
      return move("created", 2);
    case "dyn.create_account.show_password":
      expect(a.enter.text).toContain("Show password");
      expect(b.enter.text).not.toContain("Show password");
      return changed("enter", "text");
    case "dyn.create_account.side_by_side":
      expect(b.enter.geometry[1][0]).toBeGreaterThan(b.enter.geometry[0][0]);
      expect(b.enter.geometry[1][1]).toBeLessThan(a.enter.geometry[0][1]);
      return changed("enter", "geometry");
    case "dyn.create_account.width_in_row":
      expect(b.enter.geometry[0][2]).toBeGreaterThan(a.enter.geometry[0][2]);
      expect(b.enter.geometry[1][2]).toBeLessThan(a.enter.geometry[1][2]);
      return changed("enter", "geometry");
    case "props.cycle.lines_appear":
      expect(b.middle.paths[0]).toBeGreaterThan(0);
      expect(b.middle.paths[0]).toBeLessThan(a.middle.paths[0]);
      return changed("middle", "paths");
    case "content_json.components.0.props.dyn.button_action.then_screen": return move("claim", 2);
    case "dyn.exit_offer.name": case "dyn.popup_part.name":
      expect(b.open.reports).toContain("sample_edit");
      return changed("open", "reports");
    case "rules.0.exit.never_right_after":
      expect(b.second.events).toEqual(["popup_shown", "popup_closed", "popup_shown"]);
      expect(a.second.dialog).toEqual([]);
      return changed("second", "dialog");
    case "summary_look.new_price":
      expect(b.closed.totals).toEqual(["Total today:\n$1.23"]);
      return total("claim", "5.00");
    case "content_json.components.0.props.dyn.button_action.list": return total("claim", "1.23");
    case "summary_look.show_old_new":
      expect(b.open.dialog[0]).toContain("weekly\n$1.23\n$5.00");
      return changed("open", "dialog");
    case "props.number_mode": return contains("enter", "150–250");
    case "props.panel_colour":
      expect(b.enter.panelColour).toEqual(["rgb(255, 0, 0)"]);
      return changed("enter", "panelColour");
    case "props.dyn.limit.gap_s": return motion("enter", "motion", 160, 800);
    case "props.dyn.limit.reveal": return motion("enter", "motion", 160, 200);
    case "props.fill_seconds":
      expect(b.early.geometry[0][2]).toBeGreaterThan(0);
      expect(b.early.geometry[0][2]).toBeLessThan(a.early.geometry[0][2]);
      expect(b.finish.geometry).toEqual(a.finish.geometry);
      return changed("early", "geometry");
    case "props.current_step_from":
      expect(b.enter.current).toEqual(["2\nLast"]);
      return changed("enter", "current");
    case "props.dyn.chart.redraw":
      expect(a.first.text).toContain("70");
      expect(a.finish.text).toContain("24");
      expect(b.finish.text).not.toContain("24");
      expect(JSON.parse(b.finish.answer).age).toBe("24");
      return changed("finish", "text");
    case "props.line.callout_timing":
      expect(a.finish.text).toContain("Forecast");
      return contains("middle", "Forecast");
    case "props.axis_ticks.every_month":
      expect(a.enter.svg).toContain("Mar");
      expect(b.enter.svg).toEqual(["Jan", "May"]);
      return changed("enter", "svg");
    case "props.axis_ticks.week_word": return contains("enter", "sample_edit 4");
    case "props.line.to_date":
      expect(b.enter.svg).toEqual(["Jan", "Jan"]);
      return changed("enter", "svg");
    case "props.dyn.chart.point_tag_colour":
      expect(b.early.tags).toContain("rgb(255, 0, 0)");
      return changed("early", "tags");
    case "props.pause_for_popup":
      expect(b.paused.dialog).toHaveLength(1);
      expect(b.paused.progress[0][0]).toBe("0");
      return changed("paused", "progress");
    case "props.fill.show": return contains("early", "%");
    case "props.fields":
      expect(JSON.parse(b.answer.answer)).toEqual({ "Sample edit": "Sky", last: "River" });
      return changed("answer", "answer");
    case "props.timed_list":
      // X105 (16): once its timer has ended, the plan costs its regular price, not the first price.
      expect(b.finish.totals).toEqual(["Total today:\n$13.00"]);
      return total("enter", "3.23");
    case "dyn.popup_part.close":
      expect(b.open.dialog[0]).toContain("✕");
      expect(b.closed.dialog).toEqual([]);
      return changed("open", "dialog");
    case "props.dyn.motion.hidden_question_appears":
      expect(b.answer.text).toContain("Choice 2");
      return motion("answer", "motion", 400);
    case "props.dyn.vars":
      if (key === "Timer") {
        expect(b.enter.text).toMatch(/Weight \d{4}-\d\d-\d\d/);
        return changed("enter", "text");
      }
      if (key === "Rating") return contains("answer", "Weight 72.0");
      expect(b.answer.scratch).toEqual(["Weight 72.0"]);
      return changed("answer", "scratch");
    case "props.fill.pause_for_popup":
      expect(b.paused.dialog).toHaveLength(1);
      return contains("paused", "20%");
    case "props.fill.mode": return contains("finish", "100%");
    case "props.scale.show_title_page":
      expect(a.enter.text).toContain("Estimate");
      expect(b.enter.text).not.toContain("Estimate");
      return changed("enter", "text");
    case "continue_timing":
      expect(a.finish.text).toContain("Evening");
      return move("finish", 1);
    case "props.visitor_can": return contains("answer", "Second slide");
    case "props.photo_motion": return motion("enter", "lg-dyn-picture-zoom", 12000);
    case "props.logo_photo_slides":
      expect(b.enter.media.filter((item: string[]) => item[1] === "Demo")).toHaveLength(2);
      return changed("enter", "media");
    case "props.columns": return contains("enter", "Sample edit\tValue");
    case "props.bar_that_empties":
      expect(a.enter.animation).toContainEqual(["motion", 1000, 0]);
      expect(b.enter.animation).toEqual([]);
      return changed("enter", "animation");
    case "props.dyn.zip_town.show_town_under":
      expect(a.early.text).toContain("Sample City, NY");
      expect(b.early.requests).toEqual([]);
      return changed("early", "text");
    case "plan.0.cells.0.rules.existing_fields":
      expect(a.excluded.requests).toContain("profile/city,visitor");
      expect(new Set(b.excluded.requests)).toEqual(new Set(["profile/visitor"]));
      return changed("excluded", "requests");
    case "screens":
      expect(b.enter.pinned).toEqual(["sticky"]);
      return changed("enter", "pinned");
    case "dyn.popup_sheet.font":
      expect(b.open.panel[0][3]).toContain("Lexend");
      return changed("open", "panel");
    default: throw Error("Missing effect " + destination);
  }
}
