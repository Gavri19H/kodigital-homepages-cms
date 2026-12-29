import { describe, it } from "vitest";
import { check } from "./helpers/dyn-t466-capture";
import { roundTrip, walkCalculations } from "./helpers/dyn-t483-walk";

// B/B2/build-log.md, 08:36 and 08:48 UTC. 35 + C1..C11 = 46.
// The next logged creation, Reward preference, says 47 -> 48, with no
// intermediate creation. Compare names from B/R7/BQ16/q16d-04-calcs,
// stopping at Coaching headline variant (PV belongs to a separate plan).
const groups = [
  "Current BMI|Goal BMI|Weight to lose|Weight to lose %|Age|Today + 12 weeks|Weeks to target|Target date used|Plan days raw|Plan days|Day of milestone 1|Day of milestone 2|Day of milestone 3|Milestone 1 date|Milestone 2 date|Milestone 3 date",
  "Has knee/back/foot pain|Copy of Motivation|Copy of Activity level|Copy of Sleep quality|Copy of Weight pattern|Copy of Main barrier|Copy of Primary goal|Has belly fat|Has night cravings|Has chronic stress|Has fatigue|Has mood swings|Blocker sleep row|Blocker weight row|Blocker sedentary row|Blocker age row|Blocker count raw|Blocker count|Copy of Age group",
  "Timer minutes|Timer seconds|Months to target|Pace per month|Blocker percent|People count|Copy of Referral code|Stress symptom count|Copy of Chosen plan|Cortisol partial or early|Cortisol pattern",
  "Copy of Reward preference",
  "Coaching headline 5|Coaching headline 4|Coaching headline 3|Coaching headline 2|Coaching headline variant",
];
describe("piece 1", () => {
  it("T483.1-4 P10:R7-132 reconcile quote 16 with the core, offer and coaching build log", () => {
    const calcs = walkCalculations();
    const names = groups.flatMap(g => g.split("|"));
    const missing = names.filter((label,i) => !calcs.some(c => c.id === "c"+(i+1) && c.label === label));
    const extra = calcs.filter(c => names[Number(c.id.slice(1))-1] !== c.label);
    check("compare K1–16, copies, C1–11, reward and coaching", [missing, extra, calcs.length], [[], [], 52]);
    check("resolve the 08:48 log jump after 46", calcs.slice(45,48).map(c=>c.label),
      ["Cortisol pattern","Copy of Reward preference","Coaching headline 5"]);
  });
  it("T483.1-20 P10:SS-S1-27 PATCH back the content capture with zero section export differences",
    () => roundTrip("content"));
  it("T483.1-21 P10:SS-S1-32 dry run changes one look value and restores the entire section export",
    () => roundTrip("looks"));
});

import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { miniDocument } from "./helpers/mini-dom";

