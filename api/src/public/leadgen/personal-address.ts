// D-0027: a page address without the parameters that carry personal data. One rule for every partner: by name, by a value
// that is a mail address, and by the link parameters this funnel fills an answer from (`filled`, in lower case).
// Written with ES5 tokens and nothing from outside: the page's head embeds this function's source (serve.ts, embedFn).

export interface PersonalRule {
  /** The address, whole, relative or an app's, without its personal data. One without any comes back letter for letter, an unreadable one without its query. */
  clean(address: string): string;
  /** Whether a text holds a mail address, percent-encoded or not. */
  holdsMail(text: string): boolean;
}

export function personalRule(filled: readonly string[]): PersonalRule {
  var personalName = new RegExp("^(?:(?:user|contact|customer|buyer|billing|shipping|account|lead|visitor|client|your|my)?(?:"
    + "e?mail(?:address)?|em|ph|phone(?:no|number)?|tel(?:ephone|no|number)?|(?:mobile|cell)(?:phone|no|number)?|msisdn|whats?app(?:no|number)?|ssn"
    + "|(?:first|last|full|given|family|sur|[fl])?name|fn|ln|dob|dateofbirth|birth[a-z]*|(?:street|home|postal)?address(?:line)?|street(?:name|line)?"
    + ")[0-9]*)$");
  var campaign = /^(?:utm_\w+|gclid|gbraid|wbraid|fbclid)$/i;
  // Bounded, so that a long value from outside costs no time.
  // "photo@2x.png" is a picture's name.
  var mail = /[^\s@=&?#/:;,]{1,64}@(?!\d+(?:\.\d+)?x\.)[^\s@=&?#/:;,]{1,255}\.[a-z]{2,}/i;
  function decoded(text: string): string {
    // A link inside a link is encoded more than once.
    for (var i = 0; i < 3; i++) {
      // Reads a broken escape as the page itself does, instead of refusing it.
      var next = new URLSearchParams("v=" + text.replace(/[&#]/g, encodeURIComponent)).get("v") || "";
      if (next === text) break;
      text = next;
    }
    return text;
  }
  function holdsMail(text: string): boolean { return text.indexOf("@") >= 0 || text.indexOf("%") >= 0 ? mail.test(text) || mail.test(decoded(text)) : false; }
  function named(name: string): boolean {
    var last = name.split(/[.[\]]+/).filter(Boolean).pop() || "";
    return [name, last].some(function (part) { return personalName.test(part.toLowerCase().replace(/[^a-z0-9]/g, "")); });
  }
  function isPersonal(parameter: string): boolean {
    var equals = parameter.indexOf("=");
    var name = decoded(equals < 0 ? parameter : parameter.slice(0, equals)).trim();
    var value = equals < 0 ? "" : decoded(parameter.slice(equals + 1));
    if (holdsMail(name) || holdsMail(value) || filled.indexOf(name.toLowerCase()) >= 0) return true;
    if (campaign.test(name)) return false;
    return (equals >= 0 && named(name)) || (value.match(/[?&#;][^?&#;=]+=/g) || []).some(function (inner) { return named(inner.slice(1, -1)); });
  }
  function without(query: string): string {
    var all = query.split("&");
    var kept = all.filter(function (parameter) { return !isPersonal(parameter); });
    return kept.length === all.length ? query : kept.join("&");
  }
  /** Without the steps that hold a mail address, and without the name before the host's "@". */
  function withoutMail(path: string): string {
    var parts = /^([a-z][a-z0-9+.-]*:)?(\/\/[^/]*)?([\s\S]*)$/i.exec(path)!;
    var host = parts[2] || "", at = host.lastIndexOf("@"), steps = parts[3]!.split("/");
    var kept = steps.filter(function (step) { return !holdsMail(step); });
    if (at < 0 && kept.length === steps.length) return path;
    return (parts[1] || "") + (at < 0 ? host : "//" + host.slice(at + 1)) + (kept.length === steps.length ? parts[3]! : kept.join("/"));
  }
  function clean(address: string): string {
    var hashAt = address.indexOf("#"), hash = hashAt < 0 ? "" : address.slice(hashAt + 1), path = hashAt < 0 ? address : address.slice(0, hashAt);
    var queryAt = path.indexOf("?"), query = queryAt < 0 ? "" : path.slice(queryAt + 1);
    if (queryAt >= 0) path = path.slice(0, queryAt);
    var shown = withoutMail(path);
    if (!query && !hash) return shown + address.slice(path.length);
    path = shown;
    try { new URL(address, "https://page.invalid"); } catch (error) { return path; }
    var rest = without(query);
    var result = path + (rest || (queryAt >= 0 && !query) ? "?" + rest : "");
    // "#email=...", or an address of its own: "#/step?email=...".
    var mark = hash.indexOf("?") + 1, start = mark ? withoutMail(hash.slice(0, mark - 1)) + "?" : "", tail = without(hash.slice(mark));
    if (!tail && hash.length > mark) start = start.slice(0, -1);
    return result + (start || tail || (hashAt >= 0 && !hash) ? "#" + start + tail : "");
  }
  return { clean: clean, holdsMail: holdsMail };
}
