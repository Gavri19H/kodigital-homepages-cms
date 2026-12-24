// The routes that store looks and themes, called straight, over the synthetic funnel of dyn-look-s6-apply and one saved
// theme "sample". All names and values are made up.
import { afterEach, beforeEach, expect } from "vitest";
import admin from "../../src/admin/router";
import { THEMES_KEY } from "./dyn-look-b3";
import { FUNNEL, seed } from "./dyn-look-s6-apply";
import { makeKvStub } from "./leadgen-analytics-harness";
import { env, type SqliteDb } from "./x06-a2-sqlite";

export const LG = "/api/admin/leadgen";
export const funnelTheme = `${LG}/funnels/${FUNNEL}/theme`, frame = `${LG}/funnels/${FUNNEL}/frame`, savedTheme = `${LG}/themes/sample`;
export const saved = {
  id: "sample", name: "Sample",
  roles: { brand_primary: "#111111", accent: "#445566", page_bg: "#eeeeee", card: "#ffffff", text: "#222222", success: "#008800", error: "#990000" },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "large", button_size: "l", corners: "rounded" },
};
export type Reply = { status: number; tag: string | null; body: Record<string, any> };
export let db: SqliteDb, store: Map<string, string>, environment: ReturnType<typeof env>;

beforeEach(() => {
  db = seed();
  const kv = makeKvStub();
  store = kv.store;
  environment = { ...env(db), CACHE: kv.kv };
  putSaved({});
});
afterEach(() => { db.close(); });

export const putSaved = (more: object) => store.set(THEMES_KEY, JSON.stringify({ sample: { ...saved, ...more } }));
export const pair = () => db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as
  { frame_config_json: string | null; theme_json: string | null };
export const bytes = () => ({ ...pair(), themes: store.get(THEMES_KEY), parts: db.prepare("SELECT content_json FROM leadgen_sections ORDER BY id").all() });
export const putTheme = (theme: object | string | null) => db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
  .run(theme === null || typeof theme === "string" ? theme : JSON.stringify(theme), FUNNEL);

export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
  const reply = await admin.request(path, {
    method, headers: { "content-type": "application/json", ...headers }, ...(body !== undefined && { body: JSON.stringify(body) }),
  }, environment);
  return { status: reply.status, tag: reply.headers.get("ETag"), body: await reply.json() as Reply["body"] };
}
/** The undo of a batch: both stored texts at once, with the version just read. */
export async function restore(theme: object | string | null, frameText = pair().frame_config_json) {
  const { tag } = await call("GET", frame, undefined, { "X-Look-Version": "1" });
  expect(tag).toBeTruthy();
  return call("PUT", frame, { restore: { frame_config_json: frameText, theme_json: theme === null || typeof theme === "string" ? theme : JSON.stringify(theme) } },
    { "X-Look-Version": "1", "If-Match": tag! });
}
/** Every sentence of a refusal, with the name of the field it stands at. */
export const sentences = ({ body }: Reply) => [...Object.entries(body.fields ?? {}).map(([field, said]) => `${field}: ${said}`), ...(body.problems ?? []).map((p: { message: string }) => p.message)].join(" ");
