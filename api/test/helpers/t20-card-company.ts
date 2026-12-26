// The card company's subscriptions and schedules for batch T20, with a clock the test moves. It knows nothing of our code:
// what it does stands beside the public page it was read on (25 Dec 2026), and what those pages leave open says GUESS.
//   [S] docs.stripe.com/billing/subscriptions/subscription-schedules
//   [U] docs.stripe.com/api/subscription_schedules/update   [C] docs.stripe.com/api/subscription_schedules/create
//   [B] docs.stripe.com/billing/subscriptions/billing-cycle [I] docs.stripe.com/api/idempotent_requests
// T64, sale prices, on only when the test names coupons (without them a discount is refused as before):
//   [D] docs.stripe.com/api/discounts/object   [K] docs.stripe.com/billing/subscriptions/coupons (each read 26 Dec 2026)
// All times are whole seconds, as at the card company.

export type Fields = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Reply = [status: number, body: Fields];
export const DAY = 86_400, WEEK = 7 * DAY;
export interface Tariff { id: string; cents: number; weeks: number; product?: string }
export interface Money { at: number; cents: number; price: string; currency: string }
/** So many cents off these products, forever; `uses` counts what the card company calls times_redeemed. */
export interface Coupon { cents: number; products: string[]; uses: number; /** Notes only: duration once, used up by the free first invoice too, or by a paid one alone. */ once?: "any invoice" | "a paid invoice" }
/** [D] One use of a coupon. Its id is not the coupon's. */
export interface Discount { id: string; coupon: string; start: number }
/** What a phase was told: a discount that exists already, or a coupon to make a new one of. */
type Told = { discount: Discount } | { coupon: string };
interface Phase extends Fields { start_date: number; end_date: number; price: string; trial_end: number | null; told: Told[] }
interface Schedule { id: string; sub: Sub; status: "active" | "released" | "canceled"; end: string; phases: Phase[]; metadata: Fields }
export interface Sub {
  id: string; customer: string; metadata: Fields; start: number; price: string;
  from: number; to: number; trialEnd: number | null; discounts: Discount[];
  /** The end of a trial that is over: docs.stripe.com/api/subscriptions/object goes on showing it as trial_end. */
  tried: number | null;
  /** Paid for the running period, and what a change in the middle of one left for the next bill. In cents. */
  paid: number; pending: number;
  /** A card is on file: without one nothing can be charged later. */
  card: boolean; state: "incomplete" | "running" | "past_due" | "canceled"; cancelAtEnd: boolean; schedule: Schedule | null;
}

class Refused extends Error { constructor(readonly text: string, readonly param = "", readonly status = 400) { super(text); } }
/** "a[b][0][c]=x" as an object; the card company takes its requests in this form. */
export function unfold(form: Iterable<[string, string]>): Fields {
  const out: Fields = {};
  for (const [name, value] of form) {
    const path = name.replace(/\]/g, "").split("[");
    let at = out;
    path.forEach((step, i) => {
      const key = step === "" ? String(Object.keys(at).length) : step;
      if (i === path.length - 1) at[key] = value; else at = at[key] ??= {};
    });
  }
  return out;
}
const rows = (value: unknown): Fields[] => value && typeof value === "object" ? Object.values(value) : [];
const given = (value: unknown) => value !== undefined && value !== "";
const only = (sent: Fields, names: string, where: string) => {
  for (const name of Object.keys(sent)) if (!names.split(" ").includes(name)) throw new Refused("Received unknown parameter: " + where + name, name);
};

const PHASE = "items add_invoice_items application_fee_percent automatic_tax billing_cycle_anchor billing_thresholds collection_method currency default_payment_method " +
  "default_tax_rates description discounts duration end_date invoice_settings iterations metadata on_behalf_of proration_behavior start_date transfer_data trial trial_end";

export class CardCompany {
  readonly charges: Money[] = [];
  readonly subs: Sub[] = [];
  readonly schedules: Schedule[] = [];
  /** What was refused, and what a request asked for that this stand-in can't do: a case with such a line proves nothing. */
  readonly refused: string[] = [];
  readonly beyond: string[] = [];
  private serial = 0;
  constructor(private readonly tariff: (id: string) => Tariff | undefined, private readonly clock: () => number, readonly coupons = new Map<string, Coupon>()) {}

