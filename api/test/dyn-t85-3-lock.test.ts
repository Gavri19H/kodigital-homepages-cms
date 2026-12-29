import { afterEach, expect, it, vi } from "vitest";
import { waitForReceipt } from "../src/public/leadgen/dynamic/l10/client/wait-for-receipt";

afterEach(() => { vi.useRealTimers(); });

it.each(["FINALIZE_NOT_ACTIVE", "PURCHASE_IN_PROGRESS"])("checks once more after 120 s of %s, including slow requests", async code => {
  vi.useFakeTimers({ now: 0 });
  const calls: number[] = [];
  const result = waitForReceipt(async () => {
    calls.push(Date.now());
    if (Date.now() > 120_000) return "paid";
    await new Promise(resolve => setTimeout(resolve, 1800));
    throw { code };
  });
  await vi.advanceTimersByTimeAsync(120_000);
  expect(calls.length).toBeGreaterThan(6);
  expect(calls.length).toBeLessThan(22);
  expect(calls[3]! - calls[2]!).toBeGreaterThan(calls[1]! - calls[0]!);
  const before = calls.length;
  await vi.advanceTimersByTimeAsync(12_000);
  expect(await result).toBe("paid");
  expect(calls.length).toBe(before + 1);
});

it("leaves persistent contention at retry after that last check", async () => {
  vi.useFakeTimers({ now: 0 });
  const times: number[] = [];
  const result = waitForReceipt(async () => {
    times.push(Date.now());
    throw { code: "PURCHASE_IN_PROGRESS" };
  }).catch(error => error.code);
  await vi.advanceTimersByTimeAsync(150_000);
  expect(await result).toBe("PURCHASE_IN_PROGRESS");
  expect(times.filter(at => at > 120_000)).toHaveLength(1);
});
