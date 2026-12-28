import { isDeepStrictEqual as same } from "node:util";
import type { Frame, Locator, Page } from "playwright";
import { it } from "vitest";
import { API, editSection } from "./helpers/t39-stage";
import { EDITOR, THEME, editor, eyes, go_on, openStage, text, type Obj,
  type Stage, type Tab } from "./helpers/t41-stage";
import { reads, typeOver } from "./helpers/dyn-t03-rows";
import { openParents } from "./helpers/part-style";
import { openPlace } from "./helpers/quote-tabs";

type Width = 390 | 1280;
type Task = "T03.1" | "T03.2" | "T03.3";
type Check = (ok: unknown, reason: string) => void;
type Step = (screen: string, action: string, work: (out: Obj, check: Check) => Promise<void>) => Promise<void>;
type Walk = (s: Stage, p: Tab, width: Width, step: Step) => Promise<void>;
const clean = (e: unknown) => String(e instanceof Error ? e.message : e).replaceAll("|", "/").replace(/\s+/g, " ").trim();
const json = JSON.stringify;
const home = EDITOR + "/admin/leadgen";
const plain = (name: string) => [text("x", name), go_on("y")];

async function walk(task: Task, width: Width, work: Walk) {
  const failures: string[] = [];
  let s: Stage | undefined;
  const step: Step = async (screen, action, body) => {
    const out: Obj = { save: null, panel: {}, store: null, canvas: null, visitor: null };
    const errors: string[] = [];
    try {
      await body(out, (ok, why) => { if (!ok) errors.push(why); });
    } catch (e) { errors.push(clean(e).slice(0, 360)); }
    if (errors.length) {
      out.ERROR = errors.join(", ");
      failures.push(screen + " " + action + " " + out.ERROR);
    }
    const prefix = ["HAND", task, screen, width, action].map(clean).join("|");
    let details = json(out);
    // Keep even a verbose browser error on a single, parseable line.
    if (details.length + prefix.length > 2900) {
      details = json(out, (_, v) => typeof v === "string" && v.length > 116 ? v.slice(0, 115) + "…" : v);
    }
    process.stdout.write(prefix + "|" + details.replaceAll("|", "\\u007c") + "\n");
  };
  try {
    // Same ordinary browser, local runtime and invented visitor site as dyn-t226-page.world.
    s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true,
      ordinaryBrowser: true, hasTouch: width === 390 });
    const p = await editor(s, width);
    await p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    p.setDefaultTimeout(2400);
    p.setDefaultNavigationTimeout(7500);
    await work(s, p, width, step);
  } catch (e) {
    await step("Starting content", "Open editor", async () => { throw e; });
  } finally { await s?.close(); }
  if (failures.length) throw Error(failures.join("\n"));
}

async function load(p: Page, url: string) {
  if (p.url() === url) await p.reload();
  else await p.goto(url);
  await p.waitForTimeout(350);
}
async function reveal(box: Locator) {
  await box.waitFor({ state: "attached" });
  await openParents(box);
  await box.waitFor({ state: "visible" });
  return box;
}
async function pressTab(p: Page, key: string) {
  const tab = eyes(p, '[data-insp-tab-btn="' + key + '"]');
  if (key === "Who can get it" && !await tab.isVisible() && await eyes(p, ".offer-head summary").isVisible()) {
    await eyes(p, ".offer-head summary").click();
    await eyes(p, '.offer-menu-tabs button:text-is("Who gets it")').click();
  } else await tab.click();
  await p.waitForTimeout(140);
}

// Only the explicitly invalid request cases use this path. Compare the complete
// records either side of the request, independently of what the form sends.
async function refuse(s: Stage, check: Check, path: string, body: Obj,
  snapshot: () => unknown, reasons: RegExp[], method = "PATCH") {
  const before = await snapshot();
  const response = await s.ask(API + path, { method, headers: {
    "content-type": "application/json", ...(body.looks && { "X-Look-Version": "1" })
  }, body: json(body) });
  const raw = await response.text();
  let lines: string[];
  try {
    const result = JSON.parse(raw);
    lines = Object.values(result.fields ?? {}).map(String);
    if (!lines.length) lines.push(result.message ?? result.error ?? raw);
  } catch { lines = [raw]; }
  const unchanged = same(before, await snapshot());
  check(response.status === 400, "request was not refused with 400");
  check(lines.length === 1 && reasons.every(r => r.test(lines[0]!)), "request needs one reason naming the field");
  check(unchanged, "request changed storage");
  return { status: response.status, reason: lines.join(" / ").slice(0, 250), unchanged };
}

