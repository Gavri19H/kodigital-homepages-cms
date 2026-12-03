import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConversionsApiError, forbiddenMessage, pendingIdempotencyKeyCount, requestConversionsApi } from "../src/admin/conversions/app/api-client";
import {
  actionableErrorShown,
  alertText,
  attentionBannerText,
  auditNextBefore,
  auditRow,
  hasActiveReplay,
  AUDIT_NO_PERMISSION_TEXT,
  healthReviewTarget,
  isForbidden,
  isNotAvailableYet,
  NO_PERMISSION_TEXT,
  replayHoldText,
  replayProgressText,
  replayReasonText,
  replayStatusLabel,
  resultItems,
  unreviewedAlerts,
} from "../src/admin/conversions/app/activity-helpers";
import { credentialDefault, inboundAuthMode, showGenerate } from "../src/admin/conversions/app/connection-credential-default";
import { controlStateLabel } from "../src/admin/conversions/app/control-state";
import { doubleCountRequest, doubleCountSentence } from "../src/admin/conversions/app/double-count-request";
import { testPostbackResultText } from "../src/admin/conversions/app/test-postback-result";
import { CMS_PROXY_ROUTE_POLICIES } from "../src/admin/conversions/proxy";

const source = (path: string) => readFileSync(new URL(`../src/admin/${path}`, import.meta.url), "utf8");
const DEST = "0198f0aa-0000-7000-8000-0000000000d1";

function stubStatus(status: number) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { code: "forbidden" } }), {
    status, headers: { "content-type": "application/json" },
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("refused actions explain who can do them (owner decision 3, FIXES #15/#29)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("maps ownership release/activate/correct and everything else by action key", () => {
    expect(forbiddenMessage("ownership.release.commit:abc")).toBe("Only the accountable owner can release ownership.");
    expect(forbiddenMessage("ownership.release.preview:abc")).toBe("Only the accountable owner can release ownership.");
    expect(forbiddenMessage("ownership.correct.commit:abc")).toBe("Only the accountable owner can change offer ownership.");
    expect(forbiddenMessage("ownership.activate:abc")).toBe("Only the accountable owner can change offer ownership.");
    expect(forbiddenMessage("control.update:x")).toBe("You do not have permission for this action. Ask the accountable owner.");
    expect(forbiddenMessage("ownership.list")).toBe("You do not have permission for this action. Ask the accountable owner.");
  });

  it("uses the new text on a real 403 and never the old capability wording", async () => {
    stubStatus(403);
    const failure = await requestConversionsApi("ownership.release.commit:c1", "/api/admin/conversions/v1/ownership/c1/release", { method: "POST", body: {} })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ConversionsApiError);
    expect((failure as Error).message).toBe("Only the accountable owner can release ownership.");
    expect(source("conversions/app/api-client.ts")).not.toContain("current local capability");
  });
});

