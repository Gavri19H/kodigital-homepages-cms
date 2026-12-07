type Fields = Record<string, unknown>;
type Difference = { path: string; expected: unknown; actual: unknown };

function isRecord(value: unknown): value is Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Compare JSON fields by name and list entries by position. An ignored path skips its subtree. */
export function diffObjects(expected: unknown, actual: unknown, opts?: { ignore?: RegExp[] }): Difference[] {
  const differences: Difference[] = [];
  const absent = Symbol("absent");

  function compare(left: unknown, right: unknown, path: string): void {
    if (Object.is(left, right) || opts?.ignore?.some(pattern => path.search(pattern) !== -1)) return;
    if (Array.isArray(left) && Array.isArray(right)) {
      for (let index = 0; index < Math.max(left.length, right.length); index++) {
        compare(index < left.length ? left[index] : absent, index < right.length ? right[index] : absent,
          path + "[" + index + "]");
      }
    } else if (isRecord(left) && isRecord(right)) {
      const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
      for (const key of [...keys].sort()) {
        compare(Object.hasOwn(left, key) ? left[key] : absent, Object.hasOwn(right, key) ? right[key] : absent,
          path ? path + "." + key : key);
      }
    } else {
      differences.push({ path, expected: left === absent ? undefined : left, actual: right === absent ? undefined : right });
    }
  }

  compare(expected, actual, "");
  return differences;
}

function expanded(value: unknown, field: string): Fields {
  if (!isRecord(value)) throw new Error("Expected expanded Stripe " + field);
  return value;
}

function list(value: unknown, field: string): unknown[] {
  const entries = isRecord(value) ? value.data : value;
  if (!Array.isArray(entries)) throw new Error("Expected Stripe list for " + field);
  return entries;
}

function idOf(value: unknown): string | undefined {
  const id = isRecord(value) ? value.id : value;
  return typeof id === "string" ? id : undefined;
}

function items(value: unknown) {
  return list(value, "items").map(item => ({ price: idOf(expanded(item, "item").price) }));
}

function couponOf(discount: unknown) {
  const entry = expanded(discount, "discount");
  return isRecord(entry.source) ? entry.source.coupon : entry.coupon;
}

// Stripe consumes a once coupon on the first invoice. Keep that discount in the
// comparison even when it has already disappeared from subscription.discounts.
function purchaseDiscounts(sub: Fields, invoice: Fields) {
  const discounts = [...list(sub.discounts ?? [], "discounts")];
  const active = new Set(discounts.map(idOf));
  for (const amount of list(invoice.total_discount_amounts ?? [], "invoice discount amounts")) {
    const discount = expanded(amount, "discount amount").discount;
    if (active.has(idOf(discount))) continue;
    const coupon = expanded(couponOf(discount), "invoice discount coupon");
    if (coupon.duration !== "once") throw new Error("An ongoing invoice discount is missing from the subscription");
    discounts.push(discount);
  }
  return discounts;
}

function phaseDuration(phase: Fields) {
  if (typeof phase.start_date === "number" && typeof phase.end_date === "number") {
    // Clover returns the purchased weekly intervals as absolute Unix boundaries.
    return { interval: "week", interval_count: (phase.end_date - phase.start_date) / (7 * 24 * 60 * 60) };
  }
  return phase.duration;
}

/** Project a Stripe readback, including its expanded schedule and first-invoice discounts. */
export function normalizeStripeSubscription(value: unknown) {
  const sub = expanded(value, "subscription");
  const invoice = isRecord(sub.latest_invoice) ? sub.latest_invoice : {};
  const metadata = expanded(sub.metadata, "subscription metadata");
  const runIds = new Map<string, string>();
  function remember(ref: unknown, placeholder: string) {
    const id = idOf(ref);
    if (id) runIds.set(id, placeholder);
  }
  remember(sub.id, "<subscription>");
  remember(sub.customer, "<customer>");
  remember(sub.schedule, "<schedule>");
  remember(sub.latest_invoice, "<invoice>");
  for (const entry of list(invoice.payments ?? [], "invoice payments")) {
    const payment = expanded(entry, "invoice payment").payment;
    if (isRecord(payment)) remember(payment.payment_intent, "<payment_intent>");
  }

  function labels(raw: Fields) {
    return Object.fromEntries(Object.entries(raw).map(([key, val]) => {
      if (typeof val === "string" && runIds.has(val)) return [key, runIds.get(val)];
      if (/(?:At|_at|_date|timestamp|^created)$/u.test(key) &&
        /^(?:\d{10}|\d{13}|\d{4}-\d\d-\d\dT[\d:.]+Z)$/u.test(String(val))) return [key, "<timestamp>"];
      return [key, val];
    }));
  }

  const discounts = purchaseDiscounts(sub, invoice).map(discount => {
    const coupon = couponOf(discount);
    if (isRecord(coupon) && metadata.applied_coupon_id === undefined &&
        metadata.is_first_time === "true" && Number(metadata.first_charge) < Number(metadata.regular_price)) {
      remember(coupon, "<intro_coupon>");
      const { amount_off, currency, duration } = coupon;
      return { coupon: { amount_off, currency, duration } };
    }
    return { coupon: idOf(coupon) };
  });

  const schedule = sub.schedule == null ? null : expanded(sub.schedule, "schedule");
  const settings = sub.payment_settings;
  return {
    metadata: labels(metadata),
    items: items(sub.items),
    discounts,
    schedule: schedule && {
      phases: list(schedule.phases, "schedule phases").map(entry => {
        const phase = expanded(entry, "schedule phase");
        const duration = phaseDuration(phase);
        return {
          items: items(phase.items),
          ...(duration == null ? {} : { duration }),
          metadata: labels(expanded(phase.metadata ?? {}, "phase metadata")),
          ...(phase.billing_cycle_anchor == null ? {} : { billing_cycle_anchor: phase.billing_cycle_anchor }),
          ...(phase.proration_behavior == null ? {} : { proration_behavior: phase.proration_behavior }),
        };
      }),
    },
    payment_settings: settings == null ? settings
      : Object.fromEntries(Object.entries(expanded(settings, "payment settings")).filter(([, setting]) => setting !== null)),
    description: sub.description,
  };
}
