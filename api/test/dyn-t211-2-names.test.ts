import { describe } from "vitest";
import { WIDTHS, pictured, rowsWhole, type Win } from "./dyn-t225-page";
import { firstStep } from "./helpers/t127-progress-step";
import { openPlace } from "./helpers/quote-tabs";
import { plus, reload } from "./dyn-t211-page";
import { DEVICE, EVENT, binding, checkChip, open, pick, prepare, reopen, save, searched, sendCalcs, trial, variable } from "./dyn-t211-page";
import { frame, readStart, type World } from "./helpers/dyn-t142-page";

// b0878402e puts Name and its variable picker inside each step.
async function stepVariable(w: World) {
  await sendCalcs(w);
  const p = w.p;
  await reload(p);
  await openPlace(p, "themes");
  await p.locator('.lg-qpanel[data-panel="themes"]').waitFor();
  await frame(p);
  await p.locator('.lg-qrow .lg-qtab[data-tab="templates"]').click();
  await p.locator('[data-tplbox-pick="progress"]:visible').click();
  await p.locator("select[data-progress-list]:visible").filter({
    has: p.locator("option", { hasText: /^Named steps$/ }),
  }).selectOption({ label: "Named steps" });
  const { step } = await firstStep(p);
  const add = plus(step);
  await add.scrollIntoViewIfNeeded();
  await frame(p);
  return add;
}

const NAMES: Record<string, string> = {
  "Device (mobile or desktop)": "Device type", "Region / state (code)": "Region code", "Region / state": "Region", "Came from (referrer)": "Came from", "Screen id": "Screen ID",
  "Seconds on this screen": "Screen seconds", "Seconds in the funnel": "Funnel seconds", "Label set by an answer": "Answer label", "Position in ranked list": "List position", "Items shown in ranked list": "List items",
  "Plan length in days": "Plan length", "Offer selection method": "Offer method", "Coupon id (payment provider)": "Provider coupon ID", "First or returning purchase": "Purchase kind",
  "Came back from payment without paying": "Left payment", "Bought an add-on on this visit": "Add-on bought", "Final predicted value after add-ons": "Final predicted value", "Measurement ID of this site": "Measurement ID",
  "All ad details (first and latest)": "All ad details", "Visitor id": "Visitor ID", "Discount code from the link": "Link discount code", "Referral code from the link": "Link referral code",
  "Screen name for reports": "Report screen name", "A/B version name for reports": "Report version name", "Facebook click id": "Facebook click ID", "Google click id": "Google click ID", "TikTok click id": "TikTok click ID",
  "Facebook browser id": "Facebook browser ID", "AppLovin click id (aleid)": "AppLovin click ID", "AppLovin click id (alart)": "AppLovin alternate ID"
};
// The shared groups recorded in T225. Spring has its own answer and calculations.
const shared: Record<string, string[]> = {
  "Ready-made": ["Today", "This year", "Country", "Region / state (code)", "Region / state", "City", "Device", "Device (mobile or desktop)", "Operating system", "Language", "Page address", "Came from (referrer)", "Browser", "A/B variant", "Screen number", "Screen id", "Questions answered", "Seconds on this screen", "Seconds in the funnel", "Label set by an answer"],
  "Ranked list": ["Position in ranked list", "Items shown in ranked list"],
  "Checkout": ["Chosen plan", "Plan ID", "Plan key", "Today's price", "Regular price", "Plan length in days", "Discount percentage", "Currency", "Offer status", "Has purchased", "Transaction ID", "Amount charged", "Charged currency", "Add-on name", "Add-on amount", "Payment provider", "Offer selection method", "Link code", "Link code type", "Coupon id (payment provider)", "Plan type", "First or returning purchase", "Payment method", "Last payment error", "Card funding type", "Predicted value", "Came back from payment without paying", "Bought an add-on on this visit", "Final predicted value after add-ons"],
  "App account": ["Account email", "Already a customer", "App user ID"],
  "Visitor": ["Session ID", "Device ID"],
  "Visit": ["Measurement ID of this site", "All ad details (first and latest)", "Visitor id", "Test visit", "Discount code from the link", "Referral code from the link", "Screen name for reports", "A/B version name for reports"],
  "Ad tracking": ["First ad source", "First ad medium", "First ad campaign", "First ad content", "First ad term", "Latest ad source", "Latest ad medium", "Latest ad campaign", "Latest ad content", "Latest ad term", "Facebook click id", "Google click id", "TikTok click id", "AppLovin click id (aleid)", "AppLovin click id (alart)", "Facebook browser id", "Facebook click cookie"],
};

