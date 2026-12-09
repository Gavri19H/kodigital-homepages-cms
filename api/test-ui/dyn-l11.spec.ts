import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { expect, test as base, type APIRequestContext, type Locator, type Page, type Request } from "@playwright/test";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { DYN_MOMENTS, DYN_MOMENT_LABELS, type DynEventEnvelope, type DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { l1SettingsUrl } from "./dyn-l1-seed";
import {
  installPixelStubs, MOCK_ACCOUNT_EMAIL, MOCK_TEST_EVENT_CODE, MOCK_URL, startPartnerMock, watchMockSecret, type MockRequest, type PixelCall,
} from "./dyn-l11-mock";
import {
  APPLOVIN_EVENT_KEY, area, cell, connector, connectorsPath, field, fixed, GA4_MEASUREMENT_ID, GOAL_CHOICES, GOOGLE_ADS_LABEL,
  GOOGLE_ADS_TAG, HiddenTypingUnavailableError, PIXEL_IDS, QUESTION_KEYS, QUESTION_LABELS, saveKey,
  SECRET_SKIP_REASON, seedConnectors, seedQuote, vaultPath, type Cell, type CellField, type Connector,
  type ConnectorsArea, type L11Quote, type PresetKey,
} from "./dyn-l11-seed";
import { LG_API, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";

const test = base.extend({
  page: async ({ page }, use) => {
    await installPixelStubs(page);
    await use(page);
  },
});
test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] },
  // These journeys enter synthetic vault keys and passwords and open signed test links.
  trace: "off", video: "off", screenshot: "off",
});

let mock: Awaited<ReturnType<typeof startPartnerMock>>;
test.beforeAll(async () => { mock = await startPartnerMock(); });
test.afterAll(async () => { await mock?.close(); });
test.beforeEach(async ({ request }) => {
  expect((await request.post(`${MOCK_URL}/__reset`)).ok()).toBe(true);
});

const WEB = "Send to a web address";
const GOOGLE = "Google Analytics (server)";
const KINDS = [WEB, "Amplitude", "Facebook", GOOGLE, "Loops", "App account", "Google Ads", "AppLovin"];
const AMP = "/amp/2/httpapi";
const GA = "/g/collect";
const LOOPS = "/loops/api/v1/events/send";
const REGISTER = "/app/auth/register";
const PROFILE = "/app/users/profile";
const CHECKOUT = "/app/users/checkout-opened";
const FORGOT = "/app/auth/forgot-password";
const graph = (id: string) => `/graph/v20.0/${id}/events`;
const pathOf = (c: Connector) => new URL(c.web!.url).pathname;
const email = "walker@example.com";
const nonTestEmail = "walker@walk.invalid";
const firstName = "Robin";
const answer = (key: keyof typeof QUESTION_KEYS) => `answer:${QUESTION_KEYS[key]}`;
const screen = (page: Page, id: string) => page.locator(`[data-lg-section-id="${id}"]`);

const attribution = {
  first: { source: "first-network", at: "2026-01-01T12:00:00Z", utm: { utm_source: "first-network" },
    click_ids: { fbclid: "first-fb-click", gclid: "first-google-click" } },
  latest: { source: "latest-network", at: "2026-01-02T12:00:00Z", utm: { utm_source: "latest-network" },
    click_ids: { fbclid: "latest-fb-click", ttclid: "latest-tiktok-click" } },
  fbp: "fb.1.1770000000000.100", fbc: "fb.1.1770000000000.first-fb-click",
};

interface DynWindow {
  __LG_DYN__: { emit(moment: DynMoment, props: Record<string, unknown>): void };
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
  __L11_PIXELS__?: PixelCall[];
}
async function visit(page: Page, quote: L11Quote, url = shellUrl(quote.host, quote.slug)) {
  const res = await page.goto(url);
  expect(res?.status()).toBe(200);
  await ready(page);
  await expect(page.locator("#lg-funnel-root")).toHaveAttribute("data-quote-id", quote.quotePublicId);
}
async function enterAnswers(page: Page, quote: L11Quote, address = email) {
  const section = screen(page, quote.sectionA);
  await section.locator(`[data-lg-input][data-question-id="${QUESTION_KEYS.firstName}"]`).fill(firstName);
  await section.getByRole("radio", { name: GOAL_CHOICES[0].label, exact: true }).click();
  const input = section.locator('input[type="email"]');
  await input.fill(address);
  await input.press("Tab");
}
async function advance(page: Page, quote: L11Quote) {
  await screen(page, quote.sectionA).locator("[data-lg-continue]").click();
  await expect(screen(page, quote.sectionB)).toBeVisible();
}
async function withAttribution(page: Page) {
  await page.addInitScript(({ key, data }) => Object.assign(window, { [key]: data }), { key: DYN_ADS_GLOBAL, data: attribution });
}
async function emit(page: Page, moment: DynMoment, props: Record<string, unknown>, values: Record<string, unknown> = {}) {
  await page.evaluate(({ moment, props, values, key }) => {
    const win = window as unknown as DynWindow;
    Object.assign(win[key] ??= {}, values);
    win.__LG_DYN__.emit(moment, props);
  }, { moment, props, values, key: DYN_READY_GLOBAL } as const);
}
async function purchase(page: Page, decision: "first" | "returning" = "first", predicted = 39, readyPredicted = predicted) {
  const transaction = randomUUID();
  const props = { transaction_id: transaction, kind: "plan", plan_id: "walk-4", plan_name: "Four weeks",
    plan_type: "4_week", amount: 12.75, currency: "USD", provider: "stripe", first_purchase: decision,
    predicted_value: predicted, card_funding: "credit", content_name: "plan_4_week" };
  await emit(page, "purchase", props, {
    "ready:transaction_id": transaction, "ready:charged_amount": props.amount, "ready:currency": props.currency,
    "ready:plan_id": props.plan_id, "ready:plan_name": props.plan_name, "ready:plan_type": props.plan_type,
    "ready:first_purchase": decision, "ready:payment_provider": props.provider, "ready:predicted_value": readyPredicted,
    "ready:card_funding": props.card_funding,
  });
  return transaction;
}
async function readyValue(page: Page, ref: string) {
  return page.evaluate(({ key, ref }) => (window as unknown as DynWindow)[key]?.[ref], { key: DYN_READY_GLOBAL, ref } as const);
}

async function journal(request: APIRequestContext): Promise<MockRequest[]> {
  const res = await request.get(`${MOCK_URL}/__requests`);
  expect(res.ok()).toBe(true);
  return res.json();
}
async function receipts(request: APIRequestContext, method: string, path: string, count = 1) {
  const read = async () => (await journal(request)).filter(r => r.method === method && r.path === path);
  await expect.poll(async () => (await read()).length, { message: `${method} ${path}`, timeout: 12_000 }).toBe(count);
  return read();
}
async function failNext(request: APIRequestContext, path: string, status: number) {
  const response = await request.post(`${MOCK_URL}/__fail`, { data: { path_prefix: path, status, count: 1 } });
  expect(response.ok()).toBe(true);
}
async function pixels(page: Page) {
  return page.evaluate(() => (window as unknown as DynWindow).__L11_PIXELS__ ?? []);
}
async function pixelSends(page: Page, request: APIRequestContext, vendor: PixelCall["vendor"], count = 1) {
  const network = await receipts(request, "GET", `/pixel/${vendor}`, count);
  const args = network.map(r => JSON.parse(r.query.args!) as unknown[]);
  const calls = (await pixels(page)).filter(c => c.vendor === vendor &&
    ["track", "trackSingle", "event"].includes(String(c.args[0]))).map(c => c.args);
  // Beacon arrival order can differ from JS dispatch order with two pixels.
  expect(calls).toHaveLength(count);
  expect(args).toEqual(expect.arrayContaining(calls));
  return calls;
}
async function configure(request: APIRequestContext, quote: L11Quote, config: ConnectorsArea) {
  await seedConnectors(request, quote, config);
  for (const c of config.connectors) {
    if (c.preset === "loops" || c.preset === "amplitude") await saveKey(request, c.id, "api_key", `fake-${c.id}`);
    if (c.facebook?.server) {
      await saveKey(request, c.id, "capi_token", `fake-${c.id}`);
      await saveKey(request, c.id, "test_event_code", MOCK_TEST_EVENT_CODE);
    }
  }
}
async function savedArea(request: APIRequestContext, quote: Pick<L11Quote, "quotePublicId">): Promise<ConnectorsArea> {
  const response = await request.get(connectorsPath(quote));
  expect(response.ok()).toBe(true);
  return response.json();
}
interface EventPost {
  envelope: DynEventEnvelope;
  values: Record<string, unknown>;
  cells: string[];
  page: { url: string; referrer: string };
}
function eventPosts(page: Page) {
  const posts: EventPost[] = [];
  page.on("request", r => {
    if (r.method() === "POST" && new URL(r.url()).pathname === "/lg/dyn/events") posts.push(r.postDataJSON());
  });
  return posts;
}
const fact = (name: string, key: "event_id" | "event_name"): CellField => ({ name, source: { event: key } });
const firstPlan = { first_purchase_only: true, plans_only: true };
const purchaseFields = () => [
  field("value", "ready:charged_amount"), field("currency", "ready:currency"), field("transaction_id", "ready:transaction_id"),
];
const adsPurchase = (c: Connector) => cell(c, GOOGLE_ADS_LABEL, [
  ...purchaseFields(), fixed("user_data.email_address", email),
], { rules: firstPlan });
const axonPurchase = (c: Connector) => cell(c, "purchase", [
  ...purchaseFields(), field("items[0].item_id", "ready:plan_id"), field("items[0].item_name", "ready:plan_type"),
  field("items[0].price", "ready:charged_amount"), fixed("items[0].quantity", 1), fixed("shipping", 0),
  fixed("tax", 0), fixed("is_new_customer", true), fixed("user_data.email", email), field("user_data.user_id", "ready:device_id"),
], { rules: firstPlan });
const fbPurchase = (c: Connector) => cell(c, "Purchase", [
  field("value", "ready:predicted_value", "custom"), field("currency", "ready:currency", "custom"),
], { rules: { ...firstPlan, only_if_browser_fired: true } });
const registerCell = (c: Connector) => cell(c, "register", [field("email", answer("email")), field("name", answer("firstName"))], { op: "register" });
const loopsLead = (c: Connector) => cell(c, "lead_captured", [field("email", "ready:m_email", "contact")]);

