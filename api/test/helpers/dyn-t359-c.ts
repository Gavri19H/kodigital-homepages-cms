import { button, type Stage, type Tab } from "./t39-stage";
import { at, check, entry, part, settle, show } from "./dyn-t359-a";

// The Home / City picker and its active offer from T147.
export async function offer(s: Stage) {
  const offer = await s.send("POST", "/offers", {
    offer_name: "Alpha", activity: "quote_funnel", vertical: "finance",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["default"], calls_provider_api: false,
    bid_source: "static", cap_enabled: false
  });
  await s.send("POST", "/offers/" + offer.id + "/payload-schemas", {
    schema_json: { version: 1, root: { type: "object", children: [
      { path: "data.city", name: "city", type: "string", required: false, source: "answer", internal_field: "city" }
    ] } },
  });
  const active = s.db.prepare("SELECT status,active_payload_schema_id FROM leadgen_offers WHERE id=?").get(offer.id);
  check(active.status === "active" && active.active_payload_schema_id, "Alpha schema", active);
  return Number(offer.id);
}

export async function mapping(p: Tab, change = false) {
  await part(p, "address");
  const group = entry(p).locator('[data-insp-control$="/where-the-answer-goes"]');
  if (await group.count()) await show(p, group);
  const row = entry(p).locator('[data-inspector-map-offer][data-inspector-map-key="home_city"]')
    .filter({ has: p.locator("span").filter({ hasText: /^Alpha$/ }) });
  await show(p, row);
  const list = at(row, "select[data-inspector-quickmap]");
  const city = button(row, /city/i);
  if (change) {
    if (await list.isVisible()) await list.selectOption({ value: "data.city" });
    else await city.click();
    await settle(p);
  }
  if (await list.isVisible()) return list.evaluate((e: any) => ({ value: e.value, label: e.selectedOptions[0].text.trim() }));
  return { value: await city.getAttribute("aria-pressed") === "true" ? "data.city" : "",
    label: (await row.locator('[aria-pressed=true]:visible').allInnerTexts()).join(" ") };
}
