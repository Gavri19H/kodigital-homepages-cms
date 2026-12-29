import type { LookCssContext, LookCssDecl } from "../css";

// The shared phase loop already writes duration_ms for every phase.
export function write(c: LookCssContext, phase: string): LookCssDecl[] {
  const out: LookCssDecl[] = [];
  const add = (field: string, unit = "") => {
    const key = `motion.${phase}.${field}`;
    if (c.has(key)) out.push([`--lg-look-play-${phase}-${field}`, `${c.get(key)}${unit}`]);
  };
  if (phase === "in") {
    add("start");
    add("stagger_ms", "ms");
  } else if (phase === "out") {
    add("stagger_ms", "ms");
    add("start");
  } else if (phase === "loop") {
    add("effect");
    // Preserve until_touch for the client. The iteration count applies only to the active loop.
    add("repeat");
    add("in_turn");
  } else if (phase === "count") {
    add("from");
    add("in_turn");
    add("carry_on");
  }
  if (phase === "in" || phase === "out") for (const field of ["direction", "scale_from", "bounce"]) add(field);
  return out;
}
