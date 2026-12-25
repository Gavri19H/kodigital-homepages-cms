import { ANSWER_RULE_PREFIX, READY_RULE_PREFIX } from "../../../public/leadgen/dynamic/l1/rule-refs";
import type { LeadgenComponentNode } from "../../../public/leadgen/components/content-schema";
import { projectSectionComponents } from "../../../public/leadgen/config-dto";
import { evaluateComponents } from "../../../public/leadgen/runtime/dependencies";
import { flattenGridChildren } from "../../../public/leadgen/runtime/state";
import { validateSection } from "../../../public/leadgen/runtime/validation";
import { readL1Settings } from "../../../public/leadgen/dynamic/l1/area";
import { numberBounds } from "../../../public/leadgen/dynamic/l1/bounds";
import { matchShowWhen } from "../../../public/leadgen/dynamic/l1/cond";
import { readVariableSamples } from "../../../public/leadgen/dynamic/l1/samples";
import { groups as unitGroups } from "../../../public/leadgen/dynamic/l2/units";
import { sectionTiming } from "../../../public/leadgen/dynamic/l4/shared/timing-plan";
import { studioOffer } from "../../../public/leadgen/dynamic/l8/resolve";
import {
  addonComparison, formatMoney, perUnit, productPrice, type OfferAnswer,
} from "../../../public/leadgen/dynamic/l9/client/price";
import { pickedProduct, shownPlans } from "../../../public/leadgen/dynamic/l9/product-picks";
import { projectCheckout, renderPricedCheckout } from "../../../public/leadgen/dynamic/l9/model";

type Part = Record<string, unknown>;
type Checkout = ReturnType<typeof projectCheckout>["props"];
type Source = NonNullable<Checkout["source"]>;

function parts(nodes: Part[]): Part[] {
  return nodes.flatMap(node => Array.isArray(node?.children) ? [node, ...parts(node.children)] : [node]);
}

function productsFor(answer: OfferAnswer, props: Checkout) {
  if (props.mode !== "one_tap") return shownPlans(answer.products, props);
  const addons = answer.products.filter(product => product.addon);
  const byKey = new Map(addons.map(product => [product.key, product]));
  return props.products ? [...new Set(props.products)].flatMap(key => byKey.get(key) ?? []) : addons;
}

function pricedCheckout(props: Checkout, answer: OfferAnswer, version: string, deferMedia: boolean, theme?: Part) {
  const products = productsFor(answer, props);
  const picked = pickedProduct(products, props, version, undefined);
  if (!picked) return;
  const money = (cents: number) => formatMoney(cents, answer.currency, props.mode === "one_tap" && props.plan_cards_look?.hide_zero_decimals);
  return renderPricedCheckout(props, {
    picked: picked.key, version, theme, deferMedia,
    products: products.map(product => {
      const price = productPrice(answer, product);
      const unit = (cents: number) => money(perUnit(cents, product.interval, props.mode === "one_tap" ? "total" : props.price_shown));
      return { key: product.key, name: product.name, total: money(price.cents), price: unit(price.cents),
        comparison: props.mode === "one_tap" ? addonComparison(props.items?.[product.key]?.compare_at_cents, price.cents, answer.currency) : undefined,
        crossed: price.crossed === undefined ? undefined : money(price.crossed),
        crossedUnit: props.cross_unit && price.crossed !== undefined ? unit(price.crossed) : undefined, badge: price.badge };
    }),
  });
}