const allowed = "https://allowed.example.com/go";
const conditions = { groups: [{ field: "utm_source", op: "eq", value: "x" }] };
const region = (priority: number) => ({ dimension: "state", action: "exclude", values: ["CA"], priority, enabled: true });
const routing = { rule_name: "Way", priority: 5, match_mode: "all", conditions_json: conditions,
  target_funnel_id: null, feed_name: null, value_multiplier: null, redirect_pct: 50,
  target_offer_id: null, redirect_url: allowed, force_offer_id: null };
async function orders(s: Stage, old: boolean) {
  const name = old ? "Earlier" : "Today";
  const q = await s.quote(name, [{ headline: "Start", parts: [
    { type: "ButtonAnswerGroup", question_id: "q_k", question_key: "k", internal_field: "k", answer_type: "enum",
      required: true, props: { label: "K", auto_advance: false }, choices: [{ label: "Yes", value: "Yes", analytics_id: "k_yes" }] },
    go_on("b")
  ] }]);
  const offer = String((await s.send("POST", "/offers", { offer_name: name, provider: "Sample",
    activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback",
    offer_type: "cpc", bid_source: "static", calls_provider_api: 0, cap_enabled: 0,
    placements: ["p1"], static_bid_value: 1, static_bid_currency: "USD", static_order: 2 })).public_id);
  await s.send("PATCH", "/offers/" + offer, { region_rules: [region(7)] });
  const own = String((await s.send("POST", "/variants/" + q.variant + "/rules", {
    rule_type: "eligibility", rule_name: name, priority: 5, conditions_json: conditions })).public_id);
  const auction = (await s.send("POST", "/auctions", { auction_name: name, quote_id: s.rowId("leadgen_quotes", q.id) })).public_id;
  const route = old ? "" : (await s.send("POST", "/quotes/" + q.id + "/routing-rules", routing)).public_id;
  if (old) {
    s.db.prepare("UPDATE leadgen_offers SET static_order=-3 WHERE public_id=?").run(offer);
    s.db.prepare("UPDATE leadgen_offer_region_rules SET priority=-3 WHERE offer_id=?").run(s.rowId("leadgen_offers", offer));
    s.db.prepare("UPDATE leadgen_funnel_rules SET priority=-3 WHERE public_id=?").run(own);
  }
  return { ...q, offer, own, route, auction };
}
const fields = {
  order: 'input[aria-label="Fixed-price order"]', priority: "[data-rule-field=priority]",
  offer: '[data-insp-control="scr-lead-offer/partner/offer-name"] input',
  rule: "#lg-frr-priority", name: "#lg-frr-name",
  percent: "[data-qr-redirect-pct]", address: "[data-qr-redirect-url]"
};
type Field = keyof typeof fields;
const numberReason = /whole number|integer|0 or (higher|more)|at least 0|negative|below 0/i;
const reasons = {
  order: [/\border\b/i, numberReason], priority: [/priority|evaluation order/i, numberReason],
  rule: [/priority|evaluation order/i, numberReason], percent: [/redirect ?%|redirect percent/i, /0 (to|and|–|-) ?100/],
  address: [/url|address|link|redirect target/i, /allow|valid|not an? |https?:/i]
};

