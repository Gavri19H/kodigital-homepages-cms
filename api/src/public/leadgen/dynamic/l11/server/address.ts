// A page address as Google Analytics may have it (S0-0177): without the parameters that carry personal data.
const PERSONAL_NAME = new RegExp("^(?:(?:user|contact|customer|buyer|billing|shipping|account|lead|visitor|client|your|my)?(?:"
  + "e?mail(?:address)?|em|ph|phone(?:no|number)?|tel(?:ephone|no|number)?|mobile(?:phone|no|number)?"
  + "|(?:first|last|full|given|family|sur|[fl])?name|fn|ln|dob|dateofbirth|birth[a-z]*|(?:street|home|postal)?address(?:line)?|street(?:name|line)?"
  + ")[0-9]*)$");
const CAMPAIGN = /^(?:utm_\w+|gclid|gbraid|wbraid)$/i;
// Bounded, so that a long value from outside costs no time.
const HOLDS_MAIL = /[^\s@=&?#/:;,<>]{1,64}@[^\s@=&?#/:;,<>]{1,255}\.[a-z]{2,}/i;

function decoded(text: string): string {
  // A link inside a link is encoded more than once.
  for (let i = 0; i < 3; i++) {
    // Reads a broken escape as the visitor's own page does, instead of refusing it.
    const next = new URLSearchParams("v=" + text.replace(/[&#]/g, encodeURIComponent)).get("v")!;
    if (next === text) break;
    text = next;
  }
  return text;
}

function personalName(name: string): boolean {
  const last = name.split(/[.[\]]+/).filter(Boolean).pop() ?? "";
  return [name, last].some(part => PERSONAL_NAME.test(part.toLowerCase().replace(/[^a-z0-9]/g, "")));
}

function isPersonal(parameter: string, filled: ReadonlySet<string>): boolean {
  const equals = parameter.indexOf("="), name = decoded(equals < 0 ? parameter : parameter.slice(0, equals)).trim();
  const value = equals < 0 ? "" : decoded(parameter.slice(equals + 1));
  if (HOLDS_MAIL.test(name) || HOLDS_MAIL.test(value) || filled.has(name.toLowerCase())) return true;
  if (CAMPAIGN.test(name)) return false;
  return (equals >= 0 && personalName(name)) || [...value.matchAll(/[?&#;]([^?&#;=]+)=/g)].some(inner => personalName(inner[1]!));
}

function withoutParameters(query: string, filled: ReadonlySet<string>): string {
  const all = query.split("&"), kept = all.filter(parameter => !isPersonal(parameter, filled));
  return kept.length === all.length ? query : kept.join("&");
}

/** `filled`: the link parameters, in lower case, that fill a personal answer. An address without such a parameter comes back as it is. */
export function addressForGoogle(address: string, filled: ReadonlySet<string>): string {
  const [, page, query, hash] = /^([^?#]*)(?:\?([^#]*))?(?:#([\s\S]*))?$/.exec(address)!;
  if (query === undefined && hash === undefined) return address;
  try { new URL(address, "https://page.invalid"); } catch { return page!; }
  let result = page!;
  if (query !== undefined) {
    const rest = withoutParameters(query, filled);
    if (rest || !query) result += "?" + rest;
  }
  if (hash !== undefined) {
    // "#email=…", or an address of its own: "#/step?email=…".
    const mark = hash.indexOf("?"), start = mark < 0 ? "" : hash.slice(0, mark + 1), rest = withoutParameters(hash.slice(start.length), filled);
    const part = rest || !start || !hash.slice(start.length) ? start + rest : start.slice(0, -1);
    if (part || !hash) result += "#" + part;
  }
  return result;
}
