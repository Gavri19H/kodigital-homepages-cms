// Browser checks for the Flow wizard fixes (FIXES #1-#4, #7-#9) and the new Flow screens:
// rule and step editors, delivery settings, versions with rollback by click, Archive, Run now.
// Run from api/ after `npm run build:conversions-admin`:
//   node test/conversions-flow-wizard-browser.mjs [screenshot-dir]
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import {
  baseDraft, DESTINATION_ID, FLOW_ID, launch, noSideScroll, openWizard, SAMPLE_A, SOURCE_ID,
} from "./conversions-flow-wizard-harness.mjs";

const shots = process.argv[2] ?? null;
if (shots) mkdirSync(shots, { recursive: true });
const results = [];
const browser = await launch();

async function scenario(name, run) {
  try {
    await run();
    results.push({ name, result: "PASS" });
  } catch (error) {
    results.push({ name, result: "FAIL", error: String(error?.message ?? error).split("\n")[0] });
  }
}

const patches = (state) => state.calls.filter((call) => call.method === "PATCH");
const visitorFields = [
  { canonical_field: "source_record_id", source_field: "id", fixed_value: null, required: true, transforms: [] },
  { canonical_field: "click_id", source_field: "sub1", fixed_value: null, required: false, transforms: [] },
];
const preview = (kind, extra = {}) => ({
  kind, preview_hash: { "source-preview": "a", "rule-preview": "c", "destination-preview": "d" }[kind].repeat(64),
  sample_reference: SAMPLE_A, patch_sample_references: [], requested_sample_count: 25,
  evaluation_status: "evaluated", production_effects: false, seen: 1, qualified: 1, waiting: 0, ignored: 0,
  invalid: 0, duplicate: 0, ambiguous: 0, conflict: 0, effective_value: "12.5000", preview_ready: true,
  created_at: "2026-11-29T10:00:00.000Z", expires_at: "2099-01-01T00:00:00.000Z", current: true, expired: false,
  ...(kind === "destination-preview" ? { destination_evaluation_status: "evaluated", destination_count: 1, destination_ready_count: 1, destination_blocked_count: 0, fanout_count: 1, suppression_count: 0, dispatch_prepared_count: 0, external_requests_made: 0 } : {}),
  ...extra,
});

