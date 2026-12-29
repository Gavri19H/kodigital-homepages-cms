import { expect, it, vi } from "vitest";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { finalizePayment } from "../src/public/leadgen/dynamic/l10/server/finalize";
import { createAttempt, getAttempt } from "../src/public/leadgen/dynamic/l10/server/store";
import { StripeApiError, type StripeCall } from "../src/public/leadgen/dynamic/l10/server/stripe-api";
import * as alerts from "../src/admin/leadgen/dynamic/slack";

it("Try again finishes the same $6.99 purchase despite a cached CREATE 500", async () => {
  const db = createDb(), context = { env:env(db), waitUntil(p:Promise<unknown>) { pending.push(p); } };
  const pending:Promise<unknown>[] = [];
  vi.spyOn(alerts,"postDynAlert").mockResolvedValue(true);
  try {
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1,'lgq_club','Club','quote_funnel','[]')").run();
    const attemptId = crypto.randomUUID();
    await createAttempt(context.env.DB,{ attemptId, quoteId:1, offerId:"lgpo_club", productId:"week", provider:"stripe", mode:"test",
      kind:"plan", buyerKey:"buyer", status:"requires_payment", providerRef:"sub_one", amountCents:699, currency:"usd",
      resultJson:JSON.stringify({ plan:{ id:"week", renewalId:"month", renewalPriceId:"price_month" } }) });
    const sub = { id:"sub_one", status:"active", created:100, customer:"cus_one", pending_setup_intent:null,
      items:{ data:[{ price:"price_week" }] }, metadata:{ plan_type:"1_week_trial", transitions_to:"month" },
      latest_invoice:{ id:"in_one", amount_paid:699, currency:"usd", payments:{ data:[{ payment:{ type:"payment_intent", payment_intent:"pi_one" } }] } } };
    const offer = { id:"lgpo_club", mode:"test", provider:"stripe", currency_display:"USD", label_settings:{}, price_lists:[],
      products:[{id:"week",kind:"subscription", regular_cents:699, provider_ref:"price_week"}] } as const;
    const creates:string[] = [], steps:string[] = [];
    const api = { async call<T>({method,path,idempotencyKey,params}:StripeCall):Promise<T> {
      if (path === "/v1/subscription_schedules") {
        steps.push(method);
        if (method === "POST") {
          creates.push(idempotencyKey!);
          if (idempotencyKey === creates[0]) throw new StripeApiError(500,"Unavailable");
          return { id:"sched_one", phases:[{start_date:100}] } as T;
        }
      }
      if (method === "GET") return { data:[], has_more:false } as T;
      return {id:path.split("/").pop(),metadata:params?.metadata} as T;
    }};
    const finish = async () => finalizePayment(context, (await getAttempt(context.env.DB,attemptId))!,
      {...offer, products:[...offer.products], price_lists:[]}, {api,sub});
    await expect(finish()).rejects.toMatchObject({code:"FINALIZE_SCHEDULE_FAILED"});
    await expect(finish()).resolves.toMatchObject({transactionId:"sub_one",amount:6.99,scheduled:"created"});
    expect(steps).toEqual(["GET","POST","GET","POST"]);
    expect(new Set(creates).size).toBe(2);
    expect((await getAttempt(context.env.DB,attemptId))?.status).toBe("succeeded");
  } finally { await Promise.all(pending); vi.restoreAllMocks(); db.close(); }
});
