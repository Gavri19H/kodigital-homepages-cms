import { expect, it } from "vitest";
import { publishChecks } from "./helpers/publish-checks";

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