const limits: Walk = async (s, p, _width, step) => {
  s.env.LEADGEN_REDIRECT_URL_ALLOWLIST = "allowed.example.com";
  const current = await orders(s, false), earlier = await orders(s, true);
  const snapshot = () => ["offers", "offer_region_rules", "funnel_rules", "quote_routing_rules"]
    .map(table => s.db.prepare("SELECT * FROM leadgen_" + table + " ORDER BY id").all());
  async function edit(screen: string, key: Field, value: string, bad = false, twice = false) {
    const q = key === "name" || key === "offer" ? earlier : current;
    const own = key === "rule" || key === "name", route = key === "percent" || key === "address";
    const url = home + (own ? "/auction/" + q.auction + "/edit?quote=" + q.id + "&version=" + q.variant + "&tab=rules"
      : route ? "/quotes/" + q.id + "/edit" : "/offers/" + q.offer + "/edit");
    const path = own ? "/variants/" + q.variant + "/rules/" + q.own : route ? "/routing-rules/" + q.route : "/offers/" + q.offer;
    const save = own ? "[data-lg-frr-save]" : route ? "[data-qr-save]" : "[data-insp-host-save]";
    const stored = (): Obj => {
      if (own) return { ...s.db.prepare("SELECT rule_name AS name,priority AS rule FROM leadgen_funnel_rules WHERE public_id=?").get(q.own) as Obj };
      if (route) return { ...s.db.prepare("SELECT redirect_pct AS percent,redirect_url AS address FROM leadgen_quote_routing_rules WHERE public_id=?").get(q.route) as Obj };
      const row = s.db.prepare("SELECT offer_name AS offer, static_order AS 'order' FROM leadgen_offers WHERE public_id=?").get(q.offer) as Obj;
      const regions = s.db.prepare("SELECT priority FROM leadgen_offer_region_rules WHERE offer_id=?").all(s.rowId("leadgen_offers", q.offer)) as Obj[];
      return { ...row, priority: regions.length === 1 ? regions[0]!.priority : regions.map(r => r.priority) };
    };
    async function show(field: Field) {
      if (!own && !route) await pressTab(p, field === "priority" ? "Who can get it" : field === "offer" ? "Partner" : "Card");
      return reveal(p.locator(fields[field]).first());
    }
    async function open() {
      await load(p, url);
      if (own) {
        const edit = eyes(p, "[data-frr-row] [data-frr-edit]");
        if (!await edit.isVisible()) {
          const rules = eyes(p, '[data-insp-screen="scr-funnel-offer-rules"]');
          if (await rules.isVisible()) await rules.click();
        }
        await edit.click();
      } else if (route) {
        const edit = eyes(p, ".lg-qr-card [data-qr-edit]");
        if (!await edit.isVisible()) await eyes(p, ".lg-qr-card [data-qr-open]").click();
        await edit.click();
      }
      return show(key);
    }
    const pair = !bad && key === "order";
    const label = { order: "Fixed-price order", priority: "Region Priority", rule: "Priority", offer: "Offer name",
      name: "Rule name", percent: "Redirect %", address: "Allowed URL" }[key];
    const action = label + " " + value + (pair ? " and Region Priority " + value : "")
      + (!bad && route ? " and Allowed URL " + allowed : "") + (twice ? " then Save twice" : " then Save") + " then reload";
    await step(screen, action, async (out, check) => {
      out.canvas = "No section canvas on this settings screen";
      out.visitor = "Administrative setting with no visible page element";
      const before = stored(), all = snapshot();
      if (bad) {
        const body = key === "order" ? { static_order: +value } : key === "priority" ? { region_rules: [region(+value)] }
          : own ? { priority: +value } : { ...routing, [key === "address" ? "redirect_url" : "redirect_pct"]: key === "address" ? value : +value };
        out.request = await refuse(s, check, path, body, snapshot, reasons[key as keyof typeof reasons]);
      }
      const box = await open();
      await typeOver(p, box, value);
      if (pair) await typeOver(p, await show("priority"), value);
      if (!bad && route) await typeOver(p, await show("address"), allowed);
      const at = p.sent.length;
      const button = eyes(p, save);
      if (twice) await button.dblclick({ delay: 60 });
      else await button.click();
      const writes = () => p.sent.slice(at).filter(r => r.method !== "GET" && r.path.split("?")[0]!.endsWith(path));
      if (bad) {
        const said = await reads(p, reasons[key as keyof typeof reasons], 2300);
        const sentences = said.split(/[.!?]\s+(?=[A-Z])/);
        out.panel.refusal = said || (await p.locator('[role=alert]:visible,#lg-frr-error:visible').allInnerTexts()).join(" ").slice(0, 200);
        check(said && sentences.length === 1, "expected one sentence naming the field and reason");
        out.panel.typed = await box.inputValue().catch(() => null);
        check(out.panel.typed === value, "typed work lost");
      } else {
        for (let i = 0; i < 35 && !writes().some(r => r.status); i++) await p.waitForTimeout(100);
      }
      await p.waitForTimeout(350);
      const statuses = writes().map(r => r.status);
      out.save = statuses.length ? statuses : "nothing sent";
      out.store = stored();
      const want: Obj = bad ? before : { ...before, [key]: q === earlier ? value : +value, ...(pair && { priority: +value }) };
      if (bad) {
        check(statuses.every(n => n >= 400), "Save accepted");
        out.unchanged = same(all, snapshot());
        check(out.unchanged, "refusal changed storage");
      } else check(statuses.some(n => n >= 200 && n < 300), "Save failed");
      check(same(out.store, want), "unexpected stored fields");
      out.panel[key] = await (await open()).inputValue();
      const extra: Field[] = pair ? ["priority"] : key === "offer" ? ["order", "priority"] : key === "name" ? ["rule"] : route ? [key === "address" ? "percent" : "address"] : [];
      for (const field of extra) out.panel[field] = await (await show(field)).inputValue();
      for (const field of [key, ...extra]) check(out.panel[field] === String(want[field]), field + " after reload");
    });
  }
  for (const [screen, key] of [["Offer card", "order"], ["Who gets it", "priority"], ["Auction rules", "rule"]] as const) {
    await edit(screen, key, "-1", true, true);
    await edit(screen, key, "1.5", true);
  }
  for (const value of ["-1", "101"]) await edit("Quote routing", "percent", value, true);
  for (const value of ["https://other.example.com/go", "not an address"]) await edit("Quote routing", "address", value, true);
  for (const value of ["0", "1"]) {
    await edit("Offer card and Who gets it", "order", value);
    await edit("Auction rules", "rule", value);
    await edit("Quote routing", "percent", value === "0" ? "0" : "100");
  }
  await edit("Offer partner", "offer", "Renamed offer");
  await edit("Auction rules", "name", "Renamed rule");
};

