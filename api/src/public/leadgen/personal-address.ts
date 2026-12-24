// D-0027: a page address without the parameters that carry personal data. One rule for every partner: by name, by a value
// that is a mail address, and by the link parameters this funnel fills an answer from (`filled`, in lower case). Contract X96 (23):
// em, ph, tel and mobile count only with a mail address or 7 digits, fn and ln only beside a parameter that is taken out.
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
    // A link inside a link is encoded once more at each step. The limit keeps a long value from costing time.
    for (var i = 0; i < 20; i++) {
      // Reads a broken escape as the page itself does, instead of refusing it.
      var next = new URLSearchParams("v=" + text.replace(/[&#]/g, encodeURIComponent)).get("v") || "";
      if (next === text) break;
      text = next;
    }
    return text;
  }
  /** Still encoded at the limit: nobody can say what it holds, so it counts as personal. */
  function unread(plain: string): boolean { return plain.indexOf("%") >= 0 && decoded(plain) !== plain; }
  function holdsMail(text: string): boolean {
    if (text.indexOf("@") < 0 && text.indexOf("%") < 0) return false;
    var plain = decoded(text);
    return mail.test(text) || mail.test(plain) || unread(plain);
  }
  /** 2: personal; 1: personal beside another one; 0: not. */
  function named(name: string, value: string): number {
    var last = name.split(/[.[\]]+/).filter(Boolean).pop() || "";
    return Math.max.apply(null, [name, last].map(function (part) {
      var key = part.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (/^[fl]n$/.test(key)) return 1;
      if (/^(?:em|ph|tel|mobile)$/.test(key)) return holdsMail(value) || value.replace(/\D/g, "").length >= 7 ? 2 : 0;
      return personalName.test(key) ? 2 : 0;
    }));
  }
  function personal(parameter: string): number {
    var equals = parameter.indexOf("=");
    var name = decoded(equals < 0 ? parameter : parameter.slice(0, equals)).trim();
    var value = equals < 0 ? "" : decoded(parameter.slice(equals + 1));
    if (unread(name) || unread(value) || holdsMail(name) || holdsMail(value) || filled.indexOf(name.toLowerCase()) >= 0) return 2;
    if (campaign.test(name)) return 0;
    // A link inside the value has parameters of its own.
    var inner = (value.match(/[?&#;][^?&#;=]+=[^?&#;]*/g) || []).map(function (part) {
      var at = part.indexOf("=");
      return named(part.slice(1, at), part.slice(at + 1));
    });
    return Math.max(equals >= 0 ? named(name, value) : 0, inner.indexOf(2) >= 0 ? 2 : inner.length && Math.max.apply(null, inner));
  }
  var depth = 0;
  /** A parameter that is personal only by the link in its value: with that link cleaned; else "". */
  function withCleanLink(parameter: string): string {
    var at = parameter.indexOf("=") + 1, value = parameter.slice(at), link = new URLSearchParams("v=" + value.replace(/[&#]/g, encodeURIComponent)).get("v") || "";
    if (!at || depth > 2 || !/[?#]/.test(link)) return "";
    depth++;
    var next = clean(link);
    depth--;
    var result = parameter.slice(0, at) + (value === link ? next : encodeURIComponent(next));
    return next !== link && !personal(result) ? result : "";
  }
  function without(query: string, beside: boolean): string {
    var all = query.split("&"), least = beside ? 1 : 2;
    var kept = all.map(function (parameter) { return personal(parameter) < least ? parameter : withCleanLink(parameter) || null; });
    return kept.indexOf(null) < 0 ? kept.join("&") : kept.filter(function (parameter) { return parameter !== null; }).join("&");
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
    var mark = hash.indexOf("?") + 1;
    var beside = (query + "&" + hash.slice(mark)).split("&").some(function (parameter) { return personal(parameter) === 2; });
    var rest = without(query, beside);
    var result = path + (rest || (queryAt >= 0 && !query) ? "?" + rest : "");
    // "#email=...", or an address of its own: "#/step?email=...".
    var start = mark ? withoutMail(hash.slice(0, mark - 1)) + "?" : "", tail = without(hash.slice(mark), beside);
    if (!tail && hash.length > mark) start = start.slice(0, -1);
    return result + (start || tail || (hashAt >= 0 && !hash) ? "#" + start + tail : "");
  }
  return { clean: clean, holdsMail: holdsMail };
}
