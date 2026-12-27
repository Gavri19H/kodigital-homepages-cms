import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Locator, Page } from "playwright";
import { VISITOR, PARTNER, WIDTHS } from "./helpers/t02-nothing-lost";
import { EDITOR, openStage, type Stage as Kit, type Obj } from "./helpers/t39-stage";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";

type Quote = Awaited<ReturnType<Kit["quote"]>>;
const cases = [
  { row: 1, layer: "Address", screen: "panel-address", initial: ["address"], changed: ["house"],
    names: ["Street", "City", "State", "ZIP code"], values: ["1 Main St", "Austin", "TX", "78701"],
    picks: ["One"], part: { type: "AddressAutocompleteQuestion", question_id: "home", internal_field: "address" } },
  { row: 2, layer: "Name fields", screen: "panel-name", initial: ["first", "last"], changed: ["given", "last"],
    names: ["First name", "Last name"], values: ["Ada", "Stone"],
    picks: ["One", "Two"], part: { type: "NameFieldsGroup", question_id: "names", props: { fields: ["first", "last"] } } },
];
type Trial = typeof cases[number];
const places = (t: Trial, keys: string[]) => t.row === 1 ? ["street", "city", "state", "zip"].map(s => keys[0] + "_" + s) : keys;
const equal = (what: string, seen: unknown, wanted: unknown) =>
  expect.soft(seen, what + " saw " + JSON.stringify(seen)).toEqual(wanted);
