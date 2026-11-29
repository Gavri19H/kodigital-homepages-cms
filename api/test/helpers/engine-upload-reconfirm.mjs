// Drives the REAL Conversions Core upload routes (apps/core, ingress) end to
// end and prints the replies the CMS screen receives, as JSON on stdout:
//   firstSend  - the first "Confirm and send" while the queue is down (503)
//   waiting    - the upload read 11 minutes later (waiting_to_be_sent: true)
//   reconfirm  - the successful "Confirm again" reply (202)
//   afterRuns  - the upload read once the run moved on
// Usage: node engine-upload-reconfirm.mjs <kodigital-conversions root>
// Run as a separate Node process so Core's modules load exactly as in its own
// tests. The harness is the minimum of Core's core-manual-upload-flow test.
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const root = process.argv[2];
const core = (relative) => import(pathToFileURL(resolve(root, relative)).href);
const { fetch: coreFetch } = await core("apps/core/src/index.mjs");
const { fetch: ingressFetch } = await core("apps/ingress/src/worker.mjs");
const fixtures = await core("packages/testing/lib/core-fixtures.mjs");
const { migratedD1 } = await core("packages/testing/lib/d1-sqlite.mjs");
const { CORE_ACCOUNT, CORE_ACTOR, CORE_WORKSPACE, actorEnvelope, adminHeaders, coreEnv, flowDraftAdminBody } = fixtures;

const TICKET_KEY = Buffer.alloc(32, 9).toString("base64url");
const CREATED = "2026-07-29T21:00:00.000Z";
const API = "https://core.invalid/api/admin/conversions/v1";
const CONNECTION = "0198f0aa-0000-7000-8000-000000900001";
const FLOW = "0198f0aa-0000-7000-8000-000000900002";
const VERSION = "0198f0aa-0000-7000-8000-000000900003";
const sha = (value) => createHash("sha256").update(value).digest("hex");
const CSV = "id,occurred_at,payout\norder-1,2026-07-29T20:00:00.000Z,10.50\norder-2,2026-07-29T20:01:00.000Z,4.25\n";

const d1 = migratedD1({ applicationVersion: "cms-upload-reconfirm" });
const db = d1.database;
for (const key of ["public_ingress_acceptance", "parser_normalizer_consumption"]) {
  db.prepare(`INSERT INTO system_controls(control_key,value_json,row_version,updated_by,updated_at) VALUES(?,?,1,?,?)
    ON CONFLICT(control_key) DO UPDATE SET value_json=excluded.value_json`).run(key, "true", CORE_ACTOR, CREATED);
}
db.prepare(`INSERT INTO system_controls(control_key,value_json,row_version,updated_by,updated_at) VALUES(?,?,1,?,?)
  ON CONFLICT(control_key) DO UPDATE SET value_json=excluded.value_json`).run("global_emergency_stop", "false", CORE_ACTOR, CREATED);
const config = {
  adapter_type: "manual_upload", allowed_formats: ["csv", "json"], encoding: "utf-8", delimiter: ",", header_row: 1,
  sheet_selection: null, stable_row_id_fields: ["id"], maximum_bytes: 20_971_520, maximum_rows: 100_000,
  reporting_only_default: true, dry_run_confirmation_required: true,
};
db.prepare(`INSERT INTO connections(connection_id,public_id,workspace_id,name,description,direction,adapter_type,
  status,config_schema_version,config_json,created_by,created_at,updated_by,updated_at)
  VALUES(?,?,?,?,NULL,'source','manual_upload','active',1,?,?,?,?,?)`)
  .run(CONNECTION, CONNECTION, CORE_WORKSPACE, "Upload", JSON.stringify(config), CORE_ACTOR, CREATED, CORE_ACTOR, CREATED);
db.prepare(`INSERT INTO connection_account_bindings(connection_id,workspace_id,account_id,currency,created_at) VALUES(?,?,?,?,?)`)
  .run(CONNECTION, CORE_WORKSPACE, CORE_ACCOUNT, "USD", CREATED);
const base = flowDraftAdminBody(CONNECTION);
const draft = flowDraftAdminBody(CONNECTION, {
  identity_namespace: `upload-${CONNECTION}`,
  mapping: { fields: [
    ...base.mapping.fields,
    { canonical_field: "payout_amount", source_field: "payout", fixed_value: null, required: false, transforms: [{ op: "decimal" }] },
  ] },
  rules: {
    ordered: [{ id: "q1", predicate: { op: "always" }, on_value_error: null, outcome: {
      status: "qualified", effective_value_rule: "fixed_amount", value: { kind: "fixed", amount: "5.0000" },
    } }],
    default_outcome: { status: "invalid", effective_value_rule: "invalid", value: null },
  },
});
db.prepare(`INSERT INTO flows(flow_id,workspace_id,name,description,status,active_version_id,created_by,created_at,updated_by,updated_at,archived_at,row_version)
  VALUES(?,?,?,NULL,'active',NULL,?,?,?,?,NULL,1)`).run(FLOW, CORE_WORKSPACE, draft.name, CORE_ACTOR, CREATED, CORE_ACTOR, CREATED);
