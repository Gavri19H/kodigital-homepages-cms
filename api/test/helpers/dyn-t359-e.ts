import { API, button, editSection, next, type Stage, type Tab } from "./t39-stage";
import { at, byName, check, entry, part, settle, show, tab, textField } from "./dyn-t359-a";
import { visible } from "./dyn-t359-b";

// T359.1-11 keeps the original editor open while checking a reload elsewhere.
export async function history(p: Tab, action: "Undo" | "Redo") {
  const button = p.getByRole("button", { name: new RegExp("^" + action + "\\b", "i") }).filter({ visible: true });
  if (!await button.count()) await at(p, "[data-studio-topbar] .builder-context > summary").click();
  check(await button.count() === 1, action + " available", await at(p, "[data-studio-topbar]").ariaSnapshot());
  check(await button.isEnabled(), action + " disabled", await button.evaluate((e: any) => e.outerHTML));
  await button.click();
  await settle(p);
}

export async function duplicate(p: Tab) {
  await part(p, "body");
  const head = visible(p, '[data-outline-qid="body"] > [data-outline-row]');
  await head.hover();
  await visible(head.locator(".."), "button,summary").filter({ hasText: "⋯" }).first().click();
  await settle(p); await (await byName(p, "Duplicate")).click(); await settle(p);
}

export async function addText(p: Tab) {
  await part(p, "choice");
  await at(p, '[data-rail-tab="add"]').click();
  const tile = p.locator('#lg-add-parts-panel [data-part-group] [data-part-id="part-text"]');
  await show(p, tile);
  await at(p, '#lg-add-parts-panel [data-part-id="part-text"]').click();
  await at(p, '[data-insp-entry="part-text"]').waitFor();
  const layers = at(p, '[data-rail-tab="layers"]');
  if (await layers.getAttribute("aria-selected") !== "true") await layers.click();
  await textField(p).fill("Forest");
  await visible(p, "[data-outline-qid] > [data-outline-row]").filter({ hasText: "Forest" }).waitFor();
}

export async function order(p: Tab) {
  return visible(p, "[data-outline-qid] > [data-outline-row]").evaluateAll((rows: any[]) =>
    rows.map(r => [r.parentElement.dataset.outlineQid, r.innerText.includes("Forest") ? "Forest" :
      r.innerText.includes("Water") ? "Water" : ""]));
}

export async function highlight(s: Stage) {
  const stat = { type: "BigNumber", question_id: "goal", props: { number: { num: 82 }, label: "Goal" } };
  const q = await s.quote("Lake", [{ headline: "Lake", parts: [stat, next()] }]);
  const id = q.sections[0]!;
  return { id, url: editSection(id, q.id), path: API + "/sections/" + id };
}

export async function goal(p: Tab) {
  await at(p, '[data-outline-qid="goal"] > [data-outline-row]').click();
  await at(p, '[data-insp-entry="part-highlight"]').waitFor();
  await tab(p, "Content");
  const field = entry(p).locator('[data-insp-control="part-highlight/content/label"] :is(input,textarea)');
  await show(p, field);
  return field.filter({ visible: true });
}

export async function style(p: Tab, key: "width" | "alignment", pick?: string) {
  await tab(p, "Style");
  // Width can be presented as Row width with the original control hidden.
  const ids = key === "width" ? ["width", "more-placement/width-in-its-row"] : [key];
  const rows = entry(p).locator(ids.flatMap(id => ["data-insp-control", "data-look-preset"]
    .map(attr => `[${attr}="part-highlight/style/${id}"]`)).join(","));
  const option = key === "width" ? "Small" : "Right";
  const controls = rows.locator("select, button, [role=radio]").filter({ visible: true, hasText: new RegExp(option) });
  for (let i = 0; i < 10 && !await controls.count(); i++) {
    const fold = rows.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true }).first();
    if (!await fold.count()) break;
    await fold.click(); await settle(p);
  }
  check(await controls.count(), key + " choices", await entry(p).innerText());
  const row = rows.filter({ has: p.locator("select:visible, button:visible, [role=radio]:visible").filter({ hasText: option }) }).first();
  const list = at(row, "select");
  if (pick) {
    if (await list.isVisible()) await list.selectOption({ label: pick });
    else await button(row, pick).click();
    await settle(p);
  }
  if (await list.isVisible()) return list.evaluate((e: any) => e.selectedOptions[0].text.trim());
  return (await visible(row, '[aria-pressed="true"],[aria-checked="true"]').allInnerTexts()).join(" ").trim();
}
