// B7-5 · Part defaults / Buttons and Cards / Background. Read the committed
// funnel after the real PUT, including the interval before a batch rolls back.
import { describe, expect, it, onTestFinished } from "vitest";
import { chromium, type Browser } from "playwright";
import { parse } from "postcss";
import { todayRenderer } from "./helpers/dyn-look-base";
import admin from "../src/admin/router";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { saveLooks, type LookSaveRequest } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const theme = {
  id: "thm_x", name: "Sample",
  roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const button = { group: "button_defaults", role: "button", other: { card_defaults: { padding_px: 16 } } };
const card = { group: "card_defaults", role: "column", other: { button_defaults: { padding_px: 16 } } };
const target = { scope: "funnel", targetId: FUNNEL } as const;

function funnel(initial: object, savedTheme = theme) {
  const db = seed();
  onTestFinished(() => db.close());
  const { store, kv } = makeKvStub();
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: savedTheme }));
  const bindings = { ...env(db), CACHE: kv };
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify(initial), FUNNEL);
  function read() {
    const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string };
    return row.theme_json;
  }
  async function panel(role: string, changes: Record<string, string | null>) {
    const headers = { Accept: "application/json", "Content-Type": "application/json" };
    const plan = await admin.request("/api/admin/leadgen/looks/plan", {
      method: "POST", headers, body: JSON.stringify({ ...target, role, changes }),
    }, bindings);
    expect(plan.ok, read()).toBe(true);
    const { requests, refused } = await plan.json() as { requests: LookSaveRequest[]; refused?: unknown[] };
    expect(refused ?? []).toEqual([]);
    for (const request of requests) {
      const response = await admin.request(request.url, {
        method: request.method, headers: { ...headers, ...request.headers }, body: JSON.stringify(request.body),
      }, bindings);
      if (!response.ok) throw new Error(`${response.status} ${await response.text()} stored ${read()}`);
    }
    return read();
  }
  return { db, bindings, read, panel };
}

function editor(saved: boolean, part = button as typeof button | typeof card, padding = false) {
  const unchanged = { ...(saved ? { theme_id: theme.id } : { version: 1 }), ...part.other, engine: "dyn" };
  const rest = padding ? { padding_px: 12 } : {};
  const initial = { ...unchanged, [part.group]: { background_role: "accent", ...rest } };
  const { bindings, read, panel } = funnel(initial);
  const colour = { ...target, role: part.role, changes: { "box.fill.colour": "accent" } };
  const headline = { ...target, role: "headline", changes: { "text.size": 33 } };
  async function save(refuseSecond = false) {
    let opened: string | null = null;
    let during: string | undefined;
    let refusal: number | undefined;
    const result = await saveLooks(refuseSecond ? [colour, headline] : [colour], {
      ...target, admin: ADMIN, async fetch(url, init) {
        const { pathname, search } = new URL(url);
        const send = (options: RequestInit) => admin.request(pathname + search, options, bindings);
        if (pathname.endsWith("/theme") && init.method === "PUT" && JSON.parse(String(init.body)).looks?.headline) {
          during = read();
          if (!opened) throw new Error("Missing theme revision");
          const headers = new Headers(init.headers);
          headers.set("If-Match", opened);
          const response = await send({ ...init, headers });
          refusal = response.status;
          return response;
        }
        const response = await send(init);
        if (pathname.endsWith("/theme") && init.method === "GET") opened ??= response.headers.get("ETag");
        return response;
      },
    });
    if (refuseSecond) {
      expect(refusal).toBe(412);
      expect(result.ok).toBe(false);
      expect(JSON.parse(read())).toStrictEqual(initial);
      return during!;
    }
    expect(result).toMatchObject({ ok: true, refused: [] });
    return read();
  }
  function check(raw: string) {
    const record = JSON.parse(raw);
    const expected = { ...unchanged, looks: { [part.role]: colour.changes } };
    // Inline themes may retain an empty object. A reference cannot.
    const keep = padding || (!saved && Object.hasOwn(record, part.group));
    expect(record, raw).toStrictEqual(keep ? { ...expected, [part.group]: rest } : expected);
    for (const [key, value] of Object.entries(unchanged)) {
      expect(JSON.stringify(record[key])).toBe(JSON.stringify(value));
    }
  }
  return { save, check, panel: () => panel(part.role, colour.changes) };
}

