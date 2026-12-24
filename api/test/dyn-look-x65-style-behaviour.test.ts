import { expect, it, onTestFinished } from "vitest";
import { storedInputs, world, type Row } from "./helpers/dyn-look-i2-writers";

// X65, §6 rule 4. Start with I2's served classic funnel so only the frame style can add packs.
it.each([
  { from: "archived", style: "dyn_sections", colour: false, status: 409 },
  { from: "dyn_counter", style: "dyn_sections", colour: false, status: 200 },
  { from: "bar", style: "dyn_counter", colour: false, status: 409 },
  { from: "dyn_counter", style: "dyn_sections", colour: true, status: 200 },
  { from: "dyn_counter", style: "bar", colour: false, status: 409 },
])("X65 frame PUT $from → $style (change colour $colour) returns $status", async ({ from, style, colour, status }) => {
  const w = world();
  onTestFinished(() => w.db.close());
  const rows = w.db.prepare(`SELECT DISTINCT f.id, f.public_id, f.frame_config_json, f.theme_json, d.hostname, sq.slug
    FROM leadgen_funnels f JOIN leadgen_quotes q ON q.default_funnel_id = f.id
    JOIN leadgen_site_quotes sq ON sq.quote_id = f.quote_id AND sq.enabled = 1 AND sq.slug IS NOT NULL
    JOIN domains d ON d.site_id = sq.site_id AND d.status = 'active'
    WHERE NOT EXISTS (SELECT 1 FROM leadgen_funnel_ab_tests t WHERE t.funnel_id = f.id AND t.status = 'running') ORDER BY f.id`).all() as Row[];
  let older: Row | undefined;
  for (const row of rows) {
    if ((await w.call("GET", "/funnels/" + row.public_id + "/engine")).json.dyn_engine === false) {
      older = row;
      break;
    }
  }
  if (!older) throw new Error("No classic served funnel");
  const path = "/funnels/" + older.public_id;
  const frame = JSON.parse(older.frame_config_json);
  const packs = from === "dyn_counter";
  if (from === "archived") {
    // I2-writers (b), no page. The last archived version sets the baseline for the next version.
    w.db.prepare("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE funnel_id = ?").run(older.id);
  } else {
    w.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE id = ?")
      .run(JSON.stringify({ ...frame, progress: { style: from } }), older.id);
    expect((await w.call("GET", path + "/engine")).json.dyn_engine).toBe(packs);
  }
  const before = storedInputs(w);
  const progress = colour ? { style, color_role: "own_123456" } : { style };
  const reply = await w.call("PUT", path + "/frame", { frame_config_json: { ...frame, progress } });
  expect(reply.status).toBe(status);
  if (status === 409) {
    expect(reply.json.error).toMatch(/^This save would switch the funnel's engine/);
    expect(reply.json.funnels).toContain(older.public_id);
    expect(storedInputs(w)).toBe(before);
  } else {
    const saved = w.db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE id = ?").get(older.id) as Row;
    expect(JSON.parse(saved.frame_config_json).progress).toStrictEqual({ style });
    if (colour) expect(JSON.parse(saved.theme_json).looks).toStrictEqual({ progress_fill: { "box.fill.colour": "#123456" } });
    else expect(saved.theme_json).toBe(older.theme_json);
  }
  if (from !== "archived") {
    expect((await w.call("GET", path + "/engine")).json.dyn_engine).toBe(packs);
    const version = w.db.prepare("SELECT public_id FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active' ORDER BY variant_label, id LIMIT 1")
      .get(older.id) as Row;
    expect(await w.dynPage(`https://${older.hostname}/lg/${older.slug}`, version.public_id)).toBe(packs);
  }
});