  // ---- discounts ----
  private product(price: Tariff) { return price.product ?? "prod_" + price.id; }
  /** [K] A coupon takes its amount off the products it is limited to, and off nothing else. */
  private net(sub: Pick<Sub, "discounts">, price: Tariff) {
    return Math.max(0, sub.discounts.reduce((left, { coupon }) => { const off = this.coupons.get(coupon)!; return off.products.includes(this.product(price)) ? left - off.cents : left; }, price.cents));
  }
  /** [U] Each names a coupon "to create a new discount for" or "an existing discount on the object (or one of its ancestors) to reuse". */
  private told(value: unknown, existing: Discount[], where: string): Told[] {
    const sent = rows(value);
    if (sent.length && !this.coupons.size) this.notHere(where + " with discounts");
    return sent.map((row, i) => {
      only(row, "coupon discount promotion_code", `${where}[discounts][${i}]`);
      if (given(row.promotion_code)) this.notHere(where + " with a promotion code");
      if (given(row.coupon) === given(row.discount)) throw new Refused("Give one of coupon and discount.", where + "[discounts]");
      if (given(row.coupon)) {
        if (!this.coupons.has(row.coupon)) throw new Refused("No such coupon: " + row.coupon, where + "[discounts]");
        return { coupon: String(row.coupon) };
      }
      const discount = existing.find(one => one.id === row.discount);
      if (!discount) throw new Refused("No such discount: " + row.discount, where + "[discounts]");
      return { discount };
    });
  }
  /** GUESS: a phase's coupon is used when the phase takes effect on the subscription, and again when such a running phase is sent anew. */
  private redeem(told: Told[]): Discount[] {
    return told.map(one => {
      if ("discount" in one) return one.discount;
      this.coupons.get(one.coupon)!.uses++;
      return { id: "di_fixture" + ++this.serial, coupon: one.coupon, start: this.clock() };
    });
  }

  private price(id: unknown): Tariff {
    const found = this.tariff(String(id));
    if (!found) throw new Refused("No such price: " + id, "price");
    return found;
  }
  private notHere(what: string): never { this.beyond.push(what); throw new Refused("Not part of this stand-in: " + what); }

  // ---- the clock ----
  /** Everything that falls due up to this moment happens, in order. */
  settle(until = this.clock()) {
    for (const sub of this.subs) while (sub.state !== "canceled" && sub.state !== "incomplete") {
      const phase = this.phase(sub);
      const next = Math.min(sub.to, phase?.end_date ?? Infinity);
      if (next > until) break;
      this.due(sub, next, phase);
    }
  }
  private readonly at = new Map<Sub, number>();
  private phase(sub: Sub) { return sub.schedule?.phases[this.at.get(sub) ?? 0]; }

  private due(sub: Sub, now: number, phase: Phase | undefined) {
    const cycle = sub.to === now;
    if (cycle && sub.cancelAtEnd) { sub.state = "canceled"; return; }
    if (phase && phase.end_date === now) {
      // [S] A phase is followed by the next one at its end date; after the last the schedule lets go, or cancels.
      const schedule = sub.schedule!, index = this.at.get(sub)! + 1, next = schedule.phases[index];
      if (next) { this.at.set(sub, index); this.enter(sub, next, now); return; }
      schedule.status = "released"; sub.schedule = null;
      if (schedule.end === "cancel") { schedule.status = "canceled"; sub.state = "canceled"; return; }
    }
    if (cycle) this.bill(sub, now, 0);
  }

  /** A new period begins now and is charged in advance, less what is still owed to the buyer. */
  private bill(sub: Sub, now: number, credit: number) {
    const price = this.price(sub.price);
    const net = this.net(sub, price), cents = Math.max(0, net + sub.pending - credit);
    if (sub.trialEnd !== null) sub.tried = Math.min(sub.trialEnd, now);
    Object.assign(sub, { from: now, to: now + price.weeks * WEEK, trialEnd: null, pending: 0, paid: net });
    sub.discounts = sub.discounts.filter(one => !this.coupons.get(one.coupon)!.once);
    if (!cents) return;
    // Real renewals are drafted now and collected about an hour later [S]; the day stays the same.
    if (sub.card) this.charges.push({ at: now, cents, price: price.id, currency: "usd" }); else sub.state = "past_due";
  }
  private unused(sub: Sub, now: number) { return sub.trialEnd !== null ? 0 : Math.round(sub.paid * (sub.to - now) / (sub.to - sub.from)); }