// A standalone popup has no preceding checkout in its draft. Use the selected
// version's first plan picker for the same initial choice as a fresh visit.
async function firstPicker(db: D1Database, quoteId: number, variant: number | null) {
  const { results } = await db.prepare(`
    SELECT s.content_json FROM leadgen_funnel_variant_sections p
    JOIN leadgen_sections s ON s.id = p.section_id
    WHERE (p.quote_id = ? OR p.variant_id = ?) AND s.status = 'active' AND s.content_json LIKE '%"Checkout"%'
    ORDER BY p.variant_id IS NOT NULL, p.position
  `).bind(quoteId, variant).all<{ content_json: string }>();
  for (const row of results) {
    try {
      const nodes = JSON.parse(row.content_json)?.components;
      if (!Array.isArray(nodes)) continue;
      for (const node of parts(nodes)) {
        if (node?.type !== "Checkout") continue;
        const { props } = projectCheckout(node);
        if (props.mode === "buy" && props.show.plans && props.source) return props;
      }
    } catch {
      // A damaged sibling section must not prevent a popup from finding
      // the next readable plan picker. Never rewrite the saved section.
      continue;
    }
  }
}

// The V2 Preview iframe runs no scripts. Prepare only the drawing data it
// needs, separately from the editable tree and from the visitor configuration.
export async function studioDrawing(db: D1Database, nodes: LeadgenComponentNode[], body: Part,
  funnel: unknown, variant: unknown) {
  const all = parts(nodes as unknown as Part[]);
  // Take a snapshot of earlier answers only on a directly opened results
  // screen. Keep branches live for questions the operator can still answer.
  const samplePlay = body.studio_play === true && body.studio_answers !== undefined &&
    !all.some(node => node?.internal_field);
  const filter = (body.studio_preview === true || samplePlay) && all.some(node => node?.conditional);
  const charts = all.filter(node => node?.type === "Visual" || node?.type === "Rating");
  const checkouts = all.filter(node => node?.type === "Checkout").map(node => projectCheckout(node).props);
  const context = typeof funnel === "string" && funnel && (filter || charts.length || checkouts.length)
    ? await db.prepare(`SELECT f.quote_id, v.id AS variant_id, v.variant_label
      FROM leadgen_funnels f LEFT JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
      WHERE f.public_id = ? AND (? IS NULL OR v.public_id = ?) ORDER BY v.id LIMIT 1`)
      .bind(funnel, variant || null, variant || null).first<{ quote_id: number; variant_id: number | null; variant_label: string }>() : null;
  const version = context?.variant_label ?? "A";
  const now = Date.now();
  const offers = new Map<string, OfferAnswer>();
  const key = (source: Source) => source.auction ?? source.offer;
  async function load(source?: Source) {
    if (!source || source.follow_payment) return;
    const id = key(source)!;
    if (!offers.has(id)) {
      const answer = await studioOffer(db, source, context?.quote_id ?? 0, now);
      if (answer) offers.set(id, answer);
    }
    return offers.get(id);
  }
  for (const props of checkouts) await load(props.source);
  function checkout(part: Part, theme?: Part) {
    const { props } = projectCheckout(part);
    const answer = props.source && offers.get(key(props.source) ?? "");
    return answer && pricedCheckout(props, answer, version, body.studio_canvas === true, theme);
  }

  const chartAnswers: Record<string, unknown> = Object.create(null);
  const chartUnits: Record<string, unknown> = Object.create(null);
  if (context && (filter || charts.length)) {
    const settings = await readL1Settings(db, context.quote_id);
    if (filter && !settings.samples["ready:chosen_plan"] && settings.calcs.some(calc => JSON.stringify(calc.tree).includes('"ready:chosen_plan"'))) {
      const picker = await firstPicker(db, context.quote_id, context.variant_id);
      const answer = await load(picker?.source);
      const plan = picker && answer && pickedProduct(productsFor(answer, picker), picker, version, undefined);
      if (plan) settings.samples["ready:chosen_plan"] = plan.name;
    }
    const overrides = body.studio_answers && typeof body.studio_answers === "object" ? body.studio_answers as Part : undefined;
    const { resolve, answersByRef, hiddenRefs } = await readVariableSamples(db, context.quote_id, settings, now, overrides);
    const valueOf = (field: string) => {
      // Preview starts on a fresh forward visit unless Test tools supplies a value.
      if (field === "dyn:l11:already_customer") return overrides?.[field] ?? false;
      if (field === "dyn:l12:opened_with_back" || field === "dyn:l9:exit_claimed" || field === "dyn:l9:coupon_applied") {
        return overrides?.[field] ?? "no";
      }
      if (field.startsWith(READY_RULE_PREFIX)) return resolve("ready:" + field.slice(READY_RULE_PREFIX.length));
      if (field.startsWith(ANSWER_RULE_PREFIX)) return resolve("answer:" + field.slice(ANSWER_RULE_PREFIX.length));
      if (field.startsWith("dyn:l1:calc_")) return resolve("calc:" + field.slice("dyn:l1:calc_".length));
      if (field.startsWith("dyn:l1:timer_")) return resolve("timer:" + field.slice("dyn:l1:timer_".length));
      return resolve(field.startsWith("answer:") ? field : "answer:" + field);
    };
    function visible(list: LeadgenComponentNode[]): LeadgenComponentNode[] {
      return list.filter(node => {
        if (!node.conditional) return true;
        // Preview can open any screen directly, with no navigation history.
        // Keep Back-only content inspectable until the simulation specifies how it opened.
        if ("when" in node.conditional && node.conditional.when === "dyn:l12:opened_with_back"
            && !Object.hasOwn(overrides ?? {}, node.conditional.when)) return true;
        numberBounds(node.conditional);
        return matchShowWhen(node.conditional, valueOf);
      }).map(node => {
        // A layout can itself be a public part (e.g. a slide deck). With
        // earlier screens absent the engine cannot re-evaluate its condition.
        const part = Array.isArray(node.children) ? { ...node, children: visible(node.children) } : node;
        if (!samplePlay || !part.conditional) return part;
        const { conditional, ...selected } = part;
        return selected;
      });
    }
    if (filter) nodes = visible(nodes);
    function chartValues(value: unknown) {
      if (!value || typeof value !== "object") return;
      const ref = (value as Part).var;
      if (typeof ref === "string" && ref.startsWith("answer:") && !hiddenRefs.has(ref)) {
        chartAnswers[ref.slice(7)] = resolve(ref);
        // Send only the referenced unit pair, never an unplayed question's answers or content.
        const units = answersByRef.get(ref)?.units;
        if (units) chartUnits[ref] = unitGroups.find(group => group.key === "units")?.project(units, {});
      }
      Object.values(value).forEach(chartValues);
    }
    for (const chart of charts) chartValues(chart.props);
  }
  return { nodes, checkout, chartAnswers, chartUnits, offers: Object.fromEntries(offers), version };
}