try {
  await scenario("#1 Save and continue with no changes saves nothing and moves on", async () => {
    const state = { draft: baseDraft() };
    const page = await openWizard(browser, state);
    await page.getByRole("heading", { name: "Wizard check Flow" }).waitFor();
    await page.getByRole("button", { name: /^(Save and continue|Continue)$/u }).click();
    await page.getByRole("heading", { name: "Primary source", level: 3 }).waitFor();
    await page.waitForTimeout(1500);
    assert.equal(patches(state).length, 0, "no save without a change");
    await page.close();
  });

  await scenario("#1 a real change is saved once; reverting an edit saves nothing", async () => {
    const state = { draft: baseDraft() };
    const page = await openWizard(browser, state);
    const name = page.getByRole("textbox", { name: /^Name/u });
    await name.fill("Wizard check Flow 2");
    await name.fill("Wizard check Flow");
    await page.waitForTimeout(1500);
    assert.equal(patches(state).length, 0, "reverted edit is not a change");
    await name.fill("Renamed Flow");
    await page.waitForTimeout(1600);
    assert.equal(patches(state).length, 1);
    assert.equal(patches(state)[0].body.name, "Renamed Flow");
    await page.close();
  });

  await scenario("#2 step buttons save real changes before moving, like Save and continue", async () => {
    const state = { draft: baseDraft() };
    const page = await openWizard(browser, state);
    await page.getByRole("textbox", { name: /^Name/u }).fill("Moved Flow");
    await page.getByRole("button", { name: /Identify events/u }).click();
    await page.getByRole("heading", { name: "Identify events", level: 3 }).waitFor();
    assert.equal(patches(state).length, 1, "the step button saved the edit");
    assert.equal(patches(state)[0].body.name, "Moved Flow");
    await page.close();
  });

  await scenario("#2 a save that can't happen is not lost silently when moving", async () => {
    const state = { draft: baseDraft() };
    const page = await openWizard(browser, state);
    await page.getByRole("button", { name: /Qualification/u }).click();
    await page.getByRole("heading", { name: "Qualification", level: 3 }).waitFor();
    // Make rule 1 incomplete: a condition without a field cannot be saved.
    const match = page.locator(".ko-flow-rule select").first();
    await match.selectOption("equals");
    let dialogText = "";
    page.once("dialog", async (dialog) => { dialogText = dialog.message(); await dialog.dismiss(); });
    await page.getByRole("button", { name: /Map fields/u }).click();
    await page.waitForTimeout(300);
    assert.match(dialogText, /not saved yet/iu);
    await page.getByRole("heading", { name: "Qualification", level: 3 }).waitFor();
    assert.equal(patches(state).length, 0);
    await page.close();
  });

  await scenario("#9 the first save opens the new Flow on step 2", async () => {
    const state = {
      draft: baseDraft(),
      handlers(url, method) {
        if (method === "POST" && url.pathname === "/api/admin/conversions/v1/flows") {
          return { status: 201, contentType: "application/json", body: JSON.stringify({ result: { flow_id: FLOW_ID, flow_version_id: state.draft.flow_version_id, version: 1, row_version: 1 } }) };
        }
        return null;
      },
    };
    const page = await openWizard(browser, state, { path: "/admin/conversions/flows/new" });
    await page.getByRole("textbox", { name: /^Name/u }).fill("Brand new Flow");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await page.waitForURL(`**/admin/conversions/flows/${FLOW_ID}`);
    await page.getByRole("heading", { name: "Primary source", level: 3 }).waitFor();
    await page.close();
  });

  await scenario("#8 consent wording names a legal basis", async () => {
    const state = { draft: baseDraft({ mapping: { fields: visitorFields } }) };
    const page = await openWizard(browser, state);
    await page.getByRole("button", { name: /Map fields/u }).click();
    await page.getByText("We have a legal basis to share visitor data with ad platforms (for example, a privacy notice)").waitFor();
    assert.equal(await page.getByText(/The visitor agreed/u).count(), 0);
    await page.close();
  });

  await scenario("#7 renaming the visitor key column keeps the lookup on", async () => {
    const fields = [...visitorFields,
      { canonical_field: "personal_data_consent", source_field: null, fixed_value: "true", required: false, transforms: [] },
      ...["fbc", "client_ip_address", "client_user_agent"].map((fill) => ({ canonical_field: fill, source_field: `kd_visitor_${fill}`, fixed_value: null, required: false, transforms: [] }))];
    const state = { draft: baseDraft({ mapping: { fields }, visitor_lookup: { key_source_field: "sub1", key_kind: "click_id", event_types: ["quiz_completed"], fill: ["fbc", "client_ip_address", "client_user_agent"] } }) };
    const page = await openWizard(browser, state);
    await page.getByRole("button", { name: /Map fields/u }).click();
    await page.locator(".ko-mapping-row").nth(1).getByLabel("Source column").fill("subid");
    await page.waitForTimeout(1600);
    const saved = patches(state).at(-1)?.body;
    assert.ok(saved, "saved");
    assert.equal(saved.visitor_lookup?.key_source_field, "subid");
    assert.equal(await page.getByLabel("Find our visitor for each conversion").isChecked(), true);
    await page.close();
  });

  await scenario("#3 previews kept on the server tick the step-10 checklist and allow Review publish", async () => {
    const state = {
      draft: baseDraft(),
      runs: [{ run_id: SAMPLE_A, connection_id: SOURCE_ID, flow_id: FLOW_ID, status: "completed", preview_sample_ready: true, started_at: "2026-11-29T09:00:00.000Z" }],
      evidence: {
        flow_id: FLOW_ID, version: 1, draft_row_version: 1, config_sha256: "1".repeat(64), server_time: "2026-11-29T10:01:00.000Z",
        previews: { "source-preview": preview("source-preview"), "rule-preview": preview("rule-preview"), "destination-preview": preview("destination-preview") },
        review: null,
      },
    };
    const page = await openWizard(browser, state);
    await page.getByRole("button", { name: /Offer ownership and publish/u }).click();
    const checklist = page.getByRole("list", { name: "Before you publish" });
    await checklist.waitFor();
    assert.equal(await checklist.locator('li[data-state="done"]').count(), 3);
    assert.equal(await page.getByRole("button", { name: "Review publish" }).isDisabled(), false);
    if (shots) await page.screenshot({ path: `${shots}/flow-checklist-1280.png`, fullPage: true });
    await page.close();
  });

  await scenario("#3 an expired preview shows Run again, which reruns with the saved sample", async () => {
    const state = {
      draft: baseDraft(),
      evidence: {
        flow_id: FLOW_ID, version: 1, draft_row_version: 1, config_sha256: "1".repeat(64), server_time: "2026-11-29T10:30:00.000Z",
        previews: { "source-preview": preview("source-preview", { expired: true }), "rule-preview": null, "destination-preview": null },
        review: null,
      },
      handlers(url, method, body) {
        if (method === "POST" && url.pathname.endsWith("/source-preview")) {
          return { status: 200, contentType: "application/json", body: JSON.stringify({ result: { ...preview("source-preview"), current: undefined, expired: undefined, sample_reference: body.sample_reference } }) };
        }
        return null;
      },
    };
    const page = await openWizard(browser, state);
    await page.getByRole("button", { name: /Offer ownership and publish/u }).click();
    const source = page.getByRole("list", { name: "Before you publish" }).locator("li").first();
    await source.getByText(/previews last 15 minutes/u).waitFor();
    await source.getByRole("button", { name: "Run again" }).click();
    await source.locator(".ko-check-mark", { hasText: "✓" }).waitFor();
    const post = state.calls.find((call) => call.method === "POST" && call.path.endsWith("/source-preview"));
    assert.equal(post?.body.sample_reference, SAMPLE_A);
    await page.close();
  });

  await scenario("#4 after publish the page says it is paused and offers Resume right there", async () => {
    let published = false;
    const state = {
      draft: baseDraft(),
      evidence: { flow_id: FLOW_ID, version: 1, draft_row_version: 1, config_sha256: "1".repeat(64), server_time: "2026-11-29T10:01:00.000Z", previews: { "source-preview": preview("source-preview"), "rule-preview": preview("rule-preview"), "destination-preview": preview("destination-preview") }, review: null },
      handlers(url, method) {
        const flowPath = `/api/admin/conversions/v1/flows/${FLOW_ID}`;
        const json = (body) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
        if (method === "POST" && url.pathname.endsWith("/publish-preview")) return json({ result: { decision: "ready", blockers: [], warnings: [], preview_token: "token", ownership_scope_count: 1, ownership_conflict_count: 0, expires_at: "2099-01-01T00:00:00.000Z", production_effects: false } });
        if (method === "POST" && url.pathname.endsWith("/publish")) { published = true; return json({ result: { flow_id: FLOW_ID, status: "paused", row_version: 2 } }); }
        if (method === "GET" && url.pathname === flowPath && published) return json({ result: { flow_id: FLOW_ID, name: "Wizard check Flow", status: "paused", latest_version: 1, latest_version_status: "published", active_version_id: state.draft.flow_version_id, row_version: 2 } });
        if (method === "GET" && url.pathname === `${flowPath}/drafts/1` && published) return json({ result: { ...state.draft, status: "published", row_version: 2 } });
        return null;
      },
    };
    const page = await openWizard(browser, state);
    await page.getByRole("button", { name: /Offer ownership and publish/u }).click();
    await page.getByRole("button", { name: "Review publish" }).click();
    await page.getByRole("button", { name: "Publish exact reviewed draft" }).click();
    const notice = page.locator(".ko-published-paused");
    await notice.getByText(/Published\. It is paused/u).waitFor();
    await notice.getByRole("button", { name: "Resume" }).click();
    await page.getByRole("dialog", { name: "Confirm Flow resume" }).waitFor();
    await page.close();
  });

  await scenario("versions list rolls back by click, with no typed version number", async () => {
    const state = {
      draft: baseDraft({ version: 3, status: "published" }),
      flow: { status: "active", latest_version: 3, latest_version_status: "published", active_version_id: "v3", row_version: 7 },
      versions: [
        { flow_version_id: "v3", version: 3, status: "published", created_at: "2026-11-20T00:00:00.000Z", published_at: "2026-11-20T01:00:00.000Z", is_active: true },
        { flow_version_id: "v2", version: 2, status: "published", created_at: "2026-11-10T00:00:00.000Z", published_at: "2026-11-10T01:00:00.000Z", is_active: false },
        { flow_version_id: "v1", version: 1, status: "draft", created_at: "2026-11-01T00:00:00.000Z", published_at: null, is_active: false },
      ],
      handlers(url, method) {
        if (method === "POST" && url.pathname.endsWith("/rollback")) return { status: 200, contentType: "application/json", body: JSON.stringify({ result: { flow_id: FLOW_ID, status: "paused", row_version: 8 } }) };
        return null;
      },
    };
    const page = await openWizard(browser, state);
    await page.getByRole("heading", { name: "Versions" }).waitFor();
    assert.equal(await page.getByRole("button", { name: /Roll back to version 1/u }).count(), 0, "a draft is not a rollback target");
    assert.equal(await page.getByRole("button", { name: /Roll back to version 3/u }).count(), 0, "the live version is not a target");
    await page.getByRole("button", { name: "Roll back to version 2" }).click();
    const dialog = page.getByRole("dialog", { name: "Confirm Flow rollback" });
    await dialog.waitFor();
    assert.equal(await dialog.locator('input[type="number"]').count(), 0);
    await dialog.getByRole("button", { name: "Confirm rollback" }).click();
    await page.waitForTimeout(300);
    const post = state.calls.find((call) => call.method === "POST" && call.path.endsWith("/rollback"));
    assert.deepEqual(post?.body, { row_version: 1, target_version: 2, reason: "operator_rollback" });
    if (shots) {
      await page.reload();
      await page.getByRole("heading", { name: "Versions" }).waitFor();
      await page.screenshot({ path: `${shots}/flow-versions-1280.png`, fullPage: true });
    }
    await page.close();
  });

  await scenario("delivery settings are edited and checked against the limits", async () => {
    const draft = baseDraft({ destinations: [{
      connection_id: DESTINATION_ID, enabled: false,
      event_filter: { qualification_statuses: ["qualified"], required_fields: ["event_id", "occurred_at"] },
      mapping: { event_name: "Lead", event_id_field: "event_id", event_time_field: "occurred_at", value_field: null, currency_field: null, click_id_field: null, source_url_field: null, action_source: "other", query_templates: [], header_templates: [], body_template: null },
      delivery_policy: { batch_size: 100, maximum_attempts: 12, maximum_age_seconds: 604800, retry_profile: "bounded_24h", unknown_outcome_policy: "hold_for_review", dedupe_mode: "provider_native" },
    }] });
    const state = { draft };
    const page = await openWizard(browser, state);
    await page.getByRole("button", { name: /Choose outputs/u }).click();
    await page.getByText("Delivery settings").click();
    const batch = page.getByLabel("Events per send");
    await batch.fill("2000");
    await page.getByText("Events per send must be a whole number from 1 to 1000.").waitFor();
    await page.waitForTimeout(1500);
    assert.equal(patches(state).length, 0, "an out-of-range value is not sent");
    await batch.fill("50");
    await page.getByLabel("Preventing repeats").selectOption("idempotency_header");
    await page.getByLabel("Waiting").check();
    await page.waitForTimeout(1600);
    const saved = patches(state).at(-1)?.body.destinations[0];
    assert.equal(saved.delivery_policy.batch_size, 50);
    assert.equal(saved.delivery_policy.dedupe_mode, "idempotency_header");
    assert.deepEqual(saved.event_filter.qualification_statuses, ["qualified", "waiting"]);
    if (shots) await page.screenshot({ path: `${shots}/flow-delivery-1280.png`, fullPage: true });
    await page.close();
  });

  for (const width of [1280, 770, 375]) await scenario(`Click ID to send starts empty and the publish step warns at ${width} px (R4-1)`, async () => {
    const TABOOLA_ID = "0198f0aa-0000-7000-8000-0000000000ab";
    const state = {
      draft: baseDraft({ destinations: [{
        connection_id: TABOOLA_ID, enabled: true,
        event_filter: { qualification_statuses: ["qualified"], required_fields: ["event_id", "occurred_at"] },
        mapping: { event_name: "Lead", event_id_field: "event_id", event_time_field: "occurred_at", value_field: null, currency_field: null, click_id_field: null, source_url_field: null, action_source: "other", query_templates: [], header_templates: [], body_template: null },
        delivery_policy: { batch_size: 100, maximum_attempts: 12, maximum_age_seconds: 604800, retry_profile: "bounded_24h", unknown_outcome_policy: "hold_for_review", dedupe_mode: "provider_native" },
      }] }),
      connections: [
        { connection_id: SOURCE_ID, name: "Example Partner source", direction: "source", adapter_type: "generic_api", status: "active" },
        { connection_id: TABOOLA_ID, name: "Example Taboola", direction: "destination", adapter_type: "taboola", status: "active" },
      ],
    };
    const page = await openWizard(browser, state, { width, height: 900 });
    await page.getByRole("heading", { name: "Wizard check Flow" }).waitFor();
    await page.locator(".ko-step-rail button").nth(9).click();
    const notice = page.locator("[data-missing-click-id]");
    await notice.getByText('Destination 1 (Taboola) has no click ID to send, so Taboola cannot match these conversions to its ad clicks. Choose one in "Click ID to send".').waitFor();
    assert(await noSideScroll(page), `publish step scrolls sideways at ${width}px`);
    if (shots) await page.screenshot({ path: `${shots}/flow-missing-click-id-${width}.png`, fullPage: true });
    await page.locator(".ko-step-rail button").nth(7).click();
    const picker = page.getByLabel("Click ID to send");
    await picker.waitFor();
    assert.equal(await picker.inputValue(), "", "nothing is selected while no click ID is saved");
    assert.equal(await picker.locator("option").first().textContent(), "Choose a click ID…");
    await page.getByText("No click ID is chosen, so the ad platform cannot match these conversions to its ad clicks.").waitFor();
    // R4 round 2 N2: a switched-off destination sends nothing, so no publish warning.
    const eligible = page.getByLabel("Eligible after publish and control activation");
    await eligible.uncheck();
    await page.locator(".ko-step-rail button").nth(9).click();
    await page.getByRole("heading", { name: "Ownership review and publish" }).waitFor();
    assert.equal(await page.locator("[data-missing-click-id]").count(), 0, "no warning for a switched-off destination");
    await page.locator(".ko-step-rail button").nth(7).click();
    await eligible.check();
    await picker.selectOption("tblci");
    await page.waitForTimeout(1600);
    assert.equal(patches(state).at(-1)?.body.destinations[0].mapping.click_id_field, "tblci");
    await page.locator(".ko-step-rail button").nth(9).click();
    await page.getByRole("heading", { name: "Ownership review and publish" }).waitFor();
    assert.equal(await page.locator("[data-missing-click-id]").count(), 0, "the warning goes once a click ID is chosen");
    await page.close();
  });

  await scenario("Archive Flow for a never-published Flow", async () => {
    const state = {
      draft: baseDraft(),
      handlers(url, method) {
        if (method === "POST" && url.pathname.endsWith("/archive")) return { status: 200, contentType: "application/json", body: JSON.stringify({ result: { flow_id: FLOW_ID, status: "archived", archived_at: "2026-11-29T00:00:00.000Z", row_version: 2 } }) };
        if (url.pathname === "/api/admin/conversions/v1/flows" && method === "GET") return { status: 200, contentType: "application/json", body: JSON.stringify({ items: [], next_cursor: null }) };
        return null;
      },
    };
    const page = await openWizard(browser, state);
    await page.getByRole("button", { name: "Archive Flow" }).click();
    await page.getByRole("dialog", { name: "Confirm Flow archive" }).getByRole("button", { name: "Confirm archive" }).click();
    await page.waitForURL("**/admin/conversions/flows");
    const post = state.calls.find((call) => call.method === "POST" && call.path.endsWith("/archive"));
    assert.deepEqual(post?.body, { row_version: 1, reason: "operator_archive" });
    await page.close();
  });

  await scenario("Run now and the schedule line for a pulled source", async () => {
    const state = {
      draft: baseDraft({ version: 1, status: "published" }),
      flow: { status: "active", latest_version: 1, latest_version_status: "published", active_version_id: "v1", next_run_at: "2026-11-30T06:00:00.000Z" },
      connections: [{ connection_id: SOURCE_ID, name: "Example Partner report", direction: "source", adapter_type: "generic_api", status: "active", config: { schedule: { type: "daily", local_time: "06:00", timezone: "UTC" } } }],
      runs: [{ run_id: SAMPLE_A, connection_id: SOURCE_ID, flow_id: FLOW_ID, status: "completed", preview_sample_ready: true, started_at: "2026-11-29T06:00:00.000Z" }],
      handlers(url, method) {
        if (method === "POST" && url.pathname.endsWith("/run")) return { status: 202, contentType: "application/json", body: JSON.stringify({ result: { run_id: "0198f0aa-0000-7000-8000-0000000000aa", status: "queued" } }) };
        return null;
      },
    };
    const page = await openWizard(browser, state);
    const line = page.getByTestId("flow-schedule-line");
    await line.waitFor();
    assert.match(await line.textContent(), /Runs every day at 06:00 \(UTC\)\. Last run: 2026-11-29T06:00:00\.000Z \(completed\)\. Next run: 2026-11-30T06:00:00\.000Z\./u);
    await page.getByRole("button", { name: "Run now" }).click();
    await page.getByRole("dialog", { name: "Confirm Flow run" }).getByRole("button", { name: "Confirm run" }).click();
    await page.getByText(/Run started/u).waitFor();
    const post = state.calls.find((call) => call.method === "POST" && call.path.endsWith("/run"));
    assert.deepEqual(post?.body, { reason: "operator_manual_run" });
    await page.close();
  });

  await scenario("full rule editor and step editors are mounted", async () => {
    const state = { draft: baseDraft() };
    const page = await openWizard(browser, state);
    await page.getByRole("button", { name: /Qualification/u }).click();
    const match = page.locator(".ko-flow-rule select").first();
    const options = await match.locator("option").count();
    assert.ok(options >= 20, `20 condition choices (saw ${options})`);
    await page.getByRole("button", { name: /Map fields/u }).click();
    const steps = page.locator(".ko-mapping-row").first().locator(".ko-flow-steps");
    await steps.waitFor();
    assert.equal(await page.locator(".ko-mapping-row").first().getByLabel("Transforms").count(), 0, "no plain-text transform box");
    await page.close();
  });

  for (const width of [770, 375]) await scenario(`every step fits a ${width} px screen without sideways scrolling`, async () => {
    const state = {
      draft: baseDraft({ destinations: [{
        connection_id: DESTINATION_ID, enabled: false,
        event_filter: { qualification_statuses: ["qualified"], required_fields: ["event_id"] },
        mapping: { event_name: "Lead", event_id_field: "event_id", event_time_field: "occurred_at", value_field: null, currency_field: null, click_id_field: null, source_url_field: null, action_source: "other", query_templates: [], header_templates: [], body_template: null },
        delivery_policy: { batch_size: 100, maximum_attempts: 12, maximum_age_seconds: 604800, retry_profile: "bounded_24h", unknown_outcome_policy: "hold_for_review", dedupe_mode: "provider_native" },
      }] }),
      versions: [{ flow_version_id: "v1", version: 1, status: "draft", created_at: "2026-11-01T00:00:00.000Z", published_at: null, is_active: false }],
      evidence: { flow_id: FLOW_ID, version: 1, draft_row_version: 1, config_sha256: "1".repeat(64), server_time: "2026-11-29T10:01:00.000Z", previews: { "source-preview": preview("source-preview"), "rule-preview": preview("rule-preview", { expired: true }), "destination-preview": null }, review: null },
    };
    const page = await openWizard(browser, state, { width, height: 812 });
    await page.getByRole("heading", { name: "Wizard check Flow" }).waitFor();
    const wide = [];
    for (let index = 0; index < 10; index += 1) {
      await page.locator(".ko-step-rail button").nth(index).click();
      await page.waitForTimeout(150);
      if (index === 7) await page.getByText("Delivery settings").click();
      if (!await noSideScroll(page)) wide.push(index + 1);
      if (shots && [0, 4, 5, 7, 9].includes(index)) await page.screenshot({ path: `${shots}/flow-step${index + 1}-${width}.png`, fullPage: true });
    }
    assert.deepEqual(wide, [], `steps wider than the screen: ${wide.join(", ")}`);
    await page.close();
  });
} finally {
  await browser.close();
}

for (const item of results) process.stdout.write(`${item.result}  ${item.name}${item.error ? `\n      ${item.error}` : ""}\n`);
const failed = results.filter((item) => item.result === "FAIL").length;
process.stdout.write(`${results.length - failed} passed, ${failed} failed\n`);
process.exitCode = failed === 0 ? 0 : 1;