describe("CMS-only routes are reachable from the page, and only those", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("allows the three native paths with their methods", async () => {
    const fetchMock = vi.fn(async (_input: unknown, _init?: unknown) => new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await requestConversionsApi("a", "/api/admin/conversions/health-review");
    await requestConversionsApi("b", "/api/admin/conversions/health-review", { method: "POST", body: {} });
    await requestConversionsApi("c", "/api/admin/conversions/double-count-check", { method: "POST", body: {} });
    await requestConversionsApi("d", "/api/admin/conversions/test-postback", { method: "POST", body: {} });
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      "/api/admin/conversions/health-review",
      "/api/admin/conversions/health-review",
      "/api/admin/conversions/double-count-check",
      "/api/admin/conversions/test-postback",
    ]);
  });

  it("sends the read-only double-count check without an idempotency key, so failed or cancelled checks leave nothing behind", async () => {
    const before = pendingIdempotencyKeyCount();
    const seen: Array<string | null> = [];
    let mode: "fail" | "down" | "abort" | "ok" = "fail";
    vi.stubGlobal("fetch", vi.fn(async (_input: unknown, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get("idempotency-key"));
      expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
      if (mode === "down") throw new TypeError("network");
      if (mode === "abort") throw new DOMException("aborted", "AbortError");
      return new Response("{}", { status: mode === "fail" ? 503 : 200, headers: { "content-type": "application/json" } });
    }));
    for (let edit = 0; edit < 40; edit += 1) {
      mode = (["fail", "down", "abort", "ok"] as const)[edit % 4]!;
      await requestConversionsApi(`flows.double-count-check:edit-${edit}`, "/api/admin/conversions/double-count-check", { method: "POST", body: { n: edit } })
        .catch(() => undefined);
    }
    expect(seen).toHaveLength(40);
    expect(seen.every((key) => key === null)).toBe(true);
    expect(pendingIdempotencyKeyCount()).toBe(before);
    // Real writes still keep their key for a safe retry after a failure.
    mode = "fail";
    await requestConversionsApi("activity.health-review:x", "/api/admin/conversions/health-review", { method: "POST", body: {} }).catch(() => undefined);
    expect(pendingIdempotencyKeyCount()).toBe(before + 1);
    expect(seen.at(-1)).not.toBeNull();
  });

  it("refuses other methods and other paths before any request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const [path, method] of [
      ["/api/admin/conversions/health-review", "DELETE"],
      ["/api/admin/conversions/test-postback", "GET"],
      ["/api/admin/conversions/double-count-check", "PUT"],
      ["/api/admin/conversions/test-postback/x", "POST"],
      ["/api/admin/conversions/health-review?x=1", "GET"],
      ["/api/admin/other", "GET"],
    ] as const) {
      // The path check runs before fetch; the client reports any refused path as unavailable.
      await expect(requestConversionsApi("x", path, { method })).rejects.toBeInstanceOf(ConversionsApiError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("replay progress in plain words", () => {
  it("explains every hold reason and skip code without codes or underscores", () => {
    expect(replayHoldText("replay_switch_off")).toBe("Waiting: the Replay switch on the Controls page is off.");
    for (const hold of ["emergency_stop", "external_redelivery_not_released", "delivery_disabled"]) {
      expect(replayHoldText(hold)).toMatch(/^Waiting: /u);
      expect(replayHoldText(hold)).not.toContain("_");
    }
    expect(replayHoldText(null)).toBeNull();
    expect(replayHoldText("new_hold")).toBe("Waiting (code: new_hold).");
    for (const code of [
      "already_delivered", "cancelled", "in_flight", "changed_since_preview", "outcome_unknown_unsafe",
      "attempts_exhausted", "event_changed", "destination_not_configured", "prepare_failed", "reporting_only",
    ]) {
      expect(replayReasonText(code)).not.toContain("_");
      expect(replayReasonText(code)).not.toContain("Other reason");
    }
    expect(replayReasonText("brand_new")).toBe("Other reason (code: brand_new).");
    expect(replayStatusLabel("completed_with_issues")).toBe("Finished with issues");
  });

  it("summarises progress and knows when to keep polling", () => {
    const running = {
      mode: "external_redelivery", status: "running", estimated_count: 40,
      progress: { total: 40, redelivered: 10, skipped: 1, failed: 1 },
    };
    expect(replayProgressText(running)).toBe("12 of 40 done: 10 sent again, 1 skipped, 1 failed");
    expect(replayProgressText({ mode: "reporting_only", estimated_count: 5, progress: {} })).toBe("0 of 5 done: 0 updated, 0 skipped, 0 failed");
    expect(hasActiveReplay([{ status: "completed" }, running])).toBe(true);
    expect(hasActiveReplay([{ status: "queued" }])).toBe(true);
    expect(hasActiveReplay([{ status: "completed" }, { status: "failed" }])).toBe(false);
  });

  it("reads list items from the engine wrapper", () => {
    expect(resultItems({ result: { items: [{ replay_id: "r" }, "junk"] } }).items).toEqual([{ replay_id: "r" }]);
    expect(resultItems({ result: { items: [], next_before: "a1" } }).nextBefore).toBe("a1");
    expect(resultItems({ result: { items: [], next_cursor: "c1" } }).nextBefore).toBe("c1");
    expect(resultItems({ nope: true }).items).toEqual([]);
  });
});

describe("health alerts and Mark reviewed (FIXES #16)", () => {
  const health = {
    status: "degraded",
    window_days: 7,
    actionable_error: "Delivery needs operator review",
    actionable_error_at: "2026-11-28T10:00:00.000Z",
    stuck_count: 2,
    alerts: [
      { code: "delivery_failures", severity: "error", count: 3, latest_at: "2026-11-28T09:00:00.000Z", message: "x" },
      { code: "stuck_deliveries", severity: "warning", count: 1, latest_at: "2026-11-29T08:00:00.000Z", message: "y" },
    ],
  };

  it("hides only alerts up to the reviewed moment; a later error still shows", () => {
    expect(unreviewedAlerts(health, null)).toHaveLength(2);
    expect(unreviewedAlerts(health, "2026-11-28T10:00:00.000Z").map((alert) => alert.code)).toEqual(["stuck_deliveries"]);
    expect(unreviewedAlerts(health, "2026-11-29T08:00:00.000Z")).toHaveLength(0);
    expect(actionableErrorShown(health, null)).toBe(true);
    expect(actionableErrorShown(health, "2026-11-28T10:00:00.000Z")).toBe(false);
    // An engine without actionable_error_at can never have its error hidden.
    expect(actionableErrorShown({ actionable_error: "x" }, "2099-01-01T00:00:00.000Z")).toBe(true);
    expect(unreviewedAlerts({ alerts: [{ code: "run_failures", count: 1 }] }, "2099-01-01T00:00:00.000Z")).toHaveLength(1);
  });

  it("marks reviewed through the newest problem on screen", () => {
    expect(healthReviewTarget(health)).toBe("2026-11-29T08:00:00.000Z");
    expect(healthReviewTarget({ status: "healthy" })).toBeNull();
  });

  it("writes alerts and the banner in plain words", () => {
    expect(alertText({ code: "delivery_failures", count: 3 })).toBe("3 deliveries failed in the last 7 days.");
    expect(alertText({ code: "replay_held", count: 1 })).toBe("1 replay is waiting for a switch on the Controls page.");
    expect(alertText({ code: "new_code", message: "Engine says hi." })).toBe("Engine says hi.");
    expect(attentionBannerText(0, 0)).toBeNull();
    expect(attentionBannerText(2, 1)).toBe("Needs a look: 2 health alerts and 1 conversion waiting to be re-sent.");
  });
});

describe("Needs attention and audit log", () => {
  it("treats 404/501 as not available yet and 403 as no permission (never \"not available yet\")", () => {
    for (const status of [404, 501]) expect(isNotAvailableYet(new ConversionsApiError(status, "x", "y"))).toBe(true);
    for (const status of [403, 500]) expect(isNotAvailableYet(new ConversionsApiError(status, "x", "y"))).toBe(false);
    expect(isForbidden(new ConversionsApiError(403, "forbidden", "y"))).toBe(true);
    for (const status of [401, 404, 500]) expect(isForbidden(new ConversionsApiError(status, "x", "y"))).toBe(false);
    expect(isForbidden(new Error("x"))).toBe(false);
    expect(NO_PERMISSION_TEXT).toMatch(/^You don't have permission/u);
    expect(AUDIT_NO_PERMISSION_TEXT).toMatch(/^You don't have permission to see the audit log/u);
    // Every panel that reads a list shows the permission text on a 403.
    const panels = source("conversions/app/activity-panels.tsx");
    expect(panels.match(/isForbidden\(error\)/gu)?.length).toBeGreaterThanOrEqual(2);
    expect(panels).toContain('props.available === "forbidden" && <p>{NO_PERMISSION_TEXT}</p>');
    expect(panels).toContain("{AUDIT_NO_PERMISSION_TEXT}");
    expect(source("conversions/app/activity.tsx")).toContain('setDeadLettersAvailable(isForbidden(error) ? "forbidden" : false)');
  });

  it("renders unknown audit shapes tolerantly and pages by audit id", () => {
    expect(auditRow({
      audit_id: "a2", created_at: "2026-11-29T00:00:00.000Z", actor_id: "p1", action: "control_update",
      resource_type: "system_control", resource_id: "replay_backfill",
      safe_metadata: { value: true, nested: { hidden: 1 }, reason: "operator_reviewed" },
    }, 0)).toEqual({
      key: "a2", time: "2026-11-29T00:00:00.000Z", who: "p1", action: "control update",
      resource: "system control replay_backfill", details: "value: true, reason: operator_reviewed",
    });
    expect(auditRow({ occurred_at: "t", actor_email: "a@example.com" }, 3)).toMatchObject({ key: "row-3", time: "t", who: "a@example.com", action: "—", resource: "—", details: "" });
    // Core's GET /audit pages with its own next_cursor; no cursor means no more rows.
    expect(auditNextBefore([{ audit_id: "a1" }, { audit_id: "a0" }], null)).toBeNull();
    expect(auditNextBefore([{ audit_id: "a1" }], "cursor-9")).toBe("cursor-9");
    expect(auditNextBefore([], null)).toBeNull();
  });

  it("shows the new tabs and asks before re-sending", () => {
    const activity = source("conversions/app/activity.tsx");
    const panels = source("conversions/app/activity-panels.tsx");
    expect(activity).toContain('["attention", "Needs attention"]');
    expect(activity).toContain('["audit", "Audit log"]');
    expect(activity).toContain('"/api/admin/conversions/v1/dead-letters"');
    expect(panels).toContain("`/api/admin/conversions/v1/dead-letters/${encodeURIComponent(id)}/resend`");
    expect(panels).toContain("Re-send this conversion?");
    expect(panels).toContain('{ method: "POST", body: {} }');
    expect(panels).toContain("/api/admin/conversions/v1/audit?");
  });
});

describe("screen fixes", () => {
  it("#13 shows a never-set emergency stop as stopped", () => {
    expect(controlStateLabel({ control_key: "global_emergency_stop", value: false, never_set: true }, true)).toBe("Stopped (never set)");
    expect(controlStateLabel({ value: false }, true)).toBe("Running");
    expect(controlStateLabel({ value: true }, true)).toBe("STOPPED");
    expect(controlStateLabel({ value: false, never_set: true }, false)).toBe("Disabled");
  });

  it("#15 names the page Offer ownership", () => {
    const controls = source("conversions/app/controls.tsx");
    expect(controls).toContain(">Offer ownership</button>");
    expect(controls).not.toMatch(/>Ownership<\/button>|Exclusive output ownership|Ownership claim /u);
  });

  it("#6 puts each checkbox on the same line as its label", () => {
    const styles = source("conversions/app/styles.css");
    expect(styles).toContain(".ko-checkbox{display:grid;grid-template-columns:auto 1fr");
    expect(styles).toContain("label.ko-checkbox input{width:20px");
  });

  it("#18 lifts the page above the fixed menu on wide screens", () => {
    expect(source("templates/layout.ts")).toContain("@media (min-width:769px){.admin-main{z-index:101}}");
  });

  it("removes the confusing screen-reader bootstrap line", () => {
    const shell = source("conversions/app/shell.tsx");
    expect(shell).not.toContain("Capability bootstrap is not active.");
    expect(shell).not.toContain("supplied by the signer");
  });

  it("#11 preselects the token type for Token in the link, saved or not", () => {
    expect(inboundAuthMode({ auth: { mode: "query_token" } })).toBe("query_token");
    expect(inboundAuthMode({})).toBeNull();
    expect(credentialDefault("query_token", ["hmac", "bearer_token"])).toEqual({ type: "bearer_token", showGenerate: true });
    expect(credentialDefault("hmac", ["hmac", "bearer_token"])).toEqual({ type: "hmac", showGenerate: false });
    expect(credentialDefault("query_token", ["hmac"])).toEqual({ type: "hmac", showGenerate: false });
    expect(showGenerate("query_token", "bearer_token")).toBe(true);
    expect(showGenerate("query_token", "hmac")).toBe(false);
    expect(showGenerate("bearer_header", "bearer_token")).toBe(false);
  });

  it("#12 reports the test postback answer in plain words", () => {
    expect(testPostbackResultText({ status: 202, ok: true, summary: "{\"accepted\":1}" }))
      .toBe("Sent. The link accepted the test postback (answer 202). It said: {\"accepted\":1}");
    expect(testPostbackResultText({ status: 401, ok: false, summary: "" })).toBe("Sent, but the link refused it (answer 401).");
    expect(testPostbackResultText(null)).toBe("The test postback gave an unreadable answer.");
  });
});

describe("double-count guard request (FIXES #28)", () => {
  it("builds the check from the Flow draft", () => {
    expect(doubleCountRequest({
      product_scope: "leadgen",
      offer_scope: { type: "offer", value: " lgo_example " },
      destinations: [{ connection_id: DEST }, { connection_id: DEST }, { connection_id: "" }],
    })).toEqual({ destination_connection_ids: [DEST], offer_scope: { type: "offer", value: "lgo_example" }, product_scope: "leadgen" });
    expect(doubleCountRequest({ offer_scope: { type: "all", value: "all" }, destinations: [] })).toBeNull();
    expect(doubleCountRequest({ offer_scope: { type: "offer", value: "" }, destinations: [{ connection_id: DEST }] })).toBeNull();
  });

  it("says what may happen and what to do", () => {
    expect(doubleCountSentence({ offer_id: "lgo_1", offer_label: "Example Partner offer", dataset_id: "123", event_name: "Purchase" }))
      .toBe("Offer Example Partner offer already reports a Purchase to this Facebook dataset (123) when the visitor clicks. "
        + "This Flow sends to the same dataset, so Facebook may count the sale twice. Choose one source per offer.");
  });
});

describe("replay list route and queued message", () => {
  it("lets the CMS proxy read the recent replays list", () => {
    expect(CMS_PROXY_ROUTE_POLICIES).toContainEqual({ method: "GET", template: "/api/admin/conversions/v1/replays", selector: "fixed", operations: ["activity.read"] });
  });

  it("says the replay is queued instead of showing a generation number", () => {
    const activity = source("conversions/app/activity.tsx");
    expect(activity).toContain("is queued. It runs within about 5 minutes once the Replay switch on the Controls page is on.");
    expect(activity).not.toContain("was accepted with generation");
    expect(activity).toContain("<RecentReplays refreshToken={replayRefresh} />");
  });
});
