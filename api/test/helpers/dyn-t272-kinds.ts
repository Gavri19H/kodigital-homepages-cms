// T272: what the server says about a funnel (KINDS), the one line that stands for it, the three STATES, and how the older tests read
// these places. Written from the page of the order by the crew's manager, before the test itself; the readers are those of
// dyn-t44-missing-targets, fbc-10-publish-confirm-status and fbc-10-13-board-words.
import type { Page } from "playwright";
import type { Rig } from "./dyn-t234-rig";

const A = "activation.check.";
export interface Problem { severity: "warning" | "error"; scope: string; path: string; message: string; fix_url: string }
export interface Block { code: string; section_name: string; offer_name: string; fields: string[]; fix_links: Record<string, string> }
export interface Line { no: number; level: "Error" | "Warning"; text: string; fix: string; offer: string }
export interface Fold { no: number; text: string; ids: Array<{ text: string; fix: string }> }

/** SEC: the section editor of the helper's section, with a query of its own; FUN: the page one stands on. Both without a host. */
export const ways = (r: Rig) => ({ SEC: new URL(r.w.section).pathname, FUN: new URL(r.w.edit).pathname });
export const OFFER = "/admin/leadgen/offers/o1/edit#payload";
export const LANDER = "Opening lander never shows. Check text and pop-up.";
export const SHARED = "The shared first page needs at least one section.", NO_PAGE = "Funnel 'First way' needs at least one page with a section.";
export const PASSES = ["Offers mapped", "Required fields mapped", "No mapped field is gone", "Answer types fit", "Offers have a field list", "Conditions fit", "Auction set up", "Offers can join the auction"];
export const PASSED = "8 passed", NOTHING = "Nothing to fix.", OPEN = "Open check ›", REFUSED = "Not published. Fix the errors below.";
/** What today's drawing says of the two blocks, whole: the older readers and the question before publishing still find it in the row. */
export const BLOCK_WHOLE = ["Section: Health · Offer: Acme · Missing required provider fields: zip", "Auction configuration is invalid"];