type Section = { id: string; funnel: string; section: string; slug: string };
const sectionPath = (q: Section) => editSection(q.section, q.id) + "&funnel=" + q.funnel;
async function sectionPage(p: Page, q: Section) {
  await load(p, sectionPath(q));
  await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached", timeout: 6000 });
  await p.waitForTimeout(750);
}
async function part(p: Page, id: string, tab: string) {
  await eyes(p, '[data-outline-qid="' + id + '"] [data-outline-row]').click();
  await p.waitForTimeout(260);
  await pressTab(p, tab);
}
async function saveSection(p: Tab, q: Section, out: Obj, check: Check) {
  const at = p.sent.length;
  const writes = () => p.sent.slice(at).filter(r => r.method === "PATCH" && r.path.split("?")[0]!.endsWith("/sections/" + q.section));
  const loaded = p.waitForEvent("domcontentloaded", { timeout: 7000 }).then(() => true, () => false);
  await eyes(p, "#lg-section-save").click();
  const all = eyes(p, "[data-insp-save-all]");
  for (let i = 0; i < 75 && !writes().length; i++) {
    if (await all.isVisible()) { await all.click(); out.saveForAll = true; break; }
    await p.waitForTimeout(50);
  }
  out.autoReload = await loaded;
  out.save = writes().map(r => r.status);
  check(same(out.save, [200]), "expected one successful section Save");
  if (!out.autoReload) out.notice = (await p.locator("[role=alert]:visible,#lg-section-error:visible").allInnerTexts()).join(" ").slice(0, 180);
  await sectionPage(p, q);
}

