// Pure proposer (no fs, no DOM, no Node APIs; Worker-safe).
// Theme first: one rule per (role, property); an exception only where a card breaks the rule.
import { buttonPixelLimits } from "../../../public/leadgen/dynamic/l4/button-action";
import type { ButtonLook } from "../../../public/leadgen/dynamic/l4/shared/types";
import type { Exception, Observation, Proposal, Rule } from "./types";

const BELOW = / \(below (.+)\)$/;

function cmp(a: string | number, b: string | number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** JSON with object keys sorted at every level (arrays keep their order). */
export function stableStringify(x: unknown): string {
  return JSON.stringify(sortKeys(x));
}

function sortKeys(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(sortKeys);
  if (x && typeof x === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(x).sort(cmp)) out[k] = sortKeys((x as Record<string, unknown>)[k]);
    return out;
  }
  return x;
}

/** Most frequent value; tie -> smallest string. */
function mode(values: string[]): string {
  const counts: Record<string, number> = Object.create(null);
  for (const v of values) counts[v] = (counts[v] ?? 0) + 1;
  let best = "";
  let bestN = -1;
  for (const v of Object.keys(counts).sort(cmp)) {
    const n = counts[v] ?? 0;
    if (n > bestN) [best, bestN] = [v, n];
  }
  return best;
}

function bucket<T>(items: T[], key: (t: T) => string): [string, T[]][] {
  const out: Record<string, T[]> = Object.create(null);
  for (const t of items) (out[key(t)] ??= []).push(t);
  return Object.keys(out)
    .sort(cmp)
    .map((k) => [k, out[k] ?? []]);
}

function isFollowOn(r: Observation): boolean {
  return /only-in-/.test(r.prop) || /^(pos\.x|pin)\./.test(r.prop) || r.part === "content";
}

type ButtonSetting = {
  card: string; section: string; partType: "ContinueButton"; partIndex: number;
  button_look: Pick<ButtonLook, "max_width_px" | "inset_px" | "bottom_px" | "fade">;
};

function withinLimits(key: keyof typeof buttonPixelLimits, value: number): boolean {
  const [min, max] = buttonPixelLimits[key];
  return Number.isInteger(value) && value >= min && value <= max;
}

/** A pin has one L4 setting per part, shared by all viewport widths. */
export function buttonSettings(observations: Observation[]): ButtonSetting[] {
  const pins = observations.filter(r => r.prop.startsWith("pin.") && r.role === "part-button › button" &&
    r.state === "settled" && r.partType === "ContinueButton" && r.section && Number.isInteger(r.partIndex) && r.partIndex! >= 0);
  const settings: ButtonSetting[] = [];
  for (const [, rows] of bucket(pins, r => [r.section, r.partIndex].join("\u0000"))) {
    const look: ButtonSetting["button_look"] = {};
    const fades = rows.filter(r => r.prop === "pin.fade");
    if (fades.length && fades.every(r => r.orig === "true" && r.ours === "false")) look.fade = true;
    if (fades.length && fades.every(r => r.orig === "false" && r.ours === "true")) look.fade = false;

    const viewports = bucket(rows, r => String(r.width)).map(([, rs]) => rs).sort((a, b) => a[0]!.width - b[0]!.width);
    const measurements = (prop: string) => viewports.map(rs => {
      const same = rs.filter(r => r.prop === prop);
      const hit = same[0];
      if (!hit || !same.every(r => r.orig === hit.orig && r.ours === hit.ours)) return;
      const px = (s: string) => /^\d+(?:\.\d+)?px$/.test(s) ? parseFloat(s) : NaN;
      const orig = px(hit.orig), ours = px(hit.ours);
      if (Number.isFinite(orig) && Number.isFinite(ours)) return { width: hit.width, orig, changed: Math.abs(orig - ours) > 2 };
    });
    const widths = measurements("pin.width");
    const narrow = widths[0], wide = widths.at(-1);
    if (narrow && wide && narrow.width < wide.width) {
      // A helper or stacked action can own part of the clearance. Leave that footer's sizing alone.
      const bottoms = measurements("pin.bottom");
      const bottom = Math.round(bottoms[0]?.orig ?? NaN);
      const move = bottoms.some(b => b?.changed) && withinLimits("bottom_px", bottom) &&
        bottoms.every(b => b && Math.abs(b.orig - bottom) <= 2);
      // Even bottom_px alone activates pinnedButtonCss. Preserve the measured action cap and inset.
      const inset = Math.round((narrow.width - narrow.orig) / 2), cap = Math.round(wide.orig);
      if (bottoms.every(Boolean) && (move || widths.some(w => w?.changed)) &&
          withinLimits("inset_px", inset) && withinLimits("max_width_px", cap) &&
          widths.every(w => w && Math.abs(w.orig - Math.min(cap, w.width - 2 * inset)) <= 2)) {
        look.inset_px = inset;
        look.max_width_px = cap;
        if (move) look.bottom_px = bottom;
      }
    }
    if (Object.keys(look).length) {
      const { origCard: card, section, partIndex } = rows.sort((a, b) => cmp(a.origCard, b.origCard))[0]!;
      settings.push({ card, section: section!, partType: "ContinueButton", partIndex: partIndex!, button_look: look });
    }
  }
  return settings.sort((a, b) => cmp(a.card, b.card) || cmp(a.section, b.section) || a.partIndex - b.partIndex);
}