const panel = (page: Page) => page.locator('[data-panel="dyn-connectors"]');
const cellEditor = (page: Page) => page.locator("dialog[data-l11-cell]");
const exact = (label: string) => new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|\\s·|\\s)`, "i");
async function selectLabel(select: Locator, label: string) {
  const options = await select.locator("option").evaluateAll(nodes => nodes.map(node => (node as HTMLOptionElement).label));
  const matches = options.filter(text => text.trim().toLowerCase() === label.toLowerCase());
  expect(matches, `option ${label}`).toHaveLength(1);
  await select.selectOption({ label: matches[0]! });
}
async function openTab(page: Page, q: Pick<L11Quote, "quotePublicId">) {
  await page.goto(`/admin/leadgen/quotes/${q.quotePublicId}/edit`);
  await page.locator('[data-tab="dyn-connectors"]').click();
  await expect(panel(page)).toBeVisible();
}
async function saveTab(page: Page, q: L11Quote) {
  const saved = page.waitForResponse(r => r.request().method() === "PUT" && new URL(r.url()).pathname === connectorsPath(q));
  await panel(page).getByRole("button", { name: "Save", exact: true }).click();
  expect((await saved).ok()).toBe(true);
}
async function checkEditorLabels(editor: Locator) {
  const controls = editor.locator('input:visible:not([type=button]):not([type=submit]), select:visible, textarea:visible');
  for (const control of await controls.all()) {
    const visible = await control.evaluate((node: HTMLInputElement) => {
      const referenced = (node.getAttribute("aria-labelledby") ?? "").split(/\s+/).map(id => document.getElementById(id));
      const labels = [...Array.from(node.labels ?? []), ...referenced].filter((el): el is HTMLElement => !!el?.getClientRects().length);
      const text = labels.map(label => {
        const copy = label.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('input, select, textarea, button, [hidden], [aria-hidden="true"]').forEach(el => el.remove());
        return copy.textContent?.trim() ?? "";
      });
      return { text: [...new Set(text.filter(Boolean))].join(" ").replace(/\s+/g, " "), aria: node.getAttribute("aria-label") };
    });
    const label = visible.text || visible.aria;
    expect(label, "Each visible connector control has a visible label").toBeTruthy();
    if (!visible.text) await expect(editor.getByText(label!, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(control).toHaveAccessibleName(label!);
  }
}
async function addConnector(page: Page, label: string, name: string, addressOrId: string) {
  await panel(page).getByRole("button", { name: "+ Connector", exact: true }).click();
  const picker = page.getByRole("dialog");
  for (const kind of KINDS) await expect(picker.getByRole("button", { name: exact(kind) })).toBeVisible();
  await picker.getByRole("button", { name: exact(label) }).click();
  const formField = (label: RegExp) => page.getByLabel(label).filter({ visible: true });
  await formField(/^(connector )?name$/i).fill(name);
  if (label === "Google Ads") await formField(/tag id/i).fill(addressOrId);
  else if (label === "AppLovin") await formField(/event key/i).fill(addressOrId);
  else {
    await formField(/^(web address|address|url|endpoint|server address|base url|app account address|address of the app account system)(\s*\(.*\))?$/i).fill(addressOrId);
  }
  if (label === "Facebook") {
    const id = formField(/pixel id/i).first();
    if (await id.count() === 0) await page.getByRole("button", { name: /add pixel/i }).click();
    await id.fill(PIXEL_IDS[0]);
    await page.getByLabel("Send from the browser", { exact: true }).uncheck();
    await page.getByLabel("Send from the server").check();
  }
  const editing = page.locator("dialog:visible");
  await checkEditorLabels(await editing.count() ? editing : panel(page));
  if (await editing.count()) {
    await editing.getByRole("button", { name: /^(add( connector)?|done|apply|save( connector)?)$/i }).click();
  }
}
function grid(page: Page) { return panel(page).getByRole("table"); }
// contract C28, L10-02
const momentHeaders = { ...DYN_MOMENT_LABELS, quote_started: "Funnel started", quote_completed: "Funnel completed" };
async function gridCell(page: Page, moment: DynMoment, name: string) {
  const table = grid(page);
  const labels = await table.getByRole("columnheader").allTextContents();
  const idx = labels.findIndex(text => text.trim() === name);
  expect(idx, `column ${name}`).toBeGreaterThanOrEqual(0);
  const row = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: momentHeaders[moment], exact: true }) });
  return row.locator(":scope > th, :scope > td").nth(idx);
}
async function editCell(page: Page, moment: DynMoment, name: string) {
  await (await gridCell(page, moment, name)).getByRole("button").first().click();
  await expect(cellEditor(page)).toBeVisible();
  return cellEditor(page);
}
async function finishCell(page: Page) {
  await cellEditor(page).getByRole("button", { name: /^save(?: cell)?$/i }).click();
  await expect(cellEditor(page)).toBeHidden();
}
async function pickField(page: Page, name: string, label: string, opts: { group?: string; words?: boolean; forbidTyping?: boolean } = {}) {
  const editor = cellEditor(page);
  let idx = (await editor.getByLabel("Field", { exact: true }).all()).length;
  if (idx && (await editor.getByLabel("Field", { exact: true }).last().inputValue()) === "") idx--;
  else await editor.getByRole("button", { name: "Add field", exact: true }).click();
  await editor.getByLabel("Field", { exact: true }).nth(idx).fill(name);
  const button = editor.getByRole("button", { name: "+ Variable", exact: true }).nth(idx);
  const id = await button.getAttribute("data-dyn-var-target");
  expect(id).toBeTruthy();
  const source = page.locator(`[id="${id}"]`);
  if (opts.forbidTyping) {
    await expect(editor.getByRole("textbox", { name: /variable name|variable id/i })).toHaveCount(0);
    if (await source.isVisible()) {
      const before = await source.inputValue();
      await source.focus();
      await page.keyboard.type("answer:typed_name");
      expect(await source.inputValue()).toBe(before);
    }
  }
  await button.click();
  const choices = page.getByRole("dialog", { name: "Insert a variable", exact: true });
  await choices.getByRole("searchbox").fill(label);
  await choices.getByRole("button", { name: exact(label) }).click();
  await expect(source).toHaveValue(/\{\{v:[a-z0-9_]+\}\}/);
  await expect(editor.getByRole("group", { name: "Inserted variables" }).getByText(label, { exact: true }).last()).toBeVisible();
  if (opts.group) await selectLabel(editor.getByLabel("Group", { exact: true }).nth(idx), opts.group);
  if (opts.words) await selectLabel(editor.getByLabel("Change", { exact: true }).nth(idx), "As words");
}
async function mapCell(page: Page, moment: DynMoment, name: string, event: string | { action: string },
  fields: Array<[string, string, string?]>, onlyScreen?: string) {
  const editor = await editCell(page, moment, name);
  if (typeof event === "object") await selectLabel(editor.getByLabel("Action", { exact: true }), event.action);
  else await editor.getByLabel("Event name", { exact: true }).fill(event);
  for (const [fieldName, label, group] of fields) await pickField(page, fieldName, label, { group });
  if (onlyScreen) await editor.getByLabel("Only on these screens").selectOption(onlyScreen);
  await finishCell(page);
}
const mapFile = process.env.DYN_L11_EVENT_MAP ?? "/Users/guyhaikov/a2z-workspaces/funnel-cms-plan/notes/event-map.md";
interface MapRow { section: number; id: string; cells: string[] }
async function eventMap(): Promise<MapRow[]> {
  const source = await readFile(mapFile, "utf8");
  const rows: MapRow[] = [];
  let section = -1;
  let header = true;
  for (const line of source.split(/\r?\n/)) {
    const heading = /^## (\d+)\./.exec(line);
    if (heading) { section = Number(heading[1]); header = true; }
    if (section > 5) break;
    if (section < 0 || !line.startsWith("|")) continue;
    if (header) { header = false; continue; }
    if (/^\|[- :|]+$/.test(line)) continue;
    const cells = line.trim().slice(1, -1).split("|").map(s => s.trim());
    rows.push({ section, id: section === 0 ? cells[0]! : cells[0]!.split(" ")[0]!, cells });
  }
  return rows;
}

function mappedMoment(raw: string): DynMoment {
  const label = raw.split(" (")[0]!;
  const normal = label === "payment info added" ? "Payment information added" : label;
  const moment = DYN_MOMENTS.find(m => DYN_MOMENT_LABELS[m].toLowerCase() === normal.toLowerCase());
  if (!moment) throw new Error(`event-map.md names an unregistered moment: ${raw}`);
  return moment;
}
const cellPartners = new Map<string, PresetKey | "google_ads" | "applovin">([
  ["Amplitude", "amplitude"], ["Amplitude identify", "amplitude"], ["Facebook browser", "facebook_server"],
  ["Facebook server", "facebook_server"], ["GA4", "ga4_server"], ["Google Ads", "google_ads"],
  ["AppLovin", "applovin"], ["Loops", "loops"], ["App account", "app_account"],
]);

function livePartners(description: string): string[] {
  const names: Record<string, string> = {
    AMP: "Amplitude", FBB: "Facebook browser", CAPI: "Facebook server", GA4: "GA4",
    "GAds gtag": "Google Ads", AL: "AppLovin", Loops: "Loops", "Loops event": "Loops",
  };
  const partners: string[] = [];
  // Positive sends have a quoted event name. "NO CAPI" and other exclusions have none.
  const calls = /(?:^|;\s*|\band\s+)([A-Z][A-Za-z0-9 +]*?)\s+`[^`]+`/g;
  for (const match of description.matchAll(calls)) {
    for (const vendor of match[1]!.split("+").map(s => s.trim())) {
      if (!names[vendor]) throw new Error(`Unknown event-map.md destination: ${vendor}`);
      partners.push(names[vendor]!);
    }
  }
  return partners.sort();
}

