import { FINISH_LOCK_MS } from "../shared/bank-return";

// Only an explicit "still working" keeps the buyer waiting. A silent request gets a retry.
export async function waitForReceipt<T>(ask: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + FINISH_LOCK_MS;
  for (let delay = 500; Date.now() <= deadline; delay = Math.min(delay * 2, 10_000)) {
    try { return await ask(); }
    catch (error) {
      const code = (error as { code?: string })?.code;
      if (code !== "PURCHASE_IN_PROGRESS" && code !== "FINALIZE_NOT_ACTIVE") throw error;
    }
    await new Promise(resolve => setTimeout(resolve, Math.min(delay, deadline + 1 - Date.now())));
  }
  return ask();
}
