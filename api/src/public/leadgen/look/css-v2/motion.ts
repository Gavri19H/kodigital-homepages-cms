import type { LookCssContext, LookCssDecl } from "../css";

// The shared phase loop already writes duration_ms for every phase.
export function write(c: LookCssContext, phase: string): LookCssDecl[] {
  const out: LookCssDecl[] = [];
  const add = (field: string, unit = "") => {
    const key = `motion.${phase}.${field}`;
    if (c.has(key)) out.push([`--lg-look-motion-${phase}-${field}`, `${c.get(key)}${unit}`]);
  };
  if (phase === "in") {
    add("start");
    add("stagger_ms", "ms");
  } else if (phase === "loop") {
    add("effect");
    // Preserve until_touch for the client. The iteration count applies only to the active loop.
    add("repeat");
  } else if (phase === "count") {
    add("from");
    add("in_turn");
  }
  return out;
}
