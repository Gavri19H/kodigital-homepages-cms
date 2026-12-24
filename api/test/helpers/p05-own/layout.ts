// Own saves of the layout settings: width, height, space, pull up, side by side, out of a row, fine-tune.
import { isDeepStrictEqual } from "node:util";
import type { MapRow } from "../../../src/public/leadgen/look/map/index";
import type { Page } from "playwright";
import { PLACES } from "../dyn-look-check7-pages";
import { WIDTHS, filled, find, nodes, parse, pixelsApart, plainPart, rootOf, type Obj, type OwnFamily, type OwnKit, type OwnSaveResult, type Shot, type Stored } from "../dyn-look-p05-asold";

/** The three placement buttons (inspector/widgets/r6/m03.ts): pressed on the part, saved, loaded again. They store `layout` on the part and,
 *  for a row, on its neighbour; nothing else on the screen may change. */
async function placementSave({ w, openControl, rowOn, drawn }: OwnKit, row: MapRow): Promise<OwnSaveResult[]> {
  const full = w.read(row.entry), content = parse(full.section.content_json), at = find(content.components, row.entry);
  if (!at) return [{ control: row.control, option: "", faults: [`not driven: its screen holds no ${row.entry}`], effect: [], apart: [] }];
  const list = at.list as Obj[], me = list[at.index]!, qid = String(me.question_id);
  // The Continue button is placed by the funnel: it cannot stand in a row with every part.
  if (!list[at.index + 1] || list[at.index + 1]!.type === "ContinueButton") list.splice(at.index + 1, 0, { type: "TextBlock", question_id: "q_proof_next", props: { text: "The part below" } });
  const next = list[at.index + 1]!, ROW = "row_proof";
  type Two = [Obj | undefined, Obj | undefined];
  const screen = ([a, b]: Two): Stored => {
    for (const [n, layout] of [[me, a], [next, b]] as const) { delete n.layout; if (layout) n.layout = { ...layout }; }
    return { ...full, section: { ...full.section, content_json: JSON.stringify(content) } };
  };
  const both = (o: Obj): Two => [o, o], none: Two = [undefined, undefined];
  const cases: [string, Two, Two][] = /side-by-side/.test(row.control) ? [["Yes (up to 3 in a row)", none, both({ row: ROW })], ["Keep side by side on phones", none, both({ row: ROW, mobile: "keep" })], ["No", both({ row: ROW }), none]]
    : /when-it-sits/.test(row.control) ? [["", both({ row: ROW }), none]]
    : [["← 4 px", none, [{ nudge_x: -4 }, undefined]], ["→ 4 px", none, [{ nudge_x: 4 }, undefined]], ["↑ 4 px", none, [{ nudge_y: -4 }, undefined]], ["↓ 4 px", none, [{ nudge_y: 4 }, undefined]], ["Reset", [{ nudge_x: 8, nudge_y: 8 }, undefined], none]];
  const out: OwnSaveResult[] = [];
  for (const [caption, from, want] of cases) {
    // The catalogue gives these three no "Keep side by side on phones"; on any other part it must be there.
    if (caption === "Keep side by side on phones" && ["part-checkout", "part-get-app", "part-plan-cards"].includes(row.entry)) continue;
    const r: OwnSaveResult = { control: row.control, option: caption || "Take out of the row", faults: [], effect: [], apart: [] };
    out.push(r);
    try {
      await w.stored(row.entry, structuredClone(screen(from)), async () => {
        const before = structuredClone(w.read(row.entry)), page = await openControl(row, before, qid), buttons = rowOn(page, row.control).locator("[data-insp-action]");
        const button = caption ? buttons.filter({ hasText: caption }).first() : buttons.first();
        if (await button.isDisabled()) { r.faults.push(`the button is off: ${await button.getAttribute("title")}`); return; }
        await button.click();
        const save = page.locator("#lg-section-save").first();
        if (await save.isDisabled()) { r.faults.push("the editor sees nothing to save"); return; }
        const loaded = page.waitForEvent("load");
        loaded.catch(() => {});
        const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), save.click()]);
        if (reply.status() !== 200) { r.faults.push(`Save answered ${reply.status()}: ${(await reply.text().catch(() => "")).slice(0, 300)}`); return; }
        await Promise.any([loaded, page.locator("[data-studio-save-problems]:visible > *").first().waitFor()]);
        const after = w.read(row.entry), got = nodes(parse(after.section.content_json).components), kept = nodes(parse(before.section.content_json).components);
        const layouts = [qid, String(next.question_id)].map(id => got.find(n => String(n.question_id) === id)?.layout as Obj | undefined);
        const rowId = layouts[0]?.row, named = layouts.map(l => l && Object.keys(l).length ? { ...l, ...l.row !== undefined && l.row === rowId && { row: ROW } } : undefined);
        if (!isDeepStrictEqual(named, want.map(l => l && { ...l }))) r.faults.push(`stored ${JSON.stringify(layouts)}, not ${JSON.stringify(want)}`);
        const rest = (all: Obj[]) => JSON.stringify(filled(all.map(n => { const { layout: _, ...x } = n; return x; }) as never));
        if (rest(got) !== rest(kept)) r.faults.push("something else on the screen was changed too");
        const again = await openControl(row, after, qid), shown = rowOn(again, row.control).locator("[data-insp-action]"), one = caption ? shown.filter({ hasText: caption }).first() : shown.first();
        if (/side-by-side/.test(row.control)) { if (await one.getAttribute("aria-pressed") !== "true") r.faults.push(`after a reload ${caption} is not the picked option`); }
        else if (!caption || caption === "Reset") { if (!await one.isDisabled()) r.faults.push("after a reload there is still something to take back"); }
        else {
          const says = `Moved ${want[0]!.nudge_x ?? 0} px across, ${want[0]!.nudge_y ?? 0} px down`, note = await rowOn(again, row.control).textContent();
          if (!note?.includes(says)) r.faults.push(`after a reload it does not say "${says}"`);
        }
        await drawn(row, qid, after, before, null, r, r.option, "added part");
      });
    } catch (e) { r.faults.push(`not driven: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`); }
  }
  return out;
}