  /** [S] "When a phase starts, the subscription is updated from it": its price, its trial or none, its anchor. */
  private enter(sub: Sub, phase: Phase, now: number) {
    const cycle = sub.to === now, trying = sub.trialEnd !== null && sub.trialEnd > now;
    const before = this.price(sub.price), after = this.price(phase.price);
    const credit = cycle || phase.proration_behavior === "none" ? 0 : this.unused(sub, now);
    sub.price = after.id; sub.discounts = this.redeem(phase.told);
    if (phase.trial_end !== null && phase.trial_end > now) {
      // [B] A trial's end becomes the anchor; nothing is due before it.
      Object.assign(sub, { from: now, to: phase.trial_end, trialEnd: phase.trial_end, pending: sub.pending - credit, paid: 0 });
    } else if (cycle || trying || phase.billing_cycle_anchor === "phase_start" || before.weeks !== after.weeks) {
      // The page: phase_start charges at once and ends the old plan. [S]: a trial must be named on each phase, else it is over.
      // [B] says the anchor moves to now with another interval; GUESS: another number of weeks counts as another interval.
      this.bill(sub, now, credit);
    } else this.prorate(sub, before, after, now, phase.proration_behavior);
  }
  private prorate(sub: Sub, before: Tariff, after: Tariff, now: number, how: string | undefined) {
    if (how === "none" || before.id === after.id) return;
    const cents = Math.round((after.cents - before.cents) * (sub.to - now) / (sub.to - sub.from));
    sub.paid = after.cents;
    if (how === "always_invoice" && cents > 0 && sub.card) this.charges.push({ at: now, cents, price: after.id, currency: "usd" }); else sub.pending += cents;
  }

  // ---- the requests ----
  /** undefined = not a request about subscriptions or schedules. */
  request(method: string, path: string, sent: Fields, query: Fields = {}): Reply {
    this.settle();
    try { return [200, this.route(method, path.split("/").filter(Boolean), sent, [...rows(sent.expand), ...rows(query.expand)].map(String), query)]; }
    catch (error) {
      if (!(error instanceof Refused)) throw error;
      this.refused.push(`${error.status} ${method} ${path}: ${error.text}`);
      return [error.status, { error: { type: "invalid_request_error", message: error.text, param: error.param, ...(error.status === 404 && { code: "resource_missing" }) } }];
    }
  }
  private route(method: string, [kind, id, act]: string[], sent: Fields, expand: string[], query: Fields): Fields {
    const post = method === "POST";
    if (kind === "subscriptions") {
      if (!id) {
        if (post) return this.showSub(this.subscribe(sent), expand);
        const wanted = query.status;
        const found = this.subs.filter(sub => (!query.customer || sub.customer === query.customer) &&
          (wanted === "all" || (wanted ? this.status(sub) === wanted : sub.state !== "canceled")));
        return { object: "list", has_more: false, data: found.map(sub => this.showSub(sub, expand.map(name => name.replace(/^data\./, "")))) };
      }
      const sub = this.subs.find(row => row.id === id);
      if (!sub) throw new Refused("No such subscription", "id", 404);
      if (method === "DELETE") { sub.state = "canceled"; if (sub.schedule) sub.schedule.status = "canceled"; sub.schedule = null; }
      else if (post) this.updateSub(sub, sent);
      return this.showSub(sub, expand);
    }
    if (!id) {
      if (post) return this.showSchedule(this.migrate(sent), expand);
      return { object: "list", has_more: false, data: this.schedules.filter(row => !query.customer || row.sub.customer === query.customer).map(row => this.showSchedule(row, expand.map(name => name.replace(/^data\./, "")))) };
    }
    const schedule = this.schedules.find(row => row.id === id);
    if (!schedule) throw new Refused("No such subscription_schedule", "id", 404);
    if (!post) return this.showSchedule(schedule, expand);
    if (schedule.status !== "active") throw new Refused(`The schedule is ${schedule.status} and can't be changed.`);
    if (act === "release" || act === "cancel") {
      schedule.status = act === "release" ? "released" : "canceled"; schedule.sub.schedule = null;
      if (act === "cancel") schedule.sub.state = "canceled";
    } else this.reschedule(schedule, sent);
    return this.showSchedule(schedule, expand);
  }