// B/R7/R7-LIVEFIX-5-audit.json, widgets, C only. Check each control
// against today's bindings, including siblings covered by a single widget.
const disputed = [
  "part-car/content/try-it/look-up-a-make",
  "part-car/content/try-it/year",
  "part-answers-table/style/show-saved-values-on-the-preview-editor-only",
  "part-answers-table/style/show-which-offer-each-answer-reaches-editor-only",
  "part-answers-table/action/answers-drive-routing",
  "part-line-chart/action/events-it-sends",
  "part-bars-chart/action/events-it-sends",
  "part-cycle/action/events-it-sends",
  "part-scale/action/events-it-sends",
  "part-timer/action/also-when-this-timer-runs-or-ends-set-where-they-live",
  "part-timer/action/events-it-sends",
  "part-scratch/action/events-it-sends",
  "part-popup/content/answers",
  "part-popup/content/save-the-answer-as",
  "part-popup/content/other-parts-in-the-pop-up",
  "part-popup/action/pauses-while-open",
  "part-popup/action/events-it-sends",
  "part-plan-stages/action/events-it-sends",
  "part-story/action/events-it-sends",
  "existing-funnels/protected/locked-on-live-sections",
  "fn-board/funnel/look",
  "fn-routing/rule/checked-at",
  "fn-ab/test/status",
  "fn-ab/who-gets-what/sample-visit-id",
  "fn-ab/who-gets-what/btns-2",
  "fn-ab/who-gets-what/result",
  "fn-popups/opens/pop-ups-in-this-funnel",
  "fn-values/calculation/example-with-the-sample-visitor",
  "fn-visits/links-to-a-screen/link-per-active-site",
  "fn-publish/sites/visitors-open",
  "fn-publish/per-site/branding-read-from-the-site",
  "fn-publish/per-site/btns-5",
  "fn-publish/status/check",
  "part-checkout/content/warnings-on-this-part",
  "part-create-account/content/advanced/part-id",
  "scr-offers-list/content/find-an-offer",
  "scr-offers-list/content/show-today-s-status-and-type-filters-as-chips",
  "scr-offers-list/content/create",
  "scr-offers-list/content/columns",
  "scr-product-offer/plans/one-plan-more-settings-1-week/lists-from-stripe-paypro-and-the-app",
  "scr-product-offer/payment/value-forecast-and-labels/variables-from-quote",
  "scr-product-offer/keys-and-test/keys-for",
  "scr-product-offer/keys-and-test/id-check",
  "scr-product-offer/keys-and-test/check-every-id-with-stripe-paypro-and-the-app",
  "scr-answer-offer-map/mapping/section",
  "scr-answer-offer-map/mapping/offers-on-this-section",
  "scr-answer-offer-map/mapping/where-this-answer-goes",
  "scr-answer-offer-map/mapping/change-before-sending",
  "scr-answer-offer-map/mapping/car-make-sent-as",
  "scr-answer-offer-map/mapping/btns-10",
  "scr-answer-offer-map/preview/sample-visitor",
  "scr-answer-offer-map/preview/what-allstate-receives",
  "scr-answer-offer-map/preview/show-mapping-on-the-page-while-editing",
  "scr-answer-offer-map/preview/btns-5",
  "scr-event-plan/grid/show",
  "scr-event-plan/copy/copy-from-a-saved-funnel",
  "scr-lead-offer/what-it-sends/version-in-use",
  "scr-lead-offer/what-it-sends/find-a-field",
  "scr-lead-offer/what-it-sends/the-chosen-field/try-a-date",
  "scr-lead-offer/what-it-sends/the-chosen-field/try-a-value",
  "scr-lead-offer/what-it-sends/value-list-opens-from-open-the-value-list/find-a-value",
  "scr-lead-offer/what-it-sends/checks",
  "scr-lead-offer/what-it-sends/example-of-what-is-sent",
  "scr-lead-offer/what-it-sends/show-the-whole-list-as-it-will-be-sent-chosen-field-highligh",
  "scr-lead-offer/what-it-sends/last-test",
  "scr-lead-offer/what-it-sends/advanced/try-with-typed-answers-nothing-is-sent",
  "scr-lead-offer/what-it-sends/advanced/try",
  "scr-lead-offer/test/blocked-from-the-live-auction",
  "scr-lead-offer/test/sample-answers",
  "scr-lead-offer/test/pretend-visitor-us-defaults/visit-values",
  "scr-lead-offer/test/placement",
  "scr-lead-offer/test/send-to",
  "scr-lead-offer/test/result-in-plain-words",
  "scr-lead-offer/test/cards-read-from-the-reply",
  "scr-lead-offer/test/data-sent",
  "scr-lead-offer/test/headers-sent-hidden-values",
  "scr-lead-offer/test/partner-s-reply",
  "scr-lead-offer/test/reading-problems",
  "scr-lead-offer/test/visit-values-used",
  "scr-lead-offer/test/values-from-the-reply",
  "scr-lead-offer/test/advanced/typed-answers",
  "scr-lead-offer/test/advanced/raw-sample-answers",
  "scr-lead-offer/who-can-get-it/ready-for-the-live-auction",
  "scr-lead-offer/used-by/delete/type-the-offer-name-to-confirm",
  "scr-lead-offer/reports/time-range",
  "scr-lead-offer/reports/numbers",
  "scr-lead-offer/list/find-an-offer",
  "scr-lead-offer/list/filters",
  "scr-lead-offer/list/columns",
  "scr-traffic-split/offers/find-offers-to-add",
  "scr-traffic-split/offers/vertical",
  "scr-traffic-split/offers/found",
  "scr-traffic-split/who-goes-where/bucket/total",
  "scr-traffic-split/rules/waterfalls",
  "scr-traffic-split/rules/show-or-hide-rules",
  "scr-traffic-split/try-a-visitor/funnel",
  "scr-traffic-split/try-a-visitor/bucket",
  "scr-traffic-split/try-a-visitor/share",
  "scr-traffic-split/try-a-visitor/waterfall-path",
  "scr-traffic-split/try-a-visitor/answers",
  "scr-traffic-split/try-a-visitor/visitor",
  "scr-traffic-split/try-a-visitor/advanced/answers-as-raw-data",
  "scr-traffic-split/try-a-visitor/advanced/visitor-as-raw-data",
  "scr-traffic-split/used-by/delete/type-the-name-to-confirm",
  "scr-traffic-split/list/find-a-split",
  "scr-traffic-split/list/type",
  "scr-traffic-split/list/status",
  "scr-traffic-split/list/dates",
  "scr-traffic-split/list/columns",
  "scr-funnel-offer-rules/rules/quote",
  "scr-funnel-offer-rules/rules/funnel",
  "scr-funnel-offer-rules/rules/version",
  "scr-funnel-offer-rules/rules/this-version-uses-split-set-in-funnel-settings-read-only-her",
  "scr-funnel-offer-rules/rules/also-opens-from-the-funnel-same-rules",
  "scr-funnel-offer-rules/rule/in-plain-words",
  "scr-product-offer-split/offers-and-shares/back",
  "scr-product-offer-split/try-a-visitor/country",
  "scr-product-offer-split/try-a-visitor/state-or-region",
  "scr-product-offer-split/try-a-visitor/visitor-key",
  "scr-product-offer-split/try-a-visitor/try",
  "scr-product-offer-split/try-a-visitor/result",
  "scr-product-offer-split/used-by/checkouts-using-this-split",
  "scr-build-path/checklist/build-checklist-in-the-funnel-editor-s-top-bar-reads-the-pub",
  "scr-build-path/checklist/checklist-buttons",
];
describe("piece 3", () => {
  const entries = [...new Set(disputed.map(id=>id.split("/")[0]!))];
  const bindings = SPEC_FILES.flatMap(f=>Object.entries(f.bindings));
  for(const width of [390,1280]) it(`T483.1-5 P10:R7-181 inspect the 124 disputed readouts and editor controls ${width}`, () => {
    check("open audit inventory",new Set(disputed).size,124);
    const unresolved:string[]=[];
    for (const entry of entries) {
      const html=renderInspectorV2({live:true,quoteId:16,sectionPublicId:null},{entries:[entry]});
      const doc=miniDocument('<aside style="width:'+width+'px">'+html+'</aside>');
      for(const id of disputed.filter(i=>i.startsWith(entry+"/"))) {
        const hit=bindings.find(([key,b])=>key===id || (b.kind==="widget" && b.covers.includes(id)));
        const field=doc.querySelector('[data-insp-control="'+id+'"]');
        if(!field||!hit) {unresolved.push(id+" missing");continue;}
        const b=hit[1];
        if(b.kind==="readonly") continue;
        // Never accept the audit legend as proof. An owner that can write
        // record paths requires a separate drive, even for a covered child.
        if(b.kind!=="widget" || b.owns.length) unresolved.push(id+" needs isolated drive");
      }
    }
    check("resolve all 124 C controls",unresolved,[]);
  });
});
