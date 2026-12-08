import { beforeAll, describe, expect, it } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import {
  projectPopups, validatePopups, type PopupRule, type PopupTrigger,
} from "../src/public/leadgen/dynamic/l7/popups-model";
import { dynComponents, dynQuoteAreas, dynSectionFields, packsFor } from "../src/public/leadgen/dynamic/registry";
import { resolveActivatedFunnelByVariant, resolvePagePlan } from "../src/public/leadgen/resolver";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const rule: PopupRule = {
  id: "offer-rule", popup: "lgs_Offer", trigger: { kind: "manual" }, where: ["lgs_Paywall"], once: false,
};
const triggers: PopupTrigger[] = [
  { kind: "after_answer", question: "Membership_1", value: false },
  { kind: "leave" },
  { kind: "time_on_screen", seconds: 15 },
  { kind: "timer_end", timer: "timer:Offer_1-a" },
  { kind: "condition", condition: { when: "answer:membership", op: "eq", value: "member" } },
  { kind: "manual" },
];

function secondRule(changes: Record<string, unknown>) {
  return { rules: [rule, { ...rule, id: "second-rule", ...changes }] };
}

describe("pop-up rules", () => {
  it.each(triggers)("validates and publishes the $kind trigger", trigger => {
    const settings = { rules: [{ ...rule, trigger }] };
    expect(validatePopups(settings)).toEqual([]);
    expect(projectPopups(settings)).toStrictEqual(settings);
  });

  it("leaves the rules builder's grouped condition intact", () => {
    const condition = { match: "any", conditions: [
      { when: "answer:membership", op: "eq", value: "member" },
      { match: "all", conditions: [{ when: "answer:email", op: "present" }] },
    ] };
    const settings = secondRule({ trigger: { kind: "condition", condition } });
    expect(validatePopups(settings)).toEqual([]);
    expect(projectPopups(settings)).toStrictEqual(settings);
  });

  it("defaults omitted screens and frequency while preserving rule order and explicit false", () => {
    const omitted = { id: "any-answer", popup: rule.popup, trigger: { kind: "after_answer" } };
    const settings = { rules: [omitted, rule] };
    expect(validatePopups(settings)).toEqual([]);
    expect(projectPopups(settings)).toStrictEqual({ rules: [{ ...omitted, where: [], once: true }, rule] });
    expect(omitted).not.toHaveProperty("once");
    expect(omitted).not.toHaveProperty("where");
  });

  it("accepts zero through twenty rules and the identifier and seconds endpoints", () => {
    expect(validatePopups({ rules: [] })).toEqual([]);
    const rules = Array.from({ length: 20 }, (_, i) => ({
      ...rule, id: String(i), popup: "Ab_0-9", where: ["X".repeat(64)],
      trigger: { kind: "time_on_screen", seconds: i === 0 ? 1 : 600 },
    }));
    rules[0]!.id = "r".repeat(32);
    rules[0]!.popup = "Z".repeat(64);
    rules[0]!.where = ["s_0-12"];
    expect(validatePopups({ rules })).toEqual([]);
  });

  it.each([
    { kind: "after_answer", question: "q", value: "" },
    { kind: "after_answer", question: "A".repeat(64) },
    { kind: "after_answer", value: 0 },
  ])("accepts optional answer filters %j", trigger => {
    const settings = secondRule({ trigger });
    expect(validatePopups(settings)).toEqual([]);
    expect(projectPopups(settings)).toStrictEqual(settings);
  });

  it.each<[string, unknown, string]>([
    ["absent settings", null, "rules"],
    ["an array of settings", [], "rules"],
    ["missing rules", {}, "rules"],
    ["a non-list of rules", { rules: {} }, "rules"],
    ["twenty-one rules", { rules: Array.from({ length: 21 }, (_, i) => ({ ...rule, id: String(i) })) }, "rules"],
    ["an unknown quote setting", { rules: [], extra: true }, "extra"],
    ["a non-object rule", { rules: [rule, null] }, "rules[1]"],
  ])("reports one issue for %s", (_name, value, path) => {
    expect(validatePopups(value)).toEqual([{ path, code: expect.any(String), message: expect.stringMatching(/\S/) }]);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["an empty ID", { id: "" }, "id"],
    ["a long ID", { id: "r".repeat(33) }, "id"],
    ["a leading hyphen", { id: "-rule" }, "id"],
    ["an uppercase ID", { id: "Rule" }, "id"],
    ["a duplicate ID", { id: rule.id }, "id"],
    ["a short pop-up ID", { popup: "short" }, "popup"],
    ["a long pop-up ID", { popup: "p".repeat(65) }, "popup"],
    ["a non-string pop-up ID", { popup: 123456 }, "popup"],
    ["a slash in the pop-up ID", { popup: "pop/up" }, "popup"],
    ["a non-list of screens", { where: rule.popup }, "where"],
    ["a short screen ID", { where: [rule.popup, "short"] }, "where[1]"],
    ["a long screen ID", { where: ["s".repeat(65)] }, "where[0]"],
    ["a non-string screen ID", { where: [123456] }, "where[0]"],
    ["a slash in a screen ID", { where: ["screen/1"] }, "where[0]"],
    ["a non-boolean frequency", { once: "false" }, "once"],
    ["an unknown rule setting", { extra: true }, "extra"],
    ["a missing trigger", { trigger: undefined }, "trigger"],
    ["an unknown trigger kind", { trigger: { kind: "other" } }, "trigger.kind"],
    ["an option from a different trigger", { trigger: { kind: "manual", seconds: 3 } }, "trigger.seconds"],
    ["an empty question key", { trigger: { kind: "after_answer", question: "" } }, "trigger.question"],
    ["a long question key", { trigger: { kind: "after_answer", question: "q".repeat(65) } }, "trigger.question"],
    ["a field reference in the question key", { trigger: { kind: "after_answer", question: "answer:q" } }, "trigger.question"],
    ["a list of answers", { trigger: { kind: "after_answer", value: ["yes"] } }, "trigger.value"],
    ["a null answer", { trigger: { kind: "after_answer", value: null } }, "trigger.value"],
    ["a non-finite answer", { trigger: { kind: "after_answer", value: Infinity } }, "trigger.value"],
    ["less than one second", { trigger: { kind: "time_on_screen", seconds: 0 } }, "trigger.seconds"],
    ["more than 600 seconds", { trigger: { kind: "time_on_screen", seconds: 601 } }, "trigger.seconds"],
    ["text in the seconds field", { trigger: { kind: "time_on_screen", seconds: "1" } }, "trigger.seconds"],
    ["a missing timer prefix", { trigger: { kind: "timer_end", timer: "offer" } }, "trigger.timer"],
    ["a missing timer name", { trigger: { kind: "timer_end", timer: "timer:" } }, "trigger.timer"],
    ["a slash in the timer name", { trigger: { kind: "timer_end", timer: "timer:a/b" } }, "trigger.timer"],
    ["a missing condition", { trigger: { kind: "condition" } }, "trigger.condition"],
    ["a condition without an operator", { trigger: { kind: "condition", condition: { when: "email" } } }, "trigger.condition"],
    ["an operator without a field", { trigger: { kind: "condition", condition: { op: "eq" } } }, "trigger.condition"],
    ["a non-list of conditions", { trigger: { kind: "condition", condition: { conditions: {} } } }, "trigger.condition"],
  ])("pinpoints %s on the second rule", (_name, changes, field) => {
    expect(validatePopups(secondRule(changes))).toEqual([{
      path: `rules[1].${field}`, code: expect.any(String), message: expect.stringMatching(/^Rule 2: .+/),
    }]);
  });

  it.each(triggers)("rejects unrecognized settings on the $kind trigger", trigger => {
    expect(validatePopups(secondRule({ trigger: { ...trigger, extra: true } }))).toMatchObject([
      { path: "rules[1].trigger.extra", code: "unknown_key" },
    ]);
  });

  it("explains the time limit and keeps malformed stored rules out of the public settings", () => {
    const settings = secondRule({ trigger: { kind: "time_on_screen", seconds: NaN } });
    expect(validatePopups(settings)).toMatchObject([{
      path: "rules[1].trigger.seconds", message: 'Rule 2: "Time on a screen" needs between 1 and 600 seconds.',
    }]);
    expect(projectPopups(settings)).toStrictEqual({ rules: [] });
  });
});

