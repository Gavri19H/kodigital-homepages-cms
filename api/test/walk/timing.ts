import type { Page } from "playwright";

export type Span = { start: number; end?: number };
export type Call = Span & { path: string; method: string; rounds: number; chain: number };

// Only available inside Playwright's page callbacks, not in the Worker.
type Entry = { startTime: number; duration: number };
declare const window: {
  top: unknown;
  __walkLeaving(batch: Span[]): void;
  __walkDrain(): Span[];
  addEventListener(name: "pagehide", listener: () => void): void;
};

// Convert each document's performance clock to the runner's monotonic timeline.
// The top frame already sees long tasks attributed to its descendant frames.
export async function longTasks(page: Page) {
  const tasks: Span[] = [];
  await page.exposeFunction("__walkLeaving", (batch: Span[]) => tasks.push(...batch));
  await page.addInitScript(origin => {
    if (window !== window.top) return;
    const offset = performance.timeOrigin - origin;
    const batch: Span[] = [];
    function collect(entries: Entry[]) {
      for (const entry of entries) {
        const start = offset + entry.startTime;
        batch.push({ start, end: start + entry.duration });
      }
    }
    const observer = new PerformanceObserver((list: { getEntries(): Entry[] }) => collect(list.getEntries()));
    observer.observe({ type: "longtask", buffered: true });
    function drain() {
      collect(observer.takeRecords());
      return batch.splice(0);
    }
    window.__walkDrain = drain;
    // A Save can destroy the document before the end-of-step read.
    window.addEventListener("pagehide", () => window.__walkLeaving(drain()));
  }, performance.timeOrigin);
  return async () => {
    tasks.push(...await page.evaluate(() => window.__walkDrain()));
    return tasks;
  };
}

// Clip to the actual press-to-result window, including requests already open
// at the press. The 500 ms paint confirmation and screenshots are outside it.
export function timing(start: number, end: number, calls: Call[], requests: Span[], tasks: Span[], pauses: Span[]) {
  const duration = (span: Span) => Math.max(0, Math.min(end, span.end ?? end) - Math.max(start, span.start));
  function covered(spans: Span[]) {
    let cursor = start, total = 0;
    for (const span of spans.sort((a, b) => a.start - b.start)) {
      const until = Math.min(end, span.end ?? end);
      total += Math.max(0, until - Math.max(cursor, span.start));
      cursor = Math.max(cursor, until);
    }
    return total;
  }
  const server = calls.filter(call => call.start >= start && call.start < end).map(call => ({
    path: call.path, method: call.method, start: Math.round(call.start - start),
    rounds: call.rounds, chain: call.chain,
    ms: Math.round((call.end ?? end) - call.start), ...(call.end === undefined && { pending: true }),
  }));
  const sum = (spans: Span[]) => Math.round(spans.reduce((n, span) => n + duration(span), 0));
  const page = { sum: sum(tasks), longest: Math.round(Math.max(0, ...tasks.map(duration))) };
  const busy = [...requests, ...tasks];
  const rest = Math.round(end - start - covered(busy));
  const restWithoutPause = Math.round(end - start - covered([...busy, ...pauses]));
  return { ms: Math.round(end - start), walkPause: sum(pauses), server, serverMs: sum(calls), page, rest, restWithoutPause };
}
