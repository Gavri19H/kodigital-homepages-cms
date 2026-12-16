// #13 Bot score: Google reCAPTCHA Enterprise, switched on per funnel in Funnel
// settings (leadgen_funnels.bot_check, 0094; off by default). When on, the page
// head keeps a fresh token in the ko_rc cookie, which only /lg/auction receives;
// the results request turns it into a score (0.0 likely a bot … 1.0 likely a
// person) for auction rules and Bucket conditions. No token, a failed check or
// a Google error means no score: unknown matches no rule and is saved as NULL.
import { readEnvSecret, type Env } from "../../env";
import { readCookie } from "../listicle/experiment-pick";

export const BOT_TOKEN_COOKIE = "ko_rc";

// The switch counts as on only with all three keys (fail closed: a missing key,
// or an env that throws, means no script and no Google call).
export function botCheckSiteKey(env: Env, funnel: { bot_check?: unknown }): string | null {
  try {
    if (funnel.bot_check !== 1) return null;
    const siteKey = readEnvSecret(env, "RECAPTCHA_SITE_KEY");
    if (readEnvSecret(env, "RECAPTCHA_API_KEY") === undefined || readEnvSecret(env, "RECAPTCHA_PROJECT_ID") === undefined) return null;
    return siteKey ?? null;
  } catch {
    return null;
  }
}

// The page-head script (ES5, hand-minified). It starts only after the page's
// `load` event, then at the next idle moment; loads Google's script async; on
// ready writes a token to ko_rc (path=/lg/auction, 110 s) and refreshes it every
// 100 s. While the tab is hidden it arms no timer and makes no call; back on
// screen it fetches at once if 100 s have passed, else waits out the rest.
// Every Google error is swallowed (h doubles as the no-op for a rejected execute):
// the page never waits on Google. 856 bytes + the quoted key (898 for a 40-character key); the cap is 900.
// ponytail: ceiling of 20 tokens (the first included) ≈ 33 visible minutes; a
// visitor still on the page after that gets an unknown score.
export function botCheckShellScript(siteKey: string): string {
  const key = JSON.stringify(siteKey).replace(/</g, "\\u003c");
  return (
    "<script>(function(w,d){var K=" + key + ",G,n=0,l,t;" +
    "function h(){return d.visibilityState=='hidden'}" +
    "function k(){if(h()||n++>19)return;l=Date.now();" +
    "try{G.execute(K,{action:'results'}).then(function(v){d.cookie='ko_rc='+v+'; path=/lg/auction; max-age=110; samesite=strict'+(w.location.protocol=='https:'?'; secure':'')},h)}catch(x){}" +
    "if(n<20)t=w.setTimeout(k,1e5)}" +
    "function s(){var e=d.createElement('script');e.async=!0;e.src='https://www.google.com/recaptcha/enterprise.js?render='+K;" +
    "e.onload=function(){try{e=w.grecaptcha.enterprise;e.ready(function(){G=e;k()})}catch(x){}};d.head.appendChild(e);" +
    "d.addEventListener('visibilitychange',function(){w.clearTimeout(t);if(G&&!h()){var g=l+1e5-Date.now();g>0?t=w.setTimeout(k,g):k()}})}" +
    "function g(){(w.requestIdleCallback||w.setTimeout)(s)}" +
    "d.readyState=='complete'?g():w.addEventListener('load',g)})(window,document)</script>"
  );
}

// The visitor's Bot score for one results request, or undefined (unknown).
// Never rejects; never logs the key, the token or Google's answer. The API key
// rides the x-goog-api-key header, never the URL.
export async function readBotScore(
  env: Env,
  funnel: { bot_check?: unknown },
  cookieHeader: string | null,
  host: string,
): Promise<number | undefined> {
  try {
    const siteKey = botCheckSiteKey(env, funnel);
    const token = readCookie(cookieHeader, BOT_TOKEN_COOKIE);
    if (siteKey === null || token === "") return undefined;
    const res = await fetch(
      `https://recaptchaenterprise.googleapis.com/v1/projects/${readEnvSecret(env, "RECAPTCHA_PROJECT_ID")}/assessments`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": readEnvSecret(env, "RECAPTCHA_API_KEY") ?? "" },
        body: JSON.stringify({ event: { token, siteKey, expectedAction: "results" } }),
        // Manager decision (#284 review): 300 ms, the J6 results-wait budget; slower = unknown.
        signal: AbortSignal.timeout(300),
      },
    );
    if (!res.ok) return undefined;
    const answer = (await res.json()) as {
      tokenProperties?: { valid?: unknown; action?: unknown; hostname?: unknown };
      riskAnalysis?: { score?: unknown };
    };
    const props = answer.tokenProperties;
    const score = answer.riskAnalysis?.score;
    return props?.valid === true && props.action === "results" && props.hostname === host &&
      typeof score === "number" && score >= 0 && score <= 1
      ? score
      : undefined;
  } catch {
    return undefined;
  }
}
