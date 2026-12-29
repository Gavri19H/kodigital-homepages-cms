import type { LeadgenComponentNode } from "../../../public/leadgen/components/content-schema";
import { parseSectionComponents, projectSectionComponents, type PublicSectionComponent } from "../../../public/leadgen/config-dto";
import { dedupeSharedFirstPage, loadSharedPages, loadVariantPages, type ResolvedFunnelPage } from "../../../public/leadgen/resolver";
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
import { buildSummaryLines } from "../../../public/leadgen/dynamic/l9/client/summary";
import { pickedProduct, shownPlans } from "../../../public/leadgen/dynamic/l9/product-picks";
import { projectCheckout, renderPricedCheckout } from "../../../public/leadgen/dynamic/l9/model";
import { needsPagePick, pagePlanPicks } from "../../../public/leadgen/dynamic/l9/page-picks";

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

function pricedCheckout(props: Checkout, answer: OfferAnswer, version: string, deferMedia: boolean, theme?: Part, desktopMin?: string) {
  const products = productsFor(answer, props);
  const picked = pickedProduct(products, props, version, undefined);
  // An add-on that is gone from the offer: the visitor keeps the steps and both buttons, without a plan.
  if (!picked && props.mode !== "one_tap") return;
  // Price and rhythm are both those of the plan it renews into (client/plans.ts, the line under the plans).
  const renews = picked && (answer.products.find(product => product.key === picked.renews_into) ?? picked);
  const money = (cents: number) => formatMoney(cents, answer.currency, props.mode === "one_tap" && props.plan_cards_look?.hide_zero_decimals);
  const today = picked && productPrice(answer, picked);
  return renderPricedCheckout(props, {
    saleSummary: picked && today && props.mode === "buy" && props.show.summary && today.crossed !== undefined
      ? buildSummaryLines(answer, { ...picked, regular_cents: today.crossed }, today, props) : undefined,
    picked: picked?.key ?? "",
    renewal: !picked || !renews || picked.interval.unit === "once" || renews.interval.unit === "once" ? undefined
      : { price: money(renews.regular_cents), period: `${renews.interval.count} ${renews.interval.unit}${renews.interval.count === 1 ? "" : "s"}` },
    version, theme, deferMedia, desktopMin, cents: answer.currency.decimals > 0,
    products: products.map(product => {
      const price = product === picked && today ? today : productPrice(answer, product);
      const unit = (cents: number) => money(perUnit(cents, product.interval, props.mode === "one_tap" ? "total" : props.price_shown));
      return { key: product.key, name: product.name, total: money(price.cents), price: unit(price.cents),
        comparison: props.mode === "one_tap" ? addonComparison(props.items?.[product.key]?.compare_at_cents, price.cents, answer.currency) : undefined,
        crossed: price.crossed === undefined ? undefined : money(price.crossed),
        crossedUnit: props.cross_unit && price.crossed !== undefined ? unit(price.crossed) : undefined, badge: price.badge, once: product.interval.unit === "once" };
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

// Preview and Play request one section at a time. Use its draft in place of
// the stored section, and include all sibling candidates before filtering.
async function previewPicks(db: D1Database, body: Part, draft: Checkout[],
  context: { quote_id: number; variant_id: number | null } | null, pages?: ResolvedFunnelPage[]) {
  if (body.studio_preview !== true && body.studio_play !== true && body.studio_canvas !== true) return;
  if (!draft.some(needsPagePick)) return;
  const id = body.section_public_id;
  if (body.display_mode === "popup" || !id) return pagePlanPicks(draft);
  // A theme override or a preview with the frame off can omit the frame's page plan.
  if (!pages) {
    if (!context?.variant_id) return pagePlanPicks(draft);
    const [shared, variant] = await Promise.all([
      loadSharedPages(db, context.quote_id), loadVariantPages(db, context.variant_id),
    ]);
    pages = dedupeSharedFirstPage([...shared, ...variant], shared.length);
  }
  const matches = pages.filter(page => page.slots.some(slot =>
    slot.candidates.some(({ section }) => section.public_id === id)));
  if (matches.length > 1) return;
  if (!matches.length) return pagePlanPicks(draft);
  // Playing from the start can include the unsaved list in another section.
  const sibling = body.studio_sibling as { id?: unknown; display_mode?: unknown; content?: unknown } | undefined;
  const checkouts = draft.slice();
  for (const slot of matches[0]!.slots) for (const { section } of slot.candidates) {
    const edited = sibling?.id === section.public_id ? sibling : undefined;
    if (section.public_id === id || (edited ? edited.display_mode : section.display_mode) === "popup") continue;
    const nodes = parseSectionComponents(edited ? JSON.stringify(edited.content) : section.content_json);
    for (const part of parts(nodes as unknown as Part[])) {
      if (part?.type === "Checkout") checkouts.push(projectCheckout(part).props);
    }
  }
  return pagePlanPicks(checkouts);
}

// The V2 Preview iframe runs no scripts. Prepare only the drawing data it
// needs, separately from the editable tree and from the visitor configuration.
export async function studioDrawing(db: D1Database, nodes: LeadgenComponentNode[], body: Part,
  funnel: unknown, variant: unknown, pages?: ResolvedFunnelPage[]) {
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
  const pickFor = await previewPicks(db, body, checkouts, context, pages);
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
  function checkout(part: Part, theme?: Part, desktopMin?: string) {
    const { props } = projectCheckout(part);
    Object.assign(props, pickFor?.(props));
    const answer = props.source && offers.get(key(props.source) ?? "");
    return answer && pricedCheckout(props, answer, version, body.studio_canvas === true, theme, desktopMin);
  }
  function applyPlayPicks(components: PublicSectionComponent[]) {
    if (!pickFor) return;
    for (const part of components) if (part.type === "Checkout") Object.assign(part.props, pickFor(part.props as Checkout));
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
  return { nodes, checkout, applyPlayPicks, chartAnswers, chartUnits, offers: Object.fromEntries(offers), version };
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
      .replace(/ data-lg-input(?:="")?(?=[ >])/, "")
      .replace(' data-l2-secret-pending=""', "").replace("visibility:hidden", "");
  });
}