const site = "l7-model-test";

function seedQuote(sql: SqliteDb, id: number): string {
  const variant = mintPublicId("funnel_variant");
  sql.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (?, ?, 'Quote', 'quote_funnel', '[]', 'active')`).run(id, mintPublicId("quote"));
  sql.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, slug, enabled) VALUES (?, ?, ?, 1)")
    .run(site, id, `quote-${id}`);
  sql.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
    VALUES (?, ?, ?, 'Funnel', 'active')`).run(id, mintPublicId("funnel"), id);
  sql.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (?, ?, ?)").run(id, variant, id);
  return variant;
}

describe("registered pop-up settings", () => {
  beforeAll(ensureDynamicRegistered);

  it("registers the quote area and the section's display mode without introducing a part type", () => {
    const area = dynQuoteAreas().find(def => def.area === "popups");
    expect(area).toMatchObject({ lane: "l7", validate: validatePopups, project: projectPopups, packs: ["l7", "l7-triggers"] });
    const field = dynSectionFields().find(def => def.key === "display_mode");
    expect(field).toMatchObject({ lane: "l7", packs: ["l7"] });
    for (const mode of ["screen", "popup"]) {
      expect(field!.validate(mode)).toEqual([]);
      expect(field!.project(mode)).toBe(mode);
    }
    expect(field!.validate("inline")).toHaveLength(1);
    expect(dynComponents().filter(def => def.lane === "l7")).toEqual([]);
  });

  it("returns each pop-up once in first-reference order from the registered quote area", () => {
    const area = dynQuoteAreas().find(def => def.area === "popups")!;
    const exitRule = { ...rule, id: "exit", popup: "lgs_Exit", trigger: { kind: "leave" } };
    const repeat = { ...rule, id: "offer-again", trigger: { kind: "after_answer" } };
    expect(area.sections?.(area.project({ rules: [rule, exitRule, repeat] }))).toEqual([rule.popup, exitRule.popup]);
    expect(area.sections?.(area.project({ rules: [] }))).toEqual([]);
  });

  it("selects the section's pack and delivers rule-only pop-ups after the placements of their own quote", async () => {
    const sql = createDb("0084");
    try {
      addSite(sql, site, "Pop-up model test", "finance");
      const bindings = env(sql);
      const variant = seedQuote(sql, 1);
      const other = seedQuote(sql, 2);
      const screen = mintPublicId("section");
      const popup = mintPublicId("section");
      const popupA = mintPublicId("section");
      const popupB = mintPublicId("section");
      const section = sql.prepare(`INSERT INTO leadgen_sections
        (id, public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
        VALUES (?, ?, 'Section', 'quote_funnel', 'finance', 'Section', '{"components":[]}', ?)`);
      section.run(1, screen, null);
      section.run(2, popup, "popup");
      section.run(3, popupA, "popup");
      section.run(4, popupB, "popup");
      const place = sql.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, ?)");
      place.run(1, 1, 0);
      place.run(1, 2, 1);
      place.run(2, 1, 0);

      async function resolve(variantId: string) {
        const resolved = await resolveActivatedFunnelByVariant(bindings, site, variantId);
        expect(resolved).not.toBeNull();
        return {
          config: buildPublicConfig(resolved!, getFunnelDesign("default")),
          plan: resolvePagePlan(resolved!.pages!, { hour: 12, weekday: 1 }, "l7-model"),
        };
      }
      const { config: withPopup, plan: baselinePlan } = await resolve(variant);
      expect(baselinePlan.pages).toHaveLength(2);
      expect(baselinePlan.winners.map(winner => winner.section_public_id)).toEqual([screen, popup]);
      expect(withPopup.sections.map(s => s.section_public_id)).toEqual([screen, popup]);
      expect(withPopup.sections[1]?.display_mode).toBe("popup");
      const sectionPacks = packsFor(withPopup);
      expect(sectionPacks.later).toContain("l7");
      expect(sectionPacks.first).not.toContain("l7");
      expect([...sectionPacks.first, ...sectionPacks.later]).not.toContain("l7-triggers");
      const popupFirst = packsFor({ ...withPopup, sections: [withPopup.sections[1]!, withPopup.sections[0]!] });
      expect(popupFirst.first).toContain("l7");
      expect(popupFirst.later).not.toContain("l7");

      const { config: plain } = await resolve(other);
      expect(plain.dyn).toBeUndefined();
      expect(packsFor(plain)).toEqual({ first: [], later: [] });
      const stored = [
        { id: rule.id, popup, trigger: rule.trigger },
        { id: "open-from-button", popup: popupB, trigger: { kind: "manual" } },
        { id: "on-exit", popup: popupA, trigger: { kind: "leave" } },
        { id: "after-answer", popup: popupB, trigger: { kind: "after_answer" } },
      ];
      await bindings.DB.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
        .bind(1, "popups", JSON.stringify({ rules: stored })).run();
      const { config: published, plan } = await resolve(variant);
      expect(plan).toEqual(baselinePlan);
      expect(published.dyn?.quote?.popups).toStrictEqual({ rules: stored.map(r => ({ ...r, where: [], once: true })) });
      expect(published.sections.map(s => [s.section_public_id, s.section_index])).toEqual([
        [screen, 0], [popup, 1], [popupB, 2], [popupA, 3],
      ]);
      expect(published.section_order_hash).toBe(withPopup.section_order_hash);
      const packs = packsFor(published);
      expect(packs.first).toEqual(expect.arrayContaining(["l7", "l7-triggers"]));
      expect(packs.later).not.toContain("l7");
      expect(packs.later).not.toContain("l7-triggers");
      expect(JSON.stringify((await resolve(other)).config)).toBe(JSON.stringify(plain));
    } finally {
      sql.close();
    }
  });
});