  private subscribe(sent: Fields): Sub {
    const now = this.clock(), items = rows(sent.items);
    if (items.length !== 1 || rows(sent.add_invoice_items).length || rows(items[0]?.discounts).length || given(sent.coupon) || given(sent.billing_cycle_anchor) || given(sent.cancel_at)) {
      this.notHere("a subscription with " + Object.keys(sent).join(","));
    }
    if (given(sent.trial_end) && given(sent.trial_period_days)) throw new Refused("Only one of trial_end and trial_period_days.", "trial_end");
    const price = this.price(items[0]!.price);
    const trial = Number(sent.trial_period_days ?? 0) > 0 ? now + Number(sent.trial_period_days) * DAY : given(sent.trial_end) && sent.trial_end !== "now" ? Number(sent.trial_end) : null;
    if (trial !== null && trial <= now) throw new Refused("trial_end must be in the future.", "trial_end");
    const discounts = this.redeem(this.told(sent.discounts, [], "a subscription"));
    // [B] With a trial the first period is the trial, and its end the anchor.
    const sub: Sub = { id: "sub_fixture" + ++this.serial, customer: String(sent.customer), metadata: sent.metadata ?? {}, start: now, price: price.id, from: now,
      to: trial ?? now + price.weeks * WEEK, trialEnd: trial, tried: null, discounts, paid: trial ? 0 : this.net({ discounts }, price), pending: 0, card: false,
      state: trial ? "running" : "incomplete", cancelAtEnd: String(sent.cancel_at_period_end) === "true", schedule: null };
    if (discounts.length) sub.discounts = discounts.filter(one => { const { once } = this.coupons.get(one.coupon)!; return !once || !!trial && once === "a paid invoice"; });
    this.subs.push(sub);
    return sub;
  }
  /** The buyer's card went through: for the first period, or only to be kept until the trial ends. */
  carded(sub: Sub, cents: number) {
    if (sub.state === "canceled") return;
    sub.card = true;
    if (sub.state === "incomplete") sub.state = "running";
    if (cents) this.charges.push({ at: this.clock(), cents, price: sub.price, currency: "usd" });
  }

  private updateSub(sub: Sub, sent: Fields) {
    const now = this.clock();
    if (this.coupons.size && "discounts" in sent) this.notHere("changing a subscription's discounts");
    for (const name of ["items", "discounts", "coupon", "billing_cycle_anchor", "cancel_at", "add_invoice_items", "pause_collection"]) {
      if (given(sent[name])) this.notHere("changing a subscription's " + name);
    }
    if (given(sent.trial_end)) {
      // [S] Such a change splits the schedule's phase; not needed so far.
      if (sub.schedule) this.notHere("changing the trial beside a schedule");
      if (sent.trial_end === "now") { if (sub.trialEnd !== null) this.bill(sub, now, 0); }
      else Object.assign(sub, { trialEnd: Number(sent.trial_end), to: Number(sent.trial_end), from: now });
    }
    if (given(sent.default_payment_method)) sub.card = true;
    if (given(sent.cancel_at_period_end)) sub.cancelAtEnd = String(sent.cancel_at_period_end) === "true";
    Object.assign(sub.metadata, sent.metadata);
  }

  /** [C] from_subscription: the subscription's items, and no other setting beside it. The page: one phase, the running period with its trial. */
  private migrate(sent: Fields): Schedule {
    if (!given(sent.from_subscription)) this.notHere("a schedule without from_subscription");
    only(sent, "from_subscription expand", "beside from_subscription: ");
    const sub = this.subs.find(row => row.id === sent.from_subscription);
    if (!sub) throw new Refused("No such subscription", "from_subscription", 404);
    // GUESS, not said on the pages: a second schedule, or one for a subscription that is over, is refused.
    if (sub.schedule) throw new Refused("The subscription is already attached to a schedule.", "from_subscription");
    if (sub.state === "canceled") throw new Refused("The subscription is canceled.", "from_subscription");
    const schedule: Schedule = { id: "sub_sched_fixture" + ++this.serial, sub, status: "active", end: "release", metadata: {},
      phases: [{ start_date: sub.from, end_date: sub.to, price: sub.price, trial_end: sub.trialEnd, billing_cycle_anchor: null, proration_behavior: "create_prorations", metadata: {},
        told: sub.discounts.map(discount => ({ discount })) }] };
    this.schedules.push(schedule);
    sub.schedule = schedule; this.at.set(sub, 0);
    return schedule;
  }