// Read from outside the sandboxed document. Do not count a pair of empty
// frames, a half-painted page or a previous section as a stable reading.
async function drawing(target: Page | Frame, words: string[]) {
  let last: Obj | undefined;
  for (let i = 0; i < 22; i++) {
    await new Promise(resolve => setTimeout(resolve, 180));
    const now: Obj | null = await target.evaluate('(' + String.raw`(words => {
      const nodes = [...document.body.querySelectorAll('*')].filter(e =>
        e.offsetWidth && e.offsetHeight && !e.closest('script,style,template') &&
        getComputedStyle(e).visibility !== "hidden");
      const boxes = words.map(word => {
        const el = nodes.find(e => e.innerText?.replace(/\s+/g," ").trim() === word)
          || nodes.find(e => e.innerText?.replace(/\s+/g," ").trim().includes(word) && ![...e.children].some(c => c.innerText?.includes(word)));
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return [r.x,r.y,r.width,r.height].map(Math.round);
      });
      return { width: innerWidth, boxes, words: document.body.innerText.replace(/\s+/g," ").trim().slice(0,230) };
    })` + ')(' + json(words) + ')').catch(() => null) as Obj | null;
    if (now?.boxes.every(Boolean) && same(last, now)) return now;
    last = now ?? undefined;
  }
  return { ...last, unstable: true };
}
async function pages(s: Stage, p: Tab, q: Section, width: Width, words: string[], out: Obj, check: Check) {
  async function canvas() {
    const sw = eyes(p, '[data-canvas-switch="' + (width === 390 ? "mobile" : "desktop") + '"]');
    if (await sw.isVisible()) await sw.click();
    await p.waitForTimeout(600);
    const frame = await (await p.locator("#lg-studio-canvas-frame").elementHandle())!.contentFrame();
    if (!frame) throw Error("canvas frame absent");
    return drawing(frame, words);
  }
  async function visitor() {
    const v = await s.open(width, width === 390 ? 844 : 900);
    try {
      await v.goto("https://one.test/lg/" + q.slug, { timeout: 8000 });
      return await drawing(v, words);
    } finally { await v.context().close(); }
  }
  for (const [where, read] of [["canvas", canvas], ["visitor", visitor]] as const) {
    try {
      const view = out[where] = await read();
      check(!view.unstable, where + " did not settle with " + words.join(", "));
      if (view.boxes?.length === 2 && view.boxes.every(Boolean)) {
        const [a, b] = view.boxes;
        view.beside = a[0] + 20 < b[0] && Math.abs(a[1] - b[1]) < 8;
      }
    } catch (e) {
      out[where] = { ERROR: clean(e).slice(0, 140) };
      check(false, where + " unavailable");
    }
  }
}

const side = "Side by side with the next part";
const named = /place\.row|side by side|shar\w+ a row|next part/i;
const sideField = '[data-insp-control="part-text/style/more-placement/side-by-side-with-the-next-part"]';
async function sideBox(p: Page) {
  await part(p, "a", "Style");
  return reveal(p.locator(sideField).first());
}

// Visit the screens and tabs through their buttons. Include folded settings
// in the search even when the user has yet to expand a group.
async function inspectLooks(p: Page, attr: string, check: Check) {
  const result = { screens: 0, tabs: 0, kinds: 0, rows: 0, hits: [] as string[] };
  const keys = (root: Page | Locator, key: string) => root.locator("[" + key + "]:visible")
    .evaluateAll((nodes, name) => [...new Set(nodes.map(e => e.getAttribute(name)!).filter(Boolean))], key);
  const button = (key: string, value: string) => eyes(p, "[" + key + "=" + json(value) + "]");
  async function scan() {
    const read = await p.evaluate(String.raw`(() => {
      const rows = [...document.querySelectorAll('[data-insp-control],[data-look-key]')];
      const hits = rows.map(e => [e.getAttribute("data-insp-control"),e.getAttribute("data-look-key"),
        e.textContent].join(" ").replace(/\s+/g," ")).filter(t => /place\.row|side.by.side.with|shar\w+ a row/i.test(t));
      if (/side by side with the next part/i.test(document.body.innerText)) hits.push("visible Side by side");
      return { count: rows.length, hits };
    })()`) as Obj;
    result.rows = Math.max(result.rows, read.count);
    for (const t of read.hits) if (!result.hits.includes(t)) result.hits.push(t.slice(0, 95));
  }
  async function kinds() {
    const kind = "data-look-kind-toggle", group = "data-look-tab-toggle";
    await eyes(p, "[" + kind + "]").waitFor();
    for (const k of await keys(p, kind)) {
      const head = button(kind, k);
      if (await head.getAttribute("aria-expanded") !== "true") await head.click();
      result.kinds++;
      const box = eyes(p, "[data-look-kind=" + json(k) + "]");
      for (const name of await keys(box, group)) {
        const tab = box.locator("[" + group + "=" + json(name) + "]").first();
        if (await tab.getAttribute("aria-expanded") !== "true") await tab.click();
        await scan();
      }
      if (await head.getAttribute("aria-expanded") === "true") await head.click();
    }
  }
  await scan();
  const screens = await keys(p, attr);
  check(screens.length, "no " + attr + " panels opened");
  for (const screen of screens) {
    await button(attr, screen).click();
    result.screens++;
    await p.waitForTimeout(100);
    await scan();
    for (const tab of await keys(p, "data-insp-tab-btn")) {
      await button("data-insp-tab-btn", tab).click();
      result.tabs++;
      await p.waitForTimeout(60);
      await scan();
      if (screen === "part-defaults" && tab === "Answers") await kinds();
    }
  }
  check(!result.hits.length, "global controls offer " + side);
  result.hits = result.hits.slice(0, 2);
  return result;
}

