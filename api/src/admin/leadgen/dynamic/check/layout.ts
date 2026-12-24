import { isRecord, type CheckFinding, type CheckRule } from "./traps";

// Children of these stand beside each other, so a Spacer there adds no height to its neighbour's space.
const sideBySide = (node: Record<string, unknown>) => node.type === "Columns" || node.type === "GridContainer"
  || (node.type === "Stack" && isRecord(node.props) && node.props.direction === "horizontal");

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
        const dyn = isRecord(raw.props) && isRecord(raw.props.dyn) ? raw.props.dyn : {};
        const space = isRecord(dyn.spacing) ? dyn.spacing.space_above_below : undefined;
        if (stacked && raw.type !== "Spacer" && typeof space === "string" && space !== "none"
          && (isSpacer(nodes[i - 1]) || isSpacer(nodes[i + 1]))) {
          const qid = typeof raw.question_id === "string" ? raw.question_id : undefined;
          const key = `space_twice.${section}.${qid ?? `#${ordinal}`}`;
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

export const RULES: readonly CheckRule[] = [spaceTwice];
