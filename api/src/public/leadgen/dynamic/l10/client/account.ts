import type { LgDynEngineApi } from "../../client/hooks";
import { accountToken, currentAccount, readBoundedJson, type checkoutServices } from "./common";

type Account = NonNullable<ReturnType<typeof currentAccount>>;
const refreshing = new WeakMap<Account, Promise<boolean>>();
export function refreshAccount(config: LgDynEngineApi["config"], account = currentAccount(), signal?: AbortSignal): Promise<boolean> {
  const { dyn } = config as { dyn?: { quote?: { connectors?: { app?: { base_url?: string } } } } };
  const base = dyn?.quote?.connectors?.app?.base_url;
  if (!base || !account || account !== currentAccount() || signal?.aborted) return Promise.resolve(false);
  const active = refreshing.get(account);
  if (active) return active;
  // Use the connector that issued this quote's session. The offer's API is a separate setting.
  const refresh = async () => {
    const storage = window.sessionStorage;
    const key = "lg-dyn-acct:" + config.quote_id;
    const saved = JSON.parse(storage.getItem(key) ?? "null");
    if (!account.userId || saved?.userId !== account.userId || saved.accessToken !== account.accessToken ||
        typeof saved.refreshToken !== "string" || !saved.refreshToken) return false;
    const response = await fetch(base.replace(/\/+$/, "") + "/auth/refresh", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: saved.refreshToken }),
      credentials: "omit", redirect: "error", signal,
    });
    if (!response.ok) return false;
    const reply = await readBoundedJson<{ success?: boolean; data?: { accessToken?: string; refreshToken?: string } }>(response);
    const token = reply.success === true && reply.data?.accessToken?.trim();
    if (!token || signal?.aborted || account !== currentAccount()) return false;
    if (account.accessToken === saved.accessToken) {
      const rotated = reply.data?.refreshToken;
      storage.setItem(key, JSON.stringify({ ...saved, accessToken: token, refreshToken: typeof rotated === "string" && rotated ? rotated : saved.refreshToken }));
      account.accessToken = token;
    }
    return true;
  };
  const pending = refresh().catch(() => false).finally(() => refreshing.delete(account));
  refreshing.set(account, pending);
  return pending;
}

function payproTokenExpiring(token: string | undefined, now: number): boolean {
  try {
    const payload = token!.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(payload)).exp * 1000 - now < 600_000;
  } catch { return false; }
}

// A PayPro step starts this check on entry. A later tap rechecks a token that has aged on the page.
export function payProTokenCheck(config: LgDynEngineApi["config"], entering: boolean) {
  function check(signal?: AbortSignal) {
    if (!payproTokenExpiring(accountToken(), Date.now())) return;
    if (signal) return refreshAccount(config, currentAccount(), signal);
    // Match the account connector's own eight-second request deadline for the entry check.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    return refreshAccount(config, currentAccount(), controller.signal).finally(() => clearTimeout(timer));
  }
  const token = accountToken();
  let entry = entering ? check() : undefined;
  return (signal: AbortSignal) => {
    const existing = entry;
    entry = undefined;
    return existing && token === accountToken() ? existing : check(signal);
  };
}

export async function notifyCompleted(core: typeof checkoutServices, quote: string, attemptId: string): Promise<void> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      core.postJson("paypro/completed", { quote_id: quote, attempt_id: attemptId }, {
        auth: true, signal: controller.signal, onResponse(response) {
          if (response.status !== 204) throw new core.CheckoutError("PAYPRO_COMPLETION_FAILED", "", response.status);
        },
      }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new core.CheckoutError("PAYPRO_COMPLETION_TIMEOUT", ""));
        }, 6000);
      }),
    ]);
  } finally { clearTimeout(timer); }
}
