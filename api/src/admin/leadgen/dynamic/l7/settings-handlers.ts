import { fieldsOf } from "../../../../leadgen/answers";
import { readVehicleSource } from "../../../../leadgen/vehicles/props";
import { flattenComponents, type LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { collectAnswerKeyClaims, foreignAnswerKeysIn } from "../../../../public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../../../../public/leadgen/config-dto";
import type { AfterAnswer, LinkedWords } from "../../../../public/leadgen/dynamic/l2/shared/types";
import type { ScratchOptions } from "../../../../public/leadgen/dynamic/l3/options";
import type { ButtonAction } from "../../../../public/leadgen/dynamic/l4/shared/types";
import { projectPopups, validatePopups } from "../../../../public/leadgen/dynamic/l7/popups-model";
import type { DynAdminRoute } from "../../../../public/leadgen/dynamic/registry";
import { idSelector, parseJsonColumn, readJsonBody, type AdminContext } from "../../offers-handlers";
import { guardRecord, staleRecord, tagStored } from "../../record-etag";
import type { RuleBuilderField } from "../../rule-fields";

declare module "hono" {
  interface ContextVariableMap {
    l7SavedQuoteId?: number;
  }
}

interface PlacementRow {
  id: number;
  section_public_id: string;
  section_name: string;
  content_json: string | null;
  display_mode: string | null;
  page_number: number | null;
}

interface PopupItem {
  section_public_id: string;
  name: string;
}

interface QuestionItem {
  question_key: string;
  label: string;
  choices?: Array<{ value: string | number | boolean; label: string }>;
}

async function quoteId(c: AdminContext): Promise<number | null> {
  const selector = idSelector("quote", c.req.query("quote") ?? "");
  if (!selector) return null;
  const quote = await c.env.DB.prepare(selector.column === "id"
    ? "SELECT id FROM leadgen_quotes WHERE id = ?"
    : "SELECT id FROM leadgen_quotes WHERE public_id = ?"
  ).bind(selector.value).first<{ id: number }>();
  return quote?.id ?? null;
}

function storedPopupRow(db: D1Database, id: number) {
  return db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
    .bind(id, "popups").first<{ json: string }>();
}

// Include the quote's shared first page and all of its variants' slot candidates.
const inQuote = `p.quote_id = ? OR p.variant_id IN (
  SELECT v.id FROM leadgen_funnel_variants v
  JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
)`;

// The resolver reads a slotless shared page by page_id, even for a variant-owned placement.
const onSlotlessSharedPage = `p.page_id IN (
  SELECT shared.id FROM leadgen_funnel_pages shared WHERE shared.quote_id = ?
    AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_page_slots slot WHERE slot.page_id = shared.id)
)`;

function answerChoices(node: LeadgenComponentNode, field: RuleBuilderField): QuestionItem["choices"] {
  if (!field.choices || !Array.isArray(node.choices) ||
      node.type === "DropdownQuestion" || node.type === "SearchableDropdownQuestion") return field.choices;
  // Buttons emit the configured primitive. Native selects (including "Other")
  // and Yes/No buttons without configured choices emit their DOM string.
  const buttons = node.choices;
  return field.choices.map(({ label, value }) => ({
    label, value: buttons.find(choice => choice && String(choice.value) === value)?.value ?? value,
  }));
}

function addQuestion(questions: Map<string, QuestionItem>, key: string, label: string, choices: QuestionItem["choices"]) {
  const question: QuestionItem = questions.get(key) ?? { question_key: key, label };
  if (choices?.length) {
    const values = new Set(question.choices?.map(choice => choice.value));
    const merged = question.choices ??= [];
    for (const choice of choices) {
      if (values.has(choice.value)) continue;
      merged.push(choice);
      values.add(choice.value);
    }
  }
  questions.set(key, question);
}

function* screenAnswerNodes(screen: PlacementRow) {
  const nodes = parseSectionComponents(screen.content_json ?? "");
  const claims = collectAnswerKeyClaims(nodes);
  for (const node of flattenComponents(nodes)) {
    if (!node || typeof node !== "object") continue;
    yield { node, answers: fieldsOf(node, foreignAnswerKeysIn(claims, node)) };
  }
}

async function screenQuestions(screens: PlacementRow[]): Promise<QuestionItem[]> {
  const { questionRuleFields } = await import("../../rule-fields");
  const byField = (rows: PlacementRow[]) =>
    new Map(questionRuleFields(rows).map(field => [field.internal_field, field]));
  const quoteFields = byField(screens);
  const questions = new Map<string, QuestionItem>();
  for (const screen of screens) {
    let localFields: Map<string, RuleBuilderField> | undefined;
    for (const { node, answers } of screenAnswerNodes(screen)) {
      const vehicle = readVehicleSource(node.type, node.props);
      for (const { field: storedField } of answers) {
        let field = quoteFields.get(storedField);
        quoteFields.delete(storedField);
        // The make snapshot is stored alongside the answer without firing its own hook.
        if (vehicle && storedField !== node.internal_field) continue;
        // The answer hook emits each recorded field when a legacy question has no key.
        const key = node.question_key || storedField;
        if (typeof key !== "string" || !key.trim()) continue;
        if (!field) {
          localFields ??= byField([screen]);
          field = localFields.get(storedField);
        }
        if (!field) continue;
        const label = node.question_key && storedField !== node.internal_field
          ? (typeof node.props?.label === "string" && node.props.label.trim()) || screen.section_name
          : field.label;
        addQuestion(questions, key, label, vehicle ? undefined : answerChoices(node, field));
      }
    }
  }
  return [...questions.values()];
}

async function quoteSections(db: D1Database, id: number) {
  const { results } = await db.prepare(`
    SELECT s.id, s.public_id AS section_public_id, s.section_name, s.content_json, s.display_mode,
      CASE WHEN page.id IS NOT NULL THEN 1 + (SELECT COUNT(*) FROM leadgen_funnel_pages earlier
        WHERE (earlier.quote_id = ? AND (page.quote_id IS NULL OR earlier.position < page.position))
          OR (earlier.variant_id = page.variant_id AND earlier.position < page.position))
        WHEN p.variant_id IS NULL THEN 1 END AS page_number
    FROM leadgen_funnel_variant_sections p
    JOIN leadgen_sections s ON s.id = p.section_id
    LEFT JOIN leadgen_funnel_pages page ON page.id = p.page_id
    LEFT JOIN leadgen_funnel_page_slots slot ON slot.id = p.slot_id
    WHERE (${inQuote} OR (s.display_mode = ? AND ${onSlotlessSharedPage}))
      AND (s.display_mode IS NOT ? OR s.status = ?)
    ORDER BY p.variant_id IS NOT NULL, p.variant_id, COALESCE(page.position, p.position),
             COALESCE(slot.position, p.position), p.position, s.id
  `).bind(id, id, id, "popup", id, "popup", "active").all<PlacementRow>();

  const screens = new Map<string, PlacementRow>();
  const placedPopups = new Map<string, string>();
  const popupPages = new Map<string, Set<number>>();
  for (const row of results) {
    if (row.display_mode === "popup") {
      placedPopups.set(row.section_public_id, row.section_name);
      // The page's number as the board counts it: the shared first page, then the funnel's own; 0 = no page stored.
      popupPages.set(row.section_public_id, (popupPages.get(row.section_public_id) ?? new Set<number>()).add(row.page_number ?? 0));
    } else screens.set(row.section_public_id, row);
  }
  return { screens: [...screens.values()], placedPopups, popupPages, placements: results };
}

// "the first page", "page 3", "the first page and pages 2 and 5".
function placeWords(pages: Set<number>): string {
  const later = [...pages].filter(page => page > 1).sort((a, b) => a - b);
  const words = [
    ...(pages.has(1) ? ["the first page"] : []),
    ...(later.length ? [(later.length > 1 ? "pages " : "page ") + later.join(", ").replace(/, (\d+)$/, " and $1")] : []),
  ];
  return words.join(" and ") || "a page";
}

type PartScreen = Pick<PlacementRow, "section_public_id" | "section_name" | "content_json">;
type PartPopup = { popup: string; opened_by: string; screen: string; screen_name: string };

function screenPartPopups(screen: PartScreen): PartPopup[] {
  const refs: PartPopup[] = [];
  function add(popup: string | undefined, opened_by: string) {
    if (popup) refs.push({ popup, opened_by, screen: screen.section_public_id, screen_name: screen.section_name });
  }
  // The visitor projection keeps scratch containers and projects a question grid with its children.
  const parts = projectSectionComponents(parseSectionComponents(screen.content_json ?? ""));
  for (const part of parts.flatMap(part => part.children ?? [part])) {
    const dyn = part.dyn;
    if (!dyn) continue;
    const links = dyn.linked_words as LinkedWords | undefined;
    if (links) {
      for (const popup of new Set(links.links.map(link => link.popup))) add(popup, "Linked words");
    }
    const answer = dyn.after_answer as AfterAnswer | undefined;
    if (answer?.then === "popup") add(answer.popup, "After an answer");
    const button = dyn.button_action as ButtonAction | undefined;
    if (button?.do === "popup_open") add(button.popup, "A button");
    if (button?.do === "price_list") add(button.then_popup, "After a button applies a price list");
    add((dyn.scratch as ScratchOptions | undefined)?.popup, "A scratch card is revealed");
  }
  return refs;
}

async function partPopupRows(db: D1Database, id: number, placements: PartScreen[], ruleTargets: string[]) {
  // A part may also sit inside a rule's detached pop-up or a legacy shared-page placement
  // owned by another variant. Neither is a reason to expand the rule's screen picker.
  const { results: extra } = await db.prepare(`
    SELECT s.public_id AS section_public_id, s.section_name, s.content_json FROM leadgen_sections s
    WHERE (s.display_mode = 'popup' AND s.status = 'active' AND s.public_id IN (SELECT value FROM json_each(?)))
       OR (s.display_mode IS NOT 'popup' AND s.id IN (
         SELECT p.section_id FROM leadgen_funnel_variant_sections p WHERE ${onSlotlessSharedPage}
       ))
    ORDER BY s.id
  `).bind(JSON.stringify(ruleTargets), id).all<PartScreen>();
  const sources = new Map([...placements, ...extra].map(screen => [screen.section_public_id, screen]));
  const refs = [...sources.values()].flatMap(screenPartPopups);
  if (!refs.length) return [];
  // The rule picker is limited to 200 active sections. Resolve every authored target independently.
  const targets = [...new Set(refs.map(ref => ref.popup))];
  const { results } = await db.prepare(`
    SELECT public_id AS section_public_id, section_name AS name FROM leadgen_sections
    WHERE public_id IN (SELECT value FROM json_each(?))
  `).bind(JSON.stringify(targets)).all<PopupItem>();
  const names = new Map(results.map(item => [item.section_public_id, item.name]));
  return refs.map(ref => ({ ...ref, name: names.get(ref.popup) ?? "Pop-up no longer available" }));
}

export async function popupConditionFields(db: D1Database, quoteId: number): Promise<RuleBuilderField[]> {
  const { screens } = await quoteSections(db, quoteId);
  const { questionRuleFields, VISITOR_RULE_FIELDS } = await import("../../rule-fields");
  const fields = await questionRuleFields(screens, { db, quoteId });
  // questionRuleFields uses the first producer of a field and normalizes choices for auctions.
  // A pop-up compares the actual recorded answer, including the DOM string of a native select.
  const sources = new Map<string, LeadgenComponentNode>();
  for (const screen of screens) {
    for (const { node, answers } of screenAnswerNodes(screen)) {
      for (const { field } of answers) {
        if (!sources.has(field)) sources.set(field, node);
      }
    }
  }
  for (const field of fields) {
    const source = sources.get(field.internal_field);
    sources.delete(field.internal_field);
    if (!source || source.type === "TwoButtonYesNo") continue;
    const choices = answerChoices(source, field);
    if (choices?.length) field.stored_choices = choices.map(({ label, value }) => ({ label, stored: value }));
  }
  const keys = new Set(fields.map(field => field.internal_field));
  return [...fields, ...VISITOR_RULE_FIELDS.filter(field => !keys.has(field.internal_field))];
}

export const getPopupSettingsRoute: DynAdminRoute = {
  lane: "l7", method: "GET", path: "l7/settings",
  async handler(c) {
    const id = await quoteId(c);
    if (id === null) return c.json({ error: "Funnel not found" }, 404);
    const db = c.env.DB;
    const [stored, { screens, placedPopups: unlistedPlacements, popupPages, placements }] = await Promise.all([
      storedPopupRow(db, id),
      quoteSections(db, id),
    ]);
    // The editor round-trips these rules, including any omitted optional settings.
    await tagStored(c, stored?.json ?? null);
    const saved = parseJsonColumn(stored?.json ?? null);
    const rules = validatePopups(saved).length ? [] : (saved as { rules: { popup: string }[] }).rules;
    const ruleTargets = rules.map(rule => rule.popup);
    const [{ results: library }, partPopups, questions] = await Promise.all([
      db.prepare(`
        SELECT public_id AS section_public_id, section_name AS name FROM leadgen_sections
        WHERE display_mode = ? AND status = ?
        ORDER BY (public_id IN (SELECT value FROM json_each(?))) DESC, id DESC
        LIMIT ?
      `).bind("popup", "active", JSON.stringify(ruleTargets), 200).all<PopupItem>(),
      partPopupRows(db, id, placements, ruleTargets),
      screenQuestions(screens),
    ]);
    // Placements outside the picker limit still need removal warnings.
    const popups = library.map(item => ({ ...item, placed: unlistedPlacements.delete(item.section_public_id) }));
    return c.json({
      rules, popups,
      part_popups: partPopups,
      placed_popups: [...popups.filter(popup => popup.placed), ...[...unlistedPlacements].map(([section_public_id, name]) => ({ section_public_id, name }))]
        .map(popup => ({ name: popup.name, where: placeWords(popupPages.get(popup.section_public_id)!) })),
      ...(unlistedPlacements.size ? { otherPlacedPopupNames: [...unlistedPlacements.values()] } : {}),
      screens: screens.map(row => ({ section_public_id: row.section_public_id, name: row.section_name })),
      questions,
    });
  },
};

export const putPopupSettingsRoute: DynAdminRoute = {
  lane: "l7", method: "PUT", path: "l7/settings",
  publicChange: { quoteId: async c => c.get("l7SavedQuoteId") ?? null },
  async handler(c) {
    const id = await quoteId(c);
    if (id === null) return c.json({ error: "Funnel not found" }, 404);
    const body = await readJsonBody(c);
    const issues = validatePopups(body);
    const error = "Check the pop-up rules.";
    if (issues.length) return c.json({ error, issues }, 400);
    const { rules } = projectPopups(body);
    const json = JSON.stringify(body);
    const db = c.env.DB;
    const stored = await storedPopupRow(db, id), before = stored?.json ?? null;
    // What is stored already is a saved state, whatever version was sent: the answer to that save may have been lost.
    // An empty list is stored as no row.
    const same = before === json || (before === null && !rules.length);
    const guarded = !same && await guardRecord(c, before);
    if (guarded instanceof Response) return guarded;
    // A page opened before the rules had a version sends none. It can't know a rule the action menus made since: that one stays.
    if (c.req.header("If-Match") === undefined && projectPopups(parseJsonColumn(before)).rules.some(rule =>
      rule.id.startsWith("menu-") && !rules.some(sent => sent.id === rule.id))) return staleRecord(c);
    if (!rules.length) {
      if (stored && stored.json !== json) {
        // Slice 3.1d: a save that would switch a funnel's engine is refused.
        const { engineSwitchRefusal } = await import("../../../../public/leadgen/look/engine-guard");
        const refused = await engineSwitchRefusal(c.env, { quoteSettings: [{ quoteId: id, area: "popups", json: null }] });
        if (refused) return c.json(refused, 409);
        const deletion = await db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ? AND json <> ?" + (guarded ? " AND json IS ?" : ""))
          .bind(id, "popups", json, ...(guarded ? [before] : [])).run();
        if (guarded && !deletion.meta.changes) return staleRecord(c);
        if (deletion.meta.changes) c.set("l7SavedQuoteId", id);
        await tagStored(c, null);
      } else await tagStored(c, before);
      return c.json({ saved: true });
    }
    const { results } = await db.prepare(`
      SELECT s.public_id, s.display_mode FROM leadgen_sections s
      WHERE (s.display_mode = ? AND s.status = ? AND s.public_id IN (SELECT value FROM json_each(?)))
         OR (s.display_mode IS NOT ? AND s.id IN (
           SELECT p.section_id FROM leadgen_funnel_variant_sections p WHERE ${inQuote} OR ${onSlotlessSharedPage}
         ))
    `).bind("popup", "active", JSON.stringify(rules.map(rule => rule.popup)), "popup", id, id, id)
      .all<{ public_id: string; display_mode: string | null }>();
    const isPopup = new Map(results.map(row => [row.public_id, row.display_mode === "popup"]));
    for (const [i, rule] of rules.entries()) {
      if (isPopup.get(rule.popup) !== true) issues.push({
        path: `rules[${i}].popup`, code: "invalid_popup", message: `Rule ${i + 1}: Choose a pop-up section.`,
      });
      for (const [j, screen] of (rule.where ?? []).entries()) {
        if (isPopup.get(screen) !== false) issues.push({
          path: `rules[${i}].where[${j}]`, code: "invalid_screen", message: `Rule ${i + 1}: Choose a screen from this funnel.`,
        });
      }
    }
    if (issues.length) return c.json({ error, issues }, 400);
    if (before !== json) {
      // Slice 3.1d: a save that would switch a funnel's engine is refused.
      const { engineSwitchRefusal } = await import("../../../../public/leadgen/look/engine-guard");
      const refused = await engineSwitchRefusal(c.env, { quoteSettings: [{ quoteId: id, area: "popups", json }] });
      if (refused) return c.json(refused, 409);
      const write = await db.prepare(`
        INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json)
        SELECT ?, ?, ? WHERE NOT EXISTS (SELECT value FROM json_each(?) EXCEPT
          SELECT public_id FROM leadgen_sections WHERE display_mode = 'popup' AND status = 'active')
        ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json, updated_at = datetime('now')
        WHERE leadgen_dyn_quote_settings.json <> excluded.json${guarded ? " AND leadgen_dyn_quote_settings.json IS ?" : ""}
      `).bind(id, "popups", json, JSON.stringify(rules.map(rule => rule.popup)), ...(guarded ? [before] : [])).run();
      if (write.meta.changes) c.set("l7SavedQuoteId", id);
      else {
        const now = (await storedPopupRow(db, id))?.json ?? null;
        if (guarded && now !== before) return staleRecord(c);
        // Asked again inside the write: a pop-up archived since the check above would leave a rule that names nothing.
        if (now !== json) return c.json({ error: "A pop-up in this list was removed just now. Reload the page to see the rules." }, 409);
      }
    }
    await tagStored(c, json);
    return c.json({ saved: true });
  },
};