// Deferred because T1 freezes the spec before T2 and T4 add these product modules.
async function presets() {
  const { PRESETS } = await import("../src/public/leadgen/dynamic/l11/shared/presets");
  return PRESETS;
}
test("CN-08 every live event maps to a moment and a cell", async () => {
  const rows = await eventMap();
  const definitions = await presets();
  const { BROWSER_KINDS } = await import("../src/public/leadgen/dynamic/l11/shared/model");
  const noMoment: string[] = [];
  const sections = [
    Array.from({ length: 39 }, (_, i) => i === 38 ? "39*" : String(i + 1)),
    ["I1", "I2", "I3", "I4", "I5"], ["L1", "L2", "L3", "L3b", "L4", "L5", "L6", "L7"],
    ["G1", "P1", "P2", "P3", "P4"], ["A1", "A2", "A3", "A4", "A5", "A6", "A7"],
  ];
  for (const [index, ids] of sections.entries()) {
    const table = rows.filter(r => r.section === index + 1);
    expect(table.map(r => r.id)).toEqual(ids);
    for (const { id, cells } of table) {
      const rawMoment = cells.at(-2)!;
      if (rawMoment === "NO MOMENT") { noMoment.push(cells[1]!); continue; }
      const moment = mappedMoment(rawMoment);
      expect(DYN_MOMENTS).toContain(moment);
      // Each cell column lists the positive destinations. The prose partner column also describes excluded legs.
      if (id === "A5") expect(cells.at(-1)).toMatch(/reaction inside the register cell/);
      const destinations = id === "A5" ? ["App account"] : cells.at(-1)!.replace(/\([^)]*\)/g, "")
        .split(/[;/]/).map(s => s.replace(/^.*\bx\s+/, "").trim()).filter(s => s && !s.startsWith("needs "));
      expect(destinations.length, `event-map row ${id}`).toBeGreaterThan(0);
      if (index === 0) expect(livePartners(cells[3]!), `destinations for ${id}`).toEqual([...destinations].sort());
      for (const name of destinations) {
        const key = cellPartners.get(name);
        expect(key, `Unknown partner on ${id}: ${name}`).toBeDefined();
        if (key === "google_ads" || key === "applovin") {
          expect(BROWSER_KINDS.has(key)).toBe(true);
          continue;
        }
        if (key === "app_account" && (id === "A6" || id === "A7")) {
          // Contract D9 assigns these two add-on payments to L10's one-tap checkout.
          expect(moment, id).toBe("addon_accepted");
          continue;
        }
        const defaults = definitions[key!].defaultCells[moment] ?? [];
        const label = `${id} ${moment} × ${name}`;
        if (key === "facebook_server") {
          const event = mapEvent(cells[3]!, name === "Facebook browser" ? "FBB" : "CAPI");
          const matching = defaults.filter(c => c.event === event);
          expect(matching.length, `${label} ${event}`).toBeGreaterThan(0);
          const sendsFromServer = matching.some(c => !c.rules.browser_only);
          expect(sendsFromServer, `${id} ${event} server delivery`).toBe(destinations.includes("Facebook server"));
        } else {
          expect(defaults.length, label).toBeGreaterThan(0);
          if (name === "Amplitude identify") expect(defaults.some(c => c.op === "identify"), label).toBe(true);
          if (id === "A5") expect(defaults.some(c => c.op === "register"), label).toBe(true);
        }
      }
    }
  }
  expect(noMoment.sort()).toEqual(["google_first_acquisition_conflict", "ltv_lookup_response_too_large", "paywall_section_viewed"]);
});

