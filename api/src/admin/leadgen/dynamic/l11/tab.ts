import { leadgenComponentName } from "../../../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../../../public/leadgen/components/registry";
import { dynPartId } from "../../../../public/leadgen/config-dto";
import { loopsTestEndings } from "../../../../public/leadgen/dynamic/l11/server/events";
import { escapeHtml } from "../../../templates/layout";
import { dynLibraryTiles } from "../slots";
import { jsonForScriptTag, renderConnectorControls } from "./connectors-ui";
import { readConnectorSections, readConnectorsArea, UNREADABLE_AREA } from "./routes";

export async function renderConnectorsPanel(
  { db, quoteId }: { db: D1Database; quoteId: number },
  extras: { planHtml?: string; testLinkHtml?: string } = {},
): Promise<string> {
  const [quote, area, rows, pixels] = await Promise.all([
    db.prepare("SELECT public_id FROM leadgen_quotes WHERE id = ?").bind(quoteId).first<{ public_id: string }>(),
    readConnectorsArea(db, quoteId),
    readConnectorSections(db, quoteId),
    db.prepare(`
      SELECT DISTINCT meta_pixel_id FROM leadgen_funnels
      WHERE quote_id = ? AND meta_pixel_id IS NOT NULL ORDER BY meta_pixel_id
    `).bind(quoteId).all<{ meta_pixel_id: string }>(),
  ]);
  if (!quote || !area) return `<p role="status">${quote ? UNREADABLE_AREA : "Funnel not found."}</p>`;

  for (const connector of area.connectors) {
    if (connector.preset === "loops" && connector.web?.test_address_pattern !== undefined) {
      connector.web.test_address_pattern = loopsTestEndings(connector.web.test_address_pattern).join(", ");
    }
  }
  const tileLabels = new Map(dynLibraryTiles().map(tile => [tile.defaultType, tile.label]));
  const sections = rows.map(({ public_id, name, nodes }) => ({
    public_id, name,
    parts: nodes.flatMap((node, index) => {
      if (typeof node?.type !== "string") return [];
      const props = node.props ?? {};
      const label = [props.label, props.name, props.title, props.text].find((text): text is string =>
        typeof text === "string" && text.trim().length > 0);
      const typeLabel = tileLabels.get(node.type) ??
        (Object.hasOwn(COMPONENT_CATALOG, node.type) ? leadgenComponentName(node.type) : `Part ${index + 1}`);
      return [{ id: dynPartId(node, index), label: label ?? typeLabel }];
    }),
  }));
  return `<section data-l11-connectors data-quote-public-id="${escapeHtml(quote.public_id)}">
  <style>
    [data-l11-plan] .table-wrapper { max-height: 65vh; overflow: auto; }
    [data-l11-grid] thead th { position: sticky; top: 0; z-index: 1; background: var(--c-bg-alt); }
    [data-l11-variable] input[readonly][data-dyn-pick-only] { display: none; }
  </style>
  <div class="table-actions">
    <button type="button" class="btn btn-secondary" data-l11-add>+ Connector</button>
    <button type="button" class="btn btn-primary" data-l11-save>Save</button>
  </div>
  <p role="status" data-l11-status></p>
  ${renderConnectorControls(area.connectors)}
  <div data-l11-plan>${extras.planHtml ?? ""}</div>
  <div data-l11-test-link>${extras.testLinkHtml ?? ""}</div>
  <script type="application/json" data-l11-area>${jsonForScriptTag(area)}</script>
  <script type="application/json" data-l11-sections>${jsonForScriptTag({ sections })}</script>
  <script type="application/json" data-l11-pixel-ids>${jsonForScriptTag(pixels.results.map(row => row.meta_pixel_id))}</script>
</section>`;
}