// Spring's event values, with the substitutions in THE NAMES. The group heading
// isn't a value and has no prescribed replacement in the table.
const eventNames = [
  "screen ID", "screen name", "question key", "answer", "answer words", "first answer", "part name", "email", "first name",
  "part", "text", "section", "action", "label", "platform", "link", "kind", "visual name", "popup", "rule", "source", "reason",
  "plan IDs", "A/B variant", "plan ID", "plan name", "plan type", "currency", "provider", "add-on IDs", "add-on ID",
  "code", "payment method", "error message", "transaction ID", "first purchase", "card funding", "content name",
  "add-on name", "google conversion", "purchase items", "position", "seconds", "depth", "index", "total answered",
  "total time", "price", "amount", "discount percent", "predicted value"
].map(n => "Event " + n);

function names(w: Win, plan: boolean) {
  const faults: string[] = [], got = w.rows.map(r => r.name);
  const old = got.filter(n => Object.hasOwn(NAMES, n) || /^This moment:/.test(n));
  if (old.length) faults.push("Old names " + JSON.stringify(old));
  const long = got.filter(n => n.split(/\s+/).length > 3 && !old.includes(n));
  if (long.length) faults.push("Over three words " + JSON.stringify(long));
  for (const [group, names] of Object.entries(shared)) {
    const have = w.rows.filter(r => r.group.toLowerCase() === group.toLowerCase()).map(r => r.name);
    const missing = names.map(n => NAMES[n] ?? n).filter(n => !have.includes(n));
    if (missing.length) faults.push(group + " missing " + JSON.stringify(missing));
  }
  const events = w.rows.filter(r => /^(Event |This moment:)/.test(r.name));
  if (plan) {
    const missing = eventNames.filter(n => !events.some(r => r.name === n));
    if (missing.length) faults.push("Missing events " + JSON.stringify(missing));
    const groups = [...new Set(events.map(r => r.group))];
    if (groups.length !== 1 || !/^(This moment|Events?)$/i.test(groups[0]!)) faults.push("Event groups " + JSON.stringify(groups));
  } else if (events.length) faults.push("Event values in Templates " + JSON.stringify(events.map(r => r.name)));
  if (got[0] !== "Nickname") faults.push("First answer " + JSON.stringify(w.rows.slice(0, 1).map(r => [r.group, r.whole])));
  const duplicates = got.filter((n, i) => got.indexOf(n) !== i);
  if (JSON.stringify(duplicates) !== '["Months left"]') faults.push("Repeated names " + JSON.stringify(duplicates));
  const calcs = w.rows.filter(r => /^calculations$/i.test(r.group));
  if (JSON.stringify(calcs.map(r => r.name).sort()) !== JSON.stringify(["Months left", "Months left", "Pace", "Rest"]) ||
      !calcs.some(r => r.whole === "Months left · 2"))
    faults.push("Calculation rows " + JSON.stringify(calcs.map(r => r.whole)));
  return [...faults, ...rowsWhole(w)];
}

const picks = [
  { row: EVENT, id: "ready:m_total_time_ms" },
  { row: DEVICE, id: "ready:device_type" },
  { row: "Months left · 2", id: "calc:c2" },
  { row: "Pace", id: "calc:c3", change: "rename", after: "Speed" },
  { row: "Rest", id: "calc:c4", change: "delete", after: "Unavailable variable" }
] as const;
for (const width of WIDTHS) describe(width + "px", () => {
  for (const place of ["PLAN", "STEPS"] as const) trial(width, "T211.2 row 1 " + place + " names and groups", async (w, c) => {
    const list = await open(place === "STEPS" ? await stepVariable(w) : await prepare(w, place));
    c.all(names(list, place === "PLAN"));
    if (place === "PLAN") {
      for (const [query, expected] of [
        ["event total", [EVENT, "Event total answered"]], ["device type", [DEVICE]],
        ["facebook click", ["Facebook click ID", "Facebook click cookie"]]
      ] as const) {
        const result = await searched(w.p, query);
        c.is(query, result.rows.map(r => r.name).sort(), [...expected].sort());
        c.is(query + " extra lines", result.others.map(o => o.t), []);
        c.all(rowsWhole(result));
      }
    }
  });
  for (const item of picks) trial(width, "T211.2 row 2 " + item.row, async (w, c) => {
    const { p } = w, name = item.row.split(" · ")[0]!;
    const list = await open(await prepare(w, "PLAN"));
    await pick(p, item.row, list);
    await checkChip(p, c, "before Save", name);
    await save(w, c, item.id);
    if ("change" in item) await sendCalcs(w, item.change);
    await reopen(p);
    await checkChip(p, c, "after reload", "after" in item ? item.after : name);
    c.is("Start's fields after reload", (await readStart(p)).fields, ["spent"]);
    await binding(w, c, item.id);
    await variable(p).scrollIntoViewIfNeeded();
    await pictured(p, c, "data-plan-" + item.id.split(":")[1]);
  });
});