db.prepare(`INSERT INTO flow_versions(flow_version_id,flow_id,version_number,identity_namespace,status,product_scope,activity_label,
  vertical_label,offer_scope_json,primary_input_json,qualification_json,identity_json,mapping_json,time_json,currency_json,
  internal_outputs_json,config_hash,created_by,created_at,published_by,published_at)
  VALUES(?,?,1,?,'published',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
  VERSION, FLOW, draft.identity_namespace, draft.product_scope, draft.activity_label, draft.vertical_label,
  JSON.stringify(draft.offer_scope), JSON.stringify({ connection_id: CONNECTION, config: draft.primary_config }),
  JSON.stringify({ rules: draft.rules }), JSON.stringify({ fields: draft.identity_fields, normalization: draft.normalization }),
  JSON.stringify(draft.mapping), JSON.stringify(draft.time), JSON.stringify(draft.currency),
  JSON.stringify(draft.internal_outputs), createHash("sha256").update(VERSION).digest(), CORE_ACTOR, CREATED, CORE_ACTOR, CREATED,
);
db.prepare("UPDATE flows SET active_version_id=? WHERE flow_id=?").run(VERSION, FLOW);

const objects = new Map();
const bucket = Object.freeze({
  async put(key, value, options = {}) {
    const bytes = value instanceof Uint8Array ? Uint8Array.from(value) : new Uint8Array(Buffer.concat(await Array.fromAsync(value, (chunk) => Buffer.from(chunk))));
    if (typeof options.sha256 === "string" && sha(bytes) !== options.sha256) throw new Error("BadDigest");
    objects.set(key, bytes);
    return { key, size: bytes.byteLength };
  },
  async get(key) {
    const bytes = objects.get(key);
    return bytes ? Object.freeze({ async bytes() { return Uint8Array.from(bytes); }, async arrayBuffer() { return Uint8Array.from(bytes).buffer; } }) : null;
  },
  async head(key) { return objects.has(key) ? { key, size: objects.get(key).byteLength } : null; },
  async delete(key) { objects.delete(key); },
});
const queue = { fail: true, sent: 0 };
const queueBinding = Object.freeze({
  async send() { queue.sent += 1; },
  async sendBatch(messages) { if (queue.fail) throw new Error("queue down"); queue.sent += messages.length; },
});
const coreBindings = coreEnv(d1, {
  UPLOAD_TICKET_HMAC_KEY_B64URL: TICKET_KEY, SOURCE_ARCHIVE: bucket, SOURCE_QUEUE: queueBinding,
  CORE_RELEASE_STATE_V1_JSON: '{"schema_version":"core_release_state.v1","environment":"test","production_permissions":["production_flow_execution"],"local_test_permissions":[]}',
});
const ingress = Object.freeze({
  PUBLIC_INGRESS_ENABLED: "true", CORE_D1: d1, SOURCE_ARCHIVE: bucket, SOURCE_QUEUE: queueBinding, UPLOAD_TICKET_HMAC_KEY_B64URL: TICKET_KEY,
});
let key = 0;
async function call(method, path, body) {
  const headers = adminHeaders(actorEnvelope(), method === "GET" ? {} : { idempotency: `cms-upload-${key += 1}` });
  if (body !== undefined) headers.set("content-type", "application/json");
  const response = await coreFetch(new Request(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), coreBindings);
  return { status: response.status, body: await response.json() };
}

const bytes = new TextEncoder().encode(CSV);
const init = await call("POST", "/uploads/init", {
  connection_id: CONNECTION, filename: "report.csv", media_type: "text/csv", byte_count: bytes.byteLength, checksum: sha(bytes),
});
if (init.status !== 201) throw new Error(`init ${init.status} ${JSON.stringify(init.body)}`);
const put = await ingressFetch(new Request(init.body.result.upload_url, {
  method: "PUT", body: bytes, duplex: "half",
  headers: { authorization: `Bearer ${init.body.result.ticket}`, "content-type": "text/csv", "content-length": String(bytes.byteLength) },
}), ingress);
if (put.status !== 201) throw new Error(`put ${put.status}`);
const uploadId = init.body.result.upload_id;
const checked = await call("POST", `/uploads/${uploadId}/complete`, { checksum: sha(bytes) });
const confirm = () => call("POST", `/uploads/${uploadId}/confirm`, { checksum: sha(bytes), valid_rows: 2 });
const firstSend = await confirm();
db.prepare("UPDATE manual_uploads SET sent_at=? WHERE upload_id=?").run(new Date(Date.now() - 11 * 60_000).toISOString(), uploadId);
const waiting = await call("GET", `/uploads/${uploadId}`);
queue.fail = false;
const reconfirm = await confirm();
const queued = queue.sent;
db.prepare("UPDATE runs SET status='completed',completed_at=started_at").run();
const afterRuns = await call("GET", `/uploads/${uploadId}`);
process.stdout.write(JSON.stringify({ checked, firstSend, waiting, reconfirm, afterRuns, queued }));
d1.close();
