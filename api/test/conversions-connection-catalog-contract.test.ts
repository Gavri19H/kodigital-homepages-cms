import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

import { CONVERSIONS_CORE_ROOT, HAS_CONVERSIONS_CORE } from "./helpers/conversions-core-root";
import {
  buildPostbackLink,
  CONNECTION_ADAPTERS,
  CONNECTION_CONFIG_SECTIONS,
  credentialTypesForAdapter,
  generatePostbackToken,
  defaultConnectionConfig,
  normalizeConnectionConfigField,
  presentConfigField,
  type ConnectionAdapter,
} from "../src/admin/conversions/app/connection-catalog";

type JsonObject = Record<string, unknown>;

interface SchemaNode {
  readonly const?: unknown;
  readonly items?: SchemaNode;
  readonly oneOf?: ReadonlyArray<SchemaNode>;
  readonly properties?: Readonly<Record<string, SchemaNode>>;
  readonly required?: ReadonlyArray<string>;
}

interface AdminContractsFile {
  readonly body_contracts: Readonly<Record<string, SchemaNode>>;
}

// Resolved independently of where this worktree lives — see
// ./helpers/conversions-core-root. Empty string when Core is absent; every
// `resolve(CORE_ROOT, ...)` below sits inside a test body that only runs under
// the `describe.skipIf(!HAS_CONVERSIONS_CORE)` guard, so it is never evaluated.
const CORE_ROOT = CONVERSIONS_CORE_ROOT ?? "";

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function valueAtPath(value: JsonObject, path: string): unknown {
  let current: unknown = value;
  for (const segment of path.split(".")) {
    if (!isObject(current)) return undefined;
    current = current[segment];
  }
  return current;
}

function schemaAtPath(schema: SchemaNode, path: string): SchemaNode | undefined {
  let current: SchemaNode | undefined = schema;
  for (const segment of path.split(".")) current = current?.properties?.[segment];
  return current;
}

function expectValueKeysInSchema(value: unknown, schema: SchemaNode, path: string): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      if (isObject(item) && schema.items !== undefined) {
        expectValueKeysInSchema(item, schema.items, `${path}[]`);
      }
    }
    return;
  }
  if (!isObject(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const childSchema = schema.properties?.[key];
    expect(childSchema, `${path}.${key} must exist in the Core schema`).toBeDefined();
    if (childSchema !== undefined) expectValueKeysInSchema(child, childSchema, `${path}.${key}`);
  }
}

function completedConfig(adapter: ConnectionAdapter): JsonObject {
  const config = structuredClone(defaultConnectionConfig(adapter, "Asia/Jerusalem"));
  if (adapter === "generic_api") {
    config.base_url = "https://source.example.test/v1/rows";
    config.approved_origins = ["https://source.example.test"];
  } else if (adapter === "managed_email") {
    config.allowed_sender_domains = ["reports.example.test"];
  } else if (adapter === "gmail_inbox") {
    config.label_name = "Partner reports";
  } else if (adapter === "google_sheets") {
    config.spreadsheet_id = "spreadsheet-1";
    config.worksheet_id = "worksheet-1";
    config.worksheet_name = "Conversions";
  } else if (adapter === "microsoft_excel") {
    config.tenant_id = "tenant-1";
    config.site_id = "site-1";
    config.drive_id = "drive-1";
    config.item_id = "item-1";
    config.table_id = "table-1";
  } else if (adapter === "meta") {
    config.dataset_id = "dataset-1";
    config.api_version = "v25.0";
  } else if (adapter === "google_data_manager") {
    config.customer_id = "customer-1";
    config.destination_id = "destination-1";
    config.api_version = "v1";
    config.schema_version = "v1";
  } else if (adapter === "taboola") {
    config.advertiser_id = "advertiser-1";
  } else if (adapter === "outbrain") {
    config.marketer_id = "marketer-1";
  } else if (adapter === "newsbreak") {
    config.account_id = "account-1";
    config.pixel_id = "pixel-1";
    config.partner_id = "partner-1";
    config.endpoint_contract_version = "v1";
  } else if (adapter === "generic_https") {
    config.url = "https://destination.example.test/events";
    config.approved_hosts = ["destination.example.test"];
  }
  return config;
}