type GroupResult = { rules: Rule[]; exceptions: Exception[]; covered: number };

// These measurements describe a particular owner. A photo's aspect, for example, tells us
// nothing about a badge on the same screen or a drawing on a screen without a measured host.
export function localMeasurement(role: string, prop: string): boolean {
  if (prop === "space.first-top" || /^(circle|sheet)\./.test(prop)) return true;
  return (prop === "picture.size" || prop === "box.width" || prop === "box.height") &&
    (role.endsWith(" › chart drawing") || role.endsWith(" › picture") ||
      (role === "part-picture-answers › answer icon/picture" && prop === "picture.size"));
}

/** Steps 3, 4 and 6 for one (role, prop) group of rows. */
function buildGroup(role: string, prop: string, rows: Observation[], visible: (r: Observation) => boolean, ruleless = false, phoneW?: number): GroupResult {
  if (localMeasurement(role, prop)) {
    // The adapter locates all owners of a given value. Never let a repeated layer or a
    // different Visual on this card vote for the size of another part.
    const owners = bucket(rows, r => [r.origCard, r.width, r.section, r.partType, r.partIndex].join("\u0000"));
    const values = owners.flatMap(([, rs]) => rs.every(r => r.orig === rs[0]!.orig) ? [rs[0]!] : []);
    const exceptions = bucket(values, r => [r.origCard, r.width, r.orig].join("\u0000")).map(([, rs]) => {
      const { origCard: card, width, orig: value } = rs[0]!;
      return { card, width, role, prop, value };
    });
    return { rules: [], exceptions, covered: 0 };
  }
  const widths = bucket(rows, (r) => String(r.width))
    .map(([, rs]) => ({ width: rs[0]?.width ?? 0, cards: bucket(rs, (r) => r.origCard) }))
    .sort((a, b) => a.width - b.width);
  const perWidth = widths.map((w) => {
    const cards = w.cards.map(([card, rs]) => ({ card, rows: rs, value: mode(rs.map((r) => r.orig)) }));
    return { width: w.width, cards, ruleValue: mode(cards.map((c) => c.value)) };
  });
  const phone = perWidth[0];
  const widest = perWidth[perWidth.length - 1];
  if (!phone || !widest) return { rules: [], exceptions: [], covered: 0 };
  const hasDesktop = widest !== phone && widest.ruleValue !== phone.ruleValue;
  // Measured only wider than the narrowest width of the run (e.g. a desktop-only frame): the rule is desktop-only.
  const deskOnly = phoneW !== undefined && phone.width > phoneW;

  // Ruleless: no theme value; every measured card becomes an exception (NONE matches no measured value).
  const NONE = "\u0000none";
  const all: Rule = { role, prop, value: ruleless ? NONE : phone.ruleValue, width: deskOnly ? "desktop" : "all", cards: 0, covered: 0, of: 0 };
  const desktop: Rule = { role, prop, value: widest.ruleValue, width: "desktop", cards: 0, covered: 0, of: 0 };
  const exceptions: Exception[] = [];
  // The paired captures confirm these changes. Older visibility reports predate the probes.
  const confirmed = (role === "part-button › button" && prop === "state.hover.fill") ||
    (role === "part-button › pinned rows" && prop.startsWith("fade."));
  for (const w of perWidth) {
    const rule = hasDesktop && w === widest ? desktop : all;
    for (const c of w.cards) {
      rule.of += c.rows.length;
      rule.covered += c.rows.filter((r) => r.orig === rule.value).length;
      if (c.value === rule.value) rule.cards += 1;
      // Rows off the rule, minus known-invisible ones (orig != ours and not visible).
      const off = c.rows.filter((r) => r.orig !== rule.value && (r.orig === r.ours || confirmed || visible(r)));
      if (!off.length) continue;
      // All the card's elements agree -> one card-level exception; else one per (element, value).
      if (c.rows.every((r) => r.orig === c.value)) {
        exceptions.push({ card: c.card, role, prop, value: c.value, width: w.width });
        continue;
      }
      const seen = new Set<string>();
      for (const r of off) {
        const item = r.item ?? r.el;
        const k = `${item}\u0000${r.orig}`;
        if (seen.has(k)) continue;
        seen.add(k);
        exceptions.push({ card: c.card, role, prop, value: r.orig, width: w.width, item });
      }
    }
  }
  const rules = ruleless ? [] : hasDesktop ? [all, desktop] : [all];
  // Keep the built-in geometry unless the reference differs. A desktop default
  // still needs its own value when overriding a different phone measurement.
  if (prop.startsWith("fade.") || prop.startsWith("toast.")) {
    const changes = rows.filter(r => r.orig !== r.ours);
    if (!changes.length) return { rules: [], exceptions: [], covered: 0 };
    if (hasDesktop && changes.every(r => r.width === widest.width)) rules.shift();
  }
  return { rules, exceptions, covered: rules.reduce((s, r) => s + r.covered, 0) };
}