describe.each(["saved", "inline"])("B7-5 · %s theme", kind => {
  const saved = kind === "saved";
  it("clears the last button background", async () => {
    const e = editor(saved);
    e.check(await e.save());
  });
  it("clears only the background beside button padding", async () => {
    const e = editor(saved, button, true);
    e.check(await e.save());
  });
  // S0, 24 Dec (REQUESTS 3264): the colour of the frame's box (Column) and the background of the question card are two
  // things. Each has its own save, neither clears the other, and both are drawn, in whichever order they were set.
  // Frame "Card": on a phone it shows no card at all, with or without a colour on the box, so there only the box is seen.
  it.each(["card first", "box first"])("keeps the card's background and the box's colour apart, %s", async order => {
    const unchanged = { ...(saved ? { theme_id: theme.id } : { version: 1 }), ...card.other, engine: "dyn" };
    const e = visitorFunnel(unchanged);
    e.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?").run(JSON.stringify({ version: 1, template: "centered", section_slot: { card: "card" } }));
    const box = { "box.fill.colour": "#123456" }, none = "rgba(0, 0, 0, 0)", accent = saved ? "rgb(85, 102, 136)" : "rgb(232, 93, 38)", blue = "rgb(18, 52, 86)";
    const drawn = async () => [await drawnColours(await e.page(), 390), await drawnColours(await e.page(), 1280)];
    const cardBackground = async () => {
      const stored = JSON.parse(e.read());
      const response = await admin.request(`/api/admin/leadgen/funnels/${FUNNEL}/theme`, { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme_json: { ...(saved ? { theme_id: theme.id } : { version: 1 }), ...card.other, card_defaults: { background_role: "accent" } } }) }, e.bindings);
      expect(response.status, await response.text()).toBe(200);
      expect(JSON.parse(e.read()).looks, "the card's save leaves the box's colour").toEqual(saved ? stored.looks : { ...stored.looks, question_card: { "box.fill.colour": "accent" } });
    };
    const steps = [cardBackground, () => e.panel("column", box)];
    const cardFirst = order === "card first";
    if (!cardFirst) steps.reverse();
    await steps[0]!();
    // Alone, each draws as before: a box with a colour still shows through a card without a background of its own (X41).
    expect(await drawn(), "after the first").toEqual(cardFirst ? [{ card: none, box: none }, { card: accent, box: none }] : [{ card: none, box: blue }, { card: none, box: blue }]);
    await steps[1]!();
    expect(JSON.parse(e.read())).toStrictEqual(saved ? { ...unchanged, card_defaults: { background_role: "accent" }, looks: { column: box } } : { ...unchanged, card_defaults: {}, looks: { column: box, question_card: { "box.fill.colour": "accent" } } });
    expect(await drawn(), "both").toEqual([{ card: none, box: blue }, { card: accent, box: blue }]);
  });
  it("keeps the same bytes on a second save", async () => {
    const e = editor(saved);
    const first = await e.save();
    expect(await e.save()).toBe(first);
    e.check(first);
  });
  it("restores the exact original after a later refusal", async () => {
    const e = editor(saved);
    e.check(await e.save(true));
  });
});

describe("B7-5 · saved theme via the look panel", () => {
  it("removes only an emptied button group and keeps padding when present", async () => {
    const padded = editor(true, button, true);
    padded.check(await padded.panel());
    const empty = editor(true);
    empty.check(await empty.panel());
  });

  // Pop-up frame / Panel colour belongs to the funnel's own dyn beside theme_id.
  it.each([false, true])("clears the pop-up panel colour with sibling shape = %s", async withShape => {
    const unchanged = { theme_id: theme.id, engine: "dyn", ...button.other };
    const changes = { "box.fill.colour": "#336699" };
    const sibling = withShape ? { shape: "sheet" } : {};
    const e = funnel({ ...unchanged, dyn: { popups: { panel_colour: "#336699", ...sibling } } });
    const raw = await e.panel("popup", changes);
    expect(JSON.parse(raw), raw).toStrictEqual({
      ...unchanged, looks: { popup: changes }, ...(withShape && { dyn: { popups: sibling } }),
    });
  });
});

// Part defaults / Buttons / Background. Render the committed funnel with its saved theme.
function visitorFunnel(initial: object) {
  const savedTheme = { ...theme, button_defaults: { background_role: "accent", padding_px: 8 } };
  const e = funnel(initial, savedTheme);
  const next = { id: "next", question_id: "next", type: "ContinueButton", props: { label: "Next" } };
  e.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components: [next] }), SEC.a);
  return { ...e, page: () => pageOf(e) };
}
async function pageOf(e: ReturnType<typeof funnel>) {
  const visitor = await todayRenderer();
  const row = e.db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as {
    id: number; quote_id: number; theme_json: string;
  };
  const variant = e.db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ?").get(row.id);
  const site = { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id };
  const input = await visitor.resolve(e.bindings.DB, site, row, variant);
  return visitor.page(input, await getThemeRecord(e.bindings.CACHE, JSON.parse(row.theme_json).theme_id));
}