export function answer(r: Rig): { blocks: Block[]; problems: Problem[]; lines: Line[]; folds: Fold[] } {
  const { SEC, FUN } = ways(r), content = SEC + "?tab=content", part = SEC + "?q=q1&tab=content";
  const p = (path: string, message: string, fix_url: string, scope = "section", severity: Problem["severity"] = "warning"): Problem => ({ severity, scope, path, message, fix_url });
  const stripe = Array.from({ length: 150 }, (_, n) => p(`${A}provider_id.s1.q1.o1.products[${n}].provider_ref`, `Price “price_${n}” has not been checked yet (offer Walk Stripe, plan 4-Week)`, part, "component"));
  const paypro = Array.from({ length: 50 }, (_, n) => p(`${A}provider_id.s1.q1.o2.products[${n}].app_plan_id`, `Plan “plan_${n}” has not been checked yet (offer Walk PayPro, plan 1-Week)`, part, "component"));
  const accent = "Accent #369FFF is too pale for the winner card";
  const problems = [
    p(A + "dead_end.s1", "Screen 43 has no way forward", SEC + "?tab=timing"), ...stripe, ...paypro,
    p(A + "price_list_coupon.o2", "Price list \"Black Friday\" in Walk PayPro has no coupon ID for 4-Week: buyers offered that price cannot pay. Enter the coupon ID in the offer.", part, "component"),
    p(A + "lander_closed.v1", "“Funnel A” (variant A): “Enable opening lander” is on, but visitors never see the lander. Also turn on “Show lander as a pop-up on dynamic pages” in Funnel settings.", FUN),
    p("theme.palette.accent", accent + ": its button text would be 2.78:1 on it (needs 3:1). The winner card keeps the design's orange button and border.", FUN, "theme"),
    p(A + "live_change.version.v2", "Version B of Funnel A has no visitors now. When an A/B test starts or version A is deleted, they get it as it stands then, so look through its screens first.", FUN),
    p("activation.shared_page", SHARED, FUN, "section", "error"),
  ];
  const blocks: Block[] = [
    { code: "missing_required_provider_fields", section_name: "Health", offer_name: "Acme", fields: ["zip"], fix_links: { section_mapping: content + "#mapping", offer_schema: OFFER } },
    { code: "auction_config_invalid", section_name: "", offer_name: "", fields: [], fix_links: {} },
  ];
  const l = (no: number, text: string, fix = "", level: Line["level"] = "Warning", offer = ""): Line => ({ no, level, text, fix, offer });
  return { blocks, problems,
    lines: [
      l(13, "Health · Acme: required fields missing: zip", content + "#mapping", "Error", OFFER), l(14, "The auction is not set up right", "", "Error"), l(12, SHARED, "", "Error"),
      l(1, "Screen 43 has no way forward", SEC + "?tab=timing"), l(4, "4-Week: no coupon ID in Black Friday, Walk PayPro", part), l(6, LANDER), l(8, accent + "."), l(9, "Version B: No visitors. Check screens before launch."),
    ],
    folds: [
      { no: 2, text: "“Walk Stripe”: 150 unchecked ids", ids: stripe.map(x => ({ text: x.message, fix: x.fix_url })) },
      { no: 3, text: "“Walk PayPro”: 50 unchecked ids", ids: paypro.map(x => ({ text: x.message, fix: x.fix_url })) },
    ] };
}
/** The next write that switches a site On is answered with ANSWER, once, and isn't stored. used(): was it given. */
/** own: another answer than ANSWER. */
export function refuseOnce(r: Rig, own?: { blocks: Block[]; problems: Problem[] }): { used(): boolean } {
  let used = false; const { blocks, problems } = own ?? answer(r), { rule } = r.w.kit;
  rule.refuse = q => {
    if (q.method === "GET" || q.method === "DELETE" || /preview|check|validate|compare|\/plan\b/i.test(q.path) || !/"enabled"\s*:\s*(true|1)\b/.test(q.body ?? "")) return null;
    rule.refuse = null; used = true;
    return new Response(JSON.stringify({ ok: false, error: "quote_activation_blocked", blocks, problems }), { status: 409, headers: { "content-type": "application/json" } });
  };
  return { used: () => used };
}
export type State = "clean" | "warned" | "blocked";
/** Set in the store only; the page learns of it at its next load or save. */
export function setState(r: Rig, state: State): void {
  const db = r.w.kit.database;
  if (state === "warned") db.exec("UPDATE leadgen_funnel_variants SET lander_enabled = 1");
  if (state === "blocked") db.exec("DELETE FROM leadgen_funnel_page_slots; DELETE FROM leadgen_funnel_variant_sections");
}
export const CHECK: Record<State, string> = { clean: "Ready", warned: "Ready · 1 warning", blocked: "Blocked · 2 errors" };

/** How the older tests read these places: by marks, in folds too, whether the list is open or not. `whole` is the hidden, whole wording. */
export interface OldRead { state: string | null; blocks: Array<{ code: string; whole: string }>; problems: Array<{ severity: string; path: string; whole: string }> }
export const oldRead = (p: Page): Promise<OldRead> => p.evaluate(`(() => { const panel = document.querySelector("#lg-preflight-panel"), t = e => (e?.textContent ?? "").replace(/\\s+/g, " ").trim();
  if (!panel) return { state: null, blocks: [], problems: [] };
  return { state: panel.getAttribute("data-preflight-state"),
    blocks: [...panel.querySelectorAll(".lg-preflight-block[data-preflight-code]")].map(e => ({ code: e.getAttribute("data-preflight-code"), whole: t(e.querySelector("span")) })),
    problems: [...panel.querySelectorAll("[data-problem-severity]")].map(e => ({ severity: e.getAttribute("data-problem-severity"), path: e.getAttribute("data-problem-path"), whole: t(e.querySelector(".lg-problem-msg")) })) }; })()`) as Promise<OldRead>;