function keys(value: unknown) {
  expect(value).toBeTruthy();
  expect(typeof value).toBe("object");
  return Object.keys(value as object).sort();
}
function paths(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return [path, ...paths(child, path)];
  }).sort();
}
function mapColumn(rows: MapRow[], section: number, id: string, column: number) {
  const value = rows.find(r => r.section === section && r.id === id)?.cells[column];
  if (!value) throw new Error(`Missing event-map.md §${section} row ${id} column ${column + 1}`);
  return value;
}
// The selected live rows have comma-delimited named fields. Parenthetical examples are prose.
function fieldNames(text: string): string[] {
  return text.replace(/\([^)]*\)/g, "").split(",").map(part => {
    const match = /^([\w.$]+)/.exec(part.trim());
    if (!match) throw new Error(`Unrecognised event-map field: ${part}`);
    return match[1]!;
  });
}
function capture(text: string, pattern: RegExp): string {
  const m = pattern.exec(text);
  if (!m?.[1]) throw new Error(`Missing ${pattern} in event-map.md: ${text}`);
  return m[1];
}
function mapEvent(text: string, partner: string) {
  return capture(text, new RegExp(partner + " `([^`]+)`"));
}
function assertKeys(obj: unknown, names: string[]) {
  expect(keys(obj)).toEqual([...new Set(names)].sort());
}
async function expectedPresetShape(c: Connector, cell: Cell, post: EventPost, received: MockRequest) {
  const defs = await presets();
  // Build the key set from the selected product preset with the browser's actual
  // values. The mock journal supplies the independently observed transport shape.
  const { buildCellRequests } = await import("../src/public/leadgen/dynamic/l11/server/build");
  const built = await buildCellRequests(c, cell, {
    envelope: post.envelope, values: post.values, page: { ...post.page, clientIp: "127.0.0.1", userAgent: "local-browser" },
  }, c.preset ? defs[c.preset] : undefined);
  const expected = built.find(b => new URL(b.url).pathname === received.path);
  expect(expected, `preset address for ${c.name}`).toBeDefined();
  expect(received.method).toBe(expected!.method);
  if (received.method === "GET" || (received.method === "POST" && !expected!.body)) {
    if (received.method === "POST") expect(received.body).toBeNull();
    assertKeys(received.query, Array.from(new URL(expected!.url).searchParams.keys()));
  } else expect(paths(received.body)).toEqual(paths(JSON.parse(expected!.body!)));
}
async function duplicateInList(page: Page, q: L11Quote) {
  await page.goto("/admin/leadgen/quotes");
  const row = page.locator(`[data-entity-id="${q.quotePublicId}"]`);
  await row.getByRole("button", { name: /^More actions for / }).click();
  const duplicatePath = `${LG_API}/quotes/${q.quotePublicId}/duplicate`;
  // The list navigates after a duplicate, which drops the browser's copy of the
  // response body. Read the body on the way through, before the navigation.
  let body: string | undefined;
  const isDuplicate = (url: URL) => url.pathname === duplicatePath;
  await page.route(isDuplicate, async route => {
    const fetched = await route.fetch();
    if (route.request().method() === "POST") body = await fetched.text();
    await route.fulfill({ response: fetched });
  });
  const copy = page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === duplicatePath);
  await page.getByRole("menu", { includeHidden: false }).getByRole("menuitem", { name: "Duplicate", exact: true }).click();
  const response = await copy;
  await page.unroute(isDuplicate);
  expect(response.ok()).toBe(true);
  expect(body).toBeDefined();
  const data = JSON.parse(body!) as { public_id: string };
  expect(data.public_id).toBeTruthy();
  expect(data.public_id).not.toBe(q.quotePublicId);
  return { quotePublicId: data.public_id };
}
async function vault(request: APIRequestContext, id: string): Promise<Array<{ name: string; last4: string; updated_at: string }>> {
  const response = await request.get(vaultPath(id));
  expect(response.ok()).toBe(true);
  return response.json();
}
async function testLink(page: Page, quote: L11Quote) {
  await page.goto(`/admin/leadgen/quotes/${quote.quotePublicId}/edit`);
  await page.getByRole("button", { name: "Flow", exact: true }).click();
  const flow = page.locator('[data-panel="dyn-flow"]');
  await expect(flow.getByLabel("Mark as a test visit", { exact: true })).toBeChecked();
  await expect(flow.getByLabel("Force a product offer", { exact: true })).toHaveValue("");
  const signed = page.waitForResponse(r =>
    r.request().method() === "POST" && new URL(r.url()).pathname === `${LG_API}/dyn/l8/test-link`);
  await flow.getByRole("button", { name: "Make a test link", exact: true }).click();
  expect((await signed).ok()).toBe(true);
  const result = flow.getByLabel("Test link", { exact: true });
  await expect(result).toHaveJSProperty("readOnly", true);
  await expect(result).toHaveValue(/[?&]lg_test=[^&#]+/);
  const url = new URL(await result.inputValue());
  expect(url.hostname).toBe(quote.host);
  expect(url.pathname).toBe(`/lg/${quote.slug}`);
  expect(Boolean(url.searchParams.get("lg_test"))).toBe(true);
  return shellUrl(quote.host, quote.slug) + url.search;
}

for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
  const at = (name: string) => `${name} (${viewport.width}×${viewport.height})`;
  test.describe(() => {
    test.use({ viewport });
    test.describe.configure({ timeout: 90_000 });

    test(at("CN-01 web connector and the five presets send to their addresses"), async ({ page, request }) => {
      const quote = await seedQuote(request);
      const bmi = 25.9;
      const variables = await request.put(l1SettingsUrl(quote.quotePublicId), { data: {
        v: 1, calcs: [
          { id: "c1", label: "BMI", tree: { num: bmi } },
          { id: "c2", label: "GA measurement ID", tree: { text: GA4_MEASUREMENT_ID } },
        ], timers: [], samples: {},
      } });
      await expect(variables).toBeOK();
      await openTab(page, quote);
      const defs = await presets();
      const configured: Array<[string, string, string]> = [
        [WEB, "Local hook", "/hook/screen"], ["Amplitude", "Local amplitude", AMP],
        ["Facebook", "Local Facebook", "/graph"], [GOOGLE, "Local analytics", GA],
        ["Loops", "Local Loops", LOOPS], ["App account", "Local account", "/app"],
      ];
      for (const [kind, name, path] of configured) await addConnector(page, kind, name, MOCK_URL + path);
      const register = defs.app_account.defaultCells.email_given?.find(c => c.op === "register");
      expect(register?.fields.length).toBeGreaterThan(0);
      for (const [kind, name] of configured) {
        const fields: Array<[string, string, string?]> = kind === "Loops" ? [["email", QUESTION_LABELS.email, "Contact field"]]
          : kind === "App account" ? register!.fields.map(f => [f.name, f.name === "name" ? QUESTION_LABELS.firstName : QUESTION_LABELS.email])
          : kind === "Facebook" ? [
              ["content_name", QUESTION_LABELS.goal, "Custom data"], ["em", QUESTION_LABELS.email, "User data"], ["bmi", "BMI"],
            ]
          : kind === GOOGLE ? [["screen", QUESTION_LABELS.goal], ["tid", "GA measurement ID"]]
          : [["screen", QUESTION_LABELS.goal]];
        const event = kind === "App account" ? { action: "Create the account" } : "screen_arrival";
        await mapCell(page, "screen_seen", name, event, fields, quote.sectionB);
      }
      await saveTab(page, quote);
      const saved = await savedArea(request, quote);
      expect(saved.connectors.map(c => c.name)).toEqual(configured.map(([, name]) => name));
      expect(saved.connectors.map(c => [c.kind, c.preset])).toEqual([
        ["web", undefined], ["web", "amplitude"], ["facebook", "facebook_server"], ["web", "ga4_server"],
        ["web", "loops"], ["app_account", "app_account"],
      ]);
      for (const [i, c] of saved.connectors.entries()) {
        expect(c.web?.url ?? c.app_account?.base_url).toBe(MOCK_URL + configured[i]![2]);
        for (const k of c.preset ? defs[c.preset].keyFields : []) await saveKey(request, c.id, k.name, `local-${randomUUID()}`);
      }
      const posts = eventPosts(page);
      await visit(page, quote);
      await enterAnswers(page, quote);
      await advance(page, quote);
      const row = saved.plan.find(r => r.moment === "screen_seen")!;
      expect(row.cells).toHaveLength(6);
      for (const c of saved.connectors) {
        const mapped = row.cells.find(x => x.connector_id === c.id)!;
        if (c.kind === "app_account") {
          const [account] = await receipts(request, "POST", REGISTER);
          assertKeys(account!.body, register!.fields.map(f => f.name));
          expect(account!.body.email).toBe(email);
        } else {
          const [received] = await receipts(request, "POST",
            c.facebook ? graph(PIXEL_IDS[0]) : pathOf(c));
          const post = posts.find(p => p.envelope.moment === "screen_seen" && p.cells.includes(mapped.key));
          expect(post).toBeDefined();
          await expectedPresetShape(c, mapped, post!, received!);
          const goal = GOAL_CHOICES[0].value;
          switch (c.preset) {
            case "amplitude": expect(received!.body.events[0].event_properties.screen).toBe(goal); break;
            case "facebook_server":
              expect(received!.body.data[0].user_data.em).toBe(createHash("sha256").update(email).digest("hex"));
              expect(received!.body.data[0].custom_data).toEqual({ content_name: goal, bmi });
              break;
            case "ga4_server": expect(received!.query).toMatchObject({ tid: GA4_MEASUREMENT_ID, "ep.screen": goal }); break;
            case "loops": expect(received!.body.email).toBe(email); break;
            default: expect(received!.body).toEqual({ screen: goal });
          }
        }
      }
    });

    test(at("CN-02 Google Ads and AppLovin browser sends"), async ({ page, request }) => {
      const quote = await seedQuote(request);
      await openTab(page, quote);
      await addConnector(page, "Google Ads", "Walk Ads", GOOGLE_ADS_TAG);
      await addConnector(page, "AppLovin", "Walk AppLovin", APPLOVIN_EVENT_KEY);
      await saveTab(page, quote);
      const saved = await savedArea(request, quote);
      const g = saved.connectors.find(c => c.kind === "google_ads")!;
      const a = saved.connectors.find(c => c.kind === "applovin")!;
      expect(g?.google_ads?.tag_id).toBe(GOOGLE_ADS_TAG);
      expect(a?.applovin?.event_key).toBe(APPLOVIN_EVENT_KEY);
      const witness = connector("web");
      await configure(request, quote, area([g, a, witness], { purchase: [
        adsPurchase(g), axonPurchase(a), cell(witness, "observed", [fact("order", "event_id")]),
      ] }));
      await visit(page, quote);
      const first = await purchase(page);
      const [conversion] = await pixelSends(page, request, "google_ads");
      expect(conversion).toEqual(["event", "conversion", expect.objectContaining({ send_to: `${GOOGLE_ADS_TAG}/${GOOGLE_ADS_LABEL}`, transaction_id: first })]);
      const [axon] = await pixelSends(page, request, "applovin");
      expect(axon).toEqual(["track", "purchase", expect.objectContaining({ transaction_id: first })]);
      const returning = await purchase(page, "returning");
      expect((await receipts(request, "POST", pathOf(witness), 2)).map(r => r.body.order).sort()).toEqual([first, returning].sort());
      await pixelSends(page, request, "google_ads", 1);
      await pixelSends(page, request, "applovin", 1);
    });

    test(at("CN-09 Facebook browser and server reach every pixel id"), async ({ page, request }) => {
      const quote = await seedQuote(request);
      const fb = connector("facebook");
      await configure(request, quote, area([fb], { purchase: [fbPurchase(fb)] }));
      await visit(page, quote);
      const id = await purchase(page);
      const calls = await pixelSends(page, request, "facebook", 2);
      expect(calls.map(c => c[1]).sort()).toEqual([...PIXEL_IDS].sort());
      for (const pixel of PIXEL_IDS) {
        expect(calls).toContainEqual(["trackSingle", pixel, "Purchase", expect.any(Object), { eventID: id }]);
        const [post] = await receipts(request, "POST", graph(pixel));
        expect(post!.body.data).toMatchObject([{ event_name: "Purchase", event_id: id }]);
      }
    });

    test(at("CN-03 event plan grid builds a cell by picking"), async ({ page, request }) => {
      const quote = await seedQuote(request);
      const loops = connector("loops"), fb = connector("facebook");
      await configure(request, quote, area([loops, fb], {}));
      await openTab(page, quote);
      // contract C28, L10-02
      await expect(grid(page).getByRole("rowheader")).toHaveText(DYN_MOMENTS.map(m => momentHeaders[m]));
      await expect(grid(page).getByRole("columnheader")).toHaveText(["Moment", loops.name, fb.name]);
      const purchaseEditor = await editCell(page, "purchase", fb.name);
      await purchaseEditor.getByLabel("Event name", { exact: true }).fill("Purchase");
      for (const label of ["First purchase only", "Plan purchases only", "Only new accounts", "Only when the browser pixel fired"]) {
        await purchaseEditor.getByLabel(label, { exact: true }).check();
      }
      const often = purchaseEditor.getByLabel("How often", { exact: true });
      await expect(often.getByRole("option")).toHaveText(["Every time", "Once per page", "Once per visit"]);
      await often.selectOption({ label: "Once per visit" });
      await purchaseEditor.getByLabel("Only on these screens").selectOption([quote.sectionA, quote.sectionB]);
      await finishCell(page);
      const editor = await editCell(page, "email_given", loops.name);
      await editor.getByLabel("Event name", { exact: true }).fill("lead");
      for (const [name, label] of [["email", QUESTION_LABELS.email], ["firstName", QUESTION_LABELS.firstName], ["goal", QUESTION_LABELS.goal]] as const) {
        await pickField(page, name, label, { group: "Contact field", words: name === "goal" });
      }
      await finishCell(page);
      await saveTab(page, quote);
      await page.reload();
      await page.locator('[data-tab="dyn-connectors"]').click();
      await expect(await gridCell(page, "email_given", loops.name)).toContainText("lead");
      await editCell(page, "email_given", loops.name);
      for (const label of [QUESTION_LABELS.email, QUESTION_LABELS.firstName, QUESTION_LABELS.goal]) {
        await expect(editor.getByRole("group", { name: "Inserted variables" }).getByText(label, { exact: true })).toBeVisible();
      }
      const saved = await savedArea(request, quote);
      expect(saved.plan.find(r => r.moment === "purchase")?.cells[0]?.rules).toMatchObject({
        first_purchase_only: true, plans_only: true, new_accounts_only: true, only_if_browser_fired: true,
        how_often: "session", screens: expect.arrayContaining([quote.sectionA, quote.sectionB]),
      });
      await visit(page, quote);
      await enterAnswers(page, quote);
      const [post] = await receipts(request, "POST", LOOPS);
      expect(post!.body).toMatchObject({ eventName: "lead", email, firstName, goal: GOAL_CHOICES[0].label });
    });
    test(at("CN-04 app account actions and reply variables"), async ({ page, request }) => {
      const quote = await seedQuote(request, { password: true }), app = connector("app_account");
      const profile = cell(app, "profile", [field("primaryGoal", answer("goal")), field("name", answer("firstName"))], { op: "profile" });
      await configure(request, quote, area([app], {
        email_given: [registerCell(app), profile],
        checkout_opened: [cell(app, "checkout", [], { op: "checkout_opened" })],
        account_made: [cell(app, "password", [field("password", answer("password"))],
          { op: "set_password", rules: { how_often: "page" } })],
      }));
      await withAttribution(page);
      await visit(page, quote);
      await enterAnswers(page, quote);
      const [registered] = await receipts(request, "POST", REGISTER);
      expect(registered!.body.email).toBe(email);
      const [profiled] = await receipts(request, "PUT", PROFILE);
      expect(profiled!.body).toMatchObject({ primaryGoal: GOAL_CHOICES[0].value, name: firstName,
        utm_source: attribution.first.source, metaFbp: attribution.fbp, metaFbc: attribution.fbc });
      expect(profiled!.headers.authorization).toBe("<present>");
      expect((await journal(request)).filter(r => r.method !== "OPTIONS").map(r => r.path)).toEqual([REGISTER, PROFILE]);
      await emit(page, "checkout_opened", { plan_id: "walk-4", plan_type: "4_week", price: 12.75, currency: "USD", provider: "stripe" });
      expect((await receipts(request, "POST", CHECKOUT))[0]!.body.visit.utm_source).toBe(attribution.first.source);
      const input = screen(page, quote.sectionA).locator(`[data-lg-input][data-question-id="${QUESTION_KEYS.password}"]`);
      await input.fill("local-account-fixture");
      await input.press("Tab");
      await emit(page, "account_made", { email, first_name: firstName });
      const updates = await receipts(request, "PUT", PROFILE, 2);
      expect(updates[1]!.body.password).toBe("<present>");
      await advance(page, quote);
      await expect(screen(page, quote.sectionB).getByText(`Account email: ${MOCK_ACCOUNT_EMAIL}`, { exact: true })).toBeVisible();

      await failNext(request, REGISTER, 409);
      const existing = await page.context().newPage();
      await installPixelStubs(existing);
      await visit(existing, quote);
      await enterAnswers(existing, quote, "another@example.com");
      const [reset] = await receipts(request, "POST", FORGOT);
      expect(reset!.body).toEqual({ email: "another@example.com" });
      await expect.poll(() => readyValue(existing, "ready:already_customer")).toBe(true);
      await advance(existing, quote);
      await expect(screen(existing, quote.sectionB).getByText("Already a customer: Yes", { exact: true })).toBeVisible();
      await existing.close();
    });

    test(at("CN-05 failed sends retry and then alert"), async ({ page, request }) => {
      test.setTimeout(155_000);
      const quote = await seedQuote(request), hook = connector("web");
      const path = pathOf(hook);
      await configure(request, quote, area([hook], { screen_seen: [cell(hook, "screen", [fact("id", "event_id")])] }));
      await failNext(request, path, 503);
      const posts = eventPosts(page);
      await visit(page, quote);
      const [first] = await receipts(request, "POST", path);
      const id = first!.body.id;
      expect(id).toBeTruthy();
      expect(posts.filter(p => p.envelope.event_id === id)).toHaveLength(1);
      await delay(65_000);
      expect((await journal(request)).filter(r => r.path === path && r.method === "POST")).toHaveLength(1);
      const tick = await request.get("/__scheduled?cron=*+*+*+*+*");
      expect(tick.ok(), "local Worker scheduled tick").toBe(true);
      const attempts = await receipts(request, "POST", path, 2);
      expect(attempts.map(r => r.body.id)).toEqual([id, id]);
      expect(posts.filter(p => p.envelope.event_id === id)).toHaveLength(1);
      // Terminal failures and their Slack alert are exercised by L11-T7 and the conductor's Slack probe.
    });

    test(at("CN-06 test visits are marked"), async ({ page, request }) => {
      const quote = await seedQuote(request, { pixelId: PIXEL_IDS[0] });
      const fb = connector("facebook"), amp = connector("amplitude"), g = connector("google_ads");
      const al = connector("applovin"), loops = connector("loops");
      await configure(request, quote, area([fb, amp, g, al, loops], {
        purchase: [fbPurchase(fb), cell(amp, "purchase"), adsPurchase(g), axonPurchase(al)],
        email_given: [
          loopsLead(loops), cell(amp, "email_observed", [field("email", "ready:m_email", "event")]),
          cell(amp, "$identify", [field("email", "ready:m_email", "set")], { op: "identify" }),
          cell(amp, "$identify", [field("first_name", answer("firstName"), "set")], { op: "identify" }),
        ],
      }));
      const url = await testLink(page, quote);
      const sdkRequests: string[] = [];
      page.on("request", r => {
        const host = new URL(r.url()).hostname;
        if (["connect.facebook.net", "www.googletagmanager.com", "s.axon.ai"].includes(host)) sdkRequests.push(host);
      });
      await visit(page, quote, url);
      await enterAnswers(page, quote, nonTestEmail);
      await receipts(request, "POST", AMP, 3);
      await enterAnswers(page, quote, email);
      await receipts(request, "POST", LOOPS);
      const tx = await purchase(page);
      for (const p of PIXEL_IDS) {
        const [post] = await receipts(request, "POST", graph(p));
        expect(post!.body.test_event_code).toBe("<present>");
        expect(post!.matchesTestEventCode).toBe(true);
        expect(post!.body.data[0].event_id).toBe(tx);
      }
      const events = (await receipts(request, "POST", AMP, 7)).flatMap(r => r.body.events);
      expect(events).toHaveLength(7);
      expect(events.filter(e => e.event_type === "$identify")).toHaveLength(4);
      const deviceId = await readyValue(page, "ready:device_id");
      expect(deviceId).toMatch(/\S/);
      for (const event of events) {
        expect(event.event_properties.test).toBe(true);
        expect(event.device_id).toBe(deviceId);
        expect(event.insert_id).toMatch(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
      }
      expect(new Set(events.map(e => JSON.stringify([e.device_id, e.insert_id]))).size).toBe(events.length);
      expect(events.find(e => e.event_type === "purchase")?.insert_id).toBe(tx);
      expect(events.filter(e => e.event_type === "email_observed").map(e => e.event_properties.email).sort()).toEqual([email, nonTestEmail].sort());
      expect((await journal(request)).filter(r => r.method === "POST" && r.path === LOOPS).map(r => r.body.email)).toEqual([email]);
      expect(await pixels(page)).toEqual([]);
      expect(sdkRequests).toEqual([]);
      expect((await journal(request)).filter(r => r.path.startsWith("/pixel/"))).toEqual([]);
    });

    test(at("CN-07 a new partner is a preset, not a build"), async ({ page, request }) => {
      const quote = await seedQuote(request);
      const five = (["amplitude", "facebook_server", "ga4_server", "loops", "app_account"] as const).map(k => connector(k));
      await configure(request, quote, area(five, {}));
      await openTab(page, quote);
      const name = "Walk research", path = `/hook/research-${randomUUID()}`;
      await addConnector(page, WEB, name, MOCK_URL + path);
      await mapCell(page, "screen_seen", name, "arrival", [["visitor", "Device ID"]]);
      await saveTab(page, quote);
      const saved = await savedArea(request, quote);
      expect(saved.connectors.map(c => c.name)).toEqual([...five.map(c => c.name), name]);
      await visit(page, quote);
      const [receipt] = await receipts(request, "POST", path);
      const visitor = await readyValue(page, "ready:device_id");
      expect(visitor).toEqual(expect.any(String));
      expect(receipt!.body).toEqual({ visitor });
    });

    test(at("CN-10 Loops only sends for test email addresses when the toggle is on"), async ({ page, request }) => {
      const quote = await seedQuote(request);
      const loops = connector("loops"), witness = connector("web");
      await configure(request, quote, area([loops, witness], {
        email_given: [loopsLead(loops), cell(witness, "observation", [field("email", "ready:m_email")])],
      }));
      const control = await page.context().newPage();
      await installPixelStubs(control);
      await visit(control, quote);
      const controlEmail = "control@walk.invalid";
      await enterAnswers(control, quote, controlEmail);
      expect((await receipts(request, "POST", LOOPS))[0]!.body.email).toBe(controlEmail);
      await receipts(request, "POST", pathOf(witness));
      await control.close();
      await openTab(page, quote);
      // Edit the existing connector that owns the mapped cell.
      const edit = panel(page).getByRole("button", { name: "Edit", exact: true }).first();
      await edit.click();
      await page.getByLabel(/only send for test email addresses/i).check();
      const editing = page.locator("dialog:visible");
      if (await editing.count()) await editing.getByRole("button", { name: /^(done|apply|save( connector)?)$/i }).click();
      await saveTab(page, quote);
      const saved = await savedArea(request, quote);
      expect(saved.connectors.find(c => c.id === loops.id)?.web?.test_addresses_only).toBe(true);
      await visit(page, quote);
      await enterAnswers(page, quote, nonTestEmail);
      expect((await receipts(request, "POST", pathOf(witness), 2))[1]!.body.email).toBe(nonTestEmail);
      await enterAnswers(page, quote, email);
      await receipts(request, "POST", pathOf(witness), 3);
      expect((await receipts(request, "POST", LOOPS, 2)).map(r => r.body.email)).toEqual([controlEmail, email]);
    });

    test(at("FB-01 event-plan quote has no automatic Facebook events; plain quote keeps its script"), async ({ page, request }) => {
      const quote = await seedQuote(request, { pixelId: PIXEL_IDS[0] }), fb = connector("facebook");
      fb.facebook!.pixel_ids = [PIXEL_IDS[0]];
      fb.facebook!.server = false;
      await configure(request, quote, area([fb], { purchase: [fbPurchase(fb)] }));
      const dynamicShell = await page.goto(shellUrl(quote.host, quote.slug));
      expect(dynamicShell?.ok()).toBe(true);
      expect((await dynamicShell!.text()).includes("w.__lgPx")).toBe(false);
      await ready(page);
      await enterAnswers(page, quote);
      await advance(page, quote);
      const id = await purchase(page);
      await receipts(request, "GET", "/pixel/facebook");
      const tracking = (await pixels(page)).filter(c => c.vendor === "facebook" && c.args[0] === "trackSingle");
      expect(tracking.map(c => (c.args[4] as { eventID: string }).eventID)).toEqual([id]);
      expect(JSON.stringify(tracking)).not.toMatch(/\b(?:lgp|lgl|lga)_/);
      const plain = await seedQuote(request, { plain: true, pixelId: PIXEL_IDS[0] });
      const response = await page.goto(shellUrl(plain.host, plain.slug));
      expect(response?.ok()).toBe(true);
      const legacy = (html: string) => {
        const matches = (html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? []).filter(s => s.includes("w.__lgPx"));
        expect(matches).toHaveLength(1);
        return matches[0]!;
      };
      const script = legacy(await response!.text());
      const base = process.env.PW_BASE_URL_PLAIN;
      if (base) {
        const reference = new URL(base);
        const useSeededTenant = reference.pathname === "/";
        if (useSeededTenant) reference.pathname = `/lg/${plain.slug}`;
        const baseline = await request.get(reference.href, useSeededTenant ? { headers: { Host: plain.host } } : {});
        expect(baseline.ok()).toBe(true);
        expect(script).toBe(legacy(await baseline.text()));
      } else expect(script).toContain("w.__lgPx");
    });
    test(at("DA-01 Amplitude"), async ({ page, request }) => {
      const rows = await eventMap();
      const live = mapColumn(rows, 1, "2", 3);
      const common = mapColumn(rows, 0, "Amplitude common event properties", 1);
      const quote = await seedQuote(request), amp = connector("amplitude"), app = connector("app_account");
      const fields = [
        field("step", "ready:m_screen_id"), field("step_index", "ready:m_position"), fixed("funnel_version", "v3"),
        fixed("locale", "en"), fixed("funnel_source", "L11"), fixed("attribution.utm_source", "walk"),
        fixed("page_referrer", "local"), fixed("site_host", quote.host), field("email", answer("email"), "user"),
      ];
      await configure(request, quote, area([amp, app], { email_given: [registerCell(app)],
        screen_seen: [cell(amp, "step_viewed", fields, { rules: { screens: [quote.sectionB] } })] }));
      await visit(page, quote);
      await enterAnswers(page, quote);
      await expect.poll(() => readyValue(page, "ready:account_email")).toBe(MOCK_ACCOUNT_EMAIL);
      await advance(page, quote);
      const [post] = await receipts(request, "POST", AMP);
      const [event] = post!.body.events;
      expect(event.event_type).toBe(mapEvent(live, "AMP"));
      expect(event.event_properties.step).toBe(quote.sectionB);
      assertKeys(event, [...fieldNames(capture(common, /Fields: (.+)$/)), "event_properties", "user_properties"]);
      expect(event.user_properties.email).toBe(email);
      assertKeys(event.event_properties, [...fieldNames(capture(live, /\{([^}]+)\}/)), ...fieldNames(capture(common, /\+ (.+?)\. Fields:/))]);
    });

    test(at("DA-02 Facebook"), async ({ page, request }) => {
      const rows = await eventMap();
      const live = mapColumn(rows, 1, "13", 3);
      const userData = mapColumn(rows, 0, "CAPI user_data", 1);
      const quote = await seedQuote(request), fb = connector("facebook");
      await configure(request, quote, area([fb], { checkout_opened: [cell(fb, "InitiateCheckout", [
        field("value", "ready:m_price", "custom"), field("currency", "ready:m_currency", "custom"),
        fixed("em", email, "user_data"), fixed("fn", firstName, "user_data"), fixed("ln", "Walker", "user_data"),
        field("external_id", "ready:device_id", "user_data"), fixed("fbp", attribution.fbp, "user_data"), fixed("fbc", attribution.fbc, "user_data"),
      ])] }));
      await visit(page, quote);
      await emit(page, "checkout_opened", { plan_id: "walk-4", plan_type: "4_week", price: 12.75, currency: "USD", provider: "stripe" });
      const calls = await pixelSends(page, request, "facebook", PIXEL_IDS.length);
      for (const c of calls) {
        expect(c[2]).toBe(mapEvent(live, "FBB"));
        assertKeys(c[3], fieldNames(capture(live, /FBB `[^`]+` \{([^}]+)\}/)));
      }
      for (const id of PIXEL_IDS) {
        const [post] = await receipts(request, "POST", graph(id));
        const event = post!.body.data[0];
        expect(event.event_name).toBe(mapEvent(live, "CAPI"));
        const matching = calls.find(c => c[1] === id)!;
        expect(event.event_id).toBe((matching[4] as { eventID: string }).eventID);
        expect(event.event_time).toEqual(expect.any(Number));
        expect(event.event_source_url).toBe(page.url());
        expect(event.action_source).toBe("website");
        for (const key of fieldNames(userData.split("=")[0]!)) expect(event.user_data[key]).toMatch(/^[0-9a-f]{64}$/);
        for (const key of fieldNames(capture(userData, /; ([^;]+?) plain;/))) expect(event.user_data[key]).toBeTruthy();
        assertKeys(event.custom_data, fieldNames(capture(live, /CAPI `[^`]+` \{([^}]+)\}/)));
        expect(event.custom_data.value).toBe(12.75);
      }
    });

    test(at("DA-03 Google Ads"), async ({ page, request }) => {
      const rows = await eventMap();
      const quote = await seedQuote(request), ads = connector("google_ads");
      await configure(request, quote, area([ads], { purchase: [adsPurchase(ads)] }));
      await visit(page, quote);
      const tx = await purchase(page);
      const [call] = await pixelSends(page, request, "google_ads");
      expect(call!.slice(0, 2)).toEqual(mapColumn(rows, 4, "G1", 1).match(/'([^']+)'/g)!.map(s => s.slice(1, -1)));
      const payload = call![2] as Record<string, unknown>;
      const names = fieldNames(mapColumn(rows, 4, "G1", 3));
      expect(paths(payload)).toEqual([...new Set(names.flatMap(n => n.includes(".") ? [n.split(".")[0]!, n] : [n]))].sort());
      expect(payload).toMatchObject({ value: 12.75, currency: "USD", transaction_id: tx });
    });

    test(at("DA-04 AppLovin"), async ({ page, request }) => {
      const rows = await eventMap();
      const quote = await seedQuote(request), al = connector("applovin");
      await configure(request, quote, area([al], { purchase: [axonPurchase(al)] }));
      await visit(page, quote);
      const tx = await purchase(page);
      const [call] = await pixelSends(page, request, "applovin");
      expect(call!.slice(0, 2)).toEqual(mapColumn(rows, 4, "P4", 1).match(/'([^']+)'/g)!.map(s => s.slice(1, -1)));
      const fields = mapColumn(rows, 4, "P4", 3);
      const itemKeys = fieldNames(capture(fields, /\[\{([^}]+)\}\]/));
      const userKeys = fieldNames(capture(fields, /user_data \{([^}]+)\}/));
      const payload = call![2] as { items: unknown[]; user_data: unknown; transaction_id: string };
      assertKeys(payload, fieldNames(fields.replace(/\[\{[^}]+\}\]|\{[^}]+\}/g, "")));
      expect(payload.items).toHaveLength(1);
      assertKeys(payload.items[0], itemKeys);
      assertKeys(payload.user_data, userKeys);
      expect(payload.transaction_id).toBe(tx);
    });

    test(at("DA-05 Google Analytics server"), async ({ page, request }) => {
      const rows = await eventMap();
      const common = mapColumn(rows, 0, "GA4 (sGTM) common", 1);
      const live = mapColumn(rows, 1, "12", 3);
      const quote = await seedQuote(request), ga = connector("ga4_server");
      await configure(request, quote, area([ga], { plan_picked: [cell(ga, "select_plan", [
        fixed("tid", GA4_MEASUREMENT_ID), fixed("funnel_version", "v3"), field("plan_type", "ready:m_plan_type"),
        field("plan_id", "ready:m_plan_id"), field("price", "ready:m_price"),
      ])] }));
      await page.goto(shellUrl(quote.host, quote.slug), { referer: shellUrl(quote.host, "referrer") });
      await ready(page);
      await emit(page, "plan_picked", { plan_id: "walk-4", plan_name: "Four weeks", plan_type: "4_week", price: 12.75,
        currency: "USD" }, { "ready:app_user_id": "local-account" });
      const [post] = await receipts(request, "GET", GA);
      expect(post!.query.en).toBe(mapEvent(live, "GA4"));
      const baseKeys = fieldNames(capture(common, /query params: (.+?), ep\.<every property>/));
      const excluded = capture(common, /(\w+ and \w+) NEVER sent to GA4/).split(" and ");
      const eventKeys = fieldNames(capture(live, /\{([^}]+)\}/)).filter(name => !excluded.includes(name));
      assertKeys(post!.query, [...baseKeys, ...eventKeys.map(k => `ep.${k}`)]);
    });

    test(at("DA-06 Loops"), async ({ page, request }) => {
      const rows = await eventMap();
      const quote = await seedQuote(request), loops = connector("loops");
      await configure(request, quote, area([loops], { purchase: [cell(loops, "planPurchased", [
        field("email", answer("email"), "contact"), fixed("hasPurchased", true, "contact"), field("planType", "ready:plan_type", "contact"),
        fixed("funnelStage", "customer", "contact"), fixed("userGroup", "customer", "contact"),
        fixed("funnelSource", "walk", "contact"), fixed("funnelLocale", "en", "contact"),
        field("planName", "ready:plan_name", "event"), field("amount", "ready:charged_amount", "event"),
        field("planType", "ready:plan_type", "event"), field("provider", "ready:payment_provider", "event"),
      ])] }));
      await visit(page, quote);
      await enterAnswers(page, quote);
      await purchase(page);
      const [post] = await receipts(request, "POST", LOOPS);
      const { eventName, eventProperties, ...contact } = post!.body;
      expect(eventName).toBe(mapColumn(rows, 3, "L2", 1).replaceAll("`", ""));
      assertKeys(contact, fieldNames(mapColumn(rows, 3, "L2", 3)));
      assertKeys(eventProperties, fieldNames(mapColumn(rows, 3, "L2", 4)));
      expect(contact.email).toBe(email);
      expect(eventProperties.amount).toBe(12.75);
    });

    test(at("DA-07 App account"), async ({ page, request }) => {
      const rows = await eventMap();
      const quote = await seedQuote(request), app = connector("app_account");
      await configure(request, quote, area([app], { email_given: [cell(app, "register", [
        field("email", answer("email")), fixed("name", ""), fixed("referralCode", "WALK"),
      ], { op: "register" })] }));
      await visit(page, quote);
      await enterAnswers(page, quote);
      const [post] = await receipts(request, "POST", REGISTER);
      assertKeys(post!.body, fieldNames(mapColumn(rows, 5, "A1", 3).split(";")[0]!));
      expect(post!.body.email).toBe(email);
      await expect.poll(() => readyValue(page, "ready:account_email")).toBe(MOCK_ACCOUNT_EMAIL);
    });

    test(at("DN-04 each partner sees the visitor's events"), async ({ page, request }) => {
      const quote = await seedQuote(request);
      const hook = connector("web"), amp = connector("amplitude"), ga = connector("ga4_server"), loops = connector("loops");
      const fb = connector("facebook"), ads = connector("google_ads"), al = connector("applovin"), app = connector("app_account");
      const device = "ready:device_id";
      const adsCell = adsPurchase(ads);
      adsCell.fields = adsCell.fields.filter(f => f.name !== "transaction_id").concat(field("transaction_id", device));
      await configure(request, quote, area([hook, amp, ga, loops, fb, ads, al, app], { purchase: [
        cell(hook, "walk", [field("visitor_id", device)]), cell(amp, "walk", [field("visitor_id", device, "event")]),
        cell(ga, "walk", [fixed("tid", GA4_MEASUREMENT_ID), field("visitor", device, "event")]),
        cell(loops, "walk", [fixed("email", email, "contact"), field("visitor", device, "event")]),
        cell(fb, "Purchase", [field("order_id", device, "custom")]), adsCell, axonPurchase(al),
        cell(app, "register", [fixed("email", email), field("referralCode", device)], { op: "register" }),
      ] }));
      const posts = eventPosts(page);
      await visit(page, quote);
      const tx = await purchase(page);
      await receipts(request, "POST", pathOf(hook));
      const visitor = posts.find(p => p.envelope.event_id === tx)?.envelope.visitor_id;
      expect(visitor).toEqual(expect.any(String));
      expect(visitor).toBeTruthy();
      expect(visitor).not.toBe(tx);
      const idAt = async (path: string, read: (r: MockRequest) => unknown, method = "POST") =>
        expect(read((await receipts(request, method, path))[0]!)).toBe(visitor);
      await idAt(pathOf(hook), r => r.body.visitor_id);
      await idAt(AMP, r => r.body.events[0].event_properties.visitor_id);
      await idAt(GA, r => r.query["ep.visitor"], "GET");
      await idAt(LOOPS, r => r.body.eventProperties.visitor);
      await idAt(REGISTER, r => r.body.referralCode);
      for (const p of PIXEL_IDS) await idAt(graph(p), r => r.body.data[0].custom_data.order_id);
      for (const c of await pixelSends(page, request, "facebook", PIXEL_IDS.length)) expect(c[3]).toMatchObject({ order_id: visitor });
      expect((await pixelSends(page, request, "google_ads"))[0]![2]).toMatchObject({ transaction_id: visitor });
      expect((await pixelSends(page, request, "applovin"))[0]![2]).toMatchObject({ user_data: { user_id: visitor } });
    });

    test(at("CO-11 Facebook purchase value is the predicted value"), async ({ page, request }) => {
      const quote = await seedQuote(request), fb = connector("facebook");
      await configure(request, quote, area([fb], { purchase: [fbPurchase(fb)] }));
      await visit(page, quote);
      // A distinct moment prop and charged amount make a hard-coded source fail.
      await purchase(page, "first", 39, 42.5);
      const calls = await pixelSends(page, request, "facebook", PIXEL_IDS.length);
      for (const c of calls) expect(c[3]).toMatchObject({ value: 42.5 });
      for (const p of PIXEL_IDS) expect((await receipts(request, "POST", graph(p)))[0]!.body.data[0].custom_data.value).toBe(42.5);
    });

    test(at("CP-01-d copy carries connectors and the event plan"), async ({ page, request }) => {
      const quote = await seedQuote(request), loops = connector("loops"), amp = connector("amplitude");
      await configure(request, quote, area([loops, amp], {
        email_given: [cell(amp, "email_given"), loopsLead(loops)],
        screen_seen: [cell(amp, "seen", [field("screen_id", "ready:m_screen_id")])],
      }));
      const original = await savedArea(request, quote);
      const before = await Promise.all(original.connectors.map(c => vault(request, c.id)));
      expect(before.map(rows => rows.length)).toEqual([1, 1]);
      const copy = await duplicateInList(page, quote);
      await openTab(page, copy);
      for (const c of original.connectors) await expect(grid(page).getByRole("columnheader", { name: c.name, exact: true })).toBeVisible();
      await expect(await gridCell(page, "email_given", loops.name)).toContainText("lead_captured");
      await expect(await gridCell(page, "screen_seen", amp.name)).toContainText("seen");
      const copied = await savedArea(request, copy);
      expect(copied.connectors).toEqual(original.connectors.map(c => ({ ...c, id: expect.stringMatching(/\S/) })));
      const originalIds = original.connectors.map(c => c.id);
      const copiedIds = copied.connectors.map(c => c.id);
      expect(new Set([...originalIds, ...copiedIds]).size).toBe(originalIds.length + copiedIds.length);
      const newIdByOld = new Map(originalIds.map((id, index) => [id, copiedIds[index]!]));
      for (const cell of copied.plan.flatMap(row => row.cells)) expect(copiedIds).toContain(cell.connector_id);
      expect(copied.plan).toEqual(original.plan.map(row => ({
        ...row,
        cells: row.cells.map(cell => ({ ...cell, connector_id: newIdByOld.get(cell.connector_id) })),
      })));
      const copiedVault = await Promise.all(copied.connectors.map(c => vault(request, c.id)));
      const keyMetadata = (rows: (typeof before)[number]) => rows.map(({ name, last4 }) => ({ name, last4 }));
      expect(copiedVault.map(keyMetadata)).toEqual(before.map(keyMetadata));
      for (const row of copiedVault.flat()) expect(row.updated_at).toMatch(/\S/);
    });
    test(at("SEC-01 a secret answer never leaves the page except to set the password"), async ({ page, request }) => {
      let quote: L11Quote;
      try { quote = await seedQuote(request, { secret: true }); }
      catch (error) {
        if (error instanceof HiddenTypingUnavailableError) test.skip(true, SECRET_SKIP_REASON);
        throw error;
      }
      const app = connector("app_account"), hook = connector("web");
      await configure(request, quote, area([app, hook], {
        email_given: [registerCell(app)],
        answer: [cell(hook, "answer", [field("key", "ready:m_question_key"), field("value", "ready:m_answer")])],
        account_made: [cell(app, "password", [field("password", answer("password"))], { op: "set_password", rules: { how_often: "page" } })],
        screen_seen: [cell(hook, "arrived", [field("screen", "ready:m_screen_id")])],
      }));
      const marker = `private-${randomUUID()}`;
      const mockSecret = watchMockSecret(marker);
      const checks: Promise<{ allowed: boolean; leak: boolean }>[] = [];
      const checkRequest = async (r: Request) => {
        const url = new URL(r.url());
        const text = r.postData() ?? "";
        let rest = text, allowed = false;
        if (url.origin === MOCK_URL && url.pathname === PROFILE && r.method() === "PUT" && text) {
          let body: Record<string, unknown>;
          try { body = JSON.parse(text); }
          catch { return { allowed: false, leak: true }; }
          if (body.password === marker) {
            allowed = true;
            delete body.password;
            rest = JSON.stringify(body);
          }
        }
        const headers = await r.allHeaders();
        const leak = [r.url(), JSON.stringify([...url.searchParams]), JSON.stringify(headers), rest].some(s => s.includes(marker));
        return { allowed, leak };
      };
      page.context().on("request", r => checks.push(checkRequest(r)));
      await page.addInitScript((marker) => {
        const win = window as Window & { __l11StoredSecret?: boolean };
        const put = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (String(key).includes(marker) || String(value).includes(marker)) win.__l11StoredSecret = true;
          return put.call(this, key, value);
        };
      }, marker);
      await visit(page, quote);
      await enterAnswers(page, quote);
      await receipts(request, "POST", REGISTER);
      const password = screen(page, quote.sectionA).locator(`input[data-question-id="${QUESTION_KEYS.password}"]`);
      await expect(password).toHaveAttribute("type", "password");
      await password.fill(marker);
      await password.press("Tab");
      await emit(page, "account_made", { email, first_name: firstName });
      await receipts(request, "PUT", PROFILE);
      await advance(page, quote);
      await expect.poll(async () => (await journal(request)).some(r => r.path === pathOf(hook) && r.body?.screen === quote.sectionB)).toBe(true);
      expect(await page.evaluate((marker) => {
        const win = window as Window & { __l11StoredSecret?: boolean };
        return !!win.__l11StoredSecret || [localStorage, sessionStorage].some(store =>
          Object.entries(store).some(([k, v]) => k.includes(marker) || String(v).includes(marker)));
      }, marker)).toBe(false);
      expect((await page.context().cookies()).some(c => c.name.includes(marker) || c.value.includes(marker))).toBe(false);
      // Leaving flushes the native analytics and pending event queue. Include those beacons.
      await page.goto("about:blank");
      await page.waitForLoadState("networkidle");
      const result = await Promise.all(checks);
      expect(result.filter(r => r.allowed)).toHaveLength(1);
      expect(result.filter(r => r.leak)).toHaveLength(0);
      expect(mockSecret()).toEqual({ allowed: 1, leaks: 0 });
    });

    test(at("SF-06 connector keys are masked"), async ({ page, request }) => {
      const quote = await seedQuote(request);
      const connectors = [connector("amplitude"), connector("facebook_server"), connector("loops")];
      await seedConnectors(request, quote, area(connectors, {}));
      const defs = await presets();
      const samples: string[] = [];
      for (const [i, c] of connectors.entries()) {
        await openTab(page, quote);
        await panel(page).getByRole("button", { name: "Edit", exact: true }).nth(i).click();
        const fields = defs[c.preset!].keyFields;
        expect(fields.length).toBeGreaterThan(0);
        for (const [n, key] of fields.entries()) {
          const input = page.getByLabel(key.label, { exact: true });
          await expect(input).toHaveAttribute("type", "password");
          await expect(input).toHaveAccessibleName(key.label);
          const sample = `local-vault-${randomUUID()}`;
          samples.push(sample);
          await input.fill(sample);
          const saved = page.waitForResponse(r => r.request().method() === "PUT" && new URL(r.url()).pathname === `${vaultPath(c.id)}/${key.name}`);
          await page.getByRole("button", { name: "Save key", exact: true }).nth(n).click();
          expect((await saved).status()).toBe(204);
          await expect.poll(async () => (await input.inputValue()) === "").toBe(true);
          const rows = await vault(request, c.id);
          expect(JSON.stringify(rows).includes(sample)).toBe(false);
          const info = rows.find(r => r.name === key.name);
          assertKeys(info, ["name", "last4", "updated_at"]);
          expect(info!.last4).toBe(sample.slice(-4));
          expect((await page.content()).includes(sample)).toBe(false);
        }
      }
      await openTab(page, quote);
      const savedHtml = await page.content(), saved = JSON.stringify(await savedArea(request, quote));
      for (const key of samples) expect(savedHtml.includes(key) || saved.includes(key)).toBe(false);
      for (const [i, c] of connectors.entries()) {
        await openTab(page, quote);
        await panel(page).getByRole("button", { name: "Edit", exact: true }).nth(i).click();
        for (const entry of defs[c.preset!].keyFields) {
          const input = page.getByLabel(entry.label, { exact: true });
          const value = await input.inputValue();
          expect(samples.some(key => value.includes(key))).toBe(false);
        }
      }
    });

    test(at("DR-04 connector fields are picked, never typed"), async ({ page, request }) => {
      const quote = await seedQuote(request), hook = connector("web");
      await seedConnectors(request, quote, area([hook], {}));
      await openTab(page, quote);
      const editor = await editCell(page, "answer", hook.name);
      await editor.getByLabel("Event name", { exact: true }).fill("chosen");
      await pickField(page, "goal", QUESTION_LABELS.goal, { forbidTyping: true });
      await finishCell(page);
      await saveTab(page, quote);
      const [mapped] = (await savedArea(request, quote)).plan.find(r => r.moment === "answer")!.cells;
      const source = mapped!.fields[0]!.source;
      expect(source).toMatchObject({ template: expect.stringMatching(/^\{\{v:\w+\}\}$/) });
      expect("spans" in source && Object.values(source.spans)).toEqual([{ var: answer("goal") }]);
    });

    test(at("VA-05 variables insert into connector fields"), async ({ page, request }) => {
      const quote = await seedQuote(request), hook = connector("web");
      await seedConnectors(request, quote, area([hook], {}));
      await openTab(page, quote);
      const editor = await editCell(page, "email_given", hook.name);
      await editor.getByLabel("Event name", { exact: true }).fill("contact");
      await pickField(page, "recipient", QUESTION_LABELS.email);
      await finishCell(page);
      await saveTab(page, quote);
      await visit(page, quote);
      await enterAnswers(page, quote);
      expect((await receipts(request, "POST", pathOf(hook)))[0]!.body).toEqual({ recipient: email });
    });

    test(at("DN-08 the CMS's own quote analytics still see the dynamic quote"), async ({ page, request }) => {
      const quote = await seedQuote(request), hook = connector("web");
      await configure(request, quote, area([hook], { screen_seen: [cell(hook, "seen", [field("screen", "ready:m_screen_id")])] }));
      const native: Array<{ quote_id: string; event_type: string }> = [];
      page.on("request", r => {
        if (new URL(r.url()).pathname === "/lg/track" && r.method() === "POST") native.push(...r.postDataJSON().events);
      });
      await visit(page, quote);
      await enterAnswers(page, quote);
      await advance(page, quote);
      await receipts(request, "POST", pathOf(hook), 2);
      await expect.poll(() => native.filter(e => e.quote_id === quote.quotePublicId).map(e => e.event_type))
        .toEqual(expect.arrayContaining(["quote_view", "section_view", "section_continue"]));
    });

    test(at("EX-08 sections send moments to connectors"), async ({ page, request }) => {
      const quote = await seedQuote(request), hook = connector("web");
      const fields = [field("question", "ready:m_question_key"), field("answer", "ready:m_answer")];
      const contact = cell(hook, "on_contact", [fixed("cell", "on_contact"), ...fields], { rules: { screens: [quote.sectionA] } });
      const result = cell(hook, "on_result", [fixed("cell", "on_result"), ...fields], { rules: { screens: [quote.sectionB] } });
      await configure(request, quote, area([hook], { answer: [
        contact, result,
      ] }));
      const posts = eventPosts(page);
      await visit(page, quote);
      await screen(page, quote.sectionA).getByRole("radio", { name: GOAL_CHOICES[0].label, exact: true }).click();
      expect((await receipts(request, "POST", pathOf(hook))).map(r => r.body)).toEqual([{
        cell: "on_contact", question: QUESTION_KEYS.goal, answer: GOAL_CHOICES[0].value,
      }]);
      expect(posts.filter(p => p.envelope.moment === "answer").map(p => p.cells)).toEqual([[contact.key]]);
    });

    test(at("DC-02 add-on moments reach the app account"), async ({ page, request }) => {
      const quote = await seedQuote(request), app = connector("app_account"), loops = connector("loops");
      await configure(request, quote, area([app, loops], { email_given: [registerCell(app)], addon_accepted: [
        cell(app, "save_addon", [field("addOn", "ready:m_addon_id")], { op: "profile" }),
        cell(loops, "coachingPurchased", [field("email", answer("email"), "contact"), field("amount", "ready:m_amount", "event")]),
      ] }));
      await visit(page, quote);
      await enterAnswers(page, quote);
      await expect.poll(() => readyValue(page, "ready:account_email")).toBe(MOCK_ACCOUNT_EMAIL);
      await emit(page, "addon_accepted", { transaction_id: randomUUID(), addon_id: "coaching", addon_name: "Coach",
        amount: 7.5, currency: "USD", provider: "stripe", content_name: "coaching" }, { "ready:addon_name": "Coach", "ready:addon_amount": 7.5 });
      expect((await receipts(request, "PUT", PROFILE))[0]!.body.addOn).toBe("coaching");
      expect((await receipts(request, "POST", LOOPS))[0]!.body).toMatchObject({
        email, eventName: "coachingPurchased", eventProperties: { amount: 7.5 },
      });
    });

    test(at("FL-03 ad ids travel with every event"), async ({ page, request }) => {
      const quote = await seedQuote(request), hook = connector("web");
      const moments: DynMoment[] = ["quote_started", "screen_seen", "answer", "email_given", "purchase"];
      await configure(request, quote, area([hook], Object.fromEntries(moments.map(moment => [moment, [cell(hook, moment, [fact("id", "event_id")])]]))));
      await withAttribution(page);
      const posts = eventPosts(page);
      await visit(page, quote);
      await enterAnswers(page, quote);
      await advance(page, quote);
      const id = await purchase(page);
      await expect.poll(async () => (await journal(request)).some(r => r.path === pathOf(hook) && r.body.id === id)).toBe(true);
      await expect.poll(() => [...new Set(posts.map(p => p.envelope.moment))].sort()).toEqual([...moments].sort());
      for (const { envelope } of posts) {
        expect(envelope.quote_id).toBe(quote.quotePublicId);
        expect(envelope.props.attribution).toMatchObject(attribution);
      }
    });
  });
}
