// Shared Playwright harness for the Flow wizard browser checks: serves the built
// admin bundle and answers the Conversions JSON routes from a small in-memory fake.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

export const FLOW_ID = "0198f0aa-0000-7000-8000-000000000090";
export const SOURCE_ID = "0198f0aa-0000-7000-8000-000000000091";
export const DESTINATION_ID = "0198f0aa-0000-7000-8000-000000000092";
export const SAMPLE_A = "0198f0aa-0000-7000-8000-000000000093";

const manifest = readFileSync(new URL("../src/admin/conversions/asset-manifest.generated.ts", import.meta.url), "utf8");
const jsName = manifest.match(/fileName: "(conversions\.[a-f0-9]{16}\.js)"/u)?.[1];
const cssName = manifest.match(/fileName: "(conversions\.[a-f0-9]{16}\.css)"/u)?.[1];
if (!jsName || !cssName) throw new Error("active conversions assets are missing from the generated manifest");
const js = readFileSync(new URL(`../public/assets/admin/conversions/${jsName}`, import.meta.url), "utf8");
const css = readFileSync(new URL(`../public/assets/admin/conversions/${cssName}`, import.meta.url), "utf8");

export const context = {
  schema_version: "cms_conversions_ui_context.v2",
  workspace_id: "0198f0aa-0000-7000-8000-000000000094",
  role: "administrator",
  capabilities: ["conversions.view", "flows.manage", "flows.publish"],
  account_scope: [{ account_id: "account_one", currency: "USD" }],
  reporting_currency: "USD",
  time_zone: "UTC",
  recipient_scope: [{ recipient_id: "0198f0aa-0000-7000-8000-000000000096", display_label: "operator@example.test" }],
};

export function baseDraft(overrides = {}) {
  return {
    flow_id: FLOW_ID,
    flow_version_id: "0198f0aa-0000-7000-8000-000000000095",
    version: 1,
    row_version: 1,
    status: "draft",
    config_hash: "1".repeat(64),
    created_at: "2026-07-29T00:00:00.000Z",
    name: "Wizard check Flow",
    description: "",
    product_scope: "both",
    activity_label: "Conversion",
    vertical_label: "All",
    offer_scope: { type: "all", value: "all" },
    primary_connection_id: SOURCE_ID,
    primary_config: { input_ordinal: 0, precedence: { business_version_field: null, business_version_kind: "none", input_priority: 100 } },
    identity_namespace: "wizard-check",
    identity_fields: ["source_record_id"],
    normalization: { fields: [{ source_field: "id", transforms: [{ op: "trim" }] }] },
    rules: {
      ordered: [{ id: "default_invalid", predicate: { op: "always" }, outcome: { status: "invalid", effective_value_rule: "invalid", value: null }, on_value_error: null }],
      default_outcome: { status: "invalid", effective_value_rule: "invalid", value: null },
    },
    mapping: { fields: [{ canonical_field: "source_record_id", source_field: "id", fixed_value: null, required: true, transforms: [{ op: "trim" }] }] },
    time: { occurred_at_field: null, input_format: "auto", timezone: "UTC", invalid_policy: "received_at" },
    currency: { reporting_currency: "USD", source_currency_field: null, fixed_source_currency: "USD", conversion_policy: "same_currency_only" },
    patch_inputs: [],
    internal_outputs: { canonical_storage: true, reporting: true, dashboard: false, dashboard_revenue: false },
    destinations: [],
    ...overrides,
  };
}

const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

/**
 * state: { draft, flow, evidence, versions, runs, connections, calls[] , handlers? }
 * handlers(url, request, state) may return a response object to override the defaults.
 */
export async function openWizard(browser, state, { width = 1280, height = 900, path = `/admin/conversions/flows/${FLOW_ID}` } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  state.calls ??= [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (request.resourceType() === "document") {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/assets/admin/conversions/${cssName}"></head><body><div id="ko-conversions-root" data-page="flows" data-bootstrap-active="false"></div><script type="module" src="/assets/admin/conversions/${jsName}"></script></body></html>`,
      });
      return;
    }
    if (url.pathname === `/assets/admin/conversions/${jsName}`) return route.fulfill({ status: 200, contentType: "text/javascript", body: js });
    if (url.pathname === `/assets/admin/conversions/${cssName}`) return route.fulfill({ status: 200, contentType: "text/css", body: css });
    const body = method === "GET" ? null : request.postDataJSON();
    state.calls.push({ method, path: url.pathname, body });
    const custom = state.handlers?.(url, method, body, state);
    if (custom) return route.fulfill(custom);
    const flowPath = `/api/admin/conversions/v1/flows/${FLOW_ID}`;
    if (url.pathname === "/api/admin/conversions/ui-context") return route.fulfill(json(state.context ?? context));
    if (url.pathname === "/api/admin/conversions/v1/connections") {
      return route.fulfill(json({ items: state.connections ?? [
        { connection_id: SOURCE_ID, name: "Example Partner source", direction: "source", adapter_type: "generic_api", status: "active" },
        { connection_id: DESTINATION_ID, name: "Example ad platform", direction: "destination", adapter_type: "meta", status: "active" },
      ], next_cursor: null }));
    }
    if (url.pathname === "/api/admin/conversions/v1/runs") return route.fulfill(json({ items: state.runs ?? [], next_cursor: null }));
    if (url.pathname === "/api/admin/conversions/v1/lookup/event-types") return route.fulfill(json({ result: { event_types: ["quiz_completed", "offer_clicked"] } }));
    if (url.pathname === flowPath && method === "GET") {
      return route.fulfill(json({ result: { flow_id: FLOW_ID, name: state.draft.name, status: "draft", latest_version: state.draft.version, latest_version_status: "draft", active_version_id: null, row_version: state.draft.row_version, ...state.flow } }));
    }
    if (url.pathname === `${flowPath}/versions`) return route.fulfill(json({ items: state.versions ?? [], next_cursor: null }));
    if (url.pathname === `${flowPath}/drafts/${state.draft.version}/evidence`) {
      return state.evidence === undefined
        ? route.fulfill(json({ error: { code: "not_found", message: "Not found." } }, 404))
        : route.fulfill(json({ result: state.evidence }));
    }
    if (url.pathname === `${flowPath}/drafts/${state.draft.version}` && method === "GET") return route.fulfill(json({ result: state.draft }));
    if (url.pathname === `${flowPath}/drafts/${state.draft.version}` && method === "PATCH") {
      const { row_version: ignored, ...rest } = body;
      void ignored;
      state.draft = { ...state.draft, ...rest, row_version: state.draft.row_version + 1 };
      return route.fulfill(json({ result: { flow_id: FLOW_ID, flow_version_id: state.draft.flow_version_id, version: state.draft.version, row_version: state.draft.row_version } }));
    }
    return route.fulfill(json({ error: { code: "not_found", message: "Not found." } }, 404));
  });
  await page.goto(`https://cms.test${path}`);
  return page;
}

export async function launch() {
  return chromium.launch({ headless: true });
}

export async function noSideScroll(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}