// Read the primary button rule and Continue's background fallback from the visitor styles.
function buttonStyle(html: string) {
  const tag = html.match(/<button [^>]*data-question-id="next"[^>]*>/)?.[0];
  expect(tag).toContain('class="lg-btn lg-continue"');
  expect(tag).not.toMatch(/background:|padding:|--lg-btn-bg:/);
  const css = parse(Array.from(html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g), m => m[1]).join("\n"));
  const style: Record<string, string> = {};
  css.walkRules(/\[data-funnel-design="default-funnel"\] \.lg-(btn|continue)$/, rule => {
    rule.walkDecls(/^(background|padding)$/, decl => {
      const key = rule.selector.endsWith(".lg-continue") ? "continue" : decl.prop;
      style[key] = decl.value;
    });
  });
  return style;
}

/** One page at one width; every outside address is blocked. */
async function openPage(browser: Browser, html: string, width: number) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.route("**/*", route => new URL(route.request().url()).pathname === "/" ? route.fulfill({ contentType: "text/html", body: html }) : route.abort());
  await page.goto("https://sample.invalid/");
  return page;
}

/** The colours a visitor sees: the question card, and the frame's box behind it. */
async function drawnColours(html: string, width: number) {
  const browser = await chromium.launch();
  try {
    const page = await openPage(browser, html, width);
    const colour = (selector: string) => page.locator(selector).first().evaluate(el => (globalThis as any).getComputedStyle(el).backgroundColor as string);
    return { card: await colour(".lg-question-card"), box: await colour('[data-frame-region="section_slot"]') };
  } finally { await browser.close(); }
}

// S0, 24 Dec (REQUESTS 3361): the saved theme of a live funnel holds card values: the theme's card colour, no border, large
// corners, no shadow. A colour on the funnel's box must not touch such a card.
it("a saved theme's own card stays as it is when the funnel's box gets a colour", async () => {
  const cards = { background_role: "card_background", border_width_px: 0, radius: "lg", shadow: "none" };
  const e = funnel({ theme_id: theme.id, engine: "dyn" }, { ...theme, card_defaults: cards } as typeof theme);
  e.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?").run(JSON.stringify({ version: 1, template: "centered", section_slot: { card: "card" } }));
  const drawn = async (width: number) => {
    const html = await pageOf(e), browser = await chromium.launch();
    try {
      const page = await openPage(browser, html, width);
      const style = (selector: string, names: string[]) => page.locator(selector).first().evaluate((el, all) => {
        const css = (globalThis as any).getComputedStyle(el);
        return Object.fromEntries(all.map(name => [name, css.getPropertyValue(name) as string]));
      }, names);
      return { card: await style(".lg-question-card", ["background-color", "border-top-width", "border-top-left-radius", "box-shadow", "padding-top", "color"]),
        box: await style('[data-frame-region="section_slot"]', ["background-color"]) };
    } finally { await browser.close(); }
  };
  const phone = await drawn(390), desktop = await drawn(1280);
  expect(desktop.card).toMatchObject({ "background-color": "rgb(238, 238, 238)", "border-top-width": "0px", "border-top-left-radius": "14px", "box-shadow": "none" });
  await e.panel("column", { "box.fill.colour": "#123456" });
  const box = { "background-color": "rgb(18, 52, 86)" };
  expect(await drawn(390)).toEqual({ card: phone.card, box });
  expect(await drawn(1280)).toEqual({ card: desktop.card, box });
});

describe.each(["saveLooks", "plan"])("B7 · clear through %s", route => {
  it.each([false, true])("inherits the saved background with own padding = %s", async padded => {
    const ref = { theme_id: theme.id, engine: "dyn" };
    const padding = padded ? { padding_px: 12 } : {};
    const expected = { ...ref, ...(padded && { button_defaults: padding }) };
    const control = visitorFunnel(expected);
    // The theme PUT advances the variant once. Compare complete pages at the same revision.
    control.db.prepare("UPDATE leadgen_funnel_variants SET content_version = content_version + 1").run();
    const e = visitorFunnel({ ...ref, button_defaults: { background_role: "brand_primary", ...padding } });
    const before = await e.page();
    const changes = { "box.fill.colour": null };
    if (route === "plan") {
      await e.panel("button", changes);
    } else {
      const result = await saveLooks([{ ...target, role: "button", changes }], {
        ...target, admin: ADMIN, async fetch(url, init) {
          const { pathname, search } = new URL(url);
          return admin.request(pathname + search, init, e.bindings);
        },
      });
      expect(result).toMatchObject({ ok: true, refused: [] });
    }
    const after = await e.page();
    const reference = await control.page();
    const pad = padded ? "12px 12px" : "8px 8px";
    expect(buttonStyle(before)).toEqual({ background: "#357", continue: "var(--lg-btn-bg, #357)", padding: pad });
    const inherited = { background: "#568", continue: "var(--lg-btn-bg, #568)", padding: pad };
    expect(buttonStyle(reference)).toEqual(inherited);
    expect.soft(buttonStyle(after)).toEqual(inherited);
    expect.soft(JSON.parse(e.read())).toStrictEqual(expected);
    expect(after === reference, "visitor page matches the funnel without a background override").toBe(true);
  });
});