let serial = 0;
async function fresh(kit: Kit, part?: Obj) {
  return kit.quote("Destination " + ++serial, [{ headline: "Your details", parts: [
    { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
    ...(part ? [structuredClone(part)] : []),
    { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
  ] }]);
}

async function receiver({ send }: Kit) {
  const offer = await send("POST", "/offers", { offer_name: "Receiver", provider: "Receiver", activity: "quote_funnel", vertical: "life",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["pl-receiver"], calls_provider_api: true,
    bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false });
  const path = "/offers/" + offer.id;
  await send("PATCH", path, { endpoint_production: PARTNER + "/p", endpoint_staging: PARTNER + "/p", request_method: "POST",
    static_logo_url: "/media/x.png", static_brand_name: "Receiver", static_headline: "Thank you", static_subheadline: "Within a day",
    send_only_json: { display: "send_only", accept: { kind: "any_ok" } } });
  await send("POST", path + "/payload-schemas", { schema_json: { version: 1, root: { type: "object",
    children: ["One", "Two"].map(name => ({ path: "lead." + name, name, type: "string", required: false, source: "answer", internal_field: name })) } },
    carrier_parse_json: { carriers_path: "carriers", fields: { carrier_name: "name", bid: "bid" } } });
  await send("POST", path + "/test", { environment: "production", sample_answers: { One: "Example" } });
  return (await send("GET", path)).placements[0].id as number;
}
async function connect(kit: Kit, q: Quote, placement: number) {
  const { id } = kit.database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(q.id);
  const a = await kit.send("POST", "/auctions", { auction_name: "Receiver " + id, quote_id: id, status: "active" });
  await kit.send("PUT", "/auctions/" + a.id + "/offers", { offers: [{ offer_placement_id: placement, static_order: 0, enabled: true }] });
  await kit.send("PUT", "/variants/" + q.variant, { auction_id: a.id });
}

const root = '[data-insp-entry^="part-"]:not([hidden])', tab = "[data-insp-tab-btn]", frame = "#lg-studio-canvas-frame";
const panel = (p: Page) => p.locator(root);
const inputs = (p: Page) => panel(p).locator('[data-insp-control$="/save-the-answer-as"] input:visible');
const after = (p: Page) => panel(p).locator('details[data-insp-group$="/after"]:visible');
const heads = (p: Page) => after(p).locator("[data-quickmap-part]:visible");
const lists = (p: Page) => after(p).locator("[data-inspector-map-offer]:visible", { hasText: "Receiver" })
  .locator("select[data-inspector-quickmap]:visible, [data-choice-bar]:visible");
async function destinationPicture(p: Page, screen: string) {
  await after(p).locator('[data-insp-control$="/where-the-answer-goes"]').evaluate((e: any) => e.scrollIntoView({ block: "center" }));
  await picture(p, screen);
}
const settle = (p: Page) => p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
async function openEditor(kit: Kit, q: Quote, width: number) {
  const p = await kit.open(width, width === 390 ? 844 : 900);
  await p.goto(EDITOR + "/admin/leadgen/sections/" + q.sections[0] + "/edit?quote_id=" + q.id);
  await p.locator("[data-outline-path]:visible").first().waitFor();
  await p.frameLocator(frame).getByText("Your details", { exact: true }).first().waitFor();
  return p;
}
async function pick(p: Page, t: Trial, add = false, design?: Finding[]) {
  if (add) {
    await p.locator("[data-rail-tab=add]").click();
    const questions = p.locator('[data-part-group$="Questions"]:visible');
    if (await questions.getAttribute("open") === null) await questions.locator("summary").click();
    const tile = questions.locator(t.row === 1 ? "[data-part-id=part-address]" : "[data-part-id=part-name]");
    await tile.scrollIntoViewIfNeeded();
    if (t.row === 1) await picture(p, "add");
    if (design) {
      // The editable section name is the bar title. The generic box rule assumes 11.5px.
      const title = p.locator("[data-studio-topbar] :is(input,button,span):visible").filter({ visible: true });
      const titleFault = () => title.evaluateAll(es => {
        const seen = es.map((e: any) => {
          const s = e.ownerDocument.defaultView.getComputedStyle(e);
          return { name: e.value || e.innerText || e.title, size: s.fontSize, weight: s.fontWeight };
        });
        const name = seen.find(t => /^Desti/.test(t.name));
        return name?.size === "13px" && Number(name.weight) >= 700 ? "" : "Section name must be 13px bold, saw " + JSON.stringify(seen);
      });
      const problem = await titleFault();
      if (problem) design.push({ rule: "Look", says: problem });
      for (const [state, root] of [["Add", ".studio-cell-library"], ["Section bar", "[data-studio-topbar]"]] as const)
        for (const f of await judge(p, { root })) {
          if (state === "Section bar" && f.rule === "Look" && f.says === "box in 13 px instead of 11.5: Section name") continue;
          design.push({ ...f, says: state + " " + f.says });
        }
    }
    await tile.click();
  } else await p.locator("[data-outline-row=part]:visible", { hasText: t.row === 1 ? /Address/i : /Name/i }).click();
  await panel(p).locator('[data-insp-tab-btn="Content"]:visible').click();
  await inputs(p).first().waitFor();
  await settle(p);
}
async function expand(p: Page) {
  if (await after(p).getAttribute("open") === null) await after(p).locator("summary").first().click();
  await settle(p);
}
async function renameBox(p: Page, i: number, key: string) {
  const field = inputs(p).nth(i);
  await field.fill(key);
  await field.press("Tab");
  await settle(p);
}
async function rename(p: Page, t: Trial, keys: string[]) {
  for (const [i, key] of keys.entries()) if (key !== t.initial[i]) await renameBox(p, i, key);
}
async function save(p: Page, t: Trial) {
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
async function keysNow(p: Page) {
  return inputs(p).evaluateAll(es => es.map((e: any) => e.value));
}
async function link(p: Page, t: Trial, only?: number) {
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
async function checkLinks(p: Page, t: Trial, keys: string[]) {
  equal("Saves to after Save", await keysNow(p), keys);
  const boxes = await heads(p).evaluateAll(es => es.map(e => e.getBoundingClientRect().bottom));
  const tops = await lists(p).evaluateAll(es => es.map(e => e.getBoundingClientRect().top));
  equal("Receiver lists under headings " + JSON.stringify({ boxes, tops }),
    tops.map(y => boxes.filter(bottom => bottom <= y + 1).length), t.names.map((_, i) => i + 1));
  const selected = await lists(p).evaluateAll(es => es.map((e: any) => e.selectedOptions?.[0]?.text.trim() ??
    e.querySelector('button[aria-pressed=true]')?.innerText.trim()));
  equal("Receiver in box order", selected.map(s => s?.match(/\b(One|Two)\b/)?.[0] ?? ""), t.names.map((_, i) => t.picks[i] ?? ""));
  equal("No lost link", (await after(p).innerText()).match(/Not sent/gi) ?? [], []);
}

async function visit(kit: Kit, q: Quote, width: number, t: Trial, withOffer: boolean) {
  kit.live(q);
  const p = await kit.open(width, width === 390 ? 844 : 900), since = kit.partner.length;
  try {
    await p.goto(VISITOR + "/lg");
    const fields = p.locator("input:visible, select:visible");
    for (const [i, value] of t.values.entries()) {
      const field = fields.nth(i);
      if (await field.evaluate(e => e.tagName === "SELECT")) await field.selectOption(value);
      else await field.fill(value);
    }
    const submitted = p.waitForResponse(r => r.url().includes("/lg/auction") && r.request().method() === "POST");
    await p.getByRole("button", { name: "Continue", exact: true }).click();
    const res = await submitted;
    await res.finished();
    if (withOffer) {
      const prefix = "POST " + PARTNER + "/p ";
      const payloads = kit.partner.slice(since).filter(line => line.startsWith(prefix)).map(line => JSON.parse(line.slice(prefix.length)));
      const wanted = Object.fromEntries(t.picks.map((name, i) => [name, t.values[i]]));
      expect(payloads, "Receiver got " + JSON.stringify(payloads)).toMatchObject([{ lead: wanted }]);
    } else {
      const submittedBody = res.request().postDataJSON();
      const wanted = Object.fromEntries(places(t, t.changed).map((key, i) => [key, t.values[i]]));
      const answers = Object.fromEntries(Object.entries<Obj>(submittedBody.answers).map(([k, v]) => [k, v.value]));
      expect(answers, "Visitor submitted " + JSON.stringify(answers)).toMatchObject(wanted);
    }
  } finally { await p.context().close(); }
}

// Read the painted heading itself, including bare text, independently of the list below.
async function lines(p: Page, source = heads(p)) {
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
async function checkNames(p: Page, t: Trial, keys: string[], when: string) {
  equal("Saves to " + when, await keysNow(p), keys);
  const where = places(t, keys);
  equal("Save destination " + when, (await lines(p)).map(line => line.map(w => w.text)), t.names.map((name, i) => [name, where[i]]));
}
const rules = ["Layout", "Side panel", "One place", "Words", "Controls", "Look", "Canvas", "Minimal", "Phone and computer"];
const region: Region = { root: ".studio-cell-inspector", tabs: ["Content", "Style", "Animation", "Show when"], tabsAt: root + " " + tab, panelSpacing: true };
async function layout(p: Page) {
  return p.evaluate(`(() => {
    const rect = s => document.querySelector(s)?.getBoundingClientRect();
    const a = rect(".studio-cell-library"), b = rect(".studio-cell-canvas"), c = rect(".studio-cell-inspector"), bar = document.querySelector("[data-studio-topbar]");
    const missing = ["Sections", "Checks", "Preview", "Save"].filter(word => ![...bar.querySelectorAll("button,a")].some(e =>
      e.checkVisibility() && [e.innerText,e.title,e.getAttribute("aria-label")].some(s => s?.includes(word))));
    const ordered = innerWidth === 390 ? a.bottom <= b.top+1 && b.bottom <= c.top+1 : a.right <= b.left+1 && b.right <= c.left+1;
    const phone = document.querySelector('${frame}').getAttribute('data-canvas-frame-viewport');
    const widths = innerWidth === 390 || (Math.abs(a.width-230)<1 && Math.abs(c.width-270)<1);
    return ordered && widths && !missing.length && bar.querySelector("input").value.includes("Destination") && /Active/i.test(bar.innerText) && phone === "mobile" ?
      "" : JSON.stringify({missing,phone,ordered,widths,top:bar.innerText,a,b,c});
  })()`) as Promise<string>;
}
async function canvas(p: Page, neutral = false) {
  return p.frameLocator(frame).locator("body").evaluate((body: any, idle) => {
    const rects = (el: any) => el.getBoundingClientRect();
    const drawn = (s: string) => [...body.querySelectorAll(s)].filter((e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && rects(e).height);
    const covered = [];
    for (const tag of drawn("[data-container-chip], [data-canvas-name], [data-lg-editor-only], [data-admin-preview-hint], [data-test-name]")) {
      const name = tag.innerText.trim() || tag.getAttribute("aria-label");
      if (!name) continue;
      if (idle) covered.push(["name with no selection", name]);
      const a = rects(tag);
      for (const e of drawn("input,select,button,label,h1,h2,p")) {
        const b = rects(e);
        if (Math.min(a.right,b.right)-Math.max(a.left,b.left)>=1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>=1)
          covered.push([name,e.tagName,e.innerText]);
      }
    }
    return covered.length ? JSON.stringify(covered) : "";
  }, neutral);
}
async function typography(p: Page, t: Trial, keys: string[], source = heads(p)) {
  const rows = await lines(p, source);
  const where = places(t, keys);
  for (const [i, [name, place, ...more]] of rows.entries()) {
    const saw = "Expected " + t.names[i] + " beside " + where[i] + ", saw " + JSON.stringify(rows[i]);
    if (!name || !place || more.length || name.text !== t.names[i] || place.text !== where[i]) return "Heading text. " + saw;
    if (name.rows !== 1 || place.rows !== 1 || Math.abs(name.y - place.y) > 1) return "Heading must occupy one line. " + saw;
    if ([name, place].some(w => w.clipped && !w.title.includes(w.text))) return "Missing full title. " + saw;
    if (
      place.left - name.right < 3 || place.left - name.right > 16 ||
      name.size !== "11.5px" || place.size !== "11.5px" || name.weight !== "600" || place.weight !== "400" ||
      name.color !== "rgb(26, 31, 54)" || place.color !== "rgb(107, 116, 134)" ||
      [name, place].some(w => w.clipped && w.overflow !== "ellipsis")) return saw;
  }
  return rows.length === t.names.length ? "" : "Destination headings " + JSON.stringify(rows);
}
// Count settings, not group captions such as More or four different boxes' Required labels.
async function settings(p: Page) {
  return panel(p).locator("[data-insp-control], [data-look-key]").evaluateAll(es => es.flatMap((e: any) => {
    if (!e.checkVisibility() && e.ownerDocument.defaultView.getComputedStyle(e).display !== "contents") return [];
    if (![...e.querySelectorAll("input, button, select, textarea, [contenteditable=true]")].some(c => c.checkVisibility())) return [];
    const d = e.dataset, role = e.closest("[data-look-role]")?.dataset.lookRole ?? "";
    return [d.path || d.inspLockPath || (d.lookKey ? role + " " + d.lookKey : d.inspControl)];
  }));
}
async function heightFault(p: Page) {
  return panel(p).evaluate((e: any) => {
    const r = e.getBoundingClientRect(), w = e.ownerDocument.defaultView;
    return (w.innerWidth === 390 ? r.height : r.bottom) > w.innerHeight + 1
      ? "open panel has top " + r.top + ", height " + r.height + " in " + w.innerHeight : "";
  });
}
function recordBreak(p: Page, t: Trial, findings: Finding[]) {
  return (rule: string, what: string, red: string) => {
    if (red) noteBreak(rule, t.screen + " " + p.viewportSize()!.width + " " + what, red);
    else findings.push({ rule, says: "missed " + what });
  };
}
async function breakHeading(p: Page, t: Trial, keys: string[], findings: Finding[]) {
  const head = heads(p).first(), single = { ...t, names: t.names.slice(0, 1) };
  if (!await typography(p, single, keys, head)) return plantHeading(p, single, keys, head, findings, "");
  // The old page already fails and has no place to wrap. Keep its finding and
  // exercise the same check on a separate control in the open fold, after the picture.
  const control = after(p).locator("[data-heading-probe]");
  await after(p).evaluate((e: any, { label, place }) => {
    const row = e.ownerDocument.createElement("div");
    row.setAttribute("data-heading-probe", "");
    row.style.cssText = "display:flex!important;gap:6px!important;width:200px!important;align-items:center!important";
    for (const [text, color, weight] of [[label, "#1A1F36", 600], [place, "#6B7486", 400]]) {
      const span = e.ownerDocument.createElement("span");
      span.textContent = span.title = text;
      span.style.cssText = "white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important;text-transform:none!important;font-size:11.5px!important;color:" + color + "!important;font-weight:" + weight + "!important;flex:0 " + (weight === 600 ? 0 : 1) + " auto!important";
      row.append(span);
    }
    e.append(row);
  }, { label: t.names[0], place: places(t, keys)[0] });
  try {
    await settle(p);
    const issue = await typography(p, single, keys, control);
    if (issue) findings.push({ rule: "Look", says: "Heading probe failed before break " + issue });
    else await plantHeading(p, single, keys, control, findings, "control head, ");
  } finally { await control.evaluate((e: any) => e.remove()); }
}
async function plantHeading(p: Page, t: Trial, keys: string[], head: Locator, findings: Finding[], prefix: string) {
  const see = recordBreak(p, t, findings);
  for (const [what, text, reason, styles] of [
    ["head in capitals", t.names[0], "Heading text", { "text-transform": "uppercase" }],
    ["long place on a second line", places(t, keys)[0], "Heading must occupy one line",
      { "white-space": "normal", "overflow-wrap": "anywhere", "max-width": "120px", "display": "block" }],
    ["long place without title", places(t, keys)[0], "Missing full title", null],
  ] as const) {
    const target = await head.evaluateHandle((e: any, { text, title }) => {
      const walker = e.ownerDocument.createTreeWalker(e, 4);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.data.trim() === text && node.parentElement.checkVisibility())
          return title ? node.parentElement.closest("[title]") : node.parentElement;
      }
    }, { text, title: !styles });
    const attr = styles ? "style" : "title";
    const before = await target.evaluate((e: any, key) => e?.getAttribute(key), attr);
    if (before === undefined) {
      findings.push({ rule: "Look", says: "Cannot plant " + what + " in " + JSON.stringify(await lines(p)) });
      continue;
    }
    try {
      await target.evaluate((e: any, css) => {
        if (!css) return e.removeAttribute("title");
        e.style.setProperty("transition", "none", "important");
        for (const [key, value] of Object.entries(css)) e.style.setProperty(key, value, "important");
      }, styles);
      await settle(p);
      const red = await typography(p, t, keys, head);
      see("Look", prefix + what, red.startsWith(reason) ? red : "");
    } finally {
      await target.evaluate((e: any, { attr, before }) => before === null ? e.removeAttribute(attr) : e.setAttribute(attr, before), { attr, before });
      await settle(p);
    }
  }
}
async function addressActions(p: Page, findings: Finding[]) {
  const street = panel(p).locator("details[open]:visible").filter({ has: p.locator(":scope > summary", { hasText: /Street/ }) });
  const buttons = street.locator("button:visible").filter({ hasText: /^\s*(↑|↓|Remove)\s*$/ });
  const fault = async (row: Locator) => {
    const seen = await row.evaluateAll(es => es.map((e: any) => {
      const r = e.getBoundingClientRect();
      return { label: e.innerText.trim(), y: r.top + r.height / 2, left: r.left, right: r.right };
    }));
    return seen.map(b => b.label).join(" ") === "↑ ↓ Remove" &&
      seen.every((b, i) => Math.abs(b.y - seen[0]!.y) < 1 && (!i || b.left >= seen[i - 1]!.right))
      ? "" : "Street ↑ ↓ Remove must share one row, saw " + JSON.stringify(seen);
  };
  const rule = "Phone and computer", problem = await fault(buttons);
  const control = street.locator("[data-row-probe]");
  if (problem) {
    findings.push({ rule, says: problem });
    // The old 390px page already wraps. Prove the transition separately on its three buttons.
    if (await buttons.count() !== 3) return;
    await buttons.evaluateAll((es: any[]) => {
      const row = es[0].ownerDocument.createElement("div");
      row.setAttribute("data-row-probe", "");
      row.style.cssText = "display:flex!important;flex-wrap:nowrap!important;gap:4px!important;align-items:center!important";
      for (const e of es) row.append(e.cloneNode(true));
      es[0].closest("details").append(row);
    });
    await settle(p);
  }
  const row = problem ? control.locator("button:visible") : buttons;
  const remove = await row.last().elementHandle();
  const before = await remove!.getAttribute("style");
  try {
    const baseline = await fault(row);
    if (baseline) {
      findings.push({ rule, says: "Button probe failed before break " + baseline });
      return;
    }
    await remove!.evaluate((e: any) => {
      e.style.setProperty("transition", "none", "important");
      e.style.setProperty("position", "relative", "important");
      e.style.setProperty("top", "36px", "important");
    });
    await settle(p);
    recordBreak(p, cases[0]!, findings)(rule, (problem ? "control row, " : "") + "Remove on its own line", await fault(row));
  } finally {
    if (problem) await control.evaluate((e: any) => e.remove());
    else await remove!.evaluate((e: any, s) => s === null ? e.removeAttribute("style") : e.setAttribute("style", s), before);
    await settle(p);
  }
}
async function plant(p: Page, t: Trial, findings: Finding[]) {
  const at = (s: string) => "document.querySelector(" + JSON.stringify(s) + ")";
  const see = recordBreak(p, t, findings);
  const append = (html: string) => at(root) + ".insertAdjacentHTML('afterbegin'," + JSON.stringify('<div id="fault">' + html + '</div>') + ")";
  const undo = "document.getElementById('fault').remove()";
  for (const [rule, what, put, remove] of [
    ["Words", "long label", append("<label>Give the entire address here please</label>"), undo],
    ["Controls", "range slider", append('<input type="range">'), undo],
    ["Look", "pink button", append('<button style="background:hotpink!important">Try</button>'), undo],
    ["Phone and computer", "control past page edge", `document.body.insertAdjacentHTML('afterbegin','<div id="fault" style="position:absolute!important;left:2000px!important;width:90px!important">Past edge</div>')`, undo],
    ["Side panel", "missing tab", at(root + " " + tab) + ".style.setProperty('display','none','important')", at(root + " " + tab) + ".style.removeProperty('display')"],
  ] as const) {
    if (!await breakIt(p, region, rule, t.screen + " " + p.viewportSize()!.width + " " + what,
      put + "; new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))", remove)) findings.push({ rule, says: "missed " + what });
  }
  await p.evaluate(append('<div style="height:1200px!important"></div>'));
  await settle(p);
  see("Minimal", "panel 1200px taller", await heightFault(p));
  await p.evaluate(undo);
  await p.evaluate(append('<div data-insp-control="destination copy"><label>Saves to<input></label></div>'.repeat(2)));
  see("One place", "copied setting", twice(await settings(p)).find(f => f.says.includes("destination copy"))?.says ?? "");
  await p.evaluate(undo);
  const el = await p.locator(region.root).elementHandle();
  const style = await el!.getAttribute("style");
  await el!.evaluate((e: any) => e.style.setProperty("transform", "translate(-900px,-1200px)", "important"));
  await settle(p);
  see("Layout", "panel before phone", await layout(p));
  await el!.evaluate((e: any, s) => s === null ? e.removeAttribute("style") : e.setAttribute("style", s), style);
  const body = p.frameLocator(frame).locator("body");
  await body.evaluate((b: any) => b.insertAdjacentHTML("beforeend", '<div data-test-name style="position:fixed!important;inset:0!important;z-index:99999!important">Address</div>'));
  await settle(p);
  see("Canvas", "name covering controls", await canvas(p));
  await body.evaluate((b: any) => b.querySelector("[data-test-name]").remove());
}

for (const width of WIDTHS) describe(width + "px", () => {
  const open = () => openStage({ seedOffers: false, usVisitor: true, ordinaryBrowser: true, runtimeAssets: true });
  describe("Receiver", () => {
    let kit: Kit, placement: number;
    beforeAll(async () => { kit = await open(); placement = await receiver(kit); }, 60_000);
    afterAll(async () => { await kit?.close(); });
    it("T212.1 row 2 Name fields reuse temporary across boxes before Save", async () => {
      const t = cases[1]!, q = await fresh(kit, t.part), p = await openEditor(kit, q, width);
      try {
        await pick(p, t);
        equal("initial names", await keysNow(p), t.initial);
        await renameBox(p, 0, "temporary");
        equal("first Tab", await keysNow(p), ["temporary", "last"]);
        await renameBox(p, 0, "given");
        await renameBox(p, 1, "temporary");
        equal("reused name", await keysNow(p), ["given", "temporary"]);
        await link(p, t, 1);
        await renameBox(p, 1, "family");
        await link(p, t, 0);
        await save(p, t);
        await destinationPicture(p, t.screen + "-temporary");
        await checkLinks(p, t, ["given", "family"]);
      } finally { await p.context().close(); }
      await connect(kit, q, placement);
      await visit(kit, q, width, t, true);
    }, 60_000);
    for (const t of cases) for (const first of [true, false]) {
      it("T212.1 row " + t.row + " " + t.layer + (first ? " link first" : " rename first"), async () => {
        const q = await fresh(kit, t.part), p = await openEditor(kit, q, width);
        const keys = t.row === 2 && !first ? ["given", "family"] : t.changed;
        try {
          await pick(p, t);
          equal("initial names", await keysNow(p), t.initial);
          if (first) {
            await link(p, t);
            if (t.row === 2) {
              await save(p, t);
              await checkLinks(p, t, t.initial);
            }
          }
          await rename(p, t, keys);
          if (!first) await link(p, t);
          await save(p, t);
          await destinationPicture(p, t.screen + (first ? "-link-first" : "-rename-first"));
          if (first && t.row === 1) await picture(p, "panel-partners");
          await checkLinks(p, t, keys);
        } finally { await p.context().close(); }
        await connect(kit, q, placement);
        await visit(kit, q, width, t, true);
      }, 60_000);
    }
  });

  describe("No offer", () => {
    let kit: Kit;
    beforeAll(async () => { kit = await open(); }, 60_000);
    afterAll(async () => { await kit?.close(); });
    for (const t of cases) {
      it("T212.2 row " + t.row + " " + t.layer + " names before, on Tab and after reload", async () => {
        const q = await fresh(kit), p = await openEditor(kit, q, width);
        try {
          await pick(p, t, true);
          await expand(p);
          await checkNames(p, t, t.initial, "on Add");
          await rename(p, t, t.changed);
          await checkNames(p, t, t.changed, "on Tab");
          await destinationPicture(p, t.screen + "-typed");
          await save(p, t);
          await destinationPicture(p, t.screen);
          await checkNames(p, t, t.changed, "after reload");
        } finally { await p.context().close(); }
        if (t.row === 1) await visit(kit, q, width, t, false);
      }, 60_000);

      describe(t.screen, () => {
        const found: Finding[] = [];
        beforeAll(async () => {
          const p = await openEditor(kit, await fresh(kit), width);
          try {
            const check = (rule: string, says: string) => { if (says) found.push({ rule, says }); };
            await p.mouse.move(0, 0);
            check("Canvas", await canvas(p, true));
            await pick(p, t, true, found);
            await panel(p).scrollIntoViewIfNeeded();
            await picture(p, t.screen + "-open");
            const measure = async (state: string, fits = false) => {
              for (const f of await judge(p, { ...region, fits })) found.push({ ...f, says: state + " " + f.says });
            };
            check("Layout", await layout(p));
            check("Canvas", await canvas(p));
            if (await after(p).getAttribute("open") !== null || await inputs(p).count() !== t.initial.length)
              check("Minimal", "After open or Saves to missing");
            check("Minimal", await heightFault(p));
            const common = t.row === 1 ? ["Saves to", "Boxes", "Address boxes"] : ["Saves to", "Boxes", "First name", "Last name"];
            const visible = (await panel(p).innerText()).split("\n").map(s => s.trim());
            if (common.some(name => !visible.includes(name))) check("Minimal", "Open settings " + JSON.stringify(visible));
            await measure("open", width === 1280);
            if (t.row === 1) await addressActions(p, found);
            await plant(p, t, found);
            await expand(p);
            await destinationPicture(p, t.screen + "-after");
            const folded = (await after(p).innerText()).split("\n").map(s => s.trim());
            if (["Name in reports", "Missing answer message", "Save destination", "Then go to"].some(name => !folded.includes(name)))
              check("Minimal", "After contains " + JSON.stringify(folded));
            await measure("After");
            check("Look", await typography(p, t, t.initial));
            // Even the wider stacked panel must clip the place for the title probe.
            const long = ["wide_" + "w".repeat(44), ...t.initial.slice(1)];
            await rename(p, t, long);
            await expand(p);
            await destinationPicture(p, t.screen + "-long");
            await measure("long");
            check("Look", await typography(p, t, long));
            await breakHeading(p, t, long, found);
            await rename(p, t, t.changed);
            await expand(p);
            await measure("typed");
            check("Look", await typography(p, t, t.changed));
            await save(p, t);
            await measure("saved");
            check("Look", await typography(p, t, t.changed));
            await panel(p).locator("details").evaluateAll(ds => ds.forEach((d: any) => d.open = true));
            await settle(p);
            await measure("Content");
            found.push(...twice(await settings(p)));
            const activeTab = () => panel(p).locator("[data-insp-tab]:visible").evaluateAll(es => es.map(e => e.getAttribute("data-insp-tab")));
            for (const name of region.tabs!.slice(1)) {
              const button = panel(p).locator(tab + ":visible", { hasText: name });
              if (!await button.count()) continue;
              const before = await activeTab();
              await button.click();
              await settle(p);
              const active = await activeTab();
              if (!active.length || JSON.stringify(active) === JSON.stringify(before))
                check("Side panel", name + " did not open, saw " + JSON.stringify({ before, active }));
              await picture(p, t.screen + "-" + name.replace(" ", "-").toLowerCase());
            }
          } finally { await p.context().close(); }
        }, 60_000);
        for (const rule of rules) it("Design " + rule + " " + t.screen + " " + width, () => {
          const red = found.filter(f => f.rule === rule || (rule === "Side panel" && !rules.includes(f.rule)));
          expect(red, JSON.stringify(red)).toEqual([]);
        });
      });
    }
  });
});