describe("G-E pop-up rule shape, split leave triggers and once per screen visit", () => {
  it.each([{ kind: "leave_pointer" }, { kind: "back_press" }] as PopupTrigger[])("validates and publishes the $kind trigger", trigger => {
    const settings = { rules: [{ ...rule, trigger }] };
    expect(validatePopups(settings)).toEqual([]);
    expect(projectPopups(settings)).toStrictEqual(settings);
  });

  it.each(["sheet", "card", "toast", "sheet_card"])("keeps a chosen %s shape and once per screen visit", shape => {
    const settings = { rules: [{ ...rule, id: "shaped", once: "screen_visit", shape }, rule] };
    expect(validatePopups(settings)).toEqual([]);
    expect(projectPopups(settings)).toStrictEqual(settings);
  });

  it("adds no key for a rule that keeps the theme's shape, so saved rules publish byte-identically", () => {
    const stored = { rules: [rule, { id: "exit", popup: rule.popup, trigger: { kind: "leave" } }] };
    expect(JSON.stringify(projectPopups(stored))).toBe(JSON.stringify({
      rules: [rule, { id: "exit", popup: rule.popup, trigger: { kind: "leave" }, where: [], once: true }],
    }));
  });

  it.each([
    ["an unknown shape", { shape: "modal" }, "shape"],
    ["an empty shape", { shape: "" }, "shape"],
    ["a non-text shape", { shape: 1 }, "shape"],
    ["an unknown frequency", { once: "screen" }, "once"],
  ])("pinpoints %s on the second rule", (_name, changes, field) => {
    expect(validatePopups(secondRule(changes))).toEqual([{
      path: `rules[1].${field}`, code: expect.any(String), message: expect.stringMatching(/^Rule 2: .+/),
    }]);
  });
});
