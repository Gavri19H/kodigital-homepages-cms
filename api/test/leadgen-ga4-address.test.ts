// S0-0189: Google's own tag in the page head never gets an address with personal data.
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { ga4HeadSnippet } from "../src/public/leadgen/serve";

const id = "G-QUOTE123", site = "https://quotes.example/lg/home";

/** The head's script in a page of its own: what it queued for Google, and whether it asked for Google's script. */
function head(snippet: string, location: object, referrer = "", more: object = {}) {
  const loaded: string[] = [], listeners: Record<string, (() => void)[]> = {};
  const window: Record<string, any> = createContext({
    URL, URLSearchParams, Date, location, ...more,
    document: { referrer, createElement: () => ({}), head: { appendChild: (script: { src: string }) => loaded.push(script.src) }, addEventListener() {} },
    addEventListener: (type: string, listener: () => void) => { (listeners[type] ??= []).push(listener); },
  });
  window.window = window;
  runInContext(/<script>([\s\S]*)<\/script>/.exec(snippet)![1]!, window);
  listeners.load?.forEach(listener => listener());
  return { window, loaded, queued: Array.from(window.dataLayer as ArrayLike<unknown>[], args => Array.from(args)) };
}

describe("S0-0189 the Google tag in the head", () => {
  it("is not there without a measurement ID", () => {
    for (const none of [null, "", "  "]) expect(ga4HeadSnippet(none, ["who"])).toBe("");
  });
  it("queues today's calls, and nothing else, for an address without personal data", () => {
    const { window, queued, loaded } = head(ga4HeadSnippet(id), { href: `${site}?utm_source=x#top` }, "https://search.example/?q=a");
    expect(queued).toEqual([["js", expect.anything()], ["config", id]]);
    expect(loaded).toHaveLength(1);
    expect(Object.hasOwn(window, "ga-disable-" + id)).toBe(false);
  });
  it.each([
    ["can't be read", { get href(): string { throw new Error("no"); } }], ["is no address", { href: "?email=pat@example.com" }], ["is missing", {}],
  ])("sends nothing at all when the visitor's address %s", (_why, location) => {
    const { window, queued, loaded } = head(ga4HeadSnippet(id), location);
    expect([queued, loaded, window["ga-disable-" + id]]).toEqual([[], [], true]);
    // The page's other scripts can still call it.
    expect(typeof window.gtag).toBe("function");
  });
  it("is one script, in words an old browser knows", () => {
    const script = ga4HeadSnippet(`G-'"</script>`, ["who"]);
    expect(script.match(/<\/script>/g)).toHaveLength(1);
    expect(script.replace("script.async=true", "")).not.toMatch(/=>|\b(?:let|const|async|await)\b|`|\?\?|\?\.|<!--/);
  });
});
