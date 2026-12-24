// Check 7 (CONTRACT §9; S2 slice 3.7): "every control draws what it saves", measured in a real browser. Owner: "the
// sections are, in the CMS logic, a designless card, and the theme define the design language" — a look saved on the
// theme for a role must show in each drawing place. Report the Studio pop-up limitation separately from drawings.
// For each role × place × width, ONE browser page (scripts/dyn-look/check7.ts checkLoad): the place without the look
// is measured, a look holding a sample for every key of the phase is saved through the real admin handlers
// at its scope, the place is redrawn and every element of the role is measured. One test per
// role × place × width × key, titled `<role> <place> <width> <key>`, so the gate counts passed/total.
// Roles: env LOOKS_CHECK7_ROLES (a regex over role ids; unset = all). A role with no targets yet, and a phase state a
// role does not declare, are printed once as skipped by design (not tests). No Chromium → every test is skipped (the
// gate counts a skip as not passed, on purpose).
// describe("planted") runs once in the main file: a lookCss copy that drops text.letter_spacing (the drawn sheet replaced by it
// before loading) must turn the first element role's letter_spacing tests on the page red.
// describe("planted X30") and describe("planted X32"): the side rules removed, and above_after limited to one row.
// describe("planted R-k"): a listed card's row-gap off the stored value, and a row's second card drawn lower.
// X34: the roles inside the progress row (track, fill, label) are measured on the classic bar with its label shown
// (dyn-look-check7-pages.ts progressOf), and once more on the funnel's named steps in canvas and preview, titled
// `<role> <place> <width> <key> (named steps)` (the page and Play leave named steps to the steps script, whose host
// stays empty in check 7's pages). describe("planted X34"): a lookCss copy without progress_fill's rules turns every
// progress_fill key on the page red; describe("X34 no fill"): a fill colour with alpha 0 draws as no fill.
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
const hasBrowser = existsSync(chromium.executablePath());
const test = hasBrowser ? it : it.skip;

// Balanced by summed case durations in check7-release1.log. Main shares its shard
// with the as-sold proof and keeps the page, headline and progress_fill loads used below.
function groupOf(id: string) {
  if (["column", "header_row", "progress_row", "pinned_bar", "footer_row", "frame_background",
    "back_button", "chart_drawing", "group_box", "picture", "divider"].includes(id)) return "rows";
  if (["sub_line", "body_text", "helper_text", "legal_text", "highlight", "big_number",
    "field_label", "error_text", "chart_label", "button_text", "review_text"].includes(id)) return "legal";
  if (["answer_list", "answer_card", "answer_text", "answer_picture", "answer_tick", "chip", "button",
    "input", "unit_switch", "slider", "slider_fill", "slider_handle", "info_card", "info_card_text",
    "review_card", "slot"].includes(id)) return "actions";
  return "main"; // Also covers future roles.
}

