// One place for both Google tags: the Analytics tag in the page's head embeds this function's source (serve.ts, embedFn), the
// Google Ads tag calls it (dynamic/l11/client/pixels.ts). Written with ES5 tokens and nothing from outside.

/** Gives Google the address and the referrer without personal data, now and after each history change. Call it before "config".
 *  Once a page: gtag("set") holds for every Google ID on it. */
export function googleWithoutPersonalData(w: any, rule: (address: string) => string, gtag: (...args: unknown[]) => void): void {
  if (w.lgGoogleAddress) return;
  w.lgGoogleAddress = true;
  var given = false;
  // An address that cannot be read keeps its host only.
  function clean(address: string): string {
    try { return rule(address); } catch (error) { return (/^[a-z]+:\/\/[^/?#@]+(?=[/?#]|$)/i.exec(address) || [""])[0] + "/"; }
  }
  function give(): void {
    try { var address = String(w.location.href), referrer = String(w.document.referrer || ""); } catch (error) { return; }
    var page = clean(address), from = referrer && clean(referrer);
    if (page === address && from === referrer && !given) return;
    given = true;
    // Google leaves the # part out of the address by itself.
    gtag("set", { page_location: page.split("#")[0], page_referrer: from });
  }
  give();
  ["pushState", "replaceState"].forEach(function (name) {
    var original = w.history && w.history[name];
    if (typeof original !== "function") return;
    w.history[name] = function () {
      var result = original.apply(this, arguments);
      give();
      return result;
    };
  });
  if (!w.addEventListener) return;
  w.addEventListener("popstate", give, true);
  w.addEventListener("hashchange", give, true);
}
