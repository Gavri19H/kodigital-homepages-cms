import type { LeadgenPublicConfig } from "../../../config-dto";
import { PAY_ATTEMPT, PAY_RETURN, PAY_SECTION, RETURN_WORDS } from "../shared/bank-return";
import { soldBy, WAIT_CSS } from "../shared/return-status";
import { paymentText } from "../shared/texts";

// The cached shell never sees a visitor's proof. Capture it before /attempt and the deferred scripts,
// and paint only in this tab. A missing host or a blocked script must leave an ordinary page.
export function returnShell(config: LeadgenPublicConfig) {
  const checkout = soldBy(config, 0);
  if (!checkout) return;
  const text = JSON.stringify(paymentText(checkout.texts)("processing")).replace(/</g, "\\u003c");
  const key = JSON.stringify("lg-dyn-return:" + config.quote_id).replace(/</g, "\\u003c");
  return {
    capture: '<script>(()=>{const u=new URL(location.href),p=u.searchParams,d=document.documentElement.dataset,' +
      'k=' + key + ',get=n=>p.get(n);if(get("inspector")==="1"||get("lg_pp_return")||get("setup_intent"))return;' +
      `if(!p.has("${PAY_RETURN}")&&!get("payment_intent")){try{if(sessionStorage.getItem(k))d.bank="wait"}catch{}return}` +
      `if(get("${PAY_RETURN}")==="addon")return;` +
      `const attemptId=get("${PAY_ATTEMPT}"),paymentIntent=get("payment_intent"),clientSecret=get("payment_intent_client_secret");` +
      `if(get("${PAY_RETURN}")==="1"&&attemptId&&paymentIntent&&clientSecret){d.bank="wait";` +
      `const a={attemptId,paymentIntent,clientSecret,section:+get("${PAY_SECTION}")};` +
      'try{sessionStorage.setItem(k,JSON.stringify(a))}catch{window.__LG_DYN_AWAY__=a}}else d.bank="invalid";' +
      'for(const k of ' + JSON.stringify(RETURN_WORDS) + ')p.delete(k);history.replaceState(history.state,"",u.href)})()</script>',
    wait: '<script>if(document.documentElement.dataset.bank==="wait"){' +
      'const w=document.createElement("div");w.id="lg-bank-wait";w.setAttribute("role","status");' +
      'w.appendChild(document.createElement("div")).textContent=' + text + ';' +
      'w.appendChild(document.createElement("style")).textContent="' + WAIT_CSS + '";' +
      'setTimeout(()=>{if(!w.dataset.claimed)w.remove()},12000);document.currentScript.before(w)}</script>',
  };
}
