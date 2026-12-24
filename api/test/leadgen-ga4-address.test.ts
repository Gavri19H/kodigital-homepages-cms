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
  /** A visit whose history can move after Google's script was asked for. */
  function visit(rest: string) {
    const location = { href: site + rest };
    const history = { pushState(_state: unknown, _title: string, url?: string) { if (url) location.href = site + url; } };
    const page = head(ga4HeadSnippet(id), location, "https://search.example/?email=pat%40example.com&q=a", { history });
    return { ...page, go: (url?: string) => history.pushState({}, "", url), off: () => page.window["ga-disable-" + id],
      last: () => Array.from(page.window.dataLayer as ArrayLike<unknown>[], args => Array.from(args)).at(-1) };
  }
  it("gives the clean address and referrer before config, and again with each later address", () => {
    const page = visit("?email=pat%40example.com&a=1#top"), page_referrer = "https://search.example/?q=a";
    expect(page.queued).toEqual([["js", expect.anything()], ["set", { page_location: `${site}?a=1`, page_referrer }], ["config", id]]);
    page.go("?a=2");
    expect(page.last()).toEqual(["set", { page_location: `${site}?a=2`, page_referrer }]);
  });
  it("stays off while a push repeats the address with personal data, and until old and new address are clean", () => {
    const page = visit("?email=pat%40example.com");
    for (const [url, off] of [[undefined, true], [undefined, true], ["?a=2", true], ["?a=3", undefined]] as const) { page.go(url); expect(page.off()).toBe(off); }
  });
  it("a visitor who opts out while the tag is off stays opted out", () => {
    const page = visit("?email=pat%40example.com");
    page.go();
    page.window["ga-disable-" + id] = true;
    for (const url of ["?a=2", "?a=3", "?a=4"]) { page.go(url); expect(page.off()).toBe(true); }
    page.window["ga-disable-" + id] = false;
    expect(page.off()).toBe(false);
  });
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
