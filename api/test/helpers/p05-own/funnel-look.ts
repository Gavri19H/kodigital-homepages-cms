// Own saves of "Look for the whole funnel" on a part: its look becomes the funnel's look of that kind of part, or its own look is taken away.
import type { MapRow } from "../../../src/public/leadgen/look/map/index";
import { filled, find, nodes, parse, plainPart, pressesOf, put, valuesOf, type Captures, type Obj, type OwnFamily, type OwnKit, type OwnSaveResult, type Stored } from "../dyn-look-p05-asold";

const AREA = "part_looks", USE = /^Use this look/;

async function lookSave({ w, openControl, rowOn, drawn }: OwnKit, row: MapRow, captures: Captures): Promise<OwnSaveResult[]> {
  const full = structuredClone(w.read(row.entry)), content = parse(full.section.content_json), at = find(content.components, row.entry), values = valuesOf(row, captures), out: OwnSaveResult[] = [];
  if (typeof values === "string" || !at) return [{ control: row.control, option: "", faults: [`not driven: ${at ? values : `its screen holds no ${row.entry}`}`], effect: [], apart: [] }];
  const sample = at.list[at.index]!, qid = String(sample.question_id);
  delete full.areas[AREA];
  const withNode = (n: Obj, area?: Obj): Stored => { at.list[at.index] = n; return { ...full, areas: { ...full.areas, ...area && { [AREA]: area } }, section: { ...full.section, content_json: JSON.stringify(content) } }; };
  const all = (s: Stored) => JSON.stringify(filled([parse(s.section.content_json), parse(s.section.dyn_json), s.theme, s.funnelTheme, s.frame]));
  /** The look of the kind as the editor itself stored it. */
  let kind: Obj | undefined;
  for (const caption of ["Use this look for every part of this kind", "Back to the funnel default"]) {
    const v = pressesOf(values).find(x => x.option === caption), r: OwnSaveResult = { control: row.control, option: caption, faults: [], effect: [], apart: [] }, use = USE.test(caption);
    out.push(r);
    try {
      await w.stored(row.entry, structuredClone(withNode(sample)), async () => {
        const before = structuredClone(w.read(row.entry)), page = await openControl(row, before, qid), at = rowOn(page, row.control);
        const button = at.locator(use ? "[data-m02-use]" : "[data-m02-reset]"), note = at.locator("[data-m02-note]");
        for (let i = 0; i < 25 && await button.isDisabled(); i++) await page.waitForTimeout(200); // the funnel is read first
        if (await button.isDisabled()) { r.faults.push(`the button is off: ${await button.getAttribute("title")}`); return; }
        if (use) {
          const [reply] = await Promise.all([page.waitForResponse(x => /PUT|POST|PATCH/.test(x.request().method())), button.click()]);
          if (reply.status() !== 200) { r.faults.push(`the press answered ${reply.status()}: ${(await reply.text()).slice(0, 300)}`); return; }
          const after = structuredClone(w.read(row.entry)), got = (after.areas[AREA] ?? {})[row.entry] as Obj | undefined;
          if (!got || !Object.keys(got).length) { r.faults.push("the funnel has no look for this kind after the press"); return; }
          if (v) {
            const want = Object.fromEntries(v.writes.map(x => x.path.slice(row.entry.length + 1)).map(path => [path, path.split(".").reduce<any>((o, k) => o?.[k], sample)]));
            if (JSON.stringify(filled(got)) !== JSON.stringify(filled(want))) r.faults.push(`stored ${JSON.stringify(got).slice(0, 300)}, not ${JSON.stringify(want).slice(0, 300)}`);
          }
          if (all(after) !== all(before)) r.faults.push("something else was changed too");
          kind = after.areas[AREA];
          // Another part of the kind, as Studio adds it, now looks like this one.
          const other = { ...plainPart(row.entry, sample), question_id: qid } as Obj;
          await drawn(row, qid, withNode(other, kind), withNode(other), null, r, caption, "added part");
          return;
        }
        const said = await note.textContent();
        await button.click();
        const save = page.locator("#lg-section-save").first();
        if (await save.isDisabled()) { r.faults.push(`the editor sees nothing to save (${await note.textContent() ?? said})`); return; }
        const loaded = page.waitForEvent("load");
        loaded.catch(() => {});
        const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), save.click()]);
        if (reply.status() !== 200) { r.faults.push(`Save answered ${reply.status()}: ${(await reply.text().catch(() => "")).slice(0, 300)}`); return; }
        await Promise.any([loaded, page.locator("[data-studio-save-problems]:visible > *").first().waitFor()]);
        const after = structuredClone(w.read(row.entry)), want = structuredClone(sample), own = nodes(parse(after.section.content_json).components).find(n => String(n.question_id) === qid)!;
        for (const x of v?.writes ?? []) put(want, x.path, null);
        const [a, b] = [own, want].map(n => JSON.stringify(filled(n)));
        if (a !== b) { const i = [...b!].findIndex((c, k) => c !== a![k]); r.faults.push(`stored …${a!.slice(Math.max(0, i - 60), i + 80)}, not …${b!.slice(Math.max(0, i - 60), i + 80)}`); }
        if (Object.keys(after.areas[AREA] ?? {}).length) r.faults.push("the funnel's look of this kind was changed too");
        await drawn(row, qid, after, before, null, r, caption, "sample part");
      });
    } catch (e) { r.faults.push(`not driven: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`); }
  }
  return out;
}

export const funnelLook: OwnFamily = { controls: /^part-(?!popup|exit-offer|answer-toast|create-account).*\/style\/look-for-the-whole-funnel$/, saves: [[/./, lookSave]] };
