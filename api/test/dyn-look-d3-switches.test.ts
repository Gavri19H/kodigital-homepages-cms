import { expect, it } from "vitest";
import { publishChecks } from "./helpers/publish-checks";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";

const t = publishChecks();
const row = (path: string, ...words: string[]) => ({ path: "activation.check." + path, scope: "section", severity: "warning",
  message: expect.stringMatching(new RegExp(words.join(".*"))), fix_url: `/admin/leadgen/quotes/${t.quote.public_id}/edit` });

// R7-184 "Turning on 'Enable opening lander' opens the lander for visitors, or the editor says that the second switch is needed".
it("says which part of the opening lander is missing until it opens", async () => {
  const lander = (body: Record<string, unknown>) => t.save("PUT", "/variants/" + t.variant.public_id, body);
  const rows = () => t.rows("lander_closed");
  expect(await rows()).toEqual([]);
  await lander({ lander_enabled: true, lander_headline: "Welcome" });
  expect(await rows()).toEqual([row(`lander_closed.${t.variant.public_id}`, "Enable opening lander", "Show lander as a pop-up on dynamic pages")]);
  await lander({ lander_popup: true });
  expect(await rows()).toEqual([]);
  await lander({ lander_headline: "" });
  expect(await rows()).toEqual([row(`lander_closed.${t.variant.public_id}`, "headline")]);
  await lander({ lander_enabled: false });
  expect(await rows()).toEqual([]);
});

// R7-338 "Returning-visitor link says it needs Remember progress": without it no visitor has saved progress to return to.
it("says that a link for returning visitors needs Remember progress", async () => {
  const plans = await t.section("Plans");
  await t.place([await t.section("First"), plans]);
  const link = (who: string) => ({ links: [{ id: "a", section: plans.public_id, who }] });
  const rows = () => t.rows("returning_link");
  expect(await rows()).toEqual([]);
  await t.flow(link("returning"));
  expect(await rows()).toEqual([row(`returning_link.${plans.public_id}`, "Plans", "Remember progress")]);
  await t.flow({ ...link("returning"), remember: { days: 30 } });
  expect(await rows()).toEqual([]);
  await t.flow(link("anyone"));
  expect(await rows()).toEqual([]);
});

// R7-260 "Fields that never match are hidden or warned about": the auction knows answers and visitor facts, never a dyn: field.
it("names a field in an eligibility rule that never matches there", async () => {
  const rule = (field: string, more = {}) => t.save("POST", `/variants/${t.variant.public_id}/rules`, {
    rule_type: "eligibility", conditions_json: { groups: [{ field, op: "eq", value: "true" }] }, ...more,
  }, 201);
  const rows = () => t.rows("rule_never_matches");
  await rule("state");
  expect(await rows()).toEqual([]);
  const off = await rule("dyn:l11:already_customer", { status: "disabled" });
  expect(await rows()).toEqual([]);
  const on = await rule("dyn:l11:already_customer");
  expect(await rows()).toEqual([row(`rule_never_matches.${on.public_id}.dyn:l11:already_customer`, "Email is already a customer", "never")]);
  expect(off.public_id).not.toBe(on.public_id);
});

// R7-184, second look: on the older engine no switch opens the lander, so the editor names none.
it("gives no advice about the pop-up switch to a funnel on the older engine", async () => {
  await markOlderEngine(t.sqlite, t.funnel.public_id);
  await t.save("PUT", "/variants/" + t.variant.public_id, { lander_enabled: true, lander_headline: "Welcome" });
  const rows = await t.rows("lander_closed");
  expect(rows).toEqual([row(`lander_closed.${t.variant.public_id}`, "Enable opening lander", "older engine")]);
  expect(rows[0]!.message).not.toContain("Show lander as a pop-up");
});

// R7-260, second look: the rule under the name the editor gives it, and never a stored field name.
it.each([["eligibility", "Eligibility"], ["disqualification", "Disqualification"], ["auction_entry", "Auction entry"]])(
  "names a rule of the kind %s", async (rule_type, name) => {
    await t.save("POST", `/variants/${t.variant.public_id}/rules`, {
      rule_type, conditions_json: { groups: [{ field: "dyn:l11:already_customer", op: "eq", value: "true" }] },
    }, 201);
    t.sqlite.prepare("UPDATE leadgen_funnel_rules SET conditions_json = replace(conditions_json, 'already_customer', 'long_gone')").run();
    const [found, ...more] = await t.rows("rule_never_matches");
    expect(more).toEqual([]);
    expect(found!.message).toContain(`${name} rule`);
    expect(found!.message).not.toContain("dyn:");
  });

// S0-0151 (3): a check that crashes stops a publish, so stored rule text that can't be read is skipped and named.
it("skips a rule it can't read, says so and still checks the others", async () => {
  const rule = (rule_name: string) => t.save("POST", `/variants/${t.variant.public_id}/rules`, { rule_name,
    rule_type: "eligibility", conditions_json: { groups: [{ field: "dyn:l11:already_customer", op: "eq", value: "true" }] },
  }, 201);
  const broken = await rule("Broken");
  const whole = await rule("Whole");
  for (const stored of ['{"groups":[{"field":"dyn:l11', '{"groups":', 'null']) {
    t.sqlite.prepare("UPDATE leadgen_funnel_rules SET conditions_json = ? WHERE public_id = ?").run(stored, broken.public_id);
    expect(await t.rows("unavailable")).toEqual([]);
    expect(await t.rows("rule_never_matches")).toEqual([row(`rule_never_matches.${whole.public_id}.dyn:l11:already_customer`, "Whole", "never")]);
    expect(await t.rows("rule_unreadable")).toEqual(stored === "null" ? [] : [row(`rule_unreadable.${broken.public_id}`, "Broken", "can't be read")]);
  }
});
