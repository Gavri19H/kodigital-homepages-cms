import { lookEntryOf } from "../../../../public/leadgen/dynamic/r6-m02/looks";
import { rowsFor } from "../../../../public/leadgen/look/map/index";
import { rowFor } from "../../../../public/leadgen/look/project";
import { PART_ENTRIES } from "../../../../public/leadgen/look/save";
import { isRecord, numberedPages, type CheckFinding, type CheckRule } from "./traps";

// Children of these stand beside each other, so a Spacer there adds no height to its neighbour's space.
const sideBySide = (node: Record<string, unknown>) => node.type === "Columns" || node.type === "GridContainer"
  || (node.type === "Stack" && isRecord(node.props) && node.props.direction === "horizontal");

// The part's own space on one side adds height at some width. Its outer elements are the one its "Space above and below" is
// mapped to and the slot around it. A look wins over the older setting, a value for one width over the look's plain one.
const ownSpace = (node: Record<string, unknown>, side: "place.above" | "place.below"): boolean => {
  const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : {};
  const older = isRecord(dyn.spacing) ? dyn.spacing.space_above_below : undefined;
  const row = rowsFor(lookEntryOf(PART_ENTRIES, node) ?? "").find(r => r.binding.path === "props.dyn.spacing.space_above_below");
  const outer = [row && rowFor(row, node).role, "slot"].map(role => role && isRecord(node.look) ? node.look[role] : undefined).filter(isRecord);
  return ["", "@phone", "@desktop"].some(width => {
    const set = outer.flatMap(look => look[side + width] ?? look[side] ?? []);
    return (set.length ? set : [older]).some(v => typeof v === "number" ? v > 0 : typeof v === "string" && !/^(-.*|none|0(px)?)?$/.test(v));
  });
};

// R8-058. "Space above and below" is a margin on the part (l3/options.ts spacingOption). A Spacer next to it adds its own height.
export const spaceTwice: CheckRule = model => {
  const findings = new Map<string, CheckFinding>();
  for (const [section, screen] of new Map(model.screens.map(screen => [screen.section, screen]))) {
    let ordinal = 0;
    const visit = (nodes: readonly unknown[], stacked: boolean): void => {
      const isSpacer = (raw: unknown) => isRecord(raw) && raw.type === "Spacer" && !(isRecord(raw.props) && raw.props.variant === "line");
      for (const [i, raw] of nodes.entries()) {
        if (!isRecord(raw)) continue;
        ordinal++;
        if (stacked && raw.type !== "Spacer"
          && ((isSpacer(nodes[i - 1]) && ownSpace(raw, "place.above")) || (isSpacer(nodes[i + 1]) && ownSpace(raw, "place.below")))) {
          const qid = typeof raw.question_id === "string" ? raw.question_id : undefined;
          const key = `space_twice.${section}.${qid ?? `#${ordinal}`}`;
          if (isSpacer(nodes[i - 1]) && isSpacer(nodes[i + 1])) findings.set(key + ".b", { rule: "space_twice", key: key + ".b", level: "warning", section, qid, tab: "style", message: `“${screen.sectionName}”: a part has its own “Space above and below” and a Spacer next to it, so both spaces add up.` });
          findings.set(key, { rule: "space_twice", key, level: "warning", section, qid, tab: "style",
            message: `“${screen.sectionName}”: a part has its own “Space above and below” and a Spacer next to it, so both spaces add up. ` +
              "Remove the Spacer, or set that space back to “Section gap”." });
        }
        if (Array.isArray(raw.children)) visit(raw.children, !sideBySide(raw));
      }
    };
    visit(screen.nodes, true);
  }
  return [...findings.values()];
};

// R7-406. Adding a version copies the pages (quotes-handlers.ts forkVariant), so a later move reaches only the version it is
// made in. While a test runs visitors get both; without one only the first version is served.
export const orderDiffers: CheckRule = async (model, { db }) => {
  const { results } = await db.prepare(`SELECT v.public_id, v.variant_label, f.public_id AS funnel, f.funnel_name
    FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
    JOIN leadgen_funnel_ab_tests t ON t.funnel_id = f.id AND t.status = 'running'
    WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active' ORDER BY f.id, v.variant_label, v.id`)
    .bind(model.quote.id).all<{ public_id: string; variant_label: string; funnel: string; funnel_name: string }>();
  if (results.length < 2) return [];
  const pages = new Map<string, Map<string, number>>();
  const names = new Map<string, string>();
  for (const { page, number } of numberedPages(model)) {
    for (const { variant, section, sectionName } of page) {
      if (variant === null) continue;
      names.set(section, sectionName);
      const order = pages.get(variant) ?? new Map<string, number>();
      if (!order.has(section)) order.set(section, number);
      pages.set(variant, order);
    }
  }
  const findings: CheckFinding[] = [];
  const first = new Map<string, (typeof results)[number]>();
  for (const version of results) {
    const base = first.get(version.funnel);
    if (!base) { first.set(version.funnel, version); continue; }
    const other = pages.get(version.public_id);
    // Only screens both versions have: an added or removed screen is a difference the author sees.
    const common = [...pages.get(base.public_id) ?? []].filter(([section]) => other?.has(section));
    const swapped = common.flatMap(([before, at]) => common
      .filter(([after, then]) => at < then && other!.get(before)! > other!.get(after)!).map(([after]) => [before, after]))[0];
    if (!swapped) continue;
    findings.push({ rule: "order_differs", key: `order_differs.${version.public_id}`, level: "warning",
      message: `“${version.funnel_name}”: “${names.get(swapped[0]!)}” comes before “${names.get(swapped[1]!)}” in variant ${base.variant_label}, ` +
        `but after it in variant ${version.variant_label}. Moving a page changes only the variant you move it in. ` +
        "If the order is not what you are testing, move the page in the other variant too." });
  }
  return findings;
};

export const RULES: readonly CheckRule[] = [spaceTwice, orderDiffers];