// The canvas has no runtime to apply the initial answer gate. Validate only
// the visible questions, using the same projection and checks as pageValid.
export function previewContinue(html: string, nodes: LeadgenComponentNode[], timing: unknown,
  dyn: Part | null, samples: unknown): string {
  const gate = sectionTiming({ continue_timing: timing, dyn });
  if (gate?.mode !== "valid_answers") return html;
  const answers = samples && typeof samples === "object" ? samples as Part : {};
  const parts = flattenGridChildren(projectSectionComponents(nodes));
  if (!validateSection(parts, answers, evaluateComponents(parts, answers).components).length) return html;
  const wait = gate.wait === "hidden" ? " hidden" : "";
  return html.replace(/<button\b[^>]* data-lg-continue(?=[\s>])/g,
    tag => tag + ' disabled aria-disabled="true" data-l2-wait="valid_answers"' + wait);
}

// Pending secret inputs are invisible until L2 masks them. Only the two
// scriptless canvases need this step. Never reveal the pending text field.
export function maskStudioInputs(html: string): string {
  return html.replace(/<input [^>]*data-l2-secret-pending=""[^>]*>/g, tag => {
    if (!tag.includes('type="text"')) return tag;
    return tag.replace('type="text"', 'type="password" autocomplete="off" readonly')
      .replace(' data-l2-secret-pending=""', "").replace("visibility:hidden", "");
  });
}
