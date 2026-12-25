// S0-0189 with the dynamic parts on: the real Back history (f/client/history.ts) pushes an entry at each later screen.
import { createContext, runInContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { ga4HeadSnippet } from "../src/public/leadgen/serve";

const id = "G-QUOTE123", site = "https://quotes.example/lg/home";
afterEach(() => { vi.unstubAllGlobals(); });

/** What Google's switch says on the landing screen and after each of two moves; null: it was never set. */
async function walk(rest: string) {
  const listeners: Record<string, (() => void)[]> = {}, entries: unknown[] = [null];
  const window: Record<string, any> = createContext({
    URL, URLSearchParams, Date, location: { href: site + rest },
    history: {
      get state() { return entries.at(-1); },
      replaceState(state: unknown) { entries[entries.length - 1] = state; }, pushState(state: unknown) { entries.push(state); },
    },
    document: { referrer: "", createElement: () => ({}), head: { appendChild() {} }, addEventListener() {}, querySelector: () => null },
    addEventListener: (type: string, listener: () => void) => { (listeners[type] ??= []).push(listener); },
  });
  window.window = window;
  runInContext(/<script>([\s\S]*)<\/script>/.exec(ga4HeadSnippet(id))![1]!, window);
  listeners.load!.forEach(listener => listener());
  for (const name of ["history", "document", "addEventListener"]) vi.stubGlobal(name, window[name]);
  // Keep the DOM module under the runtime TypeScript project.
  const path = "../src/public/leadgen/dynamic/f/client/history";
  const { screenHistory } = await import(path);
  let at = 0;
  const hooks = screenHistory();
  hooks.boot({ back() {}, current: () => at });
  await Promise.resolve();
  const off = () => window["ga-disable-" + id] ?? null, seen = [off()];
  for (at = 1; at <= 2; at++) { hooks.screenEnter(); seen.push(off()); }
  expect(entries).toHaveLength(3);
  return seen;
}

it("a visit that landed with personal data sends nothing from its second screen on", async () => {
  expect(await walk("?email=pat%40example.com")).toEqual([null, true, true]);
});
it("a visit without personal data never meets the switch, on any screen", async () => {
  expect(await walk("?utm_source=x&fbclid=y")).toEqual([null, null, null]);
});
