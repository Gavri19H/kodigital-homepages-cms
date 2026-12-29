import { report } from "./dyn-t326-rows";
import { expect } from "vitest";
import type { Page } from "playwright";
import { VISITOR, PARTNER } from "./t02-nothing-lost";
import { EDITOR, type Stage as Kit, type Obj } from "./t39-stage";
import { picture } from "./cms-design";

export type Quote = Awaited<ReturnType<Kit["quote"]>>;
export const cases = [
  { row: 1, layer: "Address", screen: "panel-address", initial: ["address"], changed: ["house"],
    names: ["Street", "City", "State", "ZIP code"], values: ["1 Main St", "Austin", "TX", "78701"],
    picks: ["One", "Two", "Three", "Four"], part: { type: "AddressAutocompleteQuestion", question_id: "home", internal_field: "address" } },
  { row: 2, layer: "Name fields", screen: "panel-name", initial: ["first", "last"], changed: ["given", "last"],
    names: ["First name", "Last name"], values: ["Ada", "Stone"],
    picks: ["One", "Two"], part: { type: "NameFieldsGroup", question_id: "names", props: { fields: ["first", "last"] } } },
  { row: 3, layer: "Slider", screen: "panel-slider", initial: ["amount"], changed: ["house"],
    names: ["From", "To"], values: ["20", "80"], picks: ["One", "Two"],
    part: { type: "NumberRangeQuestion", question_id: "price", internal_field: "amount", answer_type: "object",
      props: { slider_type: "from_to", min: 0, max: 100, step: 1 } } },
];
export type Trial = typeof cases[number];
export const places = (t: Trial, keys: string[]) => t.row === 1 ? ["street", "city", "state", "zip"].map(s => keys[0] + "_" + s) : t.row === 3 ? [keys[0] + "_min", keys[0] + "_max"] : keys;
export const equal = (what: string, seen: unknown, wanted: unknown) =>
  expect.soft(JSON.stringify(seen) === JSON.stringify(wanted), report(what, seen, wanted)).toBe(true);
