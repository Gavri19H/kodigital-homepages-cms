import { expect, it } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { partLookSheet, LOOK_SCOPE } from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { markupRecord, setField } from "../src/public/leadgen/look/reader";
import { partLookEdits, partLookRows, partReadBack, writePartEdits } from "../src/public/leadgen/look/write-through";
import { parts as surfaces } from "./helpers/dyn-look-check7-surfaces";
import { makePart, parts } from "./helpers/dyn-look-check7-inputs";

ensureDynamicRegistered();
const design = getFunnelDesign(null);
type Node = Record<string, any>;
function draw(node: Node) {
  // The DTO also carries the stored look for the sheet. Compare that sheet
  // directly, together with the HTML and the settings consumed by players.
  const { look, ...player } = toPublicComponent(node as never);
  return [partLookSheet(LOOK_SCOPE, [node], design.breakpoints), renderComponent(node as never, design),
    JSON.stringify(player)].join("\n");
}

function variants(kind: number, name: string, setting: string) {
  const entry = "part-" + name;
  const id = entry + "/style/" + setting;
  it(kind + " saves, reloads and draws every " + id + " choice", () => {
    const row = MAP_ROWS.find(r => r.control === id)!;
    const base = makePart(entry, 1);
    (parts[entry] ?? surfaces[entry])?.(base);
    const wrap = (node: Node) => ({ components: [node] });
    const drawings = new Set<string>();
    expect(row.kind).toBe("look");
    for (const { stored, path } of row.binding.valueMap) {
      const old = structuredClone(base);
      setField(old, path ?? row.binding.path, stored);
      const edits = partLookEdits(wrap({ ...base, props: {} }), wrap(old)).filter(e => e.row.control === id);
      expect(edits, String(stored)).toHaveLength(1);
      const saved = JSON.parse(JSON.stringify(writePartEdits(wrap(old), edits)));
      const node = saved.components[0];
      const look = node.look;
      expect(look).toEqual({ [row.role]: row.options[String(stored)] });
      const shown = (partReadBack(saved) as { components: Node[] }).components[0]!;
      expect(shown.props).toEqual(old.props);
      const view = markupRecord(node, look, partLookRows(node));
      expect(draw(view), String(stored)).toBe(draw(old));
      drawings.add(draw(old));
    }
    expect(drawings.size).toBe(row.binding.valueMap.length);
  });
}

variants(80, "button", "look");
variants(98, "beforeafter", "look");
variants(98, "foldout", "look");
variants(98, "loading-steps", "look");
variants(98, "slider", "look");
variants(98, "plan-cards", "layout");
variants(98, "timer", "digits-look");
variants(100, "addon-offer", "price-lines-look");
variants(100, "checkout", "summary-look");