  private reschedule(schedule: Schedule, sent: Fields) {
    only(sent, "phases end_behavior proration_behavior metadata default_settings expand pause_schedules", "");
    const { sub } = schedule, now = this.clock();
    const moment = (value: unknown) => {
      const at = value === "now" ? now : Number(value);
      if (!Number.isInteger(at)) throw new Refused("Invalid timestamp: " + value);
      return at;
    };
    if (sent.phases !== undefined) {
      const running = this.phase(sub)!, wanted = rows(sent.phases), phases: Phase[] = [];
      const existing = [...sub.discounts, ...schedule.phases.flatMap(row => row.told.flatMap(one => "discount" in one ? [one.discount] : []))];
      if (!wanted.length || wanted.length > 10) throw new Refused("Between 1 and 10 phases.", "phases"); // [S]
      wanted.forEach((row, i) => {
        const where = `phases[${i}]`, items = rows(row.items), before = phases[i - 1];
        only(row, PHASE, where);
        if (items.length !== 1 || rows(items[0]?.discounts).length || rows(row.add_invoice_items).length || given(items[0]?.price_data)) this.notHere(where + " with more than one price");
        const price = this.price(items[0]!.price);
        // [U] The first phase needs a start; [S] each other starts where the one before it ends.
        if (!before && !given(row.start_date)) throw new Refused("The first phase needs a start_date.", where + "[start_date]");
        const start = given(row.start_date) ? moment(row.start_date) : before!.end_date;
        if (before && start !== before.end_date) throw new Refused("A phase must start where the one before it ends.", where + "[start_date]");
        // [U] A length or an end, never both. (iterations, of older versions, is a length too.)
        if ([row.end_date, row.duration, row.iterations].filter(given).length > 1) throw new Refused("Only one of end_date, duration and iterations.", where + "[end_date]");
        const days: Fields = { day: 1, week: 7 }, unit = row.duration?.interval;
        if (unit && !days[unit]) this.notHere("a phase in " + unit + "s");
        const end = given(row.end_date) ? moment(row.end_date) : start + (unit ? days[unit] * DAY * Number(row.duration.interval_count ?? 1)
          : price.weeks * WEEK * Number(row.iterations ?? 1)); // GUESS: without a length a phase lasts one period.
        if (end <= start) throw new Refused("A phase must end after its start.", where + "[end_date]");
        const all = String(row.trial) === "true";
        const trial = given(row.trial_end) ? moment(row.trial_end) : all ? end : null;
        if (trial !== null && (trial < start || trial > end)) throw new Refused("trial_end must be within the phase.", where + "[trial_end]"); // [U]
        if (all && trial !== end) throw new Refused("With trial=true, trial_end must match the phase's end.", where + "[trial_end]"); // [U]
        if (trial !== null && row.billing_cycle_anchor === "phase_start") throw new Refused("phase_start can't be set on a phase with a trial.", where + "[billing_cycle_anchor]"); // [U]
        // [S] "Parameters set before are unset unless passed again": the phase is only what was sent.
        phases.push({ billing_cycle_anchor: null, proration_behavior: "create_prorations", metadata: {}, ...row, start_date: start, end_date: end, price: price.id, trial_end: trial, told: this.told(row.discounts, existing, where) });
      });
      const index = phases.filter(row => row.start_date <= now).length - 1, current = phases[index];
      // GUESS: a running phase keeps its start, and the new list covers this moment.
      if (!phases.some(row => row.start_date === running.start_date)) throw new Refused("The start_date of the current phase can't be changed.", "phases[0][start_date]");
      if (!current || current.end_date <= now) throw new Refused("The current phase must end in the future.", "phases[0][end_date]");
      schedule.phases = phases; this.at.set(sub, index);
      if (current.start_date !== running.start_date) this.enter(sub, current, now);
      else this.applyRunning(sub, current, now, sent.proration_behavior);
    }
    if (given(sent.end_behavior)) schedule.end = sent.end_behavior;
    Object.assign(schedule.metadata, sent.metadata);
  }
  /** [S] "Updating the active phase updates the underlying subscription as well." */
  private applyRunning(sub: Sub, phase: Phase, now: number, how: string | undefined) {
    const before = this.price(sub.price), after = this.price(phase.price);
    const trying = sub.trialEnd !== null && sub.trialEnd > now, tries = phase.trial_end !== null && phase.trial_end > now;
    const credit = how === "none" ? 0 : this.unused(sub, now);
    // [S] "Any parameters that were previously set are unset unless you pass those in the update request": so too a discount, at once.
    // GUESS: a discount that comes or goes in the middle of a paid period changes the next bill, not this one.
    sub.price = after.id; sub.discounts = this.redeem(phase.told);
    if (tries) {
      if (sub.trialEnd !== phase.trial_end) Object.assign(sub, { to: phase.trial_end, trialEnd: phase.trial_end, pending: sub.pending - (trying ? 0 : credit), paid: 0 });
    } else if (trying) this.bill(sub, now, 0); // The page: a trial that is gone means a charge at once.
    else if (before.weeks !== after.weeks) this.bill(sub, now, credit);
    else this.prorate(sub, before, after, now, how);
  }

