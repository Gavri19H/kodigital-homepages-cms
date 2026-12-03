import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

import { CONVERSIONS_CORE_ROOT, HAS_CONVERSIONS_CORE } from "./helpers/conversions-core-root";
import {
  APPROVED_CLICKHOUSE_PROJECTIONS,
  CONNECTION_CONFIG_SECTIONS,
  clickhouseProjectionFieldMap,
  defaultConnectionConfig,
  normalizeConnectionConfigField,
} from "../src/admin/conversions/app/connection-catalog";

const CORE_ROOT = CONVERSIONS_CORE_ROOT ?? "";

interface CoreProjection {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly fields: ReadonlyArray<string>;
}

const fields = CONNECTION_CONFIG_SECTIONS.kodigital_clickhouse.flatMap((section) => section.fields);

describe("KODigital ClickHouse source settings offer only the approved data sets", () => {
  it("picks the data set from a closed list; nothing that names a table, column or query is typed in", () => {
    const projection = fields.find((field) => field.path === "projection_name");
    expect(projection?.kind).toBe("select");
    expect(projection?.options).toEqual(APPROVED_CLICKHOUSE_PROJECTIONS.map(({ value, label }) => ({ value, label })));
    for (const path of ["product", "watermark_field", "tie_breaker_field", "read_only"]) {
      expect(fields.find((field) => field.path === path)?.kind, path).toBe("static");
    }
    expect(fields.filter((field) => field.kind === "text" || field.kind === "textarea").map((field) => field.path))
      .toEqual(["schedule.timezone", "schedule.local_time", "reconciliation_schedule.timezone", "reconciliation_schedule.local_time", "timezone"]);
  });

  it("defaults to the first approved data set with all of its fields mapped, and resets the map when the data set changes", () => {
    const config = defaultConnectionConfig("kodigital_clickhouse", "UTC");
    expect(config.projection_name).toBe("leadgen_clicks_v1");
    expect(config.product).toBe("leadgen");
    expect(config.watermark_field).toBe("occurred_at");
    expect(config.tie_breaker_field).toBe("event_id");
    expect(config.field_map).toEqual(clickhouseProjectionFieldMap("leadgen_clicks_v1"));
    const changed = normalizeConnectionConfigField(config, "projection_name", "leadgen_clicks_session_context_v1");
    expect(changed.field_map).toEqual(clickhouseProjectionFieldMap("leadgen_clicks_session_context_v1"));
    expect((changed.field_map as Array<{ source_field: string }>).map((entry) => entry.source_field))
      .toContain("client_ip_address");
  });

  // Skipped without the sibling Core checkout: then the CMS list is not proven
  // equal to Core's list (CI runs this repo alone).
  it.skipIf(!HAS_CONVERSIONS_CORE)("matches Core's approved list exactly, and Core accepts the default settings", async () => {
    const core = await import(pathToFileURL(resolve(CORE_ROOT, "packages/source-internal-clickhouse/projections.mjs")).href) as {
      APPROVED_PROJECTIONS: Readonly<Record<string, CoreProjection>>;
    };
    expect(APPROVED_CLICKHOUSE_PROJECTIONS.map(({ value, label, description, fields: list }) => ({ name: value, label, description, fields: [...list] })))
      .toEqual(Object.values(core.APPROVED_PROJECTIONS).map(({ name, label, description, fields: list }) => ({ name, label, description, fields: [...list] })));
    const config = await import(pathToFileURL(resolve(CORE_ROOT, "packages/source-internal-clickhouse/config.mjs")).href) as {
      validateInternalClickHouseConfig: (value: unknown) => { projection_name: string };
    };
    for (const { value } of APPROVED_CLICKHOUSE_PROJECTIONS) {
      const draft = normalizeConnectionConfigField(defaultConnectionConfig("kodigital_clickhouse", "UTC"), "projection_name", value);
      expect(config.validateInternalClickHouseConfig(draft).projection_name).toBe(value);
    }
    expect(() => config.validateInternalClickHouseConfig({ ...defaultConnectionConfig("kodigital_clickhouse", "UTC"), projection_name: "approved_projection" }))
      .toThrow("INTERNAL_CLICKHOUSE_PROJECTION_NOT_APPROVED");
  });
});