export function propose(observations: Observation[], opts: { visible(row: Observation): boolean; phoneW?: number }): Proposal {
  const rows = observations.filter((r) => !isFollowOn(r));
  const phoneW = opts.phoneW ?? (rows.length ? Math.min(...rows.map((r) => r.width)) : undefined);
  const rules: Rule[] = [];
  const exceptions: Exception[] = [];
  const keep = (g: GroupResult) => {
    rules.push(...g.rules);
    exceptions.push(...g.exceptions);
  };

  // An element's own box (box.*) is a theme value only when at least half the cards showing the role measured it;
  // otherwise most cards draw that element with no box, and the few that do are exceptions.
  const roleCards = new Map<string, Set<string>>();
  for (const r of rows) {
    const k = r.role.replace(BELOW, "");
    if (!roleCards.has(k)) roleCards.set(k, new Set());
    roleCards.get(k)?.add(r.origCard);
  }
  const fewCards = (role: string, prop: string, rs: Observation[]) =>
    prop.startsWith("box.") && new Set(rs.map((r) => r.origCard)).size * 2 < (roleCards.get(role)?.size ?? 0);

  // Every prop except space.above: base = role.
  for (const [, rs] of bucket(rows.filter((r) => r.prop !== "space.above"), (r) => `${r.role}\u0000${r.prop}`)) {
    const first = rs[0];
    if (first) keep(buildGroup(first.role, first.prop, rs, opts.visible, fewCards(first.role, first.prop, rs), phoneW));
  }

  // space.above: role is "<base> (below <kind>)". Per-kind rule vs pair rules; pairs win only if they cover more rows.
  const gaps = rows
    .filter((r) => r.prop === "space.above")
    .map((r) => {
      const m = BELOW.exec(r.role);
      return { base: m ? r.role.slice(0, m.index) : r.role, kind: m?.[1] ?? "none", row: r };
    });
  for (const [base, gs] of bucket(gaps, (g) => g.base)) {
    const perKind = buildGroup(base, "space.above", gs.map((g) => g.row), opts.visible, false, phoneW);
    const pairs = bucket(gs, (g) => g.kind).map(([kind, ks]) =>
      buildGroup(base, `space.above_after.${kind}`, ks.map((g) => g.row), opts.visible, false, phoneW),
    );
    const pairCovered = pairs.reduce((s, p) => s + p.covered, 0);
    if (pairCovered > perKind.covered) pairs.forEach(keep);
    else keep(perKind);
  }

  rules.sort((a, b) => cmp(a.role, b.role) || cmp(a.prop, b.prop) || cmp(a.width, b.width));
  exceptions.sort((a, b) => cmp(a.role, b.role) || cmp(a.prop, b.prop) || a.width - b.width || cmp(a.card, b.card) || cmp(a.item ?? "", b.item ?? ""));
  return { rules, exceptions };
}
