import { createContext, runInContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { answered, LINE, startWorld, type Which } from "./helpers/dyn-t119-menu";
import { openStage, type Stage } from "./helpers/t39-stage";

vi.mock("./helpers/t39-stage", () => ({ API: "", EDITOR: "", openStage: vi.fn() }));
afterEach(() => { vi.restoreAllMocks(); });

// Run the helper's actual init script and page reads against a synthetic window. Only the polling clock advances.
async function fixture() {
  let ms = 0, state = "Checking…";
  vi.spyOn(Date, "now").mockImplementation(() => ms);
  const checks = { rows: [] as unknown[], wait: "", state: (): string => state };
  const window = { __studio: { checks } as { checks: typeof checks } | undefined, fetch: async (_url: string) => new Response("{}") };
  const context = createContext({ window });
  const read = (code: string): unknown => runInContext(code, context);
  const events = new Map<number, () => void>();
  const page = {
    context: () => ({ addInitScript: read, route: () => {} }),
    evaluate: vi.fn(read),
    waitForTimeout: async (delay: number) => { ms += delay; events.get(ms)?.(); },
  };
  const db = { prepare: () => ({ get: () => ({ public_id: "walk" }), all: () => [] }) };
  vi.mocked(openStage).mockResolvedValueOnce({ db, open: async () => page } as unknown as Stage);
  const w = await startWorld(390);
  const answer = (which: Which, n = 1): void => { w.asked.push({ which, n, done: true }); };
  const own = async (n = 1): Promise<void> => { await window.fetch("/check-save"); answer("own", n); };
  const draw = (text = ""): void => { checks.rows = []; state = text; };
  return { w, page, checks, window, events, answer, own, draw, elapsed: () => ms };
}

it("returns on the late page update, even when the two routes finished immediately", async () => {
  const f = await fixture();
  await f.own(); f.answer("funnel");
  f.events.set(100, () => f.draw("Checking…"));
  f.events.set(6100, () => f.draw());
  await answered(f.w);
  expect(f.elapsed()).toBe(6100);
});

it.each([[1, 30_000], [2, 12_000]] as const)("shares round %i's deadline when the page never settles", async (n: number, limit: number) => {
  const f = await fixture();
  await f.own(n); f.draw("Checking…");
  f.events.set(limit - 400, () => f.answer("funnel", n));
  await answered(f.w, n);
  expect(f.elapsed()).toBe(limit);
  expect(f.checks.state()).toBe("Checking…");
});

it("requires the second route even if the page has already settled", async () => {
  const f = await fixture();
  await f.own();
  f.events.set(100, () => f.draw());
  f.events.set(900, () => f.answer("funnel"));
  await answered(f.w);
  expect(f.elapsed()).toBe(900);
  expect(f.page.evaluate).toHaveBeenCalledOnce();
});

it("Check again cannot reuse the previous empty rows or an earlier answer", async () => {
  const f = await fixture();
  await f.own(); f.answer("funnel"); f.draw();
  await answered(f.w);
  await f.own(2);
  f.events.set(300, () => f.answer("funnel", 2));
  f.events.set(800, () => f.draw());
  await answered(f.w, 2);
  expect(f.elapsed()).toBe(800);
});

it("a failure can mask a funnel still being checked", async () => {
  const f = await fixture();
  await f.own(); f.answer("funnel"); f.draw(LINE.notLoaded);
  f.checks.wait = "Checking…";
  f.events.set(700, () => { f.checks.wait = ""; });
  await answered(f.w);
  expect(f.elapsed()).toBe(700);
});

it("reads the section while the funnel is held and waits for the redraw on retry", async () => {
  const f = await fixture();
  f.checks.wait = "Checking…";
  f.w.asked.push({ which: "funnel", n: 1, done: false });
  f.w.held.push({ which: "funnel", n: 1, go() {} });
  await f.own();
  f.events.set(500, () => f.draw("Checking…"));
  await answered(f.w, 1, ["own"]);
  expect(f.elapsed()).toBe(500);
  f.checks.wait = "";
  await f.own(2); f.answer("funnel", 2);
  f.events.set(1200, () => f.draw());
  await answered(f.w, 2, ["funnel"]);
  expect(f.elapsed()).toBe(1200);
});

it("leaves an explicit ready comparison in charge", async () => {
  const f = await fixture();
  await f.own();
  const ready = vi.fn(async (): Promise<string[]> => []);
  await answered(f.w, 1, ["own"], ready);
  expect(ready).toHaveBeenCalledOnce();
  expect(f.page.evaluate).not.toHaveBeenCalled();
});

it("keeps the old fallback without Studio and still reports a missing initial request", async () => {
  const f = await fixture();
  f.window.__studio = undefined;
  f.answer("funnel");
  await answered(f.w, 1, ["funnel"]);
  expect(f.elapsed()).toBe(350);
  await expect(answered(f.w)).rejects.toThrow("the checks answer 1 times");
  expect(f.elapsed()).toBe(30_350);
});
