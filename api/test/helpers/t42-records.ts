// The records an editor opens. A separate quote and three separate sections per copy.
import type { openKit } from "./t02-nothing-lost";

type Kit = Awaited<ReturnType<typeof openKit>>;
export async function records({ send }: Pick<Kit, "send">, slug: string) {
  async function section(name: string) {
    const key = name.toLowerCase();
    const row = await send("POST", "/sections", {
      section_name: slug + " " + name, activity: "quote_funnel", vertical: "life", status: "active",
      headline_text: name, continue_mode: "button", continue_timing: null,
      content_json: { components: [
        { type: "TextBlock", question_id: "text_" + key, props: { role: "body", text: name } },
        { type: "TwoButtonYesNo", question_id: "q_" + key, question_key: key, internal_field: key,
          answer_type: "boolean", required: true, props: { label: name, yesLabel: "Yes", noLabel: "No" } },
        { type: "ContinueButton", question_id: "next_" + key, props: { label: "Continue" } },
      ] },
    });
    return { id: Number(row.id), publicId: String(row.public_id) };
  }
  const screens = { Door: await section("Door"), Red: await section("Red"), Blue: await section("Blue") };
  const quote = await send("POST", "/quotes", {
    quote_name: slug, funnel_name: slug, activity: "quote_funnel", verticals: ["life"], status: "active",
  });
  const id = String(quote.public_id), funnel = String(quote.funnels[0].public_id);
  const a = String(quote.funnels[0].variants[0].public_id);
  const place = (version: string, screen: keyof typeof screens) =>
    send("PUT", "/variants/" + version, { sections: [{ section_id: screens[screen].id, position: 0 }] });
  await send("PUT", `/quotes/${id}/shared-page`, { sections: [{ section_id: screens.Door.id }] });
  await place(a, "Red");
  const move = "/dyn/looks-move/" + funnel;
  if (!(await send("GET", `/funnels/${funnel}/engine`)).dyn_engine) {
    const { token } = await send("GET", move + "/compare");
    await send("POST", move, { token });
  }
  const enable = (enabled: boolean) => send("PUT", `/quotes/${id}/activation/sample`, { enabled, slug });
  return { id, funnel, a, screens, slug, place, enable };
}

// Only for the separate database of T42.2.6. Foreign keys here are numeric. Give every public
// identifier the same bytes on both runs, including the experiment id that buckets the sessions.
export function pinIds({ database }: Pick<Kit, "database">) {
  for (const table of ["sections", "quotes", "funnels", "funnel_variants", "funnel_pages", "funnel_ab_tests"]) {
    database.prepare(`UPDATE leadgen_${table} SET public_id =
      substr(public_id, 1, instr(public_id, '_')) || printf('%026d', id)`).run();
  }
}
