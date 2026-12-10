import type { Context } from "hono";
import type { Env } from "../../../../env";
import { sha256Hex } from "../../../../leadgen/meta-hash";
import { forgetConnectorsArea } from "../l11/server/area-cache";
import type { ConnectorsArea } from "../l11/shared/model";
import { PRESETS } from "../l11/shared/presets";

declare module "hono" {
  interface ContextVariableMap { p16SavedQuoteId?: number }
}

export async function fieldTag(value: string | undefined): Promise<string> {
  return '"' + await sha256Hex(JSON.stringify(value ?? null)) + '"';
}

export async function saveConnectorField(c: Context<{ Bindings: Env }>): Promise<Response> {
  const publicId = c.req.param("quote")!;
  const row = await c.env.DB.prepare(`SELECT q.id, s.json FROM leadgen_quotes q JOIN leadgen_dyn_quote_settings s
    ON s.quote_id=q.id AND s.area='connectors' WHERE q.public_id=?`).bind(publicId).first<{ id:number;json:string }>();
  if (!row) return c.json({error:"Connection not found."},404);
  const area = JSON.parse(row.json) as ConnectorsArea;
  const index = area.connectors.findIndex(item => item.id === c.req.param("connector"));
  const connector = area.connectors[index];
  if (!connector) return c.json({error:"Connection not found."},404);
  const facebook = connector.kind === "facebook" && !!connector.facebook;
  if (!facebook && (connector.preset !== "amplitude" || !connector.web)) return c.json({error:"Choose an Amplitude or Facebook connection."},400);
  const key = facebook ? "api_version" : "test_address_pattern";
  const body: unknown = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Object.keys(body).length !== 1 || !Object.hasOwn(body,key)) {
    return c.json({error:"Send just the setting being edited."},400);
  }
  const saved = facebook ? connector.facebook?.api_version : connector.web?.test_address_pattern;
  const value: unknown = (body as Record<string,unknown>)[key];
  if ((c.req.header("If-Match") || "").replace(/^W\//,"") !== await fieldTag(saved)) {
    return c.json({error:"This connection changed. Reload before saving."},412);
  }
  if (value === (saved ?? null)) { c.header("ETag",await fieldTag(saved)); return c.body(null,204); }
  const domain = /^@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9]+$/i;
  if (facebook ? value !== PRESETS.facebook_server.facebook!.api_version
    : value !== null && (typeof value !== "string" || !value.split(",").every(ending => domain.test(ending.trim())))) {
    return c.json({error:facebook ? "Choose a listed API version." : "Enter email endings such as @test.com, separated by commas."},400);
  }
  const path = "$.connectors[" + index + "]." + (facebook ? "facebook." : "web.") + key;
  const edit = value === null ? "json_remove(json, ?)" : "json_set(json, ?, ?)";
  const args = value === null ? [path] : [path,value as string];
  const result = await c.env.DB.prepare(`UPDATE leadgen_dyn_quote_settings SET json=${edit}, updated_at=datetime('now')
    WHERE quote_id=? AND area='connectors' AND json=?`).bind(...args,row.id,row.json).run();
  if (!result.meta.changes) return c.json({error:"This connection changed. Reload before saving."},412);
  forgetConnectorsArea(publicId);
  c.set("p16SavedQuoteId",row.id);
  c.header("ETag",await fieldTag(value as string | undefined));
  return c.body(null,204);
}
