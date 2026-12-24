// Own saves of the placement settings of the four views that are no part of their own: pop-up, exit offer, answer message, create account.
// They are stored on the section (a pop-up, the account form) or on the question whose answer shows the message.
import type { Page } from "playwright";
import type { MapRow } from "../../../src/public/leadgen/look/map/index";
import { WIDTHS, filled, nodes, parse, pixelsApart, put, type Obj, type OwnFamily, type OwnKit, type OwnSaveResult, type Shot, type Stored } from "../dyn-look-p05-asold";

const SIZES = { Auto: null, Small: "s", Medium: "m", Large: "l" }, STEPS = { None: null, Small: "sm", Medium: "md", Large: "lg" };
/** What a choice stores, in the words of the panel. null: nothing. */
const CHOICES: Record<string, Obj> = {
  width: { ...SIZES, Full: "full" }, height: { ...SIZES, "Custom (drag the edge)": "custom" }, pull: STEPS, side: { No: null, "Yes (up to 3 in a row)": true },
  space: { "Section gap": null, None: "none", "Extra small": "xs", Small: "s", Medium: "m", Large: "l", "Extra large": "xl" },
  nudge: { "← 4 px": { x: -4, y: 0 }, "→ 4 px": { x: 4, y: 0 }, "↑ 4 px": { x: 0, y: -4 }, "↓ 4 px": { x: 0, y: 4 }, Reset: null },
};
const kindOf = (control: string) => /width-in/.test(control) ? "width" : /height$/.test(control) ? "height" : /pull-up/.test(control) ? "pull" : /side-by/.test(control) ? "side"
  : /space-above/.test(control) ? "space" : "nudge";
/** Where each view keeps them. `dyn` = the section's own settings, `question` = the question that shows the message. */
const FIELDS: Record<string, { on: "dyn" | "question"; group: string; names: Record<string, string> }> = {
  "part-popup": { on: "dyn", group: "popup_part", names: { width: "width", height: "height", pull: "pull_up", side: "side_by_side", space: "space", nudge: "nudge" } },
  "part-exit-offer": { on: "dyn", group: "popup_part", names: { width: "width", height: "height", pull: "pull_up", side: "side_by_side", space: "space", nudge: "exit_offer.nudge" } },
  "part-answer-toast": { on: "question", group: "props.dyn.answer_toast", names: { height: "height", pull: "pull_up", side: "beside_next", space: "space", nudge: "nudge" } },
  "part-create-account": { on: "dyn", group: "create_account", names: { width: "width_in_row", pull: "pull_up", side: "side_by_side", space: "space_above_below", nudge: "nudge" } },
};

