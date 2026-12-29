// Adapted from dyn-look-check7-suite. Each role owns its page cache, including desktop overrides.
import { existsSync, readFileSync } from "node:fs";
import { planProposal } from "../../src/admin/leadgen/looks-copy/save-plan";
import type { ProposalV1 } from "../../src/admin/leadgen/looks-copy/types";
import { chromium, type Browser } from "playwright";
import { afterAll, describe, expect, it, vi } from "vitest";
import { AFTER_KEY, WIDTHS, VIEWPORTS, checkLoad, phaseKeys, type LoadInput, type LoadResult, type Width } from "../../scripts/dyn-look/check7";
import type { FixedEdge } from "../../scripts/dyn-look/visible-gap";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../../src/public/leadgen/components/content-schema";
import { sectionDynPartId } from "../../src/public/leadgen/config-dto";
import { LOOK_SCOPE, LOOK_SHAPE, ROLES, effectiveLook, parseLookKey, lookCss, type LookValue, type LookValues, type RoleDef } from "../../src/public/leadgen/look/index";
import { indexedField } from "../../src/public/leadgen/look/binding-fields";
import { MAP_ROWS } from "../../src/public/leadgen/look/map/index";
import { partLookRows } from "../../src/public/leadgen/look/write-through";
import { PLACES, drawPlace, placeLimitation, progressOf, saveLook, setup, teardown, type Place, type Progress } from "./dyn-look-check7-pages";

const TIMEOUT = 300_000;

