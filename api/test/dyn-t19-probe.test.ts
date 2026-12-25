// A change made while a save still runs is not lost: it stays in its field, the page says it is unsaved, "Saved" does not
// cover it, leaving asks, and the next press stores it. Save is off while a save runs (X121, dyn-t13-save-off-while-saving);
// only the theme editor's own Save still takes a second press.
// The real pages in Chromium over a database in memory; the test holds the server's answer back.
import type { Locator, Route } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { startMedia, type Media, type Obj } from "./helpers/media-browser";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const WIDE = 180_000, API = "/api/admin/leadgen", QUOTE = "lgq_" + "61".padStart(26, "0");

describe.skipIf(!hasSqlite)("probe T19", () => {
  let media: Media, theme = "", hold: ((url: string) => boolean) | null = null, held: (() => void)[] = [], sent: string[] = [], lose = false, fail: ((url: string) => boolean) | null = null;
  const at = (selector: string) => media.page.locator(selector).first();
  const poll = <T>(read: () => T | Promise<T>, message?: string) => expect.poll(read, { timeout: 15_000, message });
  beforeAll(async () => {
    media = await startMedia();
    await media.page.route("**" + API + "/**", async (route: Route) => {
      const req = route.request(), path = new URL(req.url()).pathname;
      if (!["PUT", "PATCH"].includes(req.method())) return route.fallback();
      sent.push(path);
      if (fail?.(path)) { fail = null; return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Internal Server Error" }) }); }
      if (hold?.(path)) await new Promise<void>(go => { held.push(go); });
      if (lose) { await route.fetch(); return route.abort(); } // stored, but the answer gets lost
      return route.fallback();
    });
    const made = await media.request(API + "/themes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      name: "Late", roles: { brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#EDF4FB", card: "#FFFFFF", text: "#0F1F3D", success: "#4ADE80", error: "#E8604A" },
      typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 }, controls: { field_height: "large", button_size: "l", corners: "rounded" } }) });
    const body = await made.json() as Obj;
    expect(made.status, JSON.stringify(body)).toBeLessThan(300);
    theme = body.item?.id ?? body.id;
  }, WIDE);
  afterAll(async () => { await media?.stop(); });
  beforeEach(async () => { hold = null; lose = false; held.splice(0).forEach(go => go()); await media.page.goto("about:blank"); sent = []; });

  const answer = () => { hold = null; held.splice(0).forEach(go => go()); };
  /** What the browser asks the page before it leaves. */
  const asks = () => media.page.evaluate(() => !(globalThis as any).dispatchEvent(new (globalThis as any).Event("beforeunload", { cancelable: true })));
  const put = (field: Locator, value: string) => field.evaluate((el: any, text) => {
    el.value = text;
    for (const kind of ["input", "change"]) el.dispatchEvent(new el.ownerDocument.defaultView.Event(kind, { bubbles: true }));
  }, value);
  const click = (button: Locator) => button.evaluate((el: any) => el.click());

  interface Place { open(): Promise<void>; one: () => Locator; two: () => Locator; save: () => Locator; press?(): Promise<void>; url: RegExp; stored(): Promise<unknown[]> | unknown[]; says(): Promise<string>; unsaved: RegExp; done?(): Promise<void>; first(run: number): string; later: string; other: string }
  const themeRow = async () => ((await (await media.request(`${API}/themes/${theme}`, {})).json()) as Obj).item as Obj;
  const css = async () => ((await (await media.request(`${API}/looks/plan`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scope: "theme", targetId: theme }) })).json()) as Obj).customStyling;
  const row = (table: string, id: string) => media.db.prepare(`SELECT * FROM ${table} WHERE public_id = ?`).get(id) as Obj;
  const themePage = async (screen: string) => {
    await media.page.goto(`${media.origin}/admin/leadgen/themes?theme=${theme}&screen=${screen}`);
    await media.page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.screens);
  };
  const PLACES: Record<string, Place> = {
    "the funnel page's own Save": {
      open: async () => { await media.page.goto(`${media.origin}/admin/leadgen/quotes/${QUOTE}/edit`); await at("#lg-variant-save").waitFor(); },
      one: () => at('[data-frame-key="header.tagline"]'), two: () => at('[data-frame-key="header.secure_badge.text"]'),
      save: () => at("#lg-variant-save"), url: /\/frame$/, first: run => `Open ${run} days`, later: "Open at night", other: "Mind the gap",
      stored: () => [row("leadgen_funnels", FUNNEL).frame_config_json], unsaved: /Unsaved changes in Templates layout/,
      says: () => media.page.locator("#lg-quote-ok:visible, #lg-quote-error:visible").allInnerTexts().then(all => all.join(" ")),
    },
    "the section editor": {
      open: async () => { await media.page.goto(`${media.origin}/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`); await media.page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.studio); },
      one: () => at("#lg-section-headline"), two: () => at("#lg-section-subheadline"), save: () => at("#lg-section-save"),
      press: async () => {
        await click(at("#lg-section-save"));
        const all = at("[data-insp-save-all]");
        // A live funnel uses this section: the page asks first.
        await poll(async () => await all.isVisible() || sent.length > 0).toBe(true);
        if (await all.isVisible()) await click(all);
      },
      url: /\/sections\//, first: run => `Title ${run}`, later: "Later title", other: "Later subtitle",
      stored: () => { const s = row("leadgen_sections", SEC.a); return [s.headline_text, s.subheadline_text]; },
      says: async () => await at("[data-studio-dirty-indicator]").getAttribute("data-dirty") === "true" ? "Unsaved changes" : "",
      unsaved: /Unsaved changes/, done: async () => { await poll(() => at("[data-insp-save-status]").textContent()).toBe("Saved."); },
    },
    "the theme editor": {
      open: () => themePage("theme-popups"),
      one: () => at('[data-insp-control="theme-popups/pop-up-frame/width-on-desktop"] input'), two: () => at('[data-insp-control="theme-popups/pop-up-frame/backdrop-darkness"] input'),
      save: () => at("[data-insp-host-save]"), url: /\/themes\//, first: run => `41${run}`, later: "466", other: "37",
      stored: async () => { const popups = (await themeRow()).dyn?.popups; return [popups?.width_desktop, popups?.backdrop]; },
      says: async () => await at("[data-insp-host-status]").textContent() ?? "", unsaved: /^Unsaved changes/,
    },
    "the custom styling box": {
      open: async () => {
        await themePage("part-defaults");
        await at("[data-lg-custom-styling]").waitFor({ state: "attached" });
        await at("[data-lg-custom-styling]").evaluate((el: any) => { el.open = true; });
        await poll(() => at("[data-lg-custom-styling-save]").isEnabled()).toBe(true);
        // The tab it stands in, as a person opens it.
        for (const tab of await media.page.locator('[data-insp-entry="part-defaults"] [data-insp-tab-btn]').all()) {
          if (await at("[data-lg-custom-styling-text]").isVisible()) break;
          await click(tab);
        }
      },
      one: () => at("[data-lg-custom-styling-text]"), two: () => at("[data-lg-custom-styling-text]"), save: () => at("[data-lg-custom-styling-save]"),
      url: /\/themes\//, first: run => `.a{order:${run}}`, later: ".a{color:blue}", other: ".b{color:green}", stored: async () => [await css()],
      says: async () => await at("[data-lg-custom-styling-status]").textContent() ?? "", unsaved: /^Unsaved changes/,
    },
  };


  const place = PLACES["the funnel page's own Save"]!;
  const MARGIN = '[data-insp-control="theme-frame/background/content-area/side-margin-on-phones"] input', CORNERS = '[data-insp-control^="part-defaults/shapes/corners-exact"] input[type=number]';
  const screen = async (id: string, box: string) => { await media.page.evaluate(i => (globalThis as any).__LG_INSPECTOR__.screens.open(i), id); await poll(() => at(box).count()).toBe(1); await poll(() => at(box).isEnabled()).toBe(true); };
  const margin = async (v: string) => { await screen("theme-frame", MARGIN); await put(at(MARGIN), v); };
  const corners = async (v: string) => { await screen("part-defaults", CORNERS); await put(at(CORNERS), v); };
  const frame = () => row("leadgen_funnels", FUNNEL).frame_config_json as string ?? "";
  const tag = () => JSON.parse(frame() || "{}").header?.tagline;
  const px = (n: number) => new RegExp(":\"?" + n + "\\b").test(frame());
  const open = async () => { await place.open(); await media.page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.screens); };
  const host = () => at("[data-insp-host-save]");
  const settled = async () => { answer(); await poll(() => at("#lg-variant-save").isEnabled()).toBe(true); await media.page.waitForTimeout(800); };
  const line = async (n: string) => console.log("probe " + n + " | " + await place.says() + " | " + await at("[data-insp-host-status]").textContent() + " | " + frame() + " | " + sent.join(" "));

  it.each([1, 2])("3: both panels, both changed again while request %s runs", async n => {
    await open(); await put(place.one(), "A" + n); await margin("3" + n);
    let seen = 0; hold = () => ++seen === n;
    await click(place.save()); await poll(() => held.length).toBe(1);
    await put(place.one(), "B" + n); await margin("4" + n);
    await settled(); await line("3." + n);
    expect([tag(), px(30 + n), px(40 + n), await at(MARGIN).inputValue()]).toEqual(["A" + n, true, false, "4" + n]);
    expect(await place.says()).toMatch(/Unsaved changes in Page frame, Templates layout/);
    await click(place.save()); await poll(place.says).toMatch(/^Saved\./);
    expect([tag(), px(40 + n), await asks()]).toEqual(["B" + n, true, false]);
  }, WIDE);
  it("4: Save settings runs, Save pressed, changed again", async () => {
    await open(); await corners("11"); hold = () => true;
    await click(host()); await poll(() => held.length).toBe(1);
    await put(place.one(), "C1"); await click(place.save()); await put(place.one(), "C2");
    await settled(); await line("4");
    expect(tag()).toBe("C1"); expect(await place.says()).toMatch(/Unsaved changes in Templates layout/);
    await click(place.save()); await poll(place.says).toMatch(/^Saved\./); expect(tag()).toBe("C2");
  }, WIDE);
  it("5: both buttons, both panels", async () => {
    await open(); await put(place.one(), "D1"); await margin("51"); hold = () => true;
    await click(place.save()); await poll(() => held.length).toBe(1);
    await margin("52"); await click(host()); await margin("53");
    await settled(); await line("5");
    expect([tag(), px(52), px(53), await at(MARGIN).inputValue(), await asks()]).toEqual(["D1", true, false, "53", true]);
    await click(place.save()); await poll(place.says).toMatch(/^Saved\./); expect([tag(), px(53)]).toEqual(["D1", true]);
  }, WIDE);
  it("5b: Save settings pressed before the layout's turn", async () => {
    await open(); await corners("21"); await put(place.one(), "E1"); await margin("61"); hold = () => true;
    await click(place.save()); await poll(() => held.length).toBe(1);
    await margin("62"); await click(host()); await margin("63");
    await settled(); await line("5b");
    expect([tag(), px(62), px(63), await at(MARGIN).inputValue()]).toEqual(["E1", true, false, "63"]);
  }, WIDE);
  it("7: the layout refused", async () => {
    await open(); await corners("22"); await put(place.one(), "F1"); await margin("71"); fail = p => p.endsWith("/frame");
    await click(place.save()); await settled(); await line("7");
    expect(await place.says()).toMatch(/Unsaved changes in Page frame, Templates layout/);
    await click(place.save()); await poll(place.says).toMatch(/^Saved\./); expect([tag(), px(71)]).toEqual(["F1", true]);
  }, WIDE);
  it("half filled while the first request runs", async () => {
    await open(); await corners("23"); await put(place.one(), "G1"); hold = () => true;
    await click(place.save()); await poll(() => held.length).toBe(1);
    // A group of the screen settings that can't be read, as a half-filled row is (full-u3-screens-b does it so).
    const broke = await media.page.evaluate(() => {
      const w = globalThis as any, groups = w.__LG_STUDIO_DYN__._groups, name = "theme_header_tagline";
      if (!groups[name]) return Object.keys(groups).join();
      groups[name].collect = () => { throw new Error("Choose a screen first."); };
      w.__LG_INSPECTOR__.screens.open("theme-header");
      return "";
    });
    expect(broke).toBe("");
    const count = '[data-insp-control^="theme-header/extras/tagline"] input, [data-insp-control^="theme-header/extras/tagline"] textarea, [data-insp-control^="theme-header/extras/tagline"] select';
    await poll(() => at(count).count(), String(await media.page.evaluate(() => [...(globalThis as any).document.querySelectorAll('[data-insp-control^="theme-header/"]')].map((e: any) => e.dataset.inspControl).join()))).toBe(1);
    await at(count).evaluate((el: any) => { for (const kind of ["input", "change"]) el.dispatchEvent(new el.ownerDocument.defaultView.Event(kind, { bubbles: true })); el.click(); });
    await media.page.evaluate(() => { const i = (globalThis as any).__LG_INSPECTOR__; console.log(i.unread().length); });
    console.log("half unread " + JSON.stringify(await media.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.unread())));
    await settled(); await line("half");
    expect(tag()).toBe("G1"); expect(await place.says()).toMatch(/Unsaved/);
  }, WIDE);
  it("6: a version's own colour while an earlier request runs", async () => {
    const version = "lgn_" + "62".padStart(26, "0");
    media.db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp, status) VALUES (62, ?, 61, 'B', 0, 'active')").run(version);
    const own = () => Object.keys(JSON.parse(row("leadgen_funnel_variants", version).frame_overrides_json ?? "{}").theme?.palette ?? {}).sort();
    const pick = (role: string) => click(at(`[data-role-pick="error"][data-role-pick-for="palette.${role}"]`));
    await media.page.goto(`${media.origin}/admin/leadgen/quotes/${QUOTE}/edit?variant=${version}`);
    await media.page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.screens);
    await at('[data-override-group="theme"][value="override"]').evaluate((el: any) => { el.checked = true; el.dispatchEvent(new el.ownerDocument.defaultView.Event("change", { bubbles: true })); });
    await corners("24"); await pick("accent"); hold = () => true;
    await click(place.save()); await poll(() => held.length).toBe(1);
    await pick("page_background"); await settled(); await line("6");
    expect(own()).toEqual(["accent"]); expect(await place.says()).toMatch(/Unsaved changes in Variant/);
    await click(place.save()); await poll(place.says).toMatch(/^Saved\./); expect(own()).toEqual(["accent", "page_background"]);
  }, WIDE);
});
