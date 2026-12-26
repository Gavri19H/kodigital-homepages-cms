// By hand on GitHub: one walk per task with pictures (HAND_PICTURES), at 390 and 1280, T40.4 row 3 also at 360. Judges nothing.
import { mkdirSync } from "node:fs";
import { it } from "vitest";
import { add, applyCell, cell, choose, done, edit, fill, offered, post, POST, rose, save, split, startT40, value } from "./helpers/dyn-t40-kit";
it("walks", async () => {
  const dir = process.env.HAND_PICTURES ?? "/tmp/hand"; mkdirSync(dir, { recursive: true });
  const t = await startT40(), q = await t.funnel({ lists: true }); await t.live(q); const s = await split(t, q);
  const old = () => t.put(q, [rose("history"), post], [cell("email_given", "join", [value("pin", "answer:stored_pin")])]);
  for (let i = 1; i <= 51; i++) t.db.prepare("INSERT INTO leadgen_dyn_send_log (quote_id, connector_id, moment, event, outcome, http_status, reason, attempt, test, created_at) VALUES (?,?,?,?,?,?,?,1,?,?)").run(q.num, POST, "screen_seen", i === 51 ? "event_with_a_name_of_exactly_sixty_letters_".padEnd(60, "x") : "look", i === 51 ? "refused" : i === 50 ? "retrying" : "accepted", i === 51 ? 400 : null, i === 51 ? "HTTP 400" : i === 50 ? "timeout" : null, i === 51 ? 1 : 0, Date.UTC(2026, 11, 1) + i * 61_007);
  const failed: string[] = [];
  for (const w of [1280, 390, 360]) {
    const p = await t.operator(w), shot = (n: string) => p.screenshot({ path: `${dir}/${n}-${w}.png` }), step = async (n: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { failed.push(`${n} ${w}: ${String(e).slice(0, 300)}`); } await shot(n); };
    if (w !== 360) {
      old(); await step("1-refused-code", async () => { await t.connectors(p, q); await p.locator("[data-l11-cell-key]:visible").first().click(); await p.waitForTimeout(500); await shot("1-field-pin"); await p.locator("dialog[open] [name=field_name]").fill("code"); await applyCell(p); await save(p); await p.locator("[data-l11-status]:visible").first().scrollIntoViewIfNeeded(); });
      await step("1-rose-history", async () => { await t.connectors(p, q); await edit(p, "Rose"); await p.locator("[name=pixel_global]:visible").scrollIntoViewIfNeeded(); });
      t.put(q, [post], [cell("email_given", "join", [value("goal", "answer:primary_goal")])]);
      await step("2-warning-above", async () => { await t.connectors(p, q); await p.locator("[data-l11-cell-key]:visible").first().scrollIntoViewIfNeeded(); await shot("2-cell-goal"); await p.getByText(/this funnel does not have/).filter({ visible: true }).first().scrollIntoViewIfNeeded(); });
      await step("2-headline-formats", async () => { await p.goto(`https://editor.test/admin/leadgen/sections/${q.screens.End}/edit?quote_id=${q.id}`); await p.waitForTimeout(1000); await p.locator('[data-outline-qid="t_end"] [data-outline-row]').first().evaluate((e: any) => e.click()); await p.waitForTimeout(900); await p.getByLabel("Format for Hobbies").first().scrollIntoViewIfNeeded().catch(() => {}); });
      await step("3-two-refused", async () => { await t.connectors(p, q); await add(p, "ga4_server"); await fill(p, "name", "Blue"); await fill(p, "url", "https://post.example/g/collect"); await done(p); await save(p); await t.connectors(p, q); await p.locator('input[aria-label^="Add the usual events"]:visible').click(); await p.waitForTimeout(400); await p.locator("[data-l11-cell-key]:visible").filter({ hasText: /^purchase$/ }).click(); await p.waitForTimeout(400);
        for (const n of ["ep.one", "ep.two"]) { await p.locator("[data-l11-add-field]:visible").click(); await p.locator("dialog[open] [name=field_name]").last().fill(n); await p.locator("dialog[open] [name=source_kind]").last().selectOption({ label: "Fixed value" }); await p.locator("dialog[open]").getByLabel("Fixed value", { exact: true }).last().fill("x"); } await applyCell(p); await save(p); await p.locator("[data-l11-status]:visible").first().scrollIntoViewIfNeeded(); });
      await step("3-parts", async () => { await t.connectors(p, q, true); await p.locator('[aria-label="Add cell for Part seen and Post"]:visible').click(); await p.waitForTimeout(400); await p.locator("select[name=screens]:visible").selectOption(q.screens.Details!); await p.waitForTimeout(300); await p.locator("select[name=parts]:visible").scrollIntoViewIfNeeded(); });
      await t.send("PUT", `/dyn/l8/auctions/${s.auction}/members`, { members: [{ offer: s.A, share: 1 }, { offer: s.B, share: 3 }] });
      await step("4-shares", async () => { await p.goto(s.shares); await p.waitForTimeout(800); });
      await step("4-bucket", async () => { await p.goto(s.lead); await p.waitForTimeout(700); await p.locator('[data-insp-tab-btn="Who goes where"]:visible').click(); await p.locator("[data-bucket-add]:visible").click(); await p.waitForTimeout(400); await p.locator("[data-bk-split-help]:visible").scrollIntoViewIfNeeded(); });
      await step("4-try", async () => { await p.goto(s.lead); await p.waitForTimeout(700); await p.locator('[data-insp-tab-btn="Try a visitor"]:visible').click(); await p.waitForTimeout(400); });
    }
    await step("4-sends", async () => { await t.connectors(p, q); await edit(p, "Post"); await p.waitForTimeout(600); await p.locator("[data-l11-send-log]:visible").evaluate((e: any) => e.scrollIntoView({ block: "start" })); });
    await p.context().close();
  }
  process.stdout.write(`\n[T40 hand] ${JSON.stringify(failed)}\n`); void choose; void offered;
  await t.close();
}, 300_000);