async function viewSave({ w, cam, rowOn, openView }: OwnKit, row: MapRow): Promise<OwnSaveResult[]> {
  const full = structuredClone(w.read(row.entry)), kind = kindOf(row.control), at = FIELDS[row.entry]!, name = at.names[kind], out: OwnSaveResult[] = [];
  const toast = row.entry === "part-answer-toast", id = String(full.section.public_id);
  /** The form's height is the one setting kept on a part of the screen: its box. */
  const path = name === undefined ? null : name.includes(".") ? name : `${at.group}.${name}`;
  const record = (s: Stored): Obj => at.on === "dyn" ? parse(s.section.dyn_json) : nodes(parse(s.section.content_json).components).find(n => n.props?.dyn?.after_answer)!;
  const heights = (s: Stored) => nodes(parse(s.section.content_json).components).map(n => n.design_overrides?.size?.height ?? null).filter(h => h !== null);
  const value = (s: Stored): unknown => path === null ? heights(s)[0] ?? null : path.split(".").reduce<any>((o, k) => o?.[k], record(s)) ?? null;
  const set = (s: Stored, to: unknown): Stored => {
    const next = structuredClone(s), content = parse(next.section.content_json), dyn = parse(next.section.dyn_json);
    if (path === null) { for (const n of nodes(content.components)) if (n.design_overrides?.size) delete n.design_overrides.size.height; }
    else if (at.on === "dyn") put(dyn, path, to);
    else {
      const node = nodes(content.components).find(n => n.props?.dyn?.after_answer)!;
      node.props.dyn.answer_toast = { position: "inline", ...node.props.dyn.answer_toast }; // space, pull up and side by side are for a message under the answers
      put(node, path, to);
      if (kind === "height") delete node.props.dyn.answer_toast.height_px;
    }
    return { ...next, section: { ...next.section, content_json: JSON.stringify(content), dyn_json: JSON.stringify(filled(dyn as never)) } };
  };
  const rest = (s: Stored) => { const bare = set(s, null); return JSON.stringify([filled(parse(bare.section.content_json) as never), filled(parse(bare.section.dyn_json) as never)]); };
  const buttons = (page: Page) => rowOn(page, row.control).locator("button:visible");
  const captions = await w.stored(row.entry, set(full, null), async () => (await buttons(await openView(row, w.read(row.entry))).allTextContents()).map(t => t.trim()));
  const known = captions.filter(c => c in CHOICES[kind]!);
  if (known.length < 2) return [{ control: row.control, option: "", faults: [`not driven: its buttons say ${JSON.stringify(captions)}`], effect: [], apart: [] }];
  const missing = captions.filter(c => !(c in CHOICES[kind]!));
  for (const option of known) {
    const r: OwnSaveResult = { control: row.control, option, faults: missing.length ? [`this proof does not know ${JSON.stringify(missing)}`] : [], effect: [], apart: [] }, open: Page[] = [];
    out.push(r);
    try {
      const want = CHOICES[kind]![option], from = want === null ? kind === "nudge" ? { x: 8, y: 8 } : CHOICES[kind]![known.filter(c => CHOICES[kind]![c] !== null && !/^Custom/.test(c)).at(-1)!] : null;
      let start = set(full, from);
      await w.stored(row.entry, structuredClone(start), async () => {
        const press = async (caption: string): Promise<Stored | null> => {
          const page = await openView(row, w.read(row.entry));
          const one = page.locator(`[data-insp-control="${row.control}"] button:visible`), n = (await one.allTextContents()).findIndex(t => t.trim() === caption);
          if (await one.nth(n).isDisabled()) { r.faults.push(`the button is off: ${await one.nth(n).getAttribute("title")}`); return null; }
          await one.nth(n).click();
          const save = page.locator("#lg-section-save").first();
          if (await save.isDisabled()) { r.faults.push("the editor sees nothing to save"); return null; }
          const loaded = page.waitForEvent("load");
          loaded.catch(() => {});
          const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), save.click()]);
          if (reply.status() !== 200) { r.faults.push(`Save answered ${reply.status()}: ${(await reply.text().catch(() => "")).slice(0, 300)}`); return null; }
          await Promise.any([loaded, page.locator("[data-studio-save-problems]:visible > *").first().waitFor()]);
          return structuredClone(w.read(row.entry));
        };
        // The form's height starts from a step pressed in the editor itself: the proof does not say where it is kept.
        if (path === null && want === null) { start = await press("Large") ?? start; if (r.faults.length) return; }
        const after = await press(option);
        if (!after) return;
        const got = value(after), plain = (v: unknown) => kind === "nudge" ? (v ? { x: 0, y: 0, ...(v as Obj) } : null) : v;
        const custom = want === "custom" && (typeof got === "number" || got === "custom" || typeof (got as Obj | null)?.custom_px === "number");
        const steps: Obj = { s: "small", m: "medium", l: "large" };
        if (!custom && JSON.stringify(plain(got)) !== JSON.stringify(want) && !(path === null && typeof want === "string" && got === steps[want])) r.faults.push(`stored ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
        if (rest(after) !== rest(start)) r.faults.push("something else of the section was changed too");
        const again = await openView(row, after), shown = rowOn(again, row.control);
        if (kind === "nudge") {
          const move = (want ?? { x: 0, y: 0 }) as Obj, text = await shown.textContent() ?? "";
          if (want ? !text.includes(`Moved ${move.x} px across, ${move.y} px down`) : /Moved (?!0 px across, 0 px down)/.test(text)) r.faults.push(`after a reload it says ${JSON.stringify(text.slice(-60))}`);
        } else {
          const all = shown.locator("button:visible"), n = (await all.allTextContents()).findIndex(t => t.trim() === option);
          if (await all.nth(n).getAttribute("aria-pressed") !== "true") r.faults.push(`after a reload ${option} is not the picked option`);
        }
        const root = toast ? "[data-l2-toast]" : `[data-lg-section-id="${id}"]`, popup = /popup|exit-offer/.test(row.entry);
        const now = await w.draw(row.entry, after), was = await w.draw(row.entry, start);
        for (const width of WIDTHS) for (const place of ["page", "play"] as const) {
          const shoot = async (html: string): Promise<Shot> => {
            const page = await cam.open(html, width, popup && place === "page");
            open.push(page);
            if (toast) { await page.locator("button[data-lg-choice]").filter({ visible: true }).first().click({ timeout: 5_000 }); await cam.run(page, 1000); }
            await page.evaluate("document.activeElement && document.activeElement !== document.body && document.activeElement.blur()");
            return cam.read(page, [root]);
          };
          const [a, b] = [await shoot(now[place]), await shoot(was[place])];
          if (!a.seen[0]!.rect || !a.seen[0]!.shown) { r.faults.push(`it is not shown on ${place} ${width}`); continue; }
          const same = JSON.stringify([a.seen[0]!.css, a.seen[0]!.rect]) === JSON.stringify([b.seen[0]!.css, b.seen[0]!.rect]) && !await pixelsApart(a, b, 0);
          if (!same) r.effect.push(`${place} ${width}`);
        }
      });
    } catch (e) { r.faults.push(`not driven: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`); }
    finally { await Promise.all(open.map(p => p.context().close())); }
  }
  return out;
}

const contrast = (a: string, b: string): number => {
  const [x, y] = [a, b].map(rgb => { const [r, g, l] = rgb.match(/[\d.]+/g)!.slice(0, 3).map(v => { const c = Number(v) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * l!; }).sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
};
/** "Use for whole funnel" with nothing but a colour (U015, U346): pressed in the editor, then the visitor's page with the same view without a
 *  colour of its own (it takes the funnel's), with the pressed one, and with another own colour (that one counts). */
async function wholeFunnel({ w, cam, rowOn, openView }: OwnKit, row: MapRow): Promise<OwnSaveResult[]> {
  const full = structuredClone(w.read(row.entry)), id = String(full.section.public_id), toast = row.entry === "part-answer-toast", out: OwnSaveResult[] = [];
  const GREEN = "rgb(10, 123, 85)", PURPLE = "rgb(122, 31, 162)", WHITE = "rgb(255, 255, 255)";
  const colour = (s: Stored, to: string | undefined, position?: string): Stored => {
    const next = structuredClone(s);
    if (toast) {
      const content = parse(next.section.content_json), node = nodes(content.components).find(n => n.props?.dyn?.after_answer)!;
      node.props.dyn.answer_toast = { position, ...(to && { bar_colour: to }) };
      next.section.content_json = JSON.stringify(content);
    } else {
      const rule = (next.areas.popups?.rules as Obj[] | undefined)?.find(r => r.popup === id);
      if (!rule) throw new Error("no rule opens this pop-up");
      if (to) rule.panel = to; else delete rule.panel;
    }
    return next;
  };
  for (const position of toast ? ["inline", "top", "bottom"] : [""]) {
    const r: OwnSaveResult = { control: row.control, option: position || "Panel colour", faults: [], effect: [], apart: [] };
    out.push(r);
    try {
      const start = colour(full, "own_0A7B55", position);
      // What the funnel holds beside the fill goes with the press: a second colour, a value for phones.
      start.funnelTheme.looks = { popup: { "box.fill.colour": "#ff0000", "box.fill.type": "gradient", "box.fill.colour2": "#000000", "box.fill.colour@phone": "#0000ff", "text.colour@phone": "#ff0000" } };
      await w.stored(row.entry, start, async () => {
        // The row appears once the view knows its funnel: the tab is found by a row that stands there from the start.
        const page = await openView({ ...row, control: `${row.entry}/style/more-placement/height` }, w.read(row.entry)), asked: string[] = [];
        await rowOn(page, row.control).waitFor({ state: "visible", timeout: 15_000 });
        page.on("dialog", d => { asked.push(d.message()); d.accept().catch(() => {}); });
        await rowOn(page, row.control).getByRole("button", { name: "Use for whole funnel", exact: true }).click();
        await page.getByText(/Saved (for the whole funnel|as the funnel default)/).first().waitFor({ timeout: 15_000 });
        if (!asked[0]?.includes("that have no colour")) r.faults.push(`it asked ${JSON.stringify(asked)}`);
        const after = structuredClone(w.read(row.entry)), look = JSON.stringify(after.funnelTheme.looks);
        if (look !== JSON.stringify({ popup: { "box.fill.colour": "#0A7B55", "text.colour": "#ffffff" } })) r.faults.push(`the funnel holds ${look}`);
        const two = structuredClone(after), pale = structuredClone(after);
        two.funnelTheme.looks.popup = { ...two.funnelTheme.looks.popup, "box.fill.type": "gradient", "box.fill.colour2": "#000000" };
        // A theme colour of the funnel over a theme that has a white text: the text that reads on it is drawn, not the theme's old one.
        pale.theme.looks = { ...pale.theme.looks, popup: { "box.fill.colour": "#111111", "text.colour": "#ffffff", "text.colour@phone": "#ffffff" } };
        pale.funnelTheme.looks = { popup: { "box.fill.colour": "card_background" } };
        const dark = structuredClone(pale);
        dark.funnelTheme.looks = { popup: { "box.fill.colour": "#222222" } }; // set in the look panel, without a text
        for (const [name, own, fill, from] of [["none of its own", undefined, GREEN, after], ["the pressed one", "own_0A7B55", GREEN, after], ["another of its own", "own_7A1FA2", PURPLE, after],
          ["its own beside a look of two colours", "own_7A1FA2", PURPLE, two], ["a pale theme colour over a theme with white text", undefined, null, pale], ["a dark own colour without a text over it", undefined, null, dark]] as const) {
          const docs = await w.draw(row.entry, colour(from, own, position));
          for (const width of WIDTHS) {
            const view = await cam.open(docs.page, width, !toast);
            try {
              if (toast) { await view.locator("button[data-lg-choice]").filter({ visible: true }).first().click({ timeout: 5_000 }); await cam.run(view, 1000); }
              const el = view.locator(toast ? "[data-l2-toast]" : `[data-lg-section-id="${id}"]`).filter({ visible: true }).first();
              const [seen, ink] = await el.evaluate((e: any) => { const c = e.ownerDocument.defaultView.getComputedStyle(e); return [c.backgroundImage === "none" ? c.backgroundColor : /rgba?\([^)]*\)/.exec(c.backgroundImage)?.[0] ?? c.backgroundImage, c.color]; });
              if (fill === null) { const ratio = contrast(seen!, ink!); if (ratio < 4.5) r.faults.push(`${name}, ${width}: ${seen} with ${ink}, ${ratio.toFixed(2)} : 1`); else r.effect.push(`${name} ${width}: ${ratio.toFixed(1)} : 1`); }
              else if (seen !== fill || ink !== WHITE) r.faults.push(`${name}, ${width}: ${seen} with ${ink}, not ${fill} with ${WHITE}`);
              else r.effect.push(`${name} ${width}`);
            } finally { await view.context().close(); }
          }
        }
        // Opened again: the settings stand there beside the stored look, the pressed colour is shown, and it can be taken back.
        const again = await openView({ ...row, control: `${row.entry}/style/more-placement/height` }, after);
        for (const name of toast ? ["bar-colour", "corners", "look-for-the-whole-funnel"] : ["panel-colour", "shape", "look-for-the-whole-funnel"]) {
          if (!await rowOn(again, `${row.entry}/style/${name}`).isVisible()) r.faults.push(`after a reload ${name} is not on the panel`);
        }
        again.on("dialog", d => { asked.push(d.message()); d.accept().catch(() => {}); });
        await rowOn(again, row.control).getByRole("button", { name: "Take the colour back", exact: true }).click();
        await again.getByText(/^Taken back (for|in)/).first().waitFor({ timeout: 15_000 });
        const left = Object.keys(w.read(row.entry).funnelTheme.looks?.popup ?? {});
        if (left.length) r.faults.push(`taken back, the funnel still holds ${left}`);
        // The same funnel's other views without a colour of their own take it too: that is what the question before saving says.
        for (const entry of ["part-popup", "part-exit-offer", "part-answer-toast"].filter(e => e !== row.entry)) {
          const other = structuredClone(w.read(entry)), message = entry === "part-answer-toast", its = String(other.section.public_id);
          other.funnelTheme.looks = after.funnelTheme.looks;
          for (const rule of (other.areas.popups?.rules as Obj[] | undefined) ?? []) if (rule.popup === its) delete rule.panel;
          if (message) { const content = parse(other.section.content_json); nodes(content.components).find(n => n.props?.dyn?.after_answer)!.props.dyn.answer_toast = { position: "inline" }; other.section.content_json = JSON.stringify(content); }
          const docs = await w.draw(entry, other);
          for (const width of WIDTHS) {
            const view = await cam.open(docs.page, width, !message);
            try {
              if (message) { await view.locator("button[data-lg-choice]").filter({ visible: true }).first().click({ timeout: 5_000 }); await cam.run(view, 1000); }
              const seen = await view.locator(message ? "[data-l2-toast]" : `[data-lg-section-id="${its}"]`).filter({ visible: true }).first().evaluate((e: any) => e.ownerDocument.defaultView.getComputedStyle(e).backgroundColor);
              if (seen !== GREEN) r.faults.push(`${entry}, ${width}: ${seen}, not ${GREEN}`);
              else r.effect.push(`${entry} ${width}`);
            } finally { await view.context().close(); }
          }
        }
      });
    } catch (e) { r.faults.push(`not driven: ${(e as Error).message.split("\n")[0]!.slice(0, 1800)}`); }
  }
  return out;
}

export const views: OwnFamily = { controls: /^part-(popup|exit-offer|answer-toast|create-account)\/style\/more-placement\/|^part-(popup|answer-toast)\/style\/look-for-the-whole-funnel$/,
  saves: [[/look-for-the-whole-funnel$/, wholeFunnel], [/./, viewSave]] };