/** Height on the parts whose text box, answers or button have a height setting of their own ("Box height", "Answer height", "Size") on the same
 *  field: a step and a dragged height are saved as that setting's look (the drag of a whole name or address in the old field). One part goes through all of them, each saved and loaded
 *  again: nothing of the last choice may win over the next. After each it is drawn, in every place, as the part that stores only that height
 *  in the old field; after Auto it is the part it was. */
const SHARED = /^part-(address|amount|button|car|date|email|free-text|multi-select|name|number|phone|picture-answers|zip)\/style\/more-style\/height$/;
async function sharedHeight({ w, cam, openControl, setValue }: OwnKit, row: MapRow): Promise<OwnSaveResult[]> {
  const full = structuredClone(w.read(row.entry)), content = parse(full.section.content_json), at = find(content.components, row.entry)!;
  const base = plainPart(row.entry, at.list[at.index]!), qid = String(at.list[at.index]!.question_id), roots = [rootOf(qid)], out: OwnSaveResult[] = [];
  base.question_id = qid;
  if (base.design_overrides?.size) delete base.design_overrides.size.height;
  const withHeight = (height?: unknown): Stored => {
    const node = structuredClone(base);
    if (height !== undefined) ((node.design_overrides ??= {}).size ??= {}).height = height;
    at.list[at.index] = node;
    return { ...full, section: { ...full.section, content_json: JSON.stringify(content) } };
  };
  const partOf = (s: Stored) => JSON.stringify(filled(parse(s.section.content_json).components));
  // The name and the address stretch as a whole: only an edge below their own boxes shows.
  const whole = /part-(name|address)\//.test(row.control), DRAG = whole ? 480 : 240;
  /** The height of the last save, wherever it is kept, as the panel shows it. */
  const pxOf = (node: Obj): number => node.design_overrides?.size?.height?.custom_px ?? Object.values(node.look ?? {}).map((l: any) => l["size.min_height"]).find(v => typeof v === "number");
  let now = withHeight();
  for (const [option, height] of [["Small", "small"], ["Custom (drag the edge)", { custom_px: DRAG }], ["Large", "large"], ["Medium", "medium"], ["Auto", undefined]] as const) {
    const r: OwnSaveResult = { control: row.control, option, faults: [], effect: [], apart: [] }, open: Page[] = [];
    out.push(r);
    try {
      await w.stored(row.entry, structuredClone(now), async () => {
        const page = await openControl(row, w.read(row.entry), qid), shows = await setValue(page, row, { option, writes: [], value: height } as never);
        if (!shows) { r.faults.push("the editor says it is picked already"); return; }
        const save = page.locator("#lg-section-save").first();
        if (await save.isDisabled()) { r.faults.push("the editor sees nothing to save"); return; }
        const loaded = page.waitForEvent("load");
        loaded.catch(() => {});
        const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), save.click()]);
        if (reply.status() !== 200) { r.faults.push(`Save answered ${reply.status()}: ${(await reply.text().catch(() => "")).slice(0, 300)}`); return; }
        await Promise.any([loaded, page.locator("[data-studio-save-problems]:visible > *").first().waitFor()]);
        now = structuredClone(w.read(row.entry));
        await openControl(row, now, qid);
        const wrong = await shows();
        if (wrong) r.faults.push(`after a reload ${wrong}`);
        const node = nodes(parse(now.section.content_json).components).find(n => String(n.question_id) === qid)!, px = pxOf(node);
        if (option === "Auto" && partOf(now) !== partOf(withHeight())) r.faults.push(`Auto leaves ${JSON.stringify([node.design_overrides, node.look])}`);
        // What was dragged is what the record holds, to the 4 px of the handle.
        if (typeof height === "object" && !(Math.abs(px - height.custom_px) <= 4)) r.faults.push(`dragged to ${DRAG} px, stored ${JSON.stringify([node.design_overrides, node.look])}`);
        const docs = await w.draw(row.entry, now), old = await w.draw(row.entry, withHeight(typeof height === "object" ? { custom_px: px } : height)), bare = await w.draw(row.entry, withHeight());
        const shoot = async (html: string, width: (typeof WIDTHS)[number]) => { const p = await cam.open(html, width, false); open.push(p);
          await p.evaluate("document.activeElement && document.activeElement !== document.body && document.activeElement.blur()");
          await p.waitForTimeout(400);
          return cam.read(p, roots); };
        // A number with units is drawn in boxes of its script, which an old height never reached: there the drag has to show, and Auto take it back.
        const units = !!base.props?.dyn?.units && typeof height === "object";
        for (const width of WIDTHS) for (const place of PLACES) {
          const a = await shoot(docs[place], width), b = await shoot(old[place], width);
          const box = (s: Shot) => JSON.stringify(s.seen[0]!.rect);
          if (!a.seen[0]!.rect) { r.faults.push(`not drawn on ${place} ${width}`); continue; }
          // The steps are drawn as the look of the neighbouring setting, which has its own proof (box-height, answer-height, size).
          if (typeof height !== "string" && !units && (box(a) !== box(b) || await pixelsApart(a, b, 0))) r.faults.push(`${place} ${width}: drawn ${box(a)}, the old field ${box(b)}`);
          if (place === "page" && box(a) !== box(await shoot(bare.page, width))) r.effect.push(`page ${width}`);
        }
        if (option !== "Auto" && r.effect.length !== WIDTHS.length) r.faults.push(`the page keeps its height (${r.effect.join(", ") || "at both widths"})`);
      });
    } catch (e) { r.faults.push(`not driven: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`); }
    finally { await Promise.all(open.map(p => p.context().close())); }
  }
  return out;
}