  // ---- what is read ----
  status(sub: Sub) { return sub.state !== "running" ? sub.state : sub.trialEnd !== null ? "trialing" : "active"; }
  /** [D] The discount itself, where a request expands it: it names its coupon as its source. */
  private showDiscount(one: Discount, sub: Sub): Fields {
    return { id: one.id, object: "discount", customer: sub.customer, subscription: sub.id, start: one.start, end: null, promotion_code: null, source: { type: "coupon", coupon: one.coupon } };
  }
  showSchedule(schedule: Schedule, expand: string[] = []): Fields {
    const whole = expand.includes("phases.discounts.discount");
    const { sub, phases } = schedule, now = schedule.status === "active" ? this.phase(sub) : undefined;
    return { id: schedule.id, object: "subscription_schedule", status: schedule.status, customer: sub.customer, end_behavior: schedule.end, metadata: { ...schedule.metadata },
      subscription: schedule.status === "released" ? null : sub.id, released_subscription: schedule.status === "released" ? sub.id : null,
      current_phase: now ? { start_date: now.start_date, end_date: now.end_date } : null,
      phases: phases.map(phase => ({ start_date: phase.start_date, end_date: phase.end_date, trial_end: phase.trial_end, currency: "usd",
        billing_cycle_anchor: phase.billing_cycle_anchor, proration_behavior: phase.proration_behavior, metadata: { ...phase.metadata },
        items: [{ price: phase.price, plan: phase.price, quantity: 1, metadata: {} }],
        discounts: phase.told.map(one => ({ promotion_code: null, coupon: "coupon" in one ? one.coupon : null, discount: !("discount" in one) ? null : whole ? this.showDiscount(one.discount, sub) : one.discount.id })), add_invoice_items: [] })) };
  }
  showSub(sub: Sub, expand: string[]): Fields {
    const price = this.price(sub.price), period = { current_period_start: sub.from, current_period_end: sub.to };
    const plain = { id: price.id, object: "price", active: true, currency: "usd", type: "recurring", unit_amount: price.cents, unit_amount_decimal: String(price.cents),
      recurring: { interval: "week", interval_count: price.weeks }, product: this.product(price), metadata: {} };
    return { id: sub.id, object: "subscription", status: this.status(sub), customer: sub.customer, currency: "usd", created: sub.start, start_date: sub.start, metadata: { ...sub.metadata },
      discounts: sub.discounts.map(one => expand.some(name => /^discounts(\.|$)/.test(name)) ? this.showDiscount(one, sub) : one.id), ...period, billing_cycle_anchor: sub.trialEnd ?? sub.from, trial_start: (sub.trialEnd ?? sub.tried) === null ? null : sub.start, trial_end: sub.trialEnd ?? sub.tried, cancel_at_period_end: sub.cancelAtEnd,
      canceled_at: sub.state === "canceled" ? this.clock() : null, items: { object: "list", has_more: false, data: [{ id: "si_" + sub.id, object: "subscription_item", quantity: 1, price: plain, ...period }] },
      // The page: read with expand=schedule it holds the whole schedule; without, only its name.
      schedule: !sub.schedule ? null : expand.some(name => /^schedule(\.|$)/.test(name)) ? this.showSchedule(sub.schedule, expand.map(name => name.replace(/^schedule\./, ""))) : sub.schedule.id };
  }
}
