import type { StripeApi } from "./stripe-api";

export interface StripeSubscriptionLike {
  id: string;
  status: string;
  metadata?: Record<string, string> | null;
  customer?: string | { id: string } | null;
  created?: number;
  items?: { data: { price?: { id: string } | null }[]; has_more?: boolean };
  latest_invoice?: string | null | {
    status?: string | null;
    amount_paid?: number;
    billing_reason?: string | null;
  };
}

interface SubmittedSubscription {
  customer: string;
  items: { price: string }[];
  metadata: Record<string, string>;
}

export function matchesFailedCreate(
  subscription: StripeSubscriptionLike, params: SubmittedSubscription, previousIds: readonly string[], now: number,
): subscription is StripeSubscriptionLike & { created: number } {
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id;
  const { created, items } = subscription;
  return !previousIds.includes(subscription.id) && customerId === params.customer &&
    typeof created === "number" && Number.isFinite(created) && created >= now - 5 * 60 && created <= now &&
    Array.isArray(items?.data) && !items.has_more && items.data.length === params.items.length &&
    params.items.every(wanted => items.data.some(item => item.price?.id === wanted.price)) &&
    Object.entries(params.metadata).every(([key, value]) => subscription.metadata?.[key] === value);
}

type ReconcileSelection = { kind: "adopt"; subscription: StripeSubscriptionLike } | { kind: "none" } | { kind: "ambiguous" };

export function selectFailedCreateMatch(
  subscriptions: readonly StripeSubscriptionLike[], params: SubmittedSubscription, previousIds: readonly string[], now: number,
): ReconcileSelection {
  // Include previously seen matches when finding the newest. An older stray must never displace it.
  const matches = subscriptions.filter(candidate => matchesFailedCreate(candidate, params, [], now));
  if (!matches.length) return { kind: "none" };
  const newestCreated = Math.max(...matches.map(candidate => candidate.created));
  const newest = matches.filter(candidate => candidate.created === newestCreated);
  if (newest.length === 1 && !previousIds.includes(newest[0]!.id)) return { kind: "adopt", subscription: newest[0]! };
  // Two tied matches can belong to the original and -r1 keys. Replaying -r1 returns the second.
  return matches.length > 2 ? { kind: "ambiguous" } : { kind: "none" };
}

const NEVER_ACTIVATED_STATUSES = new Set(["incomplete", "incomplete_expired"]);

function wasEverPaid(subscription: StripeSubscriptionLike): boolean {
  const invoice = subscription.latest_invoice;
  if (typeof invoice !== "object" || invoice === null) return false;
  // A later invoice also proves the initial payment succeeded, even if renewal failed.
  return invoice.status === "paid" || (invoice.amount_paid ?? 0) > 0 ||
    (typeof invoice.billing_reason === "string" && invoice.billing_reason !== "subscription_create");
}

export function isFirstTimeFromList(subs: readonly StripeSubscriptionLike[], planId: string) {
  let matches = 0;
  for (const sub of subs) {
    if (sub.metadata?.planId === planId && !NEVER_ACTIVATED_STATUSES.has(sub.status) &&
        (sub.status !== "canceled" || wasEverPaid(sub))) {
      matches++;
    }
  }
  return { isFirstTime: matches === 0, matches, scanned: subs.length };
}

export function firstAcquisitionFromSubscriptions(
  subs: readonly StripeSubscriptionLike[], currentId?: string,
): "returning" | "unknown" {
  const returning = subs.some(sub => sub.id !== currentId && !NEVER_ACTIVATED_STATUSES.has(sub.status) &&
    (sub.status === "active" || sub.status === "past_due" || sub.status === "unpaid" || wasEverPaid(sub)));
  return returning ? "returning" : "unknown";
}

export async function listCustomerSubscriptions(api: StripeApi, customerId: string): Promise<StripeSubscriptionLike[]> {
  const subscriptions: StripeSubscriptionLike[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  try {
    while (true) {
      const page: { data: StripeSubscriptionLike[]; has_more: boolean } = await api.call({
        method: "GET",
        path: "/v1/subscriptions",
        params: {
          customer: customerId,
          status: "all",
          limit: 100,
          expand: ["data.latest_invoice"],
          ...(cursor === undefined ? {} : { starting_after: cursor }),
        },
      });
      if (!Array.isArray(page?.data) || typeof page.has_more !== "boolean") {
        throw new Error("FIRSTTIME_PAGE_INVALID");
      }
      subscriptions.push(...page.data);
      if (!page.has_more) return subscriptions;

      const nextCursor = page.data.at(-1)?.id;
      if (typeof nextCursor !== "string" || !nextCursor || seenCursors.has(nextCursor)) {
        throw new Error("FIRSTTIME_CURSOR_INVALID");
      }
      seenCursors.add(nextCursor);
      cursor = nextCursor;
    }
  } catch (cause) {
    const code = "FIRSTTIME_LOOKUP_FAILED";
    throw Object.assign(new Error(code, { cause }), { name: "FirstTimeLookupError", code });
  }
}
