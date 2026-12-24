// Own saves of the settings that stand on no part: the theme's panels, the part defaults, the settings of a screen, and those settings of the
// pop-up, the exit offer, the answer message and the account form that are stored on a screen, the funnel or the theme.
import type { Locator, Page, Response } from "playwright";
import { loadRedirectLook, renderRedirectScreen } from "../../../src/public/leadgen/redirect/screen";
import { REDIRECT_PAGE_SCRIPT } from "../../../src/public/leadgen/redirect/page-script";
import { MAP_ROWS, type MapRow } from "../../../src/public/leadgen/look/map/index";
import { ownedPaths } from "../dyn-look-behaviour-probe";
import { filled, find, nodes, parse, plainPart, pressesOf, put, valuesOf, type Captures, type Obj, type OnScreen, type OwnFamily, type OwnKit, type OwnSaveResult, type Stored, type Value, type Write } from "../dyn-look-p05-asold";

const VIEW = /^part-(answer-toast|popup|exit-offer|create-account)$/;
/** Settings of the Studio are saved with its Save, those of the Themes page with the Save of that page. */
const inStudio = (row: MapRow) => VIEW.test(row.entry) || row.entry === "screen-settings";

/** The visitor picks an answer: the message shows. */
const answer = async (page: Page) => { await page.locator("button[data-lg-choice]").filter({ visible: true }).first().click({ timeout: 5_000 }); };
/** The visitor goes on to the next screen. */
const onward = async (page: Page) => { await page.locator("[data-lg-continue]").filter({ visible: true }).first().click({ timeout: 5_000 }); };
/** Screens of the fixture funnel on which a setting is seen, the first that shows a difference counts. Without a line: the setting's own screen. */
const SEEN: [RegExp, { entry: string; act?: (page: Page) => Promise<void> }[]][] = [
  [/^part-answer-toast\//, [{ entry: "part-answer-toast", act: answer }]],
  [/^part-defaults\/short-messages\//, [{ entry: "part-answer-toast", act: answer }]],
  [/^part-defaults\/checkout-plans\//, [{ entry: "part-plan-cards" }, { entry: "part-checkout" }]],
  [/^part-defaults\/motion\/change-to/, [{ entry: "part-text", act: onward }]],
  [/^part-defaults\/fields\//, [{ entry: "part-free-text" }, { entry: "part-email" }]],
  [/^part-defaults\/shapes\//, [{ entry: "part-defaults" }, { entry: "part-card" }, { entry: "part-choice" }, { entry: "part-free-text" }]],
  [/^part-defaults\/motion\/picked/, [{ entry: "part-choice", act: answer }]],
  [/^part-popup\/animation\/(page-behind|takes)$/, [{ entry: "part-popup" }]],
];

/** Settings offered on another kind of screen than their panel's own sample: a pop-up sheet has them, a screen does not. */
const HOME: [RegExp, string][] = [[/^screen-settings\/look\/(sheet-|backdrop-)/, "theme-popups"]];

/** What a person sets first, in the editor itself, for the setting to have something to work on. */
const BEFORE: [RegExp, [control: string, option: string, value: unknown][]][] = [
  [/^part-defaults\/checkout-plans\/crossed-price-colour$/, [["part-defaults/checkout-plans/crossed-price", "Strike in colour", "strike_colour"]]],
];
/** The funnel the setting is seen in: a choice nearer to the page wins over a default, so a funnel that made that choice cannot show it. */
const noCardChoice = (s: Stored) => { put(s.frame, "section_slot.card", null); };
const FUNNEL: [RegExp, (s: Stored) => void][] = [
  // Content the setting works on; the sample funnel has a list without links there, and no logos or benefits.
  [/^theme-frame\/footer\/(links|underline-links)$/, s => { put(s.frame, "footer.blocks", [{ type: "link_row", links_source: "manual", links: [{ label: "Terms", href: "/terms" }, { label: "Privacy", href: "/privacy" }] }]); }],
  [/^theme-frame\/footer\/space-between-blocks$/, s => { put(s.frame, "footer.blocks", [{ type: "about_paragraph", text: "Sample words about the site" }, { type: "address", text: "1 Sample Street" }]); }],
  [/\/benefit-bar-icons-with-short-benefits$/, s => { put(s.frame, "benefit_bar.items", [{ icon: "shield", text: "Sample benefit" }]); }],
  [/\/trust-strip-logos-from-site-settings-or-this-funnel$/, s => { put(s.frame, "trust_strip.logos", [{ media_id: "allparts/right.webp", alt: "Sample logo" }]); }],
  [/^part-defaults\/cards\//, noCardChoice],
  [/^part-defaults\/shapes\/shadows$/, s => { noCardChoice(s); put(s.funnelTheme, "card_defaults.shadow", null); }],
];
/** Two ways to store one choice: "wash" is how a picked answer looks when nothing is stored for it (designs/theme.ts, ThemeButtonStyle). */
const SAME: [RegExp, (s: Stored) => void][] = [
  [/^part-defaults\/motion\/picked-/, s => { if (s.theme.button_style?.selected === "wash") delete s.theme.button_style.selected; }],
];

/** Settings of one line of a list (a free text, an image): `make` = what a person does on the list to have such a line, `path` = where the setting stands. */
const typed = (list: boolean) => async (_page: Page, at: Locator): Promise<void> => {
  await at.locator('[data-tplbox-add="free_text"]').click();
  const line = at.locator("[data-ft-entry-row]").last(), text = line.locator("[data-ft-block-text]");
  if (!await text.count()) await line.locator("[data-ft-block-add], [data-add-list-row]").first().click();
  if (list) await line.locator("[data-ft-block-type]").first().selectOption("list");
  await text.first().fill(list ? "One\nTwo" : "Sample words that stand under the questions");
  await text.first().press("Tab");
};
const moved = async (_page: Page, at: Locator): Promise<void> => { const list = at.locator("[data-img-item-align]").first(); await list.selectOption(await list.inputValue() === "right" ? "left" : "right"); };
const TEXTS = "theme-frame/buttons/free-text/free-text-blocks";
const ITEMS: [RegExp, { list: string; path: string; make: (page: Page, at: Locator) => Promise<void> }][] = [
  [/free-text\/alignment$/, { list: TEXTS, path: "free_text.0.align", make: typed(false) }],
  [/free-text\/text-size$/, { list: TEXTS, path: "free_text.0.typography.size", make: typed(false) }],
  [/free-text\/text-colour$/, { list: TEXTS, path: "free_text.0.typography.color", make: typed(false) }],
  [/free-text\/list-style$/, { list: TEXTS, path: "free_text.0.blocks.0.style", make: typed(true) }],
  [/logos\/images\/alignment$/, { list: "theme-frame/logos/images/images-around-the-page", path: "images.0.align", make: moved }],
];

async function recordSave({ w, openControl, openView, rowOn, setValue, drawn }: OwnKit, row: MapRow, captures: Captures): Promise<OwnSaveResult[]> {
  const home = HOME.find(([control]) => control.test(row.control))?.[1] ?? row.entry; let full = structuredClone(w.read(home));
  const values = valuesOf(row, captures), out: OwnSaveResult[] = [];
  const miss = (why: string): OwnSaveResult[] => [{ control: row.control, option: "", faults: [`not driven: ${why}`], effect: [], apart: [] }];
  if (typeof values === "string") return miss(values);
  const item = ITEMS.find(([control]) => control.test(row.control))?.[1];
  const inItem = (value: unknown) => item!.path.split(".").slice(2).reduce<any>((o, k) => o?.[k], (value as Obj[])[0]) ?? null;
  const pressed = (item ? pressesOf(values).map(v => ({ option: v.option, writes: [{ owner: "frame", path: item.path, value: inItem(v.writes[0]!.value) }] })) : pressesOf(values)).filter(v => {
    const library = v.writes.some(x => JSON.stringify(x.value)?.includes("<media key>"));
    if (library) out.push({ control: row.control, option: v.option, faults: ["not driven: it takes a picture from the library, which this proof has none of"], effect: [], apart: [] });
    return !library;
  });
  if (!pressed.length) return miss("none of its options says what it stores");

  /** A path as it stands in this record: `rules.part-popup.shape` and `rules.$row.shape` name a list's line by what it is about. */
  const line = (record: Obj, path: string): string => {
    let at: any = record;
    return path.split(".").map(key => {
      if (Array.isArray(at) && !/^\d+$/.test(key)) {
        const about = key === "$row" ? row.entry : key.replace("@section:", ""), names = [key, about, w.ids.sections[about], String(w.screen(about)?.id)];
        const i = at.findIndex(x => [x.id, x.section, x.popup, x.section_id].some(n => n !== undefined && names.includes(String(n))));
        if (i < 0) throw new Error(`the record has no line for ${key}`);
        key = String(i);
      }
      at = at?.[key];
      return key;
    }).join(".");
  };
  const apply = (from: Stored, writes: readonly Pick<Write, "owner" | "path" | "value">[]): Stored => {
    const s = structuredClone(from), content = parse(s.section.content_json), dyn = parse(s.section.dyn_json);
    for (const { owner, path, value } of writes) {
      const area = /^quote-area:(.+)$/.exec(owner)?.[1], inside = /^content\.([^.]+)\.(.+)$/.exec(path);
      if (owner === "section" && inside) { const n = nodes(content.components).find(x => x.question_id === inside[1]); if (!n) throw new Error(`the screen has no part ${inside[1]}`); put(n, inside[2]!, value); }
      else if (owner === "section") put({ dyn }, path, value);
      else if (owner === "part") { const n = nodes(content.components).find(x => x.props?.dyn?.after_answer); if (!n) throw new Error("no question of the screen has a message"); put(n, path, value); }
      else { const record = owner === "theme" ? s.theme : owner === "funnel-theme" ? s.funnelTheme : owner === "frame" ? s.frame : area ? s.areas[area] ??= {} : null;
        if (!record) throw new Error(`the proof does not know the ${owner} record`);
        put(record, line(record, path), value); }
    }
    return { ...s, section: { ...s.section, content_json: JSON.stringify(content), dyn_json: s.section.dyn_json === null && !Object.keys(dyn).length ? null : JSON.stringify(dyn) } };
  };
  /** Everything stored, by its place. */
  const leaves = (s: Stored): Map<string, string> => {
    const out = new Map<string, string>(), walk = (v: unknown, at: string) => { if (v && typeof v === "object" && Object.keys(v).length) for (const [k, x] of Object.entries(v)) walk(x, `${at}.${k}`); else out.set(at, JSON.stringify(v)); };
    walk(filled({ screen: parse(s.section.content_json), dyn: parse(s.section.dyn_json), theme: s.theme, funnel: s.funnelTheme, frame: s.frame, areas: s.areas }), "");
    return out;
  };
  const same = SAME.find(([control]) => control.test(row.control))?.[1];
  const unlike = (a0: Stored, b0: Stored): string[] => { const [a, b] = [a0, b0].map(s => { const c = structuredClone(s); same?.(c); return c; }) as [Stored, Stored], x = leaves(a), y = leaves(b);
    return [...new Set([...x.keys(), ...y.keys()])].filter(k => x.get(k) !== y.get(k)).map(k => `${k.slice(1)} is ${y.get(k)?.slice(0, 80) ?? "not there"}, not ${x.get(k)?.slice(0, 80) ?? "empty"}`); };
  /** With a saved theme chosen the Themes page keeps the funnel's part defaults in that theme, under the same name. */
  const inTheme = (writes: readonly Write[]) => writes.map(x => x.owner === "funnel-theme" ? { ...x, owner: "theme" } : x);
  const owned = ownedPaths(row).filter(p => !p.includes("$row")).map(path => ({ owner: row.binding.owner, path, value: null }));
  const known = /^(theme|funnel-theme|frame|section|part|quote-area:(progress|flow|popups|part_looks))$/;
  // Only what an option writes is taken away: a setting may share its group with others.
  const every = [...pressed.flatMap(v => v.writes), ...row.binding.path ? owned.filter(x => known.test(x.owner)) : []].map(x => ({ ...x, value: null }));
  const saved = async (page: Page, r: OwnSaveResult, step: string): Promise<Stored | null> => {
    const save = page.locator(inStudio(row) ? "#lg-section-save" : "[data-insp-host-save]").first();
    if (await save.isDisabled()) { r.faults.push("the editor sees nothing to save"); return null; }
    const loaded = page.waitForEvent("load"), bad: string[] = [];
    loaded.catch(() => {});
    const heard = async (x: Response) => { if (/PATCH|PUT|POST/.test(x.request().method()) && x.status() >= 300) bad.push(`${x.status()}: ${(await x.text().catch(() => "")).slice(0, 300)}`); };
    page.on("response", heard);
    try {
      await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), save.click()]);
      if (inStudio(row)) await Promise.any([loaded, page.locator("[data-studio-save-problems]:visible > *").first().waitFor()]);
      else {
        const says = page.locator("[data-insp-host-status]:visible").first();
        await says.waitFor();
        const text = (await says.textContent() ?? "").trim();
        if (text !== "Saved.") r.faults.push(`${step}: Save says "${text.slice(0, 200)}"`);
      }
    } finally { page.off("response", heard); }
    if (bad.length) { r.faults.push(`Save answered ${bad.join("; ")}`); return null; }
    return structuredClone(w.read(home));
  };
  const open = (s: Stored) => VIEW.test(row.entry) ? openView(row, s) : openControl(row, s, null);
  FUNNEL.find(([control]) => control.test(row.control))?.[1](full);
  for (const [control, option, value] of BEFORE.find(([control]) => control.test(row.control))?.[1] ?? []) {
    const said: OwnSaveResult = { control, option, faults: [], effect: [], apart: [] };
    try {
      full = await w.stored(home, structuredClone(full), async () => {
        const first = MAP_ROWS.find(r => r.control === control)!, page = await openControl(first, w.read(home), null);
        if (!await setValue(page, first, { option, value, writes: [] })) return full; // it stands on that option already
        return await saved(page, said, option) ?? full;
      });
    } catch (e) { return miss(`first ${control} = ${option}: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`); }
    if (said.faults.length) return miss(`first ${control} = ${option}: ${said.faults.join("; ")}`);
  }
  if (item) {
    // The line of the list is made and saved in the editor itself; the proof writes none of it.
    const said: OwnSaveResult = { control: row.control, option: "", faults: [], effect: [], apart: [] };
    try {
      const made = await w.stored(home, structuredClone(full), async () => {
        const list = MAP_ROWS.find(r => r.control === item.list)!, page = await openControl(list, w.read(home), null);
        await item.make(page, rowOn(page, item.list));
        return await saved(page, said, "the line of the list");
      });
      if (!made || said.faults.length) return miss(`the line of the list was not saved: ${said.faults.join("; ")}`);
      full = made;
    } catch (e) { return miss(`the line of the list could not be made: ${(e as Error).message.split("\n").slice(0, 4).join(" ").slice(0, 400)}`); }
  }
  // The lines of a list are changed on the list as it is.
  const lines = LINES.test(row.control), nothing = lines ? full : apply(full, [...every, ...inTheme(every)]);

  const press = (from: Stored, v: Value, r: OwnSaveResult, step: string) => w.stored(home, structuredClone(from), async (): Promise<Stored | null> => {
    const page = await open(w.read(home)), shows = await setValue(page, row, "value" in v ? v : { ...v, value: v.writes.find(x => x.value !== null)?.value });
    if (!shows) return null;
    const after = await saved(page, r, step);
    if (!after) return null;
    const ways = lines ? [unlike(apply(from, v.writes), after)] : [apply(apply(from, every), v.writes), apply(apply(from, [...every, ...inTheme(every)]), inTheme(v.writes))].map(want => unlike(want, after));
    if (ways.every(d => d.length)) {
      if (!lines && !unlike(apply(from, [...every, ...inTheme(every)]), after).length) r.cleared = true; // proven below: the page must draw the same
      else r.faults.push(`${step}: stored otherwise: ${ways[0]!.slice(0, 3).join("; ")}`);
    }
    await open(after);
    const wrong = await shows();
    if (wrong) r.faults.push(`after a reload ${wrong}`);
    return after;
  });

  const redirect = /^theme-frame\/redirect\//.test(row.control);
  /** The page a visitor sees on the way to an offer, made by the product from the stored records and one result card. */
  const redirectPage = (display: "banner" | "animation") => (s: Stored): Promise<string> => w.stored(row.entry, s, async () => {
    const one = (table: string, id: string) => w.h.db.prepare(`SELECT * FROM ${table} WHERE public_id=?`).get(id);
    const look = await loadRedirectLook(w.h.env, { funnel: one("leadgen_funnels", w.ids.funnel), variant: one("leadgen_funnel_variants", w.ids.variant) } as never);
    if (!look) throw new Error("the product could not read the look of the redirect page");
    const card = '<div class="lg-results"><a class="lg-banner" data-slot="1" data-offer="offer_1" data-carrier-key="one" href="/go?brid=b1&amp;faid=f1">Sample offer</a></div>';
    const html = renderRedirectScreen({ banners_html: card, look, instruction: { rule_public_id: "rule_1", offer_public_id: "offer_1", slot: 1, carrier_key: "one", seconds: 30, display, brand: "Sample", logo_url: null, banner_render_id: "b1" } as never });
    if (html === card) throw new Error("the product made no redirect page");
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body><div data-lg-banners>${html}</div><script>${REDIRECT_PAGE_SCRIPT}</script></body></html>`;
  });
  const screens: OnScreen[] = redirect ? [{ entry: row.entry, draw: redirectPage("banner") }, { entry: row.entry, draw: redirectPage("animation") }]
    : SEEN.find(([control]) => control.test(row.control))?.[1] ?? [{ entry: home }];
  /** The same records around another screen of the funnel. */
  const around = (entry: string, s: Stored): Stored => {
    if (entry === home) return s;
    // The sample part has settings of its own, and those win over a default: it stands here as Studio adds it.
    const section = structuredClone(w.read(entry).section), content = parse(section.content_json), at = find(content.components, entry);
    if (at) at.list[at.index] = { ...plainPart(entry, at.list[at.index]!), question_id: at.list[at.index]!.question_id };
    return { ...s, section: { ...section, content_json: JSON.stringify(content) } };
  };

  for (const v of pressed) {
    const r: OwnSaveResult = { control: row.control, option: v.option, faults: [], effect: [], apart: [] };
    out.push(r);
    const paths = (x: Value) => x.writes.map(y => y.path).sort().join(), unalike = pressed.filter(x => JSON.stringify(x.writes) !== JSON.stringify(v.writes) && x.writes.some(y => y.value !== null));
    const other = unalike.filter(x => paths(x) === paths(v)).at(-1) ?? unalike.at(-1);
    try {
      const fresh = await press(nothing, v, r, "pressed on nothing");
      // The other value stands where this panel keeps its values.
      const kept = fresh && other && unlike(apply(nothing, v.writes), fresh).length ? inTheme(other.writes) : other?.writes;
      const over = other && !lines ? await press(apply(nothing, kept!), v, r, `pressed over ${other.option}`) : null, after = fresh ?? over;
      if (!after) { if (!r.faults.length) r.faults.push("the value could not be pressed"); continue; }
      for (const at of screens) {
        await drawn(row, "", around(at.entry, after), around(at.entry, nothing), r.cleared ? around(at.entry, apply(nothing, v.writes)) : null, r, v.option, at.entry, at);
        if (r.effect.length) break;
      }
    } catch (e) { r.faults.push(`not driven: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`); }
  }
  return out;
}

/** A list of lines (images, logos, buttons, disclosure texts): "Size: s (2)" is the field Size of the second line, "Remove" a button of the first. */
const LINES = /^theme-frame\/(logos\/(images\/images-around-the-page|logos-drag-to-reorder)|buttons\/call-or-link-buttons|disclosure\/more-disclosure-entries)$/;
const FIELD: Record<string, string> = { Size: "size", Where: "slot", "Alt text": "alt", "Image URL": "url" };
async function changeLine(at: Locator, option: string): Shows {
  const [, what = "", nth = "1"] = /^(.*?)(?: \((\d)\))?$/.exec(option)!, [label = "", value] = what.split(": "), n = Number(nth) - 1;
  const all = () => at.evaluate(e => JSON.stringify([...(e as any).querySelectorAll("input, select, textarea")].map((x: any) => x.type === "checkbox" ? x.checked : x.value))), before = await all();
  if (value !== undefined) {
    const field = at.locator(`[data-img-item-${FIELD[label]}], [data-bl-item-${FIELD[label]}]`).nth(n);
    if (await field.evaluate(e => (e as any).tagName) === "SELECT") await field.selectOption(value.replaceAll(" ", "_")); else { await field.fill(value); await field.press("Tab"); }
  } else if (/^Add /.test(label)) {
    await at.locator("[data-tplbox-add]").last().click();
    // A line without words is not stored: what a person types, as in the captured save.
    for (const [name, text] of [["cta-label", "Sample words"], ["cta-tel", "+1 555 123 4567"], ["cta-href", "/sample-page"], ["disc-link-label", "Sample words"]] as const) {
      const box = at.locator(`[data-${name}]`).last();
      if (await box.count()) { await box.fill(text); await box.press("Tab"); }
    }
  } else await at.getByRole("button", { name: label, exact: true }).nth(n).click();
  const after = await all();
  if (after === before) return null;
  return async () => { const now = await all(); return now === after ? null : `the lines are ${now.slice(0, 200)}, not ${after.slice(0, 200)}`; };
}

type Shows = Promise<(() => Promise<string | null>) | null>;
/** Six lists of theme colours in one control, each named by the first half of the option. */
const REDIRECT_COLOURS = ["Background", "Border", "Badge text", "Badge fill", "Headline", "Text"];
async function redirectColour(at: Locator, option: string): Shows {
  const [area, colour] = option.split(": ") as [string, string], list = at.locator("select").nth(REDIRECT_COLOURS.indexOf(area));
  if (await list.inputValue() === colour) return null;
  await list.selectOption(colour);
  return async () => await list.inputValue() === colour ? null : `${area} shows ${await list.inputValue()}`;
}
async function fontPicture(at: Locator, option: string): Shows {
  const button = at.locator(`[data-font-picture="${option}"]`), on = async () => await button.getAttribute("aria-pressed") === "true";
  if (await on()) return null;
  await button.click();
  return async () => await on() ? null : `${option} is not the picked font`;
}

export const records: OwnFamily = {
  set: [[LINES, changeLine], [/^theme-frame\/redirect\/colours$/, redirectColour], [/^theme-fonts\/fonts\/heading-font$/, fontPicture]],
  controls: /^(theme-(frame|fonts|popups|header|progress)|part-defaults|screen-settings|part-(answer-toast|popup|exit-offer|create-account))\//,
  saves: [[/./, recordSave]],
};