/** Width in its row, seen where it counts: beside another part, on a phone too, in a column wide enough to tell Large from Full. */
function besideAnother(screen: Stored, list: Obj[], index: number) {
  (screen.frame as Obj).section_slot = { ...(screen.frame as Obj).section_slot, max_width_px: 720 };
  if (!list[index + 1] || list[index + 1]!.type === "ContinueButton") list.splice(index + 1, 0, { type: "TextBlock", question_id: "q_proof_next", props: { text: "The part beside it" } });
  const layout = { row: "row_proof", mobile: "keep" }, next = list[index + 1]!;
  next.layout = layout;
  return (part: Obj): Obj => ({ layout: { ...part.layout, ...layout } });
}

/** Width in its row, by S0's rule for it (contract X83): beside a neighbour Small, Medium and Large differ from each other and from Full; Full is
 *  the equal share, which Auto is too; and Full after Small brings that share back. One part goes through all of them in the editor, each saved
 *  and loaded again, and is measured on the visitor's page at both widths. */
async function rowWidth({ w, cam, openControl, setValue }: OwnKit, row: MapRow): Promise<OwnSaveResult[]> {
  const full = structuredClone(w.read(row.entry)), content = parse(full.section.content_json), at = find(content.components, row.entry)!, out: OwnSaveResult[] = [];
  const qid = String(at.list[at.index]!.question_id), base = plainPart(row.entry, at.list[at.index]!);
  Object.assign(base, { question_id: qid }, besideAnother(full, at.list, at.index)(base));
  at.list[at.index] = base;
  let now: Stored = { ...full, section: { ...full.section, content_json: JSON.stringify(content) } };
  const start = JSON.stringify(filled(content.components)), widths: Record<string, number[]> = {};
  const measure = async (s: Stored): Promise<number[]> => { const docs = await w.draw(row.entry, s), all: number[] = [];
    for (const width of WIDTHS) { const page = await cam.open(docs.page, width, false); try { const seen = (await cam.read(page, [rootOf(qid)])).seen[0]!;
      if (!seen.rect || !seen.shown) throw new Error(`not shown at ${width}`);
      // Its place in the row, not the box inside it: a part may be narrower than its share.
      all.push(Math.round(await page.evaluate<number>(`(() => { let e = document.querySelector(${JSON.stringify(rootOf(qid))}); while (e.parentElement && !e.parentElement.classList.contains("lg-el-row")) e = e.parentElement; return e.parentElement ? e.getBoundingClientRect().width : -1; })()`))); }
      finally { await page.context().close(); } }
    return all; };
  widths.Auto = await measure(now);
  for (const [step, option, stored] of [["Small", "Small", "s"], ["Medium", "Medium", "m"], ["Large", "Large", "l"], ["Small again", "Small", "s"], ["Full after Small", "Full", "full"]] as const) {
    const r: OwnSaveResult = { control: row.control, option: step, faults: [], effect: [], apart: [] };
    out.push(r);
    try {
      await w.stored(row.entry, structuredClone(now), async () => {
        const page = await openControl(row, w.read(row.entry), qid), shows = await setValue(page, row, { option, writes: [], value: stored } as never);
        if (!shows) { r.faults.push("the editor says it is picked already"); return; }
        const save = page.locator("#lg-section-save").first(), loaded = page.waitForEvent("load");
        loaded.catch(() => {});
        const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), save.click()]);
        if (reply.status() !== 200) { r.faults.push(`Save answered ${reply.status()}`); return; }
        await Promise.any([loaded, page.locator("[data-studio-save-problems]:visible > *").first().waitFor()]);
        now = structuredClone(w.read(row.entry));
        await openControl(row, now, qid);
        const wrong = await shows(), all = nodes(parse(now.section.content_json).components), node = all.find(n => String(n.question_id) === qid)!;
        if (wrong) r.faults.push(`after a reload ${wrong}`);
        if (node.layout?.width !== stored) r.faults.push(`stored ${JSON.stringify(node.layout)}`);
        const rest = structuredClone(parse(now.section.content_json).components) as Obj[];
        delete nodes(rest).find(n => String(n.question_id) === qid)!.layout.width;
        if (JSON.stringify(filled(rest as never)) !== start) r.faults.push("something else on the screen was changed too");
        widths[step] = await measure(now);
        r.effect.push(`${WIDTHS.map((width, i) => `${width}: ${widths[step]![i]} px, Auto ${widths.Auto![i]}`).join("; ")}`);
      });
    } catch (e) { r.faults.push(`not driven: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`); }
  }
  const last = out.at(-1)!, same = (a = "", b = "") => WIDTHS.filter((_, i) => widths[a]?.[i] === widths[b]?.[i]);
  // On a phone the row can be too narrow for every step; on a computer each of them has room.
  for (const [a, b] of [["Small", "Medium"], ["Small", "Large"], ["Medium", "Large"], ["Small", "Full after Small"], ["Medium", "Full after Small"], ["Large", "Full after Small"]] as const) {
    if (!widths[a] || !widths[b] || same(a, b).includes(1280)) last.faults.push(`${a} and ${b.split(" ")[0]} are one width at 1280: ${widths[a]?.[1]} px`);
  }
  if (same("Full after Small", "Auto").length !== WIDTHS.length) last.faults.push(`Full after Small is ${widths["Full after Small"]}, the equal share ${widths.Auto}`);
  if (String(widths["Small again"]) !== String(widths.Small)) last.faults.push("Small again is another width than Small");
  return out;
}

export const layout: OwnFamily = {
  controls: /\/more-(style|placement)\/(width-in-its-row|height|pull-up-over-the-part-above|side-by-side-with-the-next-part|when-it-sits-in-a-row-with-other-parts|fine-tune-position-up-to-48-px-each-way|space-above-and-below-overrides-the-section-gap)$/,
  saves: [[/\/width-in-its-row$/, rowWidth], [SHARED, sharedHeight], [/\/(side-by-side-with-the-next-part|when-it-sits-in-a-row-with-other-parts|fine-tune-position-up-to-48-px-each-way)$/, placementSave]],
};
