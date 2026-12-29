import { flattenComponents, leadgenComponentName } from "../../../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../../../public/leadgen/components/registry";
import { dynPartId, parseSectionComponents } from "../../../../public/leadgen/config-dto";
import { SITE_LINK_IS_HISTORY } from "../../../../leadgen/site-link";
import { loopsTestEndings } from "../../../../public/leadgen/dynamic/l11/server/events";
import { unmatchedLoopsTestEndings } from "../../../../public/leadgen/dynamic/l11/server/test-endings";
import { validateConnectorsForSave } from "../../../../public/leadgen/dynamic/l11/shared/validate";
import { escapeHtml } from "../../../templates/layout";
import { parseJsonColumn } from "../../offers-handlers";
import { CATALOGUE } from "../../inspector/catalogue.generated";
import { jsonForScriptTag, renderConnectorControls } from "./connectors-ui";
import { connectorAnswerNames, hiddenAnswersForSave, popupIdsForSections, readConnectorSections, readConnectorsArea, UNREADABLE_AREA } from "./routes";

export async function renderConnectorsPanel(
  { db, quoteId }: { db: D1Database; quoteId: number },
  extras: { planHtml?: string; testLinkHtml?: string } = {},
): Promise<string> {
  const [quote, area, rows, pixels, sites] = await Promise.all([
    db.prepare("SELECT public_id FROM leadgen_quotes WHERE id = ?").bind(quoteId).first<{ public_id: string }>(),
    readConnectorsArea(db, quoteId),
    readConnectorSections(db, quoteId),
    db.prepare(`
      SELECT DISTINCT meta_pixel_id FROM leadgen_funnels
      WHERE quote_id = ? AND meta_pixel_id IS NOT NULL ORDER BY meta_pixel_id
    `).bind(quoteId).all<{ meta_pixel_id: string }>(),
    db.prepare(`
      SELECT COALESCE(NULLIF(s.domain, ''), s.name, sq.site_id) AS label, sq.settings_overrides_json
      FROM leadgen_site_quotes sq LEFT JOIN sites s ON s.id = sq.site_id
      WHERE sq.quote_id = ? AND ${SITE_LINK_IS_HISTORY} ORDER BY label, sq.site_id
    `).bind(quoteId).all<{ label: string; settings_overrides_json: string | null }>(),
  ]);
  if (!quote || !area) return `<p role="status">${quote ? UNREADABLE_AREA : "Funnel not found."}</p>`;

  const measurementIds = sites.results.map(({ label, settings_overrides_json }) => {
    // Match readGa4MeasurementId in the public resolver. Only the quote's site link owns this ID.
    const settings = parseJsonColumn(settings_overrides_json);
    const id = typeof settings === "object" && settings !== null && "ga4_measurement_id" in settings
      ? settings.ga4_measurement_id : null;
    return { label, id: typeof id === "string" && id.trim() !== "" ? id : null };
  });
  // The form shows email endings. The editable area keeps the exact stored pattern for Save.
  const endingLabels = new Map<string, string>();
  const unmatchedEndings = new Map<string, string>();
  for (const { preset, web } of area.connectors) {
    const pattern = web?.test_address_pattern;
    if (preset !== "loops" || pattern === undefined) continue;
    const label = loopsTestEndings(pattern).join(", ");
    if (label !== pattern) endingLabels.set(pattern, label);
    const unmatched = unmatchedLoopsTestEndings(pattern).join(", ");
    if (unmatched) unmatchedEndings.set(pattern, unmatched);
  }
  // OL-07: a stored pixel that never sends says so at its field. The values are compared again in the open form.
  const pixelProblems = validateConnectorsForSave(area).flatMap(({ path, code, message }) => {
    const at = /^connectors\[(\d+)\]\.pixel\.(?:call\.)?(\w+)$/.exec(path);
    const connector = at && area.connectors[Number(at[1])];
    if (!at || !connector?.pixel || (code !== "pixel_name_taken" && code !== "unusable_address")) return [];
    // Keep the legacy editor's stored-value explanation separate from the Save refusal.
    if (code === "unusable_address") message = connector.name + ": " + "visitors' browsers can't load a script from this address, so this pixel never sends. Enter the public script address from the pixel's own code.";
    const key = at[2]!;
    const text = message.slice(connector.name.length + 2);
    return [{ id: connector.id, key, value: key === "script_url" ? connector.pixel.script_url : connector.pixel.call[key as "global"],
      message: text[0]!.toUpperCase() + text.slice(1) }];
  });
  // Loaded here: the inspector itself imports this lane's scripts.
  const { entryForNode } = await import("../../inspector/engine");
  // A part is called what the editor's panel calls it (inspector/engine.ts partName); an older type has only its own name.
  // The whole part decides: a Tick box and a Yes / No have one type and other settings.
  const editorName = (node: Parameters<typeof entryForNode>[0]) => {
    const entry = entryForNode(node);
    return entry === "part-older" ? leadgenComponentName(node.type) : CATALOGUE.find(item => item.id === entry)?.name;
  };
  // R7-033: the report name, with the name the event carries beside it (client/parts.ts partName).
  // By screen, then part: two screens can use the same part id.
  const partNames: Record<string, Record<string, string>> = {};
  const sections = rows.map(({ public_id, name, nodes, display_mode, passwordPart }) => ({
    passwordPart,
    public_id, name,
    ...(display_mode === "popup" && { popup: true }),
    parts: nodes.flatMap((node, index) => {
      if (typeof node?.type !== "string") return [];
      const props = node.props ?? {};
      const label = [props.label, props.name, props.title, props.text].find((text): text is string =>
        typeof text === "string" && text.trim().length > 0);
      const typeLabel = editorName(node) ??
        (Object.hasOwn(COMPONENT_CATALOG, node.type) ? leadgenComponentName(node.type) : `Part ${index + 1}`);
      const id = dynPartId(node, index);
      const report = node.question_key?.trim();
      const text = label?.trim() ?? (report || id);
      const sent = text.includes("{{") ? "sent as its text on the page" : `sent as "${text.length > 60 ? text.slice(0, 59).trimEnd() + "…" : text}"`;
      (partNames[public_id] ??= {})[id] ??= report === text ? text : `${report || typeLabel} · ${sent}`;
      return [{ id, label: label ?? typeLabel }];
    }),
  }));
  const popupIds = await popupIdsForSections(db, quoteId, rows);
  // Placements already have names, including older placements of archived sections.
  const popupNames = new Map(rows.filter(row => row.display_mode === "popup").map(row => [row.public_id, row.name]));
  const answerScreens: Pick<(typeof rows)[number], "nodes">[] = [...rows];
  if (popupIds.length) {
    const { results } = await db.prepare(`
      SELECT s.public_id AS id, s.section_name AS name, s.content_json
      FROM json_each(?) ref JOIN leadgen_sections s ON s.public_id = ref.value
      WHERE s.display_mode = ? AND s.status = ? ORDER BY ref.key
    `).bind(JSON.stringify(popupIds), "popup", "active").all<{ id: string; name: string; content_json: string | null }>();
    for (const { id, name, content_json } of results) {
      popupNames.set(id, name);
      answerScreens.push({ nodes: flattenComponents(parseSectionComponents(content_json ?? "")) });
    }
  }
  const popups = Array.from(popupNames, ([id, name]) => ({ id, name }));
  return `<section data-l11-connectors data-quote-public-id="${escapeHtml(quote.public_id)}">
  <style>
    [data-l11-plan] .table-wrapper { max-height: 65vh; overflow: auto; }
    [data-l11-grid] thead th { position: sticky; top: 0; z-index: 1; background: var(--c-bg-alt); }
    [data-l11-status] { white-space: pre-line; }
    /* OL-09: on a phone each send is a block of named lines. The window decides, not the box: the editor is 34rem wide on
       every computer, and there the log stays the table it was. */
    @media (max-width: 640px) {
      [data-l11-send-log] .table, [data-l11-send-log] .table tbody, [data-l11-send-log] .table tr, [data-l11-send-log] .table caption { display: block; }
      [data-l11-send-log] .table thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
      [data-l11-send-log] .table tr { padding: 8px 0; border-bottom: 1px solid var(--c-border); }
      [data-l11-send-log] .table td { display: grid; grid-template-columns: 7em minmax(0, 1fr); gap: 8px; padding: 2px 0; border: 0; overflow-wrap: anywhere; }
      [data-l11-send-log] .table td:not([data-label]) { display: block; }
      [data-l11-send-log] .table td:empty { display: none; }
      [data-l11-send-log] .table td[data-label]::before { content: attr(data-label); color: var(--c-muted); }
    }
    [data-l11-variable] input[readonly][data-dyn-pick-only] { display: none; }
  </style>
  <div class="table-actions">
    <button type="button" class="btn btn-secondary" data-l11-add>+ Connector</button>
    <button type="button" class="btn btn-primary" data-l11-save>Save</button>
  </div>
  <p role="status" data-l11-status></p>
  ${renderConnectorControls(area.connectors, measurementIds)}
  <div data-l11-plan>${extras.planHtml ?? ""}</div>
  <div data-l11-test-link>${extras.testLinkHtml ?? ""}</div>
  <script type="application/json" data-l11-area>${jsonForScriptTag(area)}</script>
  <script type="application/json" data-l11-loops-endings>${jsonForScriptTag([...endingLabels])}</script>
  <script type="application/json" data-l11-loops-unmatched>${jsonForScriptTag([...unmatchedEndings])}</script>
  <script type="application/json" data-l11-sections>${jsonForScriptTag(popups.length ? { sections, popups } : { sections })}</script>
  <script type="application/json" data-l11-part-names>${jsonForScriptTag(partNames)}</script>
  <script type="application/json" data-l11-answers>${jsonForScriptTag(connectorAnswerNames(answerScreens))}</script>
  <script type="application/json" data-l11-hidden-answers>${jsonForScriptTag(hiddenAnswersForSave(rows))}</script>
  <script type="application/json" data-l11-pixel-problems>${jsonForScriptTag(pixelProblems)}</script>
  <script type="application/json" data-l11-pixel-ids>${jsonForScriptTag(pixels.results.map(row => row.meta_pixel_id))}</script>
</section>`;
}
