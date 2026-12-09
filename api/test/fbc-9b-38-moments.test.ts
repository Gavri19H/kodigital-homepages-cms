import { Hono } from "hono";
import { expect, it, onTestFinished, vi } from "vitest";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { eventsHandler } from "../src/public/leadgen/dynamic/l11/server/events";
import type { Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { DYN_MOMENTS, DYN_MOMENT_LABELS, type DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { createDb, env } from "./helpers/x06-a2-sqlite";

it("preserves the relative order of the existing moments", () => {
  const existing = [
    "quote_started", "screen_seen", "answer", "quote_completed", "button_tapped", "collapsible_opened",
    "slide_changed", "scroll_depth", "time_on_screen", "popup_shown", "popup_closed", "popup_converted",
    "email_given", "paywall_seen", "plan_picked", "code_applied", "checkout_opened", "payment_info_added",
    "payment_failed", "payment_form_failed", "payment_retried", "purchase", "addon_viewed", "addon_accepted",
    "addon_declined", "account_made", "app_link_opened", "visual_started", "part_seen",
  ];
  expect(DYN_MOMENTS.filter(moment => existing.includes(moment))).toEqual(existing);
});

it("lists Pop-up answered between Pop-up shown and Pop-up closed", () => {
  const shown = DYN_MOMENTS.indexOf("popup_shown");
  expect(DYN_MOMENTS.slice(shown, shown + 4)).toEqual(["popup_shown", "popup_answered", "popup_closed", "popup_converted"]);
  expect(DYN_MOMENT_LABELS.popup_answered).toBe("Pop-up answered");
});

it("appends Scratch card revealed after Part seen", () => {
  expect(DYN_MOMENTS.slice(-2)).toEqual(["part_seen", "scratch_revealed"]);
  expect(DYN_MOMENT_LABELS.scratch_revealed).toBe("Scratch card revealed");
});

const cases = [
  { moment: "popup_answered", props: { popup: "offer", rule: "manual", source: "results" } },
  { moment: "scratch_revealed", props: { part: "reward-card", saved_as: "reward" } },
] as const;
const partner: Connector = {
  id: "00000000-0000-4000-8000-000000000001", name: "Test partner", kind: "web",
  web: { method: "POST", url: "https://partner.example/events", body: "json", headers: [] },
};
const cell = { key: "report", connector_id: partner.id, event: "Engagement", fields: [], rules: {} };

function areaFor(moment: DynMoment): ConnectorsArea {
  return { v: 1, connectors: [partner], plan: [{ moment, cells: [cell] }] };
}

it.each(cases)("validates and projects a $moment plan row under its own moment ID", ({ moment }) => {
  const area = areaFor(moment);
  expect(validateConnectorsArea(area)).toEqual([]);
  expect(projectConnectorsArea(area)?.m[moment]).toMatchObject([{ k: cell.key, c: "s" }]);
});

const router = new Hono<{ Bindings: Env }>().post("/lg/dyn/events", eventsHandler);

it.each(cases)("accepts a $moment envelope for its configured server cell", async ({ moment, props }) => {
  const db = createDb("0092");
  const partnerFetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
  onTestFinished(() => {
    partnerFetch.mockRestore();
    db.close();
  });
  const quote = mintPublicId("quote");
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (1, ?, 'Moments', 'quote_funnel', '[]')`).run(quote);
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'connectors', ?)")
    .run(JSON.stringify(areaFor(moment)));

  const pending: Promise<unknown>[] = [];
  const response = await router.request("/lg/dyn/events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      envelope: {
        moment, props, event_id: crypto.randomUUID(), ts: Date.now(), quote_id: quote,
        variant_id: mintPublicId("funnel_variant"), visitor_id: "test-visitor",
      },
      cells: [cell.key], values: {}, page: { url: "https://quote.example/", referrer: "" },
    }),
  }, env(db), { waitUntil(work) { pending.push(work); }, passThroughOnException() {}, props: {} });

  await Promise.all(pending);
  expect(response.status).toBe(202);
  expect(await response.json()).toEqual({ accepted: 1 });
  expect(partnerFetch).toHaveBeenCalledTimes(1);
});