const placement: Walk = async (s, p, width, step) => {
  const words = ["Hello left", "World right"];
  const made = await s.quote("Two parts", [{ headline: "One", parts: [text("a", words[0]!), text("b", words[1]!), go_on("c")] }]);
  const q = { ...made, section: made.sections[0]!, slug: "two" };
  const themes = async () => JSON.parse(await s.env.CACHE.get("lg-funnel-themes") ?? "{}");
  const create = async (name: string) => String((await s.send("POST", "/themes", { name, ...THEME })).item.id);
  const id = await create("Page theme"), old = await create("Older theme");
  const looks = { slot: { "place.row": "own" } };
  const start = await themes();
  start[old].looks = looks;
  await s.send("PUT", "/funnels/" + q.funnel + "/theme", { theme_json: { theme_id: id } });
  s.link("one", q.id, q.slug);
  const funnel = () => s.db.prepare("SELECT * FROM leadgen_funnels WHERE public_id=?").get(q.funnel) as Obj;
  const themeUrl = home + "/themes?theme=";
  const css = ".a{color:red}";
  const earlier = await s.quote("Earlier placement", [{ headline: "Before", parts: [
    text("a", words[0]!), text("b", words[1]!), go_on("c")
  ] }]);
  await s.send("PUT", "/funnels/" + earlier.funnel + "/theme", { theme_json: { theme_id: old } });
  await s.env.CACHE.put("lg-funnel-themes", json(start));
  const older = { ...earlier, section: earlier.sections[0]!, slug: "earlier" };
  s.link("one", earlier.id, older.slug);
  async function styling() {
    await load(p, themeUrl + old);
    await eyes(p, "[data-insp-screen=part-defaults]").click();
    await pressTab(p, "Answers");
    const box = p.locator("[data-lg-custom-styling-text]").first();
    if (!await box.isVisible()) await eyes(p, 'summary:has-text("Custom styling")').click();
    return reveal(box);
  }
  await step("Theme and funnel looks", "Look then Themes and Templates then older theme Custom styling then Save then reload", async (out, check) => {
    const attempt = async (label: string, work: () => Promise<void>) => {
      try { await work(); } catch (e) { check(false, label + " " + clean(e).slice(0, 155)); }
    };
    out.request = {};
    await attempt("theme request", async () => {
      out.request.theme = await refuse(s, check, "/themes/" + id, { looks }, themes, [named]);
    });
    await attempt("funnel request", async () => {
      out.request.funnel = await refuse(s, check, "/funnels/" + q.funnel + "/theme", { looks }, funnel, [named], "PUT");
    });
    await attempt("theme", async () => {
      await load(p, themeUrl + id);
      await eyes(p, "[data-insp-screen]").waitFor();
      await p.waitForTimeout(600);
      out.panel.theme = await inspectLooks(p, "data-insp-screen", check);
      check(out.panel.theme.kinds, "theme element settings absent");
    });
    await attempt("funnel", async () => {
      await load(p, home + "/quotes/" + q.id + "/edit?funnel=" + q.funnel);
      await openPlace(p, "themes");
      await p.waitForTimeout(450);
      out.panel.look = (await p.locator("body").innerText()).split("\n").filter(t => named.test(t)).slice(0, 2);
      check(!out.panel.look.length, "Themes tab contains placement");
      await openPlace(p, "templates");
      await p.waitForTimeout(500);
      out.panel.layout = await inspectLooks(p, "data-tplbox-pick", check);
      await eyes(p, "[data-template-view=settings]").click();
      await p.waitForTimeout(500);
      out.panel.settings = await inspectLooks(p, "data-insp-screen", check);
    });
    await attempt("earlier theme", async () => {
      await typeOver(p, await styling(), css);
      const reply = p.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith("/themes/" + old), { timeout: 4500 }).catch(() => null);
      await eyes(p, "[data-lg-custom-styling-save]").click();
      out.save = (await reply)?.status() ?? "nothing sent";
      check(out.save === 200, "earlier theme Save");
      out.panel.styling = await (await styling()).inputValue();
      check(out.panel.styling === css, "Custom styling after reload");
    });
    const all = await themes();
    out.store = { oldRow: all[old].looks?.slot?.["place.row"], styling: json(all[old]).includes(css),
      themeRow: all[id].looks?.slot?.["place.row"] ?? null, funnelRow: /place\.row/.test(funnel().theme_json) };
    check(out.store.styling && out.store.oldRow === "own", "earlier theme did not retain both settings");
    await sectionPage(p, older);
    await pages(s, p, older, width, words, out, check);
  });
  await step("Text style", side + " Yes then Save then reload", async (out, check) => {
    await sectionPage(p, q);
    const initial: Obj = {};
    await pages(s, p, q, width, words, initial, check);
    out.before = { canvas: initial.canvas?.boxes, visitor: initial.visitor?.boxes };
    if (width === 1280) check(initial.visitor?.beside === false, "initial parts not stacked");
    const box = await sideBox(p);
    await box.locator('[data-insp-option^="Yes"]').click();
    await saveSection(p, q, out, check);
    const row = s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(q.section) as Obj;
    out.store = JSON.parse(row.content_json).components.slice(0, 2).map((c: Obj) => c.layout?.row ?? null);
    check(out.store[0] && out.store[0] === out.store[1], "parts do not share a stored row");
    out.panel = await (await sideBox(p)).locator("[aria-pressed=true]").allTextContents();
    check(out.panel.length === 1 && /^Yes/.test(out.panel[0]), "Yes missing on reload");
    await pages(s, p, q, width, words, out, check);
    if (width === 1280) for (const where of ["canvas", "visitor"]) check(out[where]?.beside, where + " parts are not beside each other");
  });
};

