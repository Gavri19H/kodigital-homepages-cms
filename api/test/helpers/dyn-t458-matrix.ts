// Check 7 run() fixture and draw callback, including the per-part precedence and toast cases.
import { chromium, type Browser } from "playwright";
import { VIEWPORTS, checkLoad, type LoadInput, type Width } from "../../scripts/dyn-look/check7";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../../src/public/leadgen/components/content-schema";
import { sectionDynPartId } from "../../src/public/leadgen/config-dto";
import { effectiveLook, type LookValue, type LookValues, type RoleDef } from "../../src/public/leadgen/look/index";
import { MAP_ROWS } from "../../src/public/leadgen/look/map/index";
import { partLookRows } from "../../src/public/leadgen/look/write-through";
import { drawPlace, progressOf, saveLook, setup, teardown, type Place, type Progress } from "./dyn-look-check7-pages";
import { offers, options, indexed } from "./dyn-t458-keys";
import { type KeyResult } from "../../scripts/dyn-look/check7";
let browser: Promise<Browser> | undefined;
export async function finish() {
  await (await browser?.catch(() => undefined))?.close();
  browser = undefined;
  await teardown();
}
export async function matrix(role: RoleDef, place: Place, width: Width) {
  const more: {progress?: Progress} = {};
  const saved = new Map<string, Set<string>>();
  const page = await (await (browser ??= chromium.launch())).newPage({ viewport: VIEWPORTS[width] });
  try {
    // No network: every request the documents make is answered 404.
    await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
    const h = await setup();
    // Resolve only the part's own stored values (including mapped controls), before any theme save.
    const partLooks = new Map<string, LookValues>();
    const partNodes = new Map<string, LeadgenComponentNode>();
    // Every row, not only this role's: the element of a Text part's row follows the part's kind (rowFor), and effectiveLook picks the role.
    const rows = MAP_ROWS;
    // The resolver attaches active pop-ups and the quote header outside the variant's screen list.
    const sections = [h, ...(h.everyPart ? [h.everyPart] : [])].flatMap(({ sections, input }) =>
      [...sections, ...(input.popups ?? []).map(r => r.section), ...(input.header ?? []).map(r => r.section)]);
    for (const section of sections) {
      const { components } = JSON.parse(String(section.content_json)) as LeadgenSectionContent;
      const partId = sectionDynPartId(components);
      const nodes = [...components];
      for (const node of nodes) {
        if (node.children) nodes.push(...node.children);
        const own = effectiveLook(role.id, { node: node.look, old: { part: { node } }, rows: partLookRows(node, rows) });
        if (Object.keys(own).length) partLooks.set(`${section.public_id}/${node.question_id}`, own);
        if (node.props?.dyn || node.type === "ImageBlock") partNodes.set(`${section.public_id}/${partId(node)}`, node);
      }
    }
    const draw = async (look: Record<string, LookValue> | null, position?: Parameters<LoadInput["draw"]>[1], before?: string) => {
      let stage = h;
      const baseline = !look;
      // Keep the ordinary group and its neighbours for base keys. Only a foldout has an opening body.
      if (position === "foldout") stage = { ...h, trigger: "part-foldout" };
      else if (position === "fade") stage = { ...h, trigger: "part-button" };
      else if (position === "backdrop") stage = { ...h, trigger: "part-text" };
      else if (position === "inpage") stage = { ...h, trigger: "part-in-page-progress" };
      else if (position === "own") look = { "place.row": "own", ...look };
      // The answer-message trigger reads the theme position before creating the element. Use the same
      // position on the baseline and on the real PATCH/readback, leaving the shared theme untouched.
      else if (position) {
        const dyn = h.record.dyn as { toast?: { place?: string } };
        const record = { ...h.record, dyn: { ...dyn, toast: { ...dyn?.toast, place: position } } };
        stage = { ...h, record, themesJson: JSON.stringify({ ...JSON.parse(h.themesJson), [h.themeId]: record }) };
      }
      // Start the classic bar with its label shown. Both choices go through the same theme PATCH.
      if (role.id === "progress_label" && (more.progress ?? progressOf(role.id)) === "bar") {
        look = { "place.variant": "label", ...look };
      }
      if (!look) return drawPlace(stage, place, stage.record, role.id, more.progress, before);
      const record = await saveLook(stage, role.id, look);
      if (typeof record === "string") throw new Error(record);
      const html = await drawPlace(stage, place, record, role.id, more.progress, before);
      if (!baseline) for (const [key, value] of Object.entries(look)) {
        const set = saved.get(key) ?? new Set<string>();
        // Item fields are stored by item identity.
        const values = typeof value === "object" && value && "items" in value
          ? Object.values(value.items as Record<string, LookValue>) : [value];
        for (const v of values) set.add(JSON.stringify(v));
        saved.set(key, set);
      }
      return html;
    };
    const frame = JSON.parse(String(h.everyPart?.funnel.frame_config_json ?? "null"));
    const input = { page, role, partLooks, partNodes, frame, draw };
    const keys = offers(role);
    const exact = (keys: string[]) => ({ keys, suffix: "", inactive: false });
    const { results } = await checkLoad({ ...input, exact: role.elements.length ? undefined : exact(indexed(role)) });
    const faults = new Map<string, string>();
    function inspect(keys: string[], cells: ReadonlyMap<string, KeyResult>) {
      for (const key of keys) {
        const cell = cells.get(key);
        if (!cell?.ok && !faults.has(key)) faults.set(key, cell?.message ?? "not measured");
      }
    }
    inspect(keys, results);
    // Try the remaining finite choices on this same page. A preferred sample
    // isn't proof: Check 7 can select a different candidate after scoring.
    const choices = keys.map(key => ({ key, values: options(role, key) }));
    for (let i = 0; i < Math.max(0, ...choices.map(c => c.values.length)); i++) {
      const first: Record<string, LookValue[]> = {};
      for (const { key, values } of choices) {
        const value = values[i];
        if (value !== undefined && !saved.get(key)?.has(JSON.stringify(value))) first[key] = [value];
      }
      const batch = Object.keys(first);
      if (!batch.length) continue;
      try {
        inspect(batch, (await checkLoad({ ...input, exact: exact(batch), first })).results);
      } catch (e) {
        for (const key of batch) if (!faults.has(key)) faults.set(key, String(e));
      }
    }
    for (const { key, values } of choices) for (const value of values)
      if (!saved.get(key)?.has(JSON.stringify(value))) faults.set(key + "=" + value, "not saved and measured");
    return faults;
  } finally { await page.close(); }
}
