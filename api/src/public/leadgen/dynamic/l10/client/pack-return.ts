import type { LgDynEngineApi } from "../../client/hooks";
import { soldBy, WAIT_CSS } from "../shared/return-status";
import { paymentText } from "../shared/texts";
import { forgetAwayReturn, keepAwayReturn, type AwayReturn } from "./away";
import {
  checkReceipt, CheckoutError, clearAttempt, clearBankToken, loadAttempt, postJson, purchased, restoreTestVisit, runtime,
  type AwayReceipt, type BankReturn, type StripeHost,
} from "./common";
import { feedback } from "./ui";
import { waitForReceipt } from "./wait-for-receipt";

type Verified = Pick<AwayReceipt, "returned"> & { return_ref: string };

// This deadline belongs only to a bank request. An ordinary Pay can take as long as it needs.
async function check<T>(body: object) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try { return await postJson<T>("stripe/finalize", body, { signal: controller.signal }); }
  finally { clearTimeout(timer); }
}

function finishReturn(engine: LgDynEngineApi, away: AwayReturn, resume: (returned: BankReturn) => void): Promise<void> {
  const { config } = engine;
  const quote = config.quote_id;
  const { attemptId, section } = away;
  const base = { quote_id: quote, attempt_id: attemptId };
  let sold = soldBy(config, section);
  let text = paymentText(sold?.texts);
  const wait = document.getElementById("lg-bank-wait") ?? document.createElement("div");
  wait.id = "lg-bank-wait";
  wait.dataset.claimed = "1";
  wait.setAttribute("role", "status");
  if (!wait.isConnected) document.getElementById("lg-funnel-root")?.prepend(wait);
  const style = document.createElement("style");
  style.textContent = WAIT_CSS;
  const line = document.createElement("div");
  wait.replaceChildren(line, style);

  function say(key: "bank_declined" | "finalize_gone" | "paypro_already_active") {
    const note = document.createElement("div");
    engine.sectionEl(engine.current())?.prepend(note);
    feedback(note, text("retry")).showError(text(key), undefined, key === "paypro_already_active");
  }
  function stands() {
    try { window.localStorage.setItem("lg_dyn_l9_paid:" + quote, "1"); } catch { /* Storage unavailable. */ }
    say("paypro_already_active");
  }

  return new Promise(done => {
    async function ask() {
      line.textContent = text("processing");
      try {
        let purchase: Verified | undefined;
        const receipt = await waitForReceipt(async () => {
          if (!purchase) {
            const proof = "reference" in away ? { return_ref: away.reference } :
              { payment_intent: away.paymentIntent, client_secret: away.clientSecret };
            purchase = await check<Verified>({ ...base, ...proof, verify_return: true });
            const { returned, return_ref } = purchase;
            if (!return_ref || !returned.offerId || !returned.planId) throw new Error();
            away = { attemptId, section, reference: return_ref };
            keepAwayReturn(quote, away);
            const { dyn } = config as { dyn?: { quote?: { flow?: { test_all?: true } } } };
            restoreTestVisit(returned.testToken, dyn?.quote?.flow?.test_all === true);
            sold = soldBy(config, section, returned.offerId);
            text = paymentText(sold?.texts);
            line.textContent = text("processing");
            if (sold) engine.goTo(sold.section);
          }
          return check<AwayReceipt>({ ...base, return_ref: purchase.return_ref });
        });
        const { offerId, planId, fallback } = receipt.returned;
        checkReceipt(receipt, receipt.transactionId);
        const saved = loadAttempt(quote);
        if (saved?.succeeded && saved.attemptId === attemptId) {
          forgetAwayReturn(quote, attemptId);
          if (sold) engine.next();
          else stands();
        } else {
          const known = saved?.attemptId === attemptId && saved.paymentMethod !== "paypro" ? saved : undefined;
          resume({ away: sold ? {} : { stands }, token: null, receipt: Promise.resolve(receipt), attempt: {
            attemptId, section: 0, ...sold, offerId, planId, subscriptionId: receipt.transactionId, emitMoments: !sold,
            paymentMethod: known?.paymentMethod ?? (receipt.cardFunding ? "card" : "digital_wallet"),
            ...(fallback && { useFallback: true, fallback }),
          } });
        }
      } catch (error) {
        const code = error instanceof CheckoutError ? error.code : undefined;
        const refused = code === "BANK_DECLINED";
        if (!refused && code !== "FINALIZE_NOT_OWNER" && code !== "FINALIZE_GONE") {
          line.textContent = "";
          return feedback(line, text("retry")).showError(text("finalize_failed"), ask);
        }
        forgetAwayReturn(quote, attemptId);
        if (code === "FINALIZE_NOT_OWNER") engine.goTo(0);
        else {
          clearAttempt(quote, attemptId);
          clearBankToken(quote, attemptId, refused);
          if (!purchased()) say(refused ? "bank_declined" : "finalize_gone");
        }
        (engine as typeof engine & { bankReturning?: boolean }).bankReturning = false;
      }
      wait.remove();
      done();
    }
    void ask();
  });
}

export type ReturnHost = StripeHost & { finishReturn: typeof finishReturn };
(runtime.payment as ReturnHost).finishReturn = finishReturn;