import {lookPanelRole} from "../../src/admin/leadgen/look-panel/model";
export function matrix(first:number) {
 const indexed=new Set(LOOK_SHAPE.field_forms?.indexed_markup?.map(x=>x.role));
 ROLES.filter(r=>r.elements.length||indexed.has(r.id)).forEach((selectedRole,index)=>describe("piece "+(first+index),()=>{
 const tested=[selectedRole].filter(r=>r.elements.length);
 const belongs=(role:RoleDef)=>role===selectedRole;
  const itemOnly = new Map<RoleDef, string[]>();
  for (const { role, key } of LOOK_SHAPE.field_forms?.indexed_markup ?? []) {
    const def = ROLES.find(r => r.id === role)!;
    if (!def.elements.length) itemOnly.set(def, [...(itemOnly.get(def) ?? []), key]);
  }
  type Batch = { suffix: string; predecessor?: string; names: Map<string, string> };
  const extras = new Map<string, Batch[]>();

 const model=lookPanelRole(selectedRole.id,MAP_ROWS,"funnel");
 const declared=model.tabs.flatMap(t=>t.keys.map(k=>k.key));
 const regular=itemOnly.get(selectedRole)??phaseKeys(selectedRole).keys;
 const desktop:Batch={suffix:LOOK_SHAPE.desktop.suffix,names:new Map()};
 for(const raw of declared) {
   const base=parseLookKey(raw)?.base;
   if(base && regular.includes(base) && raw===base+desktop.suffix)desktop.names.set(base,raw);
 }
 if(desktop.names.size)extras.set(selectedRole.id,[desktop]);
  let browser: Promise<Browser> | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  type Plant = (html: string, look: Record<string, LookValue>) => string;
  /** X34: the progress row's drawing (default: the role's, progressOf) and samples tried first (LoadInput.first). */
  type More = { progress?: Progress | null; batches?: Batch[]; safeArea?: Record<FixedEdge, number> } &
    Pick<LoadInput, "first" | "predecessor">;

  /** One page load for role × place × width, run one at a time (the saves share one fixture store). */
  function run(role: RoleDef, place: Place, width: Width, plant?: Plant, more: More = {}): Promise<LoadResult> {
    const next = queue.then(async () => {
      const page = await (await (browser ??= chromium.launch())).newPage({ viewport: VIEWPORTS[width] });
      try {
        if (more.safeArea) {
          const session = await page.context().newCDPSession(page);
          await session.send("Emulation.setSafeAreaInsetsOverride", { insets: more.safeArea });
        }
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
          return plant && !baseline ? plant(html, look) : html;
        };
        const frame = JSON.parse(String(h.everyPart?.funnel.frame_config_json ?? "null"));
        const items = itemOnly.get(role);
        const result = await checkLoad({ page, role, partLooks, partNodes, frame, draw, first: more.first, predecessor: more.predecessor,
          exact: items && { keys: items, suffix: "", inactive: false } });
        for (const { names, predecessor, suffix } of more.batches ?? []) {
          const inactive = (suffix === LOOK_SHAPE.desktop.suffix && width === 390) ||
            (suffix === LOOK_SHAPE.phone.suffix && width === 1280);
          try {
            const batch = await checkLoad({ page, role, partLooks, partNodes, frame, predecessor, draw: (look, edge) => draw(look, edge, predecessor),
              exact: { keys: [...names.keys()], suffix, inactive } });
            for (const [key, raw] of names) {
              result.results.set(raw, batch.results.get(key) ?? { ok: false, message: `${raw} not measured` });
            }
          } catch (e) {
            for (const raw of names.values()) result.results.set(raw, { ok: false, message: `${raw}: ${String(e)}` });
          }
        }
        return result;
      } finally { await page.close(); }
    });
    queue = next.catch(() => undefined);
    return next;
  }

  const loads = new Map<string, Promise<LoadResult>>();
  const limitations: { role: string; place: Place; width: Width; keys: string[]; reason: string }[] = [];
  const loadOf = (role: RoleDef, place: Place, width: Width, progress?: Progress) => {
    const id = `${role.id} ${place} ${width}${progress ? ` ${progress}` : ""}`;
    let pending = loads.get(id);
    if (!pending) loads.set(id, pending = run(role, place, width, undefined,
      { progress, batches: progress ? undefined : extras.get(role.id) }));
    return pending;
  };

  afterAll(async () => {

 await (await browser?.catch(()=>undefined))?.close();
 await teardown();
 },TIMEOUT);
 for(const width of WIDTHS) it(`T479.1-16 P08:ST-001 ${selectedRole.id} offered keys measured ${width}`,async()=>{
   const problems:string[]=[];
   const names=model.tabs.map(t=>t.group);
   if(names.length!==6||new Set(names).size!==6)problems.push("tabs "+names.join(","));
   for(const key of declared){
     const base=parseLookKey(key)?.base??key;
     if(!regular.includes(base))problems.push(key+" no phase");
     if(declared.filter(x=>x===key).length!==1)problems.push(key+" duplicate owner");
   }
   for(const r of MAP_ROWS.filter(r=>r.role===selectedRole.id&&r.kind==="look")){
     const chips=model.tabs.flatMap(t=>t.presets).filter(p=>p.control===r.control);
     const keys=chips.flatMap(p=>p.options.flatMap(o=>Object.keys(o.values)));
     for(const key of keys)if(!regular.includes(parseLookKey(key)?.base??key))problems.push(r.control+" "+key+" no measurement");
   }
   for(const place of PLACES){
     if(placeLimitation(selectedRole.id,place))continue;
     const result=await loadOf(selectedRole,place,width);
     for(const key of declared)if(!result.results.get(key)?.ok)problems.push(place+" "+key+" missing or failed");
   }
   expect(problems,"offered controls without measured owner").toEqual([]);
 },TIMEOUT);
  for (const role of [...tested, ...Array.from(itemOnly.keys()).filter(belongs)]) {
    const keys = itemOnly.get(role)?.slice() ?? phaseKeys(role).keys;
    for (const batch of extras.get(role.id) ?? []) keys.push(...batch.names.values());
    for (const place of PLACES) {
      const reason = placeLimitation(role.id, place);
      for (const width of WIDTHS) {
        if (reason) {
          limitations.push({ role: role.id, place, width, keys, reason });
          continue;
        }
        for (const key of keys) {
          it(`T479.1-14 P08:CT-F1 ${role.id} ${place} ${key} ${width}`, async () => {
            const result = (await loadOf(role, place, width)).results.get(key);
            if (indexedField(role.id, key)) console.log(`check7 ${role.id} ${place} ${width} ${key} — ${result?.message ?? "not measured"}`);
            if (!result?.ok) throw new Error(`${role.id} ${place} ${width}: ${result?.message ?? "not measured"}`);
          }, TIMEOUT);
        }
      }
    }
  }

  // X34: the named steps, drawn on the server in canvas and preview, for the roles inside the progress row.
  const STEPS_PLACES: readonly Place[] = ["canvas", "preview"];
  for (const role of tested.filter(r => progressOf(r.id) === "bar")) {
    // The names of named steps have their own switch, progress.show_step_names: proved by dyn-t344-2-names, "T344.2 line 2".
    const keys = phaseKeys(role).keys.filter(key => !(role.id === "progress_label" && key === "place.variant"));
    for (const place of STEPS_PLACES) {
      for (const width of WIDTHS) {
        for (const key of keys) {
          it(`T479.1-14 P08:CT-F1 ${role.id} ${place} ${key} (named steps) ${width}`, async () => {
            const result = (await loadOf(role, place, width, "steps")).results.get(key);
            if (!result?.ok) throw new Error(`${role.id} ${place} ${width} (named steps): ${result?.message ?? "not measured"}`);
          }, TIMEOUT);
        }
      }
    }
  }

}));
}
