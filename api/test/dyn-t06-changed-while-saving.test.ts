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

describe.skipIf(!hasSqlite)("changed while a save runs", () => {
  let media: Media, theme = "", hold: ((url: string) => boolean) | null = null, held: (() => void)[] = [], sent: string[] = [], lose = false;
  const at = (selector: string) => media.page.locator(selector).first();
  const poll = <T>(read: () => T | Promise<T>, message?: string) => expect.poll(read, { timeout: 15_000, message });
  beforeAll(async () => {
    media = await startMedia();
    await media.page.route("**" + API + "/**", async (route: Route) => {
      const req = route.request(), path = new URL(req.url()).pathname;
      if (!["PUT", "PATCH"].includes(req.method())) return route.fallback();
      sent.push(path);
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
      stored: () => [row("leadgen_funnels", FUNNEL).frame_config_json], unsaved: /Unsaved changes in Templates\./,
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

  describe.each(Object.entries(PLACES))("%s", (name, place) => {
    const press = () => place.press ? place.press() : click(place.save());
    const has = async (value: string) => JSON.stringify(await place.stored()).toLowerCase().includes(value.toLowerCase());
    async function saving(run: number): Promise<string> {
      const first = place.first(run); // another one per case: what is stored already is no change
      await place.open();
      expect(await asks(), "nothing changed yet").toBe(false);
      await put(place.one(), first);
      expect(await asks(), "a change is there").toBe(true);
      hold = url => place.url.test(url);
      await press();
      await poll(() => held.length, "the save is on its way").toBe(1);
      expect(await asks(), "the save runs").toBe(true);
      return first;
    }
    it.each(["the same", "another"])("%s field: kept, named as unsaved, and stored by the next press", async which => {
      const same = which === "the same", first = await saving(same ? 3 : 4), field = same ? place.one : place.two, value = same ? place.later : place.other + (name.includes("box") ? first : "");
      await put(field(), value);
      answer();
      await poll(place.says).toMatch(place.unsaved);
      expect(await has(first)).toBe(true);
      expect(await has(value), "not stored yet").toBe(false);
      expect((await field().inputValue()).toLowerCase()).toBe(value.toLowerCase());
      expect(await asks()).toBe(true);
      sent = [];
      await poll(() => place.save().isEnabled()).toBe(true);
      await press();
      await poll(() => has(value)).toBe(true);
      if (place.done) await place.done(); else await poll(place.says).toMatch(/^Saved\./);
      await poll(asks).toBe(false);
      expect(media.errors).toEqual([]);
    }, WIDE);

    if (name === "the theme editor") it("Save pressed again while the first runs: both are stored, and there after a reload", async () => {
      const first = await saving(5), box = name.includes("box");
      // The case before may have stored the other field's value: a new one.
      const both = box ? first + place.other : place.other === "37" ? "38" : place.other + " now";
      await put(place.two(), both);
      expect(await place.save().isEnabled(), "Save can be pressed").toBe(true);
      await click(place.save());
      await new Promise(done => setTimeout(done, 300));
      sent = [];
      answer();
      if (place.press) {
        const all = at("[data-insp-save-all]");
        await poll(async () => await all.isVisible() || sent.length > 0).toBe(true);
        if (await all.isVisible()) await click(all);
      }
      await poll(async () => await has(first) && await has(both)).toBe(true);
      if (place.done) await place.done(); else await poll(place.says).toMatch(/^Saved\./);
      await poll(asks).toBe(false);
      await place.open();
      await poll(async () => (await place.two().inputValue()).toLowerCase()).toBe(both.toLowerCase());
    }, WIDE);
  });

  it("the funnel page: text still being typed when the save is answered is named, and kept", async () => {
    const place = PLACES["the funnel page's own Save"]!, field = place.one();
    await place.open();
    await put(field, "Open 7 days");
    hold = url => place.url.test(url);
    await click(place.save());
    await poll(() => held.length).toBe(1);
    // As the keyboard does it: the box hasn't been left yet.
    await field.evaluate((el: any) => { el.value = "Open 7 nights"; el.dispatchEvent(new el.ownerDocument.defaultView.Event("input", { bubbles: true })); });
    answer();
    await poll(place.says).toMatch(/Unsaved changes in the field you are typing in/);
    expect([await field.inputValue(), await asks()]).toEqual(["Open 7 nights", true]);
    await put(field, "Open 7 nights");
    await click(place.save());
    await poll(place.says).toMatch(/^Saved\./);
    expect(row("leadgen_funnels", FUNNEL).frame_config_json).toContain("Open 7 nights");
    expect(await asks()).toBe(false);
  }, WIDE);

  it.each(["the same", "another"])("the funnel page's Themes tab saves by itself: %s setting changed while it does", async which => {
    await PLACES["the funnel page's own Save"]!.open();
    const box = (n: number) => media.page.locator("#lg-theme-rail select[data-theme-key]").nth(n);
    const keys = await Promise.all([0, 1].map(n => box(n).getAttribute("data-theme-key"))) as string[];
    const choices = await Promise.all([0, 1].map(n => box(n).locator("option").evaluateAll(all => all.map(el => (el as any).value).filter(Boolean))));
    const stored = (n: number) => keys[n]!.split(".").reduce((at: any, key) => at?.[key], JSON.parse(row("leadgen_funnels", FUNNEL).theme_json ?? "{}"));
    const first = choices[0]!.find(value => value !== stored(0))!, n = which === "the same" ? 0 : 1;
    const later = choices[n]!.find(value => value !== stored(n) && (n === 1 || value !== first))!;
    hold = url => url.endsWith("/theme");
    await put(box(0), first);
    await poll(() => held.length).toBe(1);
    await put(box(n), later);
    await new Promise(done => setTimeout(done, 800));
    expect(await asks()).toBe(true);
    held.shift()!(); // the first is answered, the later one still waits
    await poll(() => stored(0)).toBe(first);
    await poll(() => held.length).toBe(1);
    expect(await asks(), "the later change isn't stored yet").toBe(true);
    answer();
    await poll(() => [stored(0), stored(n)]).toEqual([n ? first : later, later]);
    await poll(asks).toBe(false);
  }, WIDE);

  it("the funnel page's Save, a colour of the theme changed while the first one is saved", async () => {
    const place = PLACES["the funnel page's own Save"]!;
    const pick = (role: string, value: string) => click(at(`[data-role-pick="${value}"][data-role-pick-for="palette.${role}"]`));
    const palette = () => JSON.parse(row("leadgen_funnels", FUNNEL).theme_json ?? "{}").palette ?? {};
    // T325.2 also saves palette edits automatically after 350 ms. Exercise
    // both top-bar presses before that timer can store the second colour.
    const clock = media.page.clock;
    const now = Date.now();
    await clock.install({ time: now });
    await place.open();
    await clock.pauseAt(now + 60_000);
    try {
      await pick("accent", "error");
      hold = url => url.endsWith("/theme");
      await click(place.save());
      await poll(() => held.length).toBe(1);
      await pick("page_background", "error");
      answer();
      await poll(place.says).toMatch(/Unsaved changes in Themes\./);
      expect([palette().accent, palette().page_background === palette().accent, await asks()]).toEqual([expect.anything(), false, true]);
      await click(place.save());
      await poll(place.says).toMatch(/^Saved\./);
      expect(palette().page_background).toEqual(palette().accent);
      expect(await asks()).toBe(false);
    } finally {
      await clock.resume();
    }
  }, WIDE);

  it("the funnel page's Save, a version's own colour changed while it is saved", async () => {
    const place = PLACES["the funnel page's own Save"]!;
    const version = "lgn_" + "62".padStart(26, "0"); // beside the version visitors get
    media.db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp, status) VALUES (62, ?, 61, 'B', 0, 'active')").run(version);
    const own = () => JSON.parse(row("leadgen_funnel_variants", version).frame_overrides_json ?? "{}").theme?.palette ?? {};
    const pick = (role: string) => click(at(`[data-role-pick="error"][data-role-pick-for="palette.${role}"]`));
    await media.page.goto(`${media.origin}/admin/leadgen/quotes/${QUOTE}/edit?variant=${version}`);
    await at('[data-override-group="theme"][value="override"]').evaluate((el: any) => { el.checked = true; el.dispatchEvent(new el.ownerDocument.defaultView.Event("change", { bubbles: true })); });
    await pick("accent");
    hold = url => url.includes("/variants/");
    await click(place.save());
    await poll(() => held.length).toBe(1);
    await pick("page_background");
    answer();
    await poll(place.says).toMatch(/Unsaved changes in Themes\./);
    expect(Object.keys(own())).toEqual(["accent"]);
    expect(await asks()).toBe(true);
    await click(place.save());
    await poll(place.says).toMatch(/^Saved\./);
    expect(Object.keys(own()).sort()).toEqual(["accent", "page_background"]);
    expect(await asks()).toBe(false);
  }, WIDE);

  it("the Themes page: its Save pressed while the custom styling is saved waits for it, and both are stored", async () => {
    const box = PLACES["the custom styling box"]!, page = PLACES["the theme editor"]!;
    await box.open();
    await put(box.one(), ".c{order:9}");
    hold = url => box.url.test(url);
    await click(box.save());
    await poll(() => held.length).toBe(1);
    await media.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.screens.open("theme-popups"));
    await put(page.one(), "477");
    await click(page.save());
    await new Promise(done => setTimeout(done, 500));
    expect(held.length, "one save at a time").toBe(1);
    answer();
    await poll(async () => [await css(), (await themeRow()).dyn?.popups?.width_desktop]).toEqual([".c{order:9}", 477]);
    await poll(asks).toBe(false);
  }, WIDE);

  // Save pressed again while the first runs is not remembered (X121). Mouse and keyboard, as a person does it; `force`: the
  // mouse presses the button also when it is off.
  describe("a second press on Save", () => {
    const type = async (field: Locator, text: string) => { await field.click(); await media.page.keyboard.press("End"); await media.page.keyboard.type(text); };
    const quiet = () => new Promise(done => setTimeout(done, 1200));
    const focused = (field: Locator) => field.evaluate((el: any) => el.ownerDocument.activeElement === el);
    const question = () => at("[data-insp-save-all]").isVisible();

    async function twoSectionSaves(mark: string) {
      const place = PLACES["the section editor"]!;
      await place.open();
      await type(place.one(), " " + mark);
      hold = url => place.url.test(url);
      await place.save().click();
      await poll(question, "a live funnel uses it: the page asks").toBe(true);
      await at("[data-insp-save-all]").click();
      await poll(() => held.length).toBe(1);
      await type(place.two(), " " + mark);
      await place.save().click({ force: true });
      sent = [];
      return place;
    }
    it("section editor: typing on, no question comes, the focus stays and nothing half-written is sent", async () => {
      const place = await twoSectionSaves("more");
      await type(place.one(), " and ha");
      answer();
      await poll(place.says).toMatch(place.unsaved);
      await poll(() => place.save().isEnabled()).toBe(true);
      await quiet();
      expect([await question(), await focused(place.one())]).toEqual([false, true]);
      await media.page.keyboard.press("Space");
      await media.page.keyboard.type("lf");
      await quiet();
      expect(sent).toEqual([]);
      expect(await place.one().inputValue()).toMatch(/ more and ha lf$/);
      expect(JSON.stringify(place.stored())).not.toMatch(/and ha/);
      expect(await asks()).toBe(true);
      await place.press!();
      await poll(() => JSON.stringify(place.stored())).toMatch(/ more and ha lf.* more/);
      await place.done!();
    }, WIDE);

    async function twoFunnelSaves(run: number) {
      const place = PLACES["the funnel page's own Save"]!;
      await place.open();
      await put(place.one(), `First ${run}`);
      hold = url => place.url.test(url);
      await place.save().click();
      await poll(() => held.length).toBe(1);
      await put(place.two(), `Second ${run}`);
      await place.save().click({ force: true });
      return place;
    }
    const frame = (id: string) => String(row("leadgen_funnels", id).frame_config_json);
    it("funnel page: another field changed after it: nothing goes by itself", async () => {
      const place = await twoFunnelSaves(1);
      await put(place.one(), "Third 1");
      sent = [];
      answer();
      await poll(place.says).toMatch(place.unsaved);
      await quiet();
      expect([sent, await place.save().isEnabled(), await asks()]).toEqual([[], true, true]);
      expect(frame(FUNNEL)).toContain("First 1");
      expect(frame(FUNNEL)).not.toMatch(/Second 1|Third 1/);
      await place.save().click();
      await poll(place.says).toMatch(/^Saved\./);
      expect(frame(FUNNEL)).toMatch(/Third 1.*Second 1|Second 1.*Third 1/);
    }, WIDE);
    it("funnel page: another funnel picked before the answer: nothing is written there, and no 'Saved.' for the lost change", async () => {
      const other = "lgf_" + "62".padStart(26, "0");
      media.db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (62, ?, 61, 'Other one', 'active')").run(other);
      media.db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp, status) VALUES (63, ?, 62, 'A', 10000, 'active')").run("lgn_" + "63".padStart(26, "0"));
      const before = frame(other), place = await twoFunnelSaves(2);
      sent = [];
      const pickOther = () => at("#lg-tpl-target-select").evaluate((el: any, id) => {
        el.value = id;
        el.dispatchEvent(new el.ownerDocument.defaultView.Event("change", { bubbles: true }));
      }, other);
      // T125 restores the current selection. T325.2 offers Leave or Stay.
      await pickOther();
      expect(await at("#lg-tpl-target-select").inputValue()).toBe(FUNNEL);
      const question = media.page.getByRole("dialog", {name:"Leave without saving?", exact:true});
      expect(await question.innerText()).toContain("Your changes here are not saved.");
      await question.getByRole("button", {name:"Stay", exact:true}).click();
      await quiet();
      answer();
      await poll(place.says).toMatch(place.unsaved);
      await quiet();
      expect(await place.says()).toMatch(place.unsaved);
      expect(await at("#lg-tpl-target-select").inputValue()).toBe(FUNNEL);
      expect([sent, frame(other)]).toEqual([[], before]);
      expect(frame(FUNNEL)).not.toContain("Second 2");
      expect(await place.two().inputValue()).toBe("Second 2");
      await place.save().click();
      await poll(place.says).toMatch(/^Saved\./);
      expect(frame(FUNNEL)).toMatch(/First 2.*Second 2|Second 2.*First 2/);
      await pickOther();
      await poll(() => at("#lg-tpl-target-select").inputValue()).toBe(other);
      expect(frame(other)).toBe(before);
    }, WIDE);
    it("funnel page: typing in a tab with its own Save is not named by this Save", async () => {
      const place = PLACES["the funnel page's own Save"]!;
      await place.open();
      await put(place.one(), "First 3");
      hold = url => place.url.test(url);
      await place.save().click();
      await poll(() => held.length).toBe(1);
      await media.page.locator('[data-panel^="dyn-"]').first().evaluate((el: any) => { el.dispatchEvent(new el.ownerDocument.defaultView.Event("input", { bubbles: true })); });
      answer();
      await poll(place.says).toMatch(/^Saved\./);
    }, WIDE);

    it("custom styling: what was typed while a save runs stays unsaved", async () => {
      const place = PLACES["the custom styling box"]!;
      await place.open();
      await place.one().fill(".p{order:1}");
      hold = url => place.url.test(url);
      await place.save().click();
      await poll(() => held.length).toBe(1);
      await type(place.one(), ".q{order:2}");
      await type(place.one(), ".r{ord");
      answer();
      await poll(css).toBe(".p{order:1}");
      await poll(place.says).toMatch(place.unsaved);
      await quiet();
      expect(await css()).toBe(".p{order:1}");
      expect([await place.one().inputValue(), await focused(place.one()), await place.save().isEnabled(), await asks()]).toEqual([".p{order:1}.q{order:2}.r{ord", true, true, true]);
    }, WIDE);
    it("custom styling: after a lost answer it counts as unsaved until one comes, also with the old text back", async () => {
      const place = PLACES["the custom styling box"]!;
      await place.open();
      const old = await place.one().inputValue();
      await place.one().fill(".lost{order:1}");
      lose = true;
      await place.save().click();
      await poll(() => place.save().isEnabled()).toBe(true);
      await poll(css).toBe(".lost{order:1}");
      lose = false;
      await place.one().fill(old);
      expect([await asks(), await place.says()]).toEqual([true, expect.stringMatching(place.unsaved)]);
      await place.save().click();
      await poll(place.says).toMatch(/^Saved\./);
      expect([(await css()) ?? "", await asks()]).toEqual([old, false]);
    }, WIDE);
  });
});