function runNativeCoreValidation(input: {
  readonly bodies: ReadonlyArray<JsonObject>;
  readonly credentials: ReadonlyArray<{
    readonly adapter: ConnectionAdapter;
    readonly credentialType: string;
    readonly expected: boolean;
  }>;
}): { readonly bodyCount: number; readonly credentialCount: number; readonly result: "PASS" } {
  const payload = Buffer.from(JSON.stringify({
    ...input,
    requestModule: pathToFileURL(resolve(CORE_ROOT, "apps/core/src/request.mjs")).href,
    connectionModule: pathToFileURL(
      resolve(CORE_ROOT, "apps/core/src/connection-repository.mjs"),
    ).href,
  })).toString("base64url");
  const script = `
    const input = JSON.parse(Buffer.from(process.argv.at(-1), "base64url").toString("utf8"));
    const { parseRouteBody } = await import(input.requestModule);
    const {
      validateConnectionConfigForAdapter,
      validateConnectionCredentialTypeForAdapter,
    } = await import(input.connectionModule);
    const route = {
      body: "json",
      body_contract: { id: "connections-create-request", version: 1 },
    };
    for (const body of input.bodies) {
      // Compared by content: some validators (gmail_inbox) return a copy with defaults filled in.
      if (JSON.stringify(validateConnectionConfigForAdapter(body.config, body.adapter_type)) !== JSON.stringify(body.config)) {
        throw new Error("semantic validator changed the config");
      }
      const request = new Request("https://core.invalid/api/admin/conversions/v1/connections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const parsed = await parseRouteBody(request, route);
      if (JSON.stringify(parsed) !== JSON.stringify(body)) {
        throw new Error("Core body parser changed the request");
      }
    }
    for (const item of input.credentials) {
      let accepted = true;
      try {
        validateConnectionCredentialTypeForAdapter(item.adapter, item.credentialType);
      } catch {
        accepted = false;
      }
      if (accepted !== item.expected) {
        throw new Error(\`credential allowlist mismatch:\${item.adapter}:\${item.credentialType}\`);
      }
    }
    process.stdout.write(JSON.stringify({
      bodyCount: input.bodies.length,
      credentialCount: input.credentials.length,
      result: "PASS",
    }));
  `;
  return JSON.parse(execFileSync(
    process.execPath,
    ["--no-warnings", "--input-type=module", "--eval", script, payload],
    { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
  )) as { readonly bodyCount: number; readonly credentialCount: number; readonly result: "PASS" };
}

// The three `it.skipIf(!HAS_CONVERSIONS_CORE)` tests below are SKIPPED WITHOUT A
// CONVERSIONS CORE CHECKOUT (Core is a separate repo; CI checks out only this
// one). What those skips cost: each runs the CMS connection catalog against
// Core's REAL generated admin-contracts.v1.json schema and Core's REAL
// request/connection-repository validators in a child process — the 14 adapters
// with their defaults and editable paths, every documented UI draft being
// accepted by Core, and the write-only credential allowlist. Nothing in this
// repo can substitute: the claim IS agreement with the other side. Assertions
// are unchanged and run verbatim whenever Core is present
// (CONVERSIONS_CORE_ROOT=<path to kodigital-conversions>). The fourth test is
// pure in-repo catalog behaviour and is deliberately NOT guarded — it must keep
// running everywhere.
describe("Connections UI/Core closed-contract parity", () => {
  it.skipIf(!HAS_CONVERSIONS_CORE)("keeps all 14 UI adapters, defaults, and editable paths inside the exact Core schema", () => {
    const contracts = JSON.parse(readFileSync(
      resolve(CORE_ROOT, "packages/contracts/generated/admin-contracts.v1.json"),
      "utf8",
    )) as AdminContractsFile;
    const createSchema = contracts.body_contracts["connections-create-request"];
    const branches = createSchema?.properties?.config?.oneOf;
    expect(CONNECTION_ADAPTERS).toHaveLength(14);
    expect(branches).toHaveLength(14);

    for (const definition of CONNECTION_ADAPTERS) {
      const branch = branches?.find(
        (candidate) => candidate.properties?.adapter_type?.const === definition.value,
      );
      expect(branch, `${definition.value} must have one Core config branch`).toBeDefined();
      if (branch === undefined) continue;

      const defaults = defaultConnectionConfig(definition.value, "Asia/Jerusalem");
      expect(defaults.adapter_type).toBe(definition.value);
      for (const required of branch.required ?? []) {
        expect(
          Object.hasOwn(defaults, required),
          `${definition.value}.${required} must exist in the UI default`,
        ).toBe(true);
      }
      expectValueKeysInSchema(defaults, branch, definition.value);

      for (const section of CONNECTION_CONFIG_SECTIONS[definition.value]) {
        for (const field of section.fields) {
          expect(
            schemaAtPath(branch, field.path),
            `${definition.value}.${field.path} must exist in the Core schema`,
          ).toBeDefined();
          if (field.visibleWhen !== undefined) {
            expect(
              schemaAtPath(branch, field.visibleWhen.path),
              `${definition.value}.${field.visibleWhen.path} visibility source must exist`,
            ).toBeDefined();
          }
        }
      }
    }
  });

  it.skipIf(!HAS_CONVERSIONS_CORE)("turns every documented UI draft into a body accepted by Core schema and semantics", () => {
    const bodies = CONNECTION_ADAPTERS.map((definition) => ({
        name: `${definition.label} contract fixture`,
        direction: definition.direction,
        adapter_type: definition.value,
        config_schema_version: 1,
        config: completedConfig(definition.value),
        account_id: "kodigital-primary",
        currency: "USD",
      }));
    expect(runNativeCoreValidation({ bodies, credentials: [] })).toEqual({
      bodyCount: 14,
      credentialCount: 0,
      result: "PASS",
    });
  });

  it("keeps custom schedule intervals editable and removes them outside custom mode", () => {
    for (const definition of CONNECTION_ADAPTERS) {
      const defaults = defaultConnectionConfig(definition.value, "Asia/Jerusalem");
      const customScheduleTypes = CONNECTION_CONFIG_SECTIONS[definition.value]
        .flatMap((section) => section.fields)
        .filter((field) => field.options?.some((option) => option.value === "custom"));
      for (const typeField of customScheduleTypes) {
        const prefix = typeField.path.slice(0, -".type".length);
        const intervalPath = `${prefix}.interval_minutes`;
        const intervalField = CONNECTION_CONFIG_SECTIONS[definition.value]
          .flatMap((section) => section.fields)
          .find((field) => field.path === intervalPath);
        expect(intervalField?.visibleWhen).toEqual({
          path: typeField.path,
          equals: "custom",
        });

        const custom = normalizeConnectionConfigField(defaults, typeField.path, "custom");
        expect(valueAtPath(custom, intervalPath)).toBe(60);
        expect(valueAtPath(custom, `${prefix}.local_time`)).toBeNull();
        expect(valueAtPath(custom, `${prefix}.day_of_week`)).toBeNull();
        expect(valueAtPath(custom, `${prefix}.day_of_month`)).toBeNull();

        const adjusted = normalizeConnectionConfigField(custom, intervalPath, 90);
        expect(valueAtPath(adjusted, intervalPath)).toBe(90);
        const daily = normalizeConnectionConfigField(adjusted, typeField.path, "daily");
        expect(valueAtPath(daily, intervalPath)).toBeUndefined();
        expect(valueAtPath(daily, `${prefix}.local_time`)).toBe("09:00");
      }
    }

    const webhook = defaultConnectionConfig("inbound_webhook", "UTC");
    const status200 = normalizeConnectionConfigField(webhook, "response.status", 200);
    expect(valueAtPath(status200, "response.status")).toBe(200);
  });

  it("turns \"Token in the link\" into a single-record GET link webhook and back", () => {
    const webhook = defaultConnectionConfig("inbound_webhook", "UTC");
    const authField = CONNECTION_CONFIG_SECTIONS.inbound_webhook
      .flatMap((section) => section.fields)
      .find((field) => field.path === "auth.mode");
    expect(authField?.options).toContainEqual({ value: "query_token", label: "Token in the link" });

    const batch = normalizeConnectionConfigField(webhook, "mode", "batch");
    const linkToken = normalizeConnectionConfigField(batch, "auth.mode", "query_token");
    expect(linkToken.auth).toEqual({
      mode: "query_token",
      authorization_header: "token",
      timestamp_header: null,
      signature_header: null,
    });
    expect(linkToken.field_location).toBe("query");
    expect(linkToken.mode).toBe("single");
    expect(linkToken.batch_member_field).toBeNull();
    expect(linkToken.allowed_methods).toEqual(["GET"]);
    expect(linkToken.allowed_content_types).toEqual([]);
    expect(credentialTypesForAdapter("inbound_webhook")).toContain("bearer_token");

    const bearer = normalizeConnectionConfigField(linkToken, "auth.mode", "bearer");
    expect(bearer.auth).toEqual({
      mode: "bearer",
      authorization_header: "authorization",
      timestamp_header: null,
      signature_header: null,
    });
    expect(bearer.field_location).toBe("json_body");
    expect(bearer.allowed_methods).toEqual(["POST"]);
    expect(bearer.allowed_content_types).toEqual(["application/json"]);
    const hmac = normalizeConnectionConfigField(webhook, "auth.mode", "hmac");
    expect(hmac.field_location).toBe("json_body");
    expect(hmac.allowed_methods).toEqual(["POST"]);
  });

  it("uses link wording for \"Token in the link\" and plain names elsewhere", () => {
    const fields = CONNECTION_CONFIG_SECTIONS.inbound_webhook.flatMap((section) => section.fields);
    const header = fields.find((field) => field.path === "auth.authorization_header")!;
    const methods = fields.find((field) => field.path === "allowed_methods")!;
    const webhook = defaultConnectionConfig("inbound_webhook", "UTC");
    const linkToken = normalizeConnectionConfigField(webhook, "auth.mode", "query_token");

    const linkHeader = presentConfigField("inbound_webhook", header, linkToken);
    expect(linkHeader.label).toBe("Name of the token in the link");
    expect(linkHeader.help).toBe("Partners add this to the link, for example ?token=…");
    const linkMethods = presentConfigField("inbound_webhook", methods, linkToken);
    expect(linkMethods.kind).toBe("static");
    expect(linkMethods.help).toBe("Partners open the link (GET).");
    expect(linkMethods.help).not.toContain("POST or PUT");

    expect(presentConfigField("inbound_webhook", header, webhook)).toBe(header);
    expect(presentConfigField("inbound_webhook", methods, webhook).help).toBe("POST for a JSON body. A link postback (query string) uses GET or POST.");
    expect(presentConfigField("inbound_webhook", methods, webhook).help).not.toContain("PUT");

    const metaVersion = CONNECTION_CONFIG_SECTIONS.meta.flatMap((section) => section.fields)
      .find((field) => field.path === "api_version");
    expect(metaVersion?.label).toBe("Facebook API version");
  });

  it("generates a 43-character link token and builds the partner link", () => {
    const token = generatePostbackToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(generatePostbackToken()).not.toBe(token);
    expect(generatePostbackToken((bytes) => bytes.fill(255))).toBe(`${"_".repeat(42)}8`);
    expect(buildPostbackLink({
      origin: "https://post.example.test/",
      publicId: "0198f0aa-0000-7000-8000-000000000001",
      tokenParameter: "token",
      token: "abc",
      fields: [
        { name: "click_id", value: "a b&c" },
        { name: " ", value: "ignored" },
        { name: "token", value: "ignored" },
        { name: "payout", value: "1.5" },
      ],
    })).toBe("https://post.example.test/v1/in/0198f0aa-0000-7000-8000-000000000001?token=abc&click_id=a+b%26c&payout=1.5");
  });

  it.skipIf(!HAS_CONVERSIONS_CORE)("accepts the \"Token in the link\" webhook draft in Core schema and semantics", () => {
    const config = normalizeConnectionConfigField(
      defaultConnectionConfig("inbound_webhook", "Asia/Jerusalem"),
      "auth.mode",
      "query_token",
    );
    expect(runNativeCoreValidation({
      bodies: [{
        name: "Token in the link contract fixture",
        direction: "source",
        adapter_type: "inbound_webhook",
        config_schema_version: 1,
        config,
        account_id: "kodigital-primary",
        currency: "USD",
      }],
      credentials: [{ adapter: "inbound_webhook", credentialType: "bearer_token", expected: true }],
    })).toEqual({ bodyCount: 1, credentialCount: 1, result: "PASS" });
  });

  it.skipIf(!HAS_CONVERSIONS_CORE)("keeps every write-only credential choice inside Core's adapter allowlist", () => {
    const credentialTypes = [
      "bearer_token",
      "provider_token",
      "api_key",
      "basic",
      "hmac",
      "service_account",
    ] as const;

    const credentials = CONNECTION_ADAPTERS.flatMap((definition) => {
      const visible = credentialTypesForAdapter(definition.value);
      return credentialTypes.map((credentialType) => ({
        adapter: definition.value,
        credentialType,
        expected: visible.includes(credentialType),
      }));
    });
    expect(runNativeCoreValidation({ bodies: [], credentials })).toEqual({
      bodyCount: 0,
      credentialCount: 84,
      result: "PASS",
    });
  });
});
