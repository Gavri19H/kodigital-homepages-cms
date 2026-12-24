// Own saves of the placement settings of the four views that are no part of their own: pop-up, exit offer, answer message, create account.
// They are stored on the section (a pop-up, the account form) or on the question whose answer shows the message.
import type { Page } from "playwright";
import { MAP_ROWS, type MapRow } from "../../../src/public/leadgen/look/map/index";
import { WIDTHS, filled, nodes, parse, pixelsApart, put, type Obj, type OwnFamily, type OwnKit, type OwnSaveResult, type Shot, type Stored } from "../dyn-look-p05-asold";

const SIZES = { Auto: null, Small: "s", Medium: "m", Large: "l" }, STEPS = { None: null, Small: "sm", Medium: "md", Large: "lg" };
/** What a choice stores, in the words of the panel. null: nothing. */
const CHOICES: Record<string, Obj> = {
  width: { ...SIZES, Full: "full" }, height: { ...SIZES, "Custom (drag the edge)": "custom" }, pull: STEPS, side: { No: null, "Yes (up to 3 in a row)": true },
  space: { "Section gap": null, None: "none", "Extra small": "xs", Small: "s", Medium: "m", Large: "l", "Extra large": "xl" },
  nudge: { "← 4 px": { x: -4, y: 0 }, "→ 4 px": { x: 4, y: 0 }, "↑ 4 px": { x: 0, y: -4 }, "↓ 4 px": { x: 0, y: 4 }, Reset: null },
};
/** How each view tells where it was moved to (p13.ts, r6-p14/client/studio.ts; the others as every part). null: not moved. */
const movedTo = (entry: string, move: Obj | null): string => entry === "part-create-account" ? `${move?.x ?? 0} px, ${move?.y ?? 0} px`
  : entry === "part-exit-offer" ? move ? `${move.x} px across, ${move.y} px down` : "No offset" : move ? `Moved ${move.x} px across, ${move.y} px down` : "";
/** The form's fields keep their height as the look of "Box height": the least height, and the space it brings above and below the words. */
const HEIGHT_KEYS = ["size.min_height", "box.pad.top", "box.pad.bottom"];
const stepHeights = (step: string) => MAP_ROWS.filter(r => /^part-(name|email|free-text)\/style\/box-height$/.test(r.control)).map(r => (r.options[step] as Obj | undefined)?.["size.min_height"]);
const kindOf = (control: string) => /width-in/.test(control) ? "width" : /height$/.test(control) ? "height" : /pull-up/.test(control) ? "pull" : /side-by/.test(control) ? "side"
  : /space-above/.test(control) ? "space" : "nudge";
/** Where each view keeps them. `dyn` = the section's own settings, `question` = the question that shows the message. */
const FIELDS: Record<string, { on: "dyn" | "question"; group: string; names: Record<string, string> }> = {
  "part-popup": { on: "dyn", group: "popup_part", names: { width: "width", height: "height", pull: "pull_up", side: "side_by_side", space: "space", nudge: "nudge" } },
  "part-exit-offer": { on: "dyn", group: "popup_part", names: { width: "width", height: "height", pull: "pull_up", side: "side_by_side", space: "space", nudge: "exit_offer.nudge" } },
  "part-answer-toast": { on: "question", group: "props.dyn.answer_toast", names: { height: "height", pull: "pull_up", side: "beside_next", space: "space", nudge: "nudge" } },
  "part-create-account": { on: "dyn", group: "create_account", names: { width: "width_in_row", pull: "pull_up", side: "side_by_side", space: "space_above_below", nudge: "nudge" } },
};

/** Drags the blue edge under the form's first field on the canvas, 60 px down, as a person does. */
async function dragField(page: Page): Promise<void> {
  const EDGE = "[data-account-height-handle]";
  let edge: ReturnType<Page["locator"]> | undefined;
  for (let i = 0; i < 25 && !edge; i++) { for (const f of page.frames()) if (await f.locator(EDGE).count()) edge = f.locator(EDGE).first(); if (!edge) await page.waitForTimeout(200); }
  if (!edge) throw new Error("the field's edge to drag is not on the canvas");
  await edge.scrollIntoViewIfNeeded();
  const at = await edge.boundingBox();
  if (!at) throw new Error("the field's edge to drag is not in view");
  const x = at.x + at.width / 2, y = at.y + at.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 30, { steps: 4 });
  await page.mouse.move(x, y + 60, { steps: 4 });
  await page.mouse.up();
}

async function viewSave({ w, cam, rowOn, openView }: OwnKit, row: MapRow): Promise<OwnSaveResult[]> {
  const full = structuredClone(w.read(row.entry)), kind = kindOf(row.control), at = FIELDS[row.entry]!, name = at.names[kind], out: OwnSaveResult[] = [];
  const toast = row.entry === "part-answer-toast", id = String(full.section.public_id);
  /** The form's height is the one setting kept on a part of the screen: its box. */
  const path = name === undefined ? null : name.includes(".") ? name : `${at.group}.${name}`;
  // Side by side pairs the form with the part after it: the sample ends with the form.
  if (row.entry === "part-create-account" && kind === "side") {
    const content = parse(full.section.content_json), list = content.components as Obj[], last = list.findIndex(n => n.type === "ContinueButton");
    list.splice(last < 0 ? list.length : last, 0, { type: "TextBlock", question_id: "q_proof_next", props: { role: "body", text: "The part after the form" } });
    full.section.content_json = JSON.stringify(content);
  }
  const record = (s: Stored): Obj => at.on === "dyn" ? parse(s.section.dyn_json) : nodes(parse(s.section.content_json).components).find(n => n.props?.dyn?.after_answer)!;
  const heights = (s: Stored) => nodes(parse(s.section.content_json).components).map(n => n.design_overrides?.size?.height ?? n.look?.input?.["size.min_height"] ?? null).filter(h => h !== null);
  const value = (s: Stored): unknown => path === null ? heights(s)[0] ?? null : path.split(".").reduce<any>((o, k) => o?.[k], record(s)) ?? null;
  const set = (s: Stored, to: unknown): Stored => {
    const next = structuredClone(s), content = parse(next.section.content_json), dyn = parse(next.section.dyn_json);
    if (path === null) for (const n of nodes(content.components)) {
      if (n.design_overrides?.size) delete n.design_overrides.size.height;
      if (n.look?.input) for (const key of HEIGHT_KEYS) delete n.look.input[key];
    }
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
          if (path === null && /^Custom/.test(caption)) await dragField(page);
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
        if (!custom && JSON.stringify(plain(got)) !== JSON.stringify(want) && !(path === null && typeof want === "string" && (got === steps[want] || stepHeights(steps[want]).includes(got as number)))) r.faults.push(`stored ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
        if (rest(after) !== rest(start)) r.faults.push("something else of the section was changed too");
        const again = await openView(row, after), shown = rowOn(again, row.control);
        if (kind === "nudge") {
          const text = await shown.textContent() ?? "", says = movedTo(row.entry, want as Obj | null);
          if (says ? !text.includes(says) : /Moved (?!0 px across, 0 px down)/.test(text)) r.faults.push(`after a reload it says ${JSON.stringify(text.slice(-60))}`);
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

export const views: OwnFamily = { controls: /^part-(popup|exit-offer|answer-toast|create-account)\/style\/more-placement\//, saves: [[/./, viewSave]] };
