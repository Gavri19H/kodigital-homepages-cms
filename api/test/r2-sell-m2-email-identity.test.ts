import { afterEach, beforeEach, expect, it } from "vitest";
import type { Env } from "../src/env";
import { checkQuoteProblems, runCheck } from "../src/admin/leadgen/dynamic/check";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { hasSnapshot, loadSellSnapshot } from "./helpers/sell-snapshot";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

// M2: an email-identity offer pays with the email answered on an earlier screen; the Checkout has no field.
// Walk (quote 16) with its two offers switched to email identity: with its "Walk 34 email_capture" screen
// there is no row; without any email screen the walk paywall's Checkout parts get a warning row each.
const walkQuote = { id: 16, public_id: "lgq_01M99DB8M0K7Y53H7NS2S9TE17", quote_name: "Walk challenge (CMS build)" };
const paywall = "lgs_01M99E0ZY56BKHT7B44JAP2DJN";
const message = "This offer pays with the visitor’s email, but no earlier screen asks for it: buyers see “Please enter your email before checking out” and cannot pay. Add an email question before this checkout.";
let sqlite: SqliteDb;
let env: Env;

beforeEach(() => {
  ensureDynamicRegistered();
  sqlite = createDb();
  loadSellSnapshot(sqlite);
  env = sqliteEnv(sqlite);
});
afterEach(() => sqlite.close());

const emailIdentity = () => sqlite.prepare(`UPDATE leadgen_dyn_product_offers
  SET settings_json = json_set(settings_json, '$.payment_settings.identity', 'email') WHERE id IN (1, 2)`).run();
const dropEmailScreens = () => sqlite.prepare(`DELETE FROM leadgen_funnel_variant_sections WHERE section_id IN (
  SELECT id FROM leadgen_sections WHERE content_json LIKE '%"EmailInputQuestion"%')`).run();
const rows = async () => (await runCheck(env.DB, walkQuote)).filter(finding => finding.rule.includes("email"));

it.skipIf(!hasSnapshot)("walk with its email screen: no email row for either identity", async () => {
  expect(await rows()).toEqual([]);
  emailIdentity();
  expect(await rows()).toEqual([]);
});

it.skipIf(!hasSnapshot)("walk with email-identity offers and no email screen: a warning on each paywall Checkout part", async () => {
  emailIdentity();
  dropEmailScreens();
  const found = await rows();
  expect(new Set(found.map(finding => finding.rule))).toEqual(new Set(["email_identity_before_checkout"]));
  const onPaywall = found.filter(finding => finding.section === paywall);
  expect(onPaywall.map(finding => finding.qid)).toEqual(["q_mxdxc7fw_ckdf", "q_mxdxci6l_el6k"]);
  // Walk is live: the shared live rule may prefix "Old finding on a live funnel: "; the level stays a warning.
  for (const finding of found) {
    expect(finding).toMatchObject({ level: "warning", tab: "content" });
    expect(finding.message.endsWith(message)).toBe(true);
  }
  // The publish panel shows it on the part (component scope), as a warning.
  const problems = (await checkQuoteProblems(env.DB, walkQuote)).filter(problem => problem.path.includes("email_identity_before_checkout"));
  expect(problems.length).toBe(found.length);
  for (const problem of problems) {
    expect(problem).toMatchObject({ scope: "component", severity: "warning" });
    expect(problem.message.endsWith(message)).toBe(true);
  }
});

it.skipIf(!hasSnapshot)("the app-account offers keep their own email_before_checkout block, not this warning", async () => {
  dropEmailScreens();
  const found = await rows();
  expect(found.length).toBeGreaterThan(0);
  expect(new Set(found.map(finding => finding.rule))).toEqual(new Set(["email_before_checkout"]));
});