let serial = 0;
export async function fresh(kit: Kit, part?: Obj) {
  return kit.quote("Destination " + ++serial, [{ headline: "Your details", parts: [
    { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
    ...(part ? [structuredClone(part)] : []),
    { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
  ] }]);
}

export async function receiver({ send }: Kit) {
  const offer = await send("POST", "/offers", { offer_name: "Receiver", provider: "Receiver", activity: "quote_funnel", vertical: "life",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["pl-receiver"], calls_provider_api: true,
    bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false });
  const path = "/offers/" + offer.id;
  await send("PATCH", path, { endpoint_production: PARTNER + "/p", endpoint_staging: PARTNER + "/p", request_method: "POST",
    static_logo_url: "/media/x.png", static_brand_name: "Receiver", static_headline: "Thank you", static_subheadline: "Within a day",
    send_only_json: { display: "send_only", accept: { kind: "any_ok" } } });
  await send("POST", path + "/payload-schemas", { schema_json: { version: 1, root: { type: "object",
    children: ["One", "Two", "Three", "Four", "Extra"].map(name => ({ path: "lead." + name, name, type: "string", required: false, source: "answer", internal_field: name })) } },
    carrier_parse_json: { carriers_path: "carriers", fields: { carrier_name: "name", bid: "bid" } } });
  await send("POST", path + "/test", { environment: "production", sample_answers: { One: "Example" } });
  return (await send("GET", path)).placements[0].id as number;
}
export async function connect(kit: Kit, q: Quote, placement: number) {
  const { id } = kit.database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(q.id);
  const a = await kit.send("POST", "/auctions", { auction_name: "Receiver " + id, quote_id: id, status: "active" });
  await kit.send("PUT", "/auctions/" + a.id + "/offers", { offers: [{ offer_placement_id: placement, static_order: 0, enabled: true }] });
  await kit.send("PUT", "/variants/" + q.variant, { auction_id: a.id });
}

export const root = '[data-insp-entry^="part-"]:not([hidden])', tab = "[data-insp-tab-btn]", frame = "#lg-studio-canvas-frame";
export const panel = (p: Page) => p.locator(root);
export const inputs = (p: Page) => panel(p).locator('[data-insp-control$="/save-the-answer-as"] input:visible');
export const after = (p: Page) => panel(p).locator('details[data-insp-group$="/after"]:visible');
export const heads = (p: Page) => after(p).locator("[data-quickmap-part]:visible");
export const lists = (p: Page) => after(p).locator("[data-inspector-map-offer]:visible", { hasText: "Receiver" })
  .locator("select[data-inspector-quickmap]:visible, [data-choice-bar]:visible");
export async function destinationPicture(p: Page, screen: string) {
  await after(p).locator('[data-insp-control$="/where-the-answer-goes"]').evaluate((e: any) => e.scrollIntoView({ block: "center" }));
  await picture(p, screen);
}
export const settle = (p: Page) => p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
export async function openEditor(kit: Kit, q: Quote, width: number) {
  const p = await kit.open(width, width === 390 ? 844 : 900);
  await p.goto(EDITOR + "/admin/leadgen/sections/" + q.sections[0] + "/edit?quote_id=" + q.id);
  await p.locator("[data-outline-path]:visible").first().waitFor();
  await p.frameLocator(frame).getByText("Your details", { exact: true }).first().waitFor();
  return p;
}
export async function pick(p: Page, t: Trial, add = false) {
  if (add) {
    await p.locator("[data-rail-tab=add]").click();
    const questions = p.locator('[data-part-group$="Questions"]:visible');
    if (await questions.getAttribute("open") === null) await questions.locator("summary").click();
    const tile = questions.locator(t.row === 1 ? "[data-part-id=part-address]" : "[data-part-id=part-name]");
    await tile.scrollIntoViewIfNeeded();
    await tile.click();
  } else await p.locator("[data-outline-row=part]:visible", { hasText: t.row === 1 ? /Address/i : t.row === 3 ? /Slider|Number range/i : /Name/i }).click();
  await panel(p).locator('[data-insp-tab-btn="Content"]:visible').click();
  await inputs(p).first().waitFor();
  await settle(p);
}
export async function expand(p: Page) {
  if (await after(p).getAttribute("open") === null) await after(p).locator("summary").first().click();
  await settle(p);
}
export async function renameBox(p: Page, i: number, key: string) {
  const field = inputs(p).nth(i);
  await field.fill(key);
  await field.press("Tab");
  await settle(p);
}
export async function rename(p: Page, t: Trial, keys: string[]) {
  for (const [i, key] of keys.entries()) if (key !== t.initial[i]) await renameBox(p, i, key);
}
export async function save(p: Page, t: Trial) {
  const reload = p.waitForEvent("load", { timeout: 15000 });
  await p.locator("#lg-section-save").click();
  const all = p.getByRole("button", { name: "Save for all", exact: true });
  if (await Promise.race([reload.then(() => false), all.waitFor({timeout: 15000}).then(() => true)])) await all.click();
  await reload;
  await p.locator("[data-outline-path]:visible").first().waitFor();
  if (t.row === 1) await picture(p, "save-bar");
  await pick(p, t);
  await expand(p);
}
export async function keysNow(p: Page) {
  return inputs(p).evaluateAll(es => es.map((e: any) => e.value));
}
export async function link(p: Page, t: Trial, only?: number) {
  await expand(p);
  for (const [i, pick] of t.picks.entries()) {
    if (only !== undefined && i !== only) continue;
    const list = lists(p).nth(i);
    const choice = new RegExp("\\b" + pick + "\\b");
    if (await list.evaluate(e => e.tagName === "SELECT")) {
      const label = await list.locator("option").filter({ hasText: choice }).first().textContent();
      await list.selectOption({ label: label!.trim() });
    } else await list.getByRole("button", { name: choice }).click();
    await settle(p);
  }
}
export async function checkLinks(p: Page, t: Trial, keys: string[]) {
  equal("Saves to after Save", await keysNow(p), keys);
  const boxes = await heads(p).evaluateAll(es => es.map(e => e.getBoundingClientRect().bottom));
  const tops = await lists(p).evaluateAll(es => es.map(e => e.getBoundingClientRect().top));
  equal("Receiver lists under headings " + JSON.stringify({ boxes, tops }),
    tops.map(y => boxes.filter(bottom => bottom <= y + 1).length), t.names.map((_, i) => i + 1));
  const selected = await lists(p).evaluateAll(es => es.map((e: any) => e.selectedOptions?.[0]?.text.trim() ??
    e.querySelector('button[aria-pressed=true]')?.innerText.trim()));
  equal("Receiver in box order", selected.map(s => s?.match(/\b(One|Two|Three|Four)\b/)?.[0] ?? ""), t.names.map((_, i) => t.picks[i] ?? ""));
  equal("No lost link", (await after(p).innerText()).match(/Not sent/gi) ?? [], []);
}

export async function visit(kit: Kit, q: Quote, width: number, t: Trial, withOffer: boolean) {
  kit.live(q);
  const p = await kit.open(width, width === 390 ? 844 : 900), since = kit.partner.length;
  try {
    await p.goto(VISITOR + "/lg");
    const fields = p.locator(t.row === 3 ? 'input[type=number]:visible' : "input:visible, select:visible");
    for (const [i, value] of t.values.entries()) {
      const field = fields.nth(i);
      if (await field.evaluate(e => e.tagName === "SELECT")) await field.selectOption(value);
      else { await field.fill(value); await field.press("Tab"); }
    }
    const submitted = p.waitForResponse(r => r.url().includes("/lg/auction") && r.request().method() === "POST");
    await p.getByRole("button", { name: "Continue", exact: true }).click();
    const res = await submitted;
    await res.finished();
    if (withOffer) {
      const prefix = "POST " + PARTNER + "/p ";
      const payloads = kit.partner.slice(since).filter(line => line.startsWith(prefix)).map(line => JSON.parse(line.slice(prefix.length)));
      const wanted = Object.fromEntries(t.picks.map((name, i) => [name, t.values[i]]));
      equal("Continue → Receiver fields", payloads.map(body => Object.fromEntries(
        t.picks.map(key => [key, String(body.lead?.[key])]))), [wanted]);
    } else {
      const submittedBody = res.request().postDataJSON();
      const wanted = Object.fromEntries(places(t, t.changed).map((key, i) => [key, t.values[i]]));
      const answers = Object.fromEntries(Object.entries<Obj>(submittedBody.answers).map(([k, v]) => [k, v.value]));
      expect(answers, "Visitor submitted " + JSON.stringify(answers)).toMatchObject(wanted);
    }
  } finally { await p.context().close(); }
}


export async function lines(p: Page, source = heads(p)) {
  return source.evaluateAll(es => es.map((e: any) => {
    const doc = e.ownerDocument, w = doc.defaultView, walker = doc.createTreeWalker(e, 4);
    const words = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement, text = n.data.trim();
      if (!text || el.closest("select, button")) continue;
      const range = doc.createRange();
      range.selectNodeContents(n);
      const rect = range.getBoundingClientRect(), style = w.getComputedStyle(el);
      if (!rect.width || (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && style.display !== "contents")) continue;
      // Chromium can return both the full text and its ellipsised fragment on one line.
      const heights: number[] = [];
      for (const piece of range.getClientRects()) {
        if (piece.width && piece.height && !heights.some(y => Math.abs(y - piece.top) < 1)) heights.push(piece.top);
      }
      words.push({ text: style.textTransform === "uppercase" ? text.toUpperCase() : text, weight: style.fontWeight, color: style.color, size: style.fontSize, y: rect.y + rect.height / 2,
        left: rect.left, right: Math.min(rect.right, el.getBoundingClientRect().right), rows: heights.length,
        title: el.closest("[title]")?.title ?? "", clipped: el.scrollWidth > el.clientWidth + 1, overflow: style.textOverflow });
    }
    return words;
  }));
}
export async function checkNames(p: Page, t: Trial, keys: string[], when: string) {
  equal("Saves to " + when, await keysNow(p), keys);
  const where = places(t, keys);
  equal("Save destination " + when, (await lines(p)).map(line => line.map(w => w.text)), t.names.map((name, i) => [name, where[i]]));
}

export async function typography(p: Page, t: Trial, keys: string[], source = heads(p)) {
  const rows = await lines(p, source);
  const where = places(t, keys);
  for (const [i, [name, place, ...more]] of rows.entries()) {
    const saw = "Expected " + t.names[i] + " beside " + where[i] + ", saw " + JSON.stringify(rows[i]);
    if (!name || !place || more.length || name.text !== t.names[i] || place.text !== where[i]) return "Heading text. " + saw;
    if (name.rows !== 1 || place.rows !== 1 || Math.abs(name.y - place.y) > 1) return "Heading must occupy one line. " + saw;
    if ([name, place].some(w => w.clipped && !w.title.includes(w.text))) return "Missing full title. " + saw;
    if (name.size !== "11.5px" || place.size !== "11.5px") return "Heading size must be 11.5px. " + saw;
    if (name.weight !== "600" || place.weight !== "400") return "Heading weights must be 600 and 400. " + saw;
    if (name.color !== "rgb(26, 31, 54)" || place.color !== "rgb(107, 116, 134)") return "Heading colours must be ink and muted. " + saw;
    if ([name, place].some(w => w.clipped && w.overflow !== "ellipsis")) return "Clipped heading needs an ellipsis. " + saw;
    if (place.left - name.right < 3 || place.left - name.right > 16) return "Heading gap outside 3–16px. " + saw;
  }
  return rows.length === t.names.length ? "" : "Destination headings " + JSON.stringify(rows);
}