const deleted = /no longer exist|does ?n.t exist|does not exist|deleted|missing|\bgone\b|not found/i;
const size = "Which size", terms = "Read the terms here", more = "Tell me more", small = "Small one";
function linked(answer?: string, button?: string, link?: string): Obj[] {
  return [
    { type: "ButtonAnswerGroup", question_id: "q_size", question_key: "size", internal_field: "size",
      answer_type: "enum", required: true, props: { label: size, auto_advance: false,
        ...(answer && { dyn: { after_answer: { then: "go_to", go_to: { small: answer } } } }) },
      choices: [{ label: small, value: "small", analytics_id: "size_small" }, { label: "Big one", value: "big", analytics_id: "size_big" }] },
    { type: "TextBlock", question_id: "t", props: { role: "body", text: terms,
      ...(link && { dyn: { linked_words: { links: [{ words: "terms", popup: link }] } } }) } },
    { type: "ContinueButton", question_id: "b", props: { label: more,
      ...(button && { dyn: { button_action: { do: "popup_open", popup: button } } }) } }
  ];
}
async function checks(p: Page) {
  const panel = eyes(p, "[data-studio-check-panel]");
  if (!await panel.isVisible()) await eyes(p, "[data-studio-validation-chip]").click();
  await panel.waitFor();
  const reply = p.waitForResponse(r => /\/dyn\/check\/section\//.test(r.url()), { timeout: 5500 }).catch(() => null);
  await eyes(p, "[data-check-again]").click();
  if ((await reply)?.status() !== 200) throw Error("Checks did not answer");
  await p.waitForTimeout(500);
  const lines = (await panel.locator("li:visible").allInnerTexts()).map(clean);
  return lines.filter(t => deleted.test(t));
}
function namedLinks(lines: string[], answer: boolean, check: Check) {
  check(lines.length === (answer ? 3 : 2), "wrong number of deleted targets");
  check(lines.some(t => t.includes(size) && t.includes(small)) === answer, "question and answer in Checks");
  for (const word of [terms, more]) check(lines.some(t => t.includes(word)), "Checks missing " + word);
}
async function headline(p: Page) {
  const box = p.locator("#lg-section-headline");
  if (!await box.isVisible()) await eyes(p, "[data-outline-row=section]").click();
  return reveal(box);
}
async function destination(p: Page, spare: string) {
  await part(p, "q_size", "Content");
  const select = p.locator('[data-insp-entry=part-choice] select[aria-label="Goes to, Small one"]').first();
  if (!await select.count()) {
    const after = eyes(p, '[data-insp-entry=part-choice] summary:text-is("After")');
    if (await after.isVisible()) await after.click();
  }
  await reveal(select);
  await select.click();
  await select.locator('option[value="' + spare + '"]').waitFor({ state: "attached" });
  await p.keyboard.press("Escape");
  return select;
}

const links: Walk = async (s, p, width, step) => {
  const made = await s.quote("Links", [{ headline: "Start", parts: linked() },
    { headline: "Spare", parts: plain("Spare") }, { headline: "Target", parts: plain("Target") }]);
  const q = { ...made, section: made.sections[0]!, slug: "links" };
  const spare = made.sections[1]!, target = made.sections[2]!;
  const popup = (name: string) => s.section(name, plain(name), { vertical: "life", display_mode: "popup" });
  const one = await popup("One"), two = await popup("Two"), three = await popup("Three");
  const rules = (popups: string[]) => s.send("PUT", "/dyn/l7/settings?quote=" + q.id, {
    rules: popups.map((popup, i) => ({ id: "r" + i, popup, trigger: { kind: "manual" }, where: [q.section], once: true }))
  });
  const path = "/sections/" + q.section;
  const content = (answer: string) => ({ content_json: json({ components: linked(answer, one, two) }) });
  const raw = () => s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(q.section) as Obj;
  const stored = () => {
    const row = raw();
    const [a, t, b] = JSON.parse(row.content_json).components;
    return { headline: row.headline_text, answer: a.props.dyn?.after_answer?.go_to?.small,
      button: b.props.dyn?.button_action?.popup, link: t.props.dyn?.linked_words?.links?.[0]?.popup };
  };
  const before: Obj = {};
  async function baseline(key: string) {
    try {
      await sectionPage(p, q);
      before[key] = await checks(p);
    } catch (e) { before[key] = [clean(e).slice(0, 150)]; }
  }

  // Observe both starting states before removing the targets. After setup,
  // only the editor can change the stored section.
  await baseline("none");
  await rules([one, two, three]);
  await s.send("PATCH", path, content(target));
  await baseline("intact");
  await s.send("PUT", "/variants/" + q.variant, { sections: [q.section, spare].map((id, position) => ({
    section_id: s.rowId("leadgen_sections", id), position })) });
  await rules([three]);
  for (const id of [target, one, two]) await s.send("DELETE", "/sections/" + id);
  const left = s.db.prepare("SELECT COUNT(*) AS n FROM leadgen_sections WHERE public_id IN (?,?,?)").get(target, one, two) as Obj;
  if (left.n) throw Error("Target records still present");
  s.link("one", q.id, q.slug);

  const next = "Another start";
  await step("Section headline", "Checks before deletion then type Another start then Save then reload then Check again", async (out, check) => {
    out.panel.before = before;
    check(!before.none.length && !before.intact.length, "deleted warning or read failure before deletion");
    out.request = await refuse(s, check, path, content("lgs_01ZZZZZZZZZZZZZZZZZZZZZZZZ"), raw,
      [/screen|target|pop-up/i, /exist|deleted|found|choose/i]);
    const old = stored();
    await sectionPage(p, q);
    await typeOver(p, await headline(p), next);
    await saveSection(p, q, out, check);
    out.store = stored();
    check(same(out.store, { ...old, headline: next }), "headline or preserved links");
    out.panel.headline = await (await headline(p)).inputValue();
    check(out.panel.headline === next, "headline after reload");
    await pages(s, p, q, width, [next, small, terms, more], out, check);
    out.panel.checks = await checks(p);
    namedLinks(out.panel.checks, true, check);
  });
  await step("Choice after Small one", "Goes to Spare then Save then reload then Check again", async (out, check) => {
    const old = stored();
    await sectionPage(p, q);
    const box = await destination(p, spare);
    await box.selectOption(spare);
    await p.waitForTimeout(350);
    await saveSection(p, q, out, check);
    out.store = stored();
    check(same(out.store, { ...old, answer: spare }), "new answer destination or preserved links");
    const reopened = await destination(p, spare);
    out.panel.goesTo = await reopened.inputValue();
    out.panel.label = await reopened.locator("option:checked").innerText();
    check(out.panel.goesTo === spare, "Goes to after reload");
    await pages(s, p, q, width, [old.headline, small, terms, more], out, check);
    out.panel.checks = await checks(p);
    namedLinks(out.panel.checks, false, check);
  });
};

for (const width of [390, 1280] as const) {
  for (const [task, name, work] of [
    ["T03.1", "Order, priority, percentage and link", limits],
    ["T03.2", "Side by side on a theme or funnel", placement],
    ["T03.3", "A link to a deleted screen or pop-up", links]
  ] as const) {
    it(["HAND", "T03", width, task, name].join(" "), () => walk(task, width, work), 200_000);
  }
}