export function check7Suite(group: ReturnType<typeof groupOf>) {
  const filter = process.env.LOOKS_CHECK7_ROLES;
  if (filter && group !== "main") {
    // Filtered callers use the main file. One case here says so: the gate refuses a file without cases.
    it("with a role filter, this file's roles run in dyn-look-check7.test.ts", () => {
      expect(readFileSync(new URL("../dyn-look-check7.test.ts", import.meta.url), "utf8")).toContain('check7Suite("main")');
    });
    return;
  }
  const belongs = (role: RoleDef) => !!filter || groupOf(role.id) === group;
  const rolePattern = new RegExp(`^(?:${filter || ".*"})$`);
  const selected = ROLES.filter(role => belongs(role) && rolePattern.test(role.id));
  if (filter && !selected.length)
    throw new Error(`LOOKS_CHECK7_ROLES="${filter}" matched no role. Use a pattern like "a|b" with no comma.`);
  const tested = selected.filter(role => role.elements.length > 0);
  // Indexed markup can draw without a CSS role element. The role-file shards cannot
  // discover those controls, so include their shape declarations in every run.
  const itemOnly = new Map<RoleDef, string[]>();
  for (const { role, key } of LOOK_SHAPE.field_forms?.indexed_markup ?? []) {
    const def = ROLES.find(r => r.id === role)!;
    if (!def.elements.length) itemOnly.set(def, [...(itemOnly.get(def) ?? []), key]);
  }

  if (!hasBrowser) console.log("check7 skipped: no Chromium for Playwright on this machine (npx playwright install chromium)");
  const noElements = selected.filter(role => !role.elements.length && !itemOnly.has(role)).map(role => role.id);
  if (noElements.length) console.log(`check7 skipped by design (role has no elements yet): ${noElements.join(", ")}`);
  for (const role of tested) {
    const { skipped } = phaseKeys(role);
    if (skipped.length) console.log(`check7 skipped by design (${role.id} has no such state): ${skipped.join(", ")}`);
  }

  // The private proposal supplies key spellings only. Always keep the ordinary phase matrix.
  // Keys with the same suffix and predecessor can share the existing checkLoad save rounds.
  type Batch = { suffix: string; predecessor?: string; names: Map<string, string> };
  const extras = new Map<string, Batch[]>();
  const file = process.env.LOOKS_CHECK7_PROPOSAL;
  if (file) {
    const proposal: ProposalV1 = JSON.parse(readFileSync(file, "utf8"));
    for (const { role, changes } of planProposal(proposal, { funnelId: proposal.funnel })) {
      const def = ROLES.find(r => r.id === role);
      if (!def || (!def.elements.length && !itemOnly.has(def))) throw new Error(`No check 7 target for ${role}`);
      const keys = itemOnly.get(def) ?? phaseKeys(def).keys;
      for (const raw of Object.keys(changes)) {
        if (keys.includes(raw)) continue; // Already has this exact ordinary title.
        const info = parseLookKey(raw);
        const key = info?.afterRole ? AFTER_KEY : info?.base;
        if (!info || !key || !keys.includes(key)) throw new Error(`No check 7 phase for ${role} ${raw}`);
        const suffix = raw.slice(info.base.length);
        const groups = extras.get(role) ?? [];
        let batch = groups.find(g => g.suffix === suffix && g.predecessor === info.afterRole);
        if (!batch) groups.push(batch = { suffix, predecessor: info.afterRole, names: new Map() });
        batch.names.set(key, raw);
        extras.set(role, groups);
      }
    }
  }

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
    let passed = 0, measured = 0;
    const partLevel = { count: 0, byReason: {} as Record<string, number> };
    for (const [id, pending] of loads) {
      const result = await pending.catch(() => undefined);
      if (!result) { console.log(`check7 ${id} load failed`); continue; }
      let ok = 0, parts = 0;
      for (const [key, r] of result.results) {
        if (r.partLevel) console.log(`check7 ${id} ${key} part-level ${JSON.stringify(r.partLevel)}`);
        if (!r.ok) continue;
        if (!r.partLevel) { ok++; continue; }
        // Count a successful cell once by writer or stored key. Keep individual values in the evidence above.
        const reasons = Object.values(r.partLevel).map(detail => detail.split(" = ")[0]);
        const reason = [...new Set(reasons)].sort().join(" + ");
        partLevel.byReason[reason] = (partLevel.byReason[reason] ?? 0) + 1;
        parts++;
      }
      passed += ok; measured += result.results.size; partLevel.count += parts;
      console.log(`check7 ${id} ${ok}/${result.results.size} (${result.elements} elements, ${parts} part-level)`);
    }
    for (const [reason, count] of Object.entries(partLevel.byReason)) console.log(`check7 part-level (${count} cases) — ${reason}`);
    let limited = 0;
    for (const { role, place, width, keys, reason } of limitations) {
      limited += keys.length;
      console.log(`check7 ${role} ${place} ${width} place limitation (${keys.length} cases) — ${reason}`);
    }
    console.log(`check7_json ${JSON.stringify({ passed, total: measured + limited, measured, limited, partLevel, limitations, loads: loads.size })}`);
    await (await browser?.catch(() => undefined))?.close();
    await teardown();
  }, TIMEOUT);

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
          test(`${role.id} ${place} ${width} ${key}`, async () => {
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
    const { keys } = phaseKeys(role);
    for (const place of STEPS_PLACES) {
      for (const width of WIDTHS) {
        for (const key of keys) {
          test(`${role.id} ${place} ${width} ${key} (named steps)`, async () => {
            const result = (await loadOf(role, place, width, "steps")).results.get(key);
            if (!result?.ok) throw new Error(`${role.id} ${place} ${width} (named steps): ${result?.message ?? "not measured"}`);
          }, TIMEOUT);
        }
      }
    }
  }

  if (group === "actions") test("planted: a base colour reaches the picked unit", async () => {
    const role = ROLES.find(r => r.id === "unit_switch")!;
    const key = "text.colour";
    const plant: Plant = html => html.replaceAll(':where(:not([aria-pressed="true"]))', "");
    expect((await loadOf(role, "page", 390)).results.get(key)?.ok).toBe(true);
    const red = (await run(role, "page", 390, plant)).results.get(key);
    expect(red).toMatchObject({ ok: false, message: expect.stringMatching(/picked.*keep/i) });
  }, TIMEOUT);

  // Item 71: what counts is the drawing. A colour that reaches only the box around the chart is red, and so is a wrong one on
  // the drawn mark itself.
  const boxOnly = (token: string, prop: string) => (html: string) => html.replace(new RegExp(`--lg-dyn-visuals-${token}:([^;}]+)`, "g"), `${prop}:$1`);
  const wrongMark = (html: string) => `${html}<style>.lg-dyn-visual stop{stop-color:#c0c!important}` +
    ".lg-dyn-visual [data-lg-dyn-bars] *,.lg-dyn-visual [data-lg-dyn-scale-pill]{background-color:#c0c!important}</style>";
  const chartPlants = [
    { group: "rows", id: "chart_drawing", key: "box.fill.colour", name: "on the box only", places: ["page", "play"], plant: boxOnly("fill", "background-color") },
    { group: "rows", id: "chart_drawing", key: "box.fill.colour", name: "with another colour on the mark", places: PLACES, plant: wrongMark },
    { group: "legal", id: "chart_label", key: "text.colour", name: "on the box only", places: ["page", "play"], plant: boxOnly("labels", "color") },
  ] as { group: string; id: string; key: string; name: string; places: readonly Place[]; plant: (html: string) => string }[];
  for (const { id, key, name, places, plant } of chartPlants.filter(p => p.group === group)) for (const place of places) {
    test(`planted: ${id} ${place} ${key} ${name} is red`, async () => {
      const role = ROLES.find(r => r.id === id)!;
      const good = (await loadOf(role, place, 390)).results.get(key);
      expect(good?.ok, good?.message).toBe(true);
      const bad = (await run(role, place, 390, (html, look) => key in look ? plant(html) : html)).results.get(key);
      expect(bad?.ok, bad?.message).toBe(false);
    }, TIMEOUT);
  }

  if (group !== "main") return;

  describe("planted", () => {
    const role = tested[0] ?? ROLES.find(r => r.elements.length > 0);
    const KEY = "text.letter_spacing";
    for (const width of WIDTHS) {
      test(`a lookCss copy that drops ${KEY} turns ${role?.id ?? "(no role)"} page ${width} ${KEY} red`, async () => {
        expect(role, "a look role with elements").toBeDefined();
        const h = await setup();
        const { breakpoints } = h.today.design(h.variant.funnel_design_id as string | null);
        let replaced = 0;
        const plant: Plant = (html, look) => {
          if (!(KEY in look)) return html;
          // The sheet the one writer draws for this look, and a copy of it without the key.
          const sheet = lookCss(LOOK_SCOPE, { [role!.id]: look }, breakpoints);
          const { [KEY]: _dropped, ...rest } = look;
          const planted = lookCss(LOOK_SCOPE, { [role!.id]: rest }, breakpoints);
          if (sheet && html.includes(sheet)) { replaced++; return html.replace(sheet, planted); }
          return html;
        };
        const [real, planted] = [await loadOf(role!, "page", width), await run(role!, "page", width, plant)];
        expect(replaced, "the page carries the look sheet the writer draws").toBe(1);
        expect(real.results.get(KEY)?.ok, real.results.get(KEY)?.message).toBe(true);
        const red = planted.results.get(KEY);
        expect(red?.ok, red?.message).toBe(false);
        expect(red?.message).toContain("letter-spacing");
        // Only the dropped key turns red.
        const changed = [...planted.results].filter(([key, r]) => r.ok !== real.results.get(key)?.ok).map(([key]) => key);
        expect(changed).toEqual([KEY]);
      }, TIMEOUT);
    }
  });

  test("bleed catches a narrower page box even when its computed width still spans the viewport", async () => {
    const role = ROLES.find(r => r.id === "page")!;
    const key = "place.bleed";
    const good = (await run(role, "page", 390)).results.get(key);
    expect(good?.ok, good?.message).toBe(true);
    const plant: Plant = (html, look) => look[key] === true
      ? `${html}<style>${LOOK_SCOPE}{scale:0.9 1!important}</style>` : html;
    const bad = (await run(role, "page", 390, plant)).results.get(key);
    expect(bad?.ok, bad?.message).toBe(false);
    expect(bad?.message).toContain("box is 351px, expected 390px");
  }, TIMEOUT);

  // X29/X30 (S0): a stored space draws as exactly that measured visible gap, in every place, because the drawing
  // function zeroes our built-in spacing on the side a look sets (look/css.ts lookSideCss: rules whose every declaration
  // is a unit-less 0). A canvas drawn without those rules must turn the headline's place.above red (the card's built-in
  // padding then shows on top of the stored value).
  describe("planted X30", () => {
    const role = ROLES.find(r => r.id === "headline");
    for (const width of WIDTHS) {
      test(`a canvas without the side rules turns headline canvas ${width} place.above red`, async () => {
        expect(role, "the headline role").toBeDefined();
        let removed = 0;
        const plant: Plant = html => html.replace(/[^{}]+\{(?:(?:margin|padding|row-gap)(?:-\w+)?:0!important;?)+\}/g,
          () => { removed++; return ""; });
        const [real, planted] = [await loadOf(role!, "canvas", width), await run(role!, "canvas", width, plant)];
        expect(removed, "the canvas carries side rules (once per save round)").toBeGreaterThan(0);
        expect(real.results.get("place.above")?.ok, real.results.get("place.above")?.message).toBe(true);
        const red = planted.results.get("place.above");
        expect(red?.ok, red?.message).toBe(false);
      }, TIMEOUT);
    }
  });

  test("fixed gaps respect the safe area and catch a shift that changes neither margin", async () => {
    const edges = ["top", "bottom"] as const;
    const role = ROLES.find(r => edges.every(edge => r.elements.some(e => "fixedEdge" in e && e.fixedEdge === edge)));
    expect(role, "a role with both viewport positions").toBeDefined();
    const selectors = role!.elements.flatMap(e => "fixedEdge" in e ? [`${LOOK_SCOPE} ${e.selector}`] : []);
    const more = { safeArea: { top: 9, bottom: 11 }, first: { "place.above": [2], "place.below": [3] } };
    const plant: Plant = (html, look) => "place.above" in look || "place.below" in look
      ? `${html}<style>${selectors.join(",")}{translate:0 6px!important}</style>` : html;
    const real = await run(role!, "page", 390, undefined, more);
    const shifted = await run(role!, "page", 390, plant, more);
    for (const [key, expected, moved] of [["place.above", 9, 15], ["place.below", 11, 5]] as const) {
      const good = real.results.get(key), bad = shifted.results.get(key);
      expect(good?.ok, good?.message).toBe(true);
      expect(good?.message).toContain(`is "${expected}px"`);
      expect(bad?.ok, bad?.message).toBe(false);
      expect(bad?.message).toContain(`should be "${expected}px", but the place draws "${moved}px"`);
    }
  }, TIMEOUT);

  // X32 (S0, CONTRACT §7): place.above_after.<role> is the gap below the element drawn right above, across wrappers. A
  // canvas whose above_after drawing never climbs out of the element's own row (X29's sibling rule: each afterScope
  // limited to its root) must turn the headline's place.above_after red: one canvas headline opens a wrapper that
  // follows another headline.
  describe("planted X32", () => {
    const role = ROLES.find(r => r.id === "headline");
    const KEY = "place.above_after.<role>";
    for (const width of WIDTHS) {
      test(`an above_after drawing limited to the element's own row turns headline canvas ${width} ${KEY} red`, async () => {
        expect(role, "the headline role").toBeDefined();
        let limited = 0;
        const plant: Plant = html => html.replaceAll(" to (:scope *:not(", () => { limited++; return " to (:scope *,:scope *:not("; });
        const [real, planted] = [await loadOf(role!, "canvas", width), await run(role!, "canvas", width, plant)];
        expect(limited, "the canvas carries above_after scopes").toBeGreaterThan(0);
        expect(real.results.get(KEY)?.ok, real.results.get(KEY)?.message).toBe(true);
        const red = planted.results.get(KEY);
        expect(red?.ok, red?.message).toBe(false);
      }, TIMEOUT);
    }
  });

  // R-k (S0 G1 card 004, fix1e): check 7 measures a listed answer card by its row and its container (check7.ts). Two
  // canvases at 390 (two-column rows) must turn answer_card place.above_after red: (a) the container's row-gap differs from
  // the stored value; (b) the second card of each row sits lower than the first (the split rows R-k removed).
  describe("planted R-k", () => {
    const role = ROLES.find(r => r.id === "answer_card");
    const KEY = "place.above_after.<role>";
    const width = WIDTHS[0];
    const more = { predecessor: role?.id };
    let control: LoadResult | undefined;
    test(`(a) a row-gap other than the stored value turns answer_card canvas ${width} ${KEY} red`, async () => {
      expect(role, "the answer_card role").toBeDefined();
      let changed = 0;
      const plant: Plant = (html, look) => {
        const v = look[`place.above_after.${role!.id}`];
        return typeof v === "number" ? html.replaceAll(`row-gap:${v}px!important`, () => { changed++; return `row-gap:${v + 6}px!important`; }) : html;
      };
      const real = control ??= await run(role!, "canvas", width, undefined, more);
      const planted = await run(role!, "canvas", width, plant, more);
      expect(changed, "the canvas draws the stored value as a row-gap").toBeGreaterThan(0);
      expect(real.results.get(KEY)?.ok, real.results.get(KEY)?.message).toBe(true);
      const red = planted.results.get(KEY);
      console.log(`planted R-k (a) red: ${red?.message}`);
      expect(red?.ok, red?.message).toBe(false);
    }, TIMEOUT);
    test(`(b) the second card of a row drawn lower turns answer_card canvas ${width} ${KEY} red`, async () => {
      expect(role, "the answer_card role").toBeDefined();
      const plant: Plant = html => `${html}<style>${LOOK_SCOPE} .lg-card-grid > .lg-card[data-lg-choice]:nth-child(2n){margin-top:9px!important}</style>`;
      const real = control ??= await run(role!, "canvas", width, undefined, more);
      const planted = await run(role!, "canvas", width, plant, more);
      expect(real.results.get(KEY)?.ok, real.results.get(KEY)?.message).toBe(true);
      const red = planted.results.get(KEY);
      console.log(`planted R-k (b) red: ${red?.message}`);
      expect(red?.ok, red?.message).toBe(false);
    }, TIMEOUT);
  });

  // X34: the bar's fill is a role of its own inside the progress row. A page whose look sheet is a lookCss copy without
  // progress_fill's rules (the one writer given every role but progress_fill) must turn every progress_fill key red.
  describe("planted X34", () => {
    const role = ROLES.find(r => r.id === "progress_fill");
    for (const width of WIDTHS) {
      test(`a lookCss copy without progress_fill's rules turns progress_fill page ${width} red`, async () => {
        expect(role, "the progress_fill role").toBeDefined();
        const h = await setup();
        const { breakpoints } = h.today.design(h.variant.funnel_design_id as string | null);
        const others = ROLES.filter(r => r.id !== role!.id);
        let replaced = 0;
        const plant: Plant = (html, look) => {
          const sheet = lookCss(LOOK_SCOPE, { [role!.id]: look }, breakpoints);
          if (!sheet || !html.includes(sheet)) return html;
          replaced++;
          return html.replace(sheet, lookCss(LOOK_SCOPE, { [role!.id]: look }, breakpoints, { roles: others }));
        };
        const [real, planted] = [await loadOf(role!, "page", width), await run(role!, "page", width, plant)];
        expect(replaced, "the page carries the look sheet the writer draws (once per save)").toBeGreaterThan(0);
        expect(real.results.get("box.fill.colour")?.ok, real.results.get("box.fill.colour")?.message).toBe(true);
        const fill = planted.results.get("box.fill.colour");
        expect(fill?.ok, fill?.message).toBe(false);
        expect(fill?.message).toContain("background-color");
        // Every key the real page draws turns red.
        const drawn = [...real.results].filter(([, r]) => r.ok).map(([key]) => key);
        expect(drawn.filter(key => planted.results.get(key)?.ok)).toEqual([]);
      }, TIMEOUT);
    }
  });

  // X34 (S2): a fill colour with alpha 0 (#00000000) draws as no fill. progress_fill, which every place draws with a
  // fill, saves it before the table's own samples (check7.ts colourRgb: alpha 00 → rgba(r, g, b, 0)).
  describe("X34 no fill", () => {
    const role = ROLES.find(r => r.id === "progress_fill");
    for (const place of PLACES) {
      test(`progress_fill ${place} 390 box.fill.colour #00000000 draws no fill`, async () => {
        expect(role, "the progress_fill role").toBeDefined();
        const result = (await run(role!, place, 390, undefined, { first: { "box.fill.colour": ["#00000000"] } })).results.get("box.fill.colour");
        expect(result?.ok, result?.message).toBe(true);
        expect(result?.message).toContain('box.fill.colour = "#00000000": background-color is "rgba(0, 0, 0, 0)"');
      }, TIMEOUT);
    }
  });
}
