// src/public/leadgen/serve.ts:726-741 and src/edge/leadgen-gateway.ts:5-12
// inject window.__LG_ASSIGNMENT__. Its variant, test, allocation and routing
// fields identify the selection; the only visitor bucket slot currently holds
// null. ko_sid is sent in Set-Cookie (serve.ts:1382-1386, leadgen-gateway.ts:20-22).
// serve.ts:1238-1244 embeds the browser fetch, not its result. The attempt ID
// and session ID are minted/returned by src/public/leadgen/runtime-routes.ts:197-205,265-268.
// The shell and admin preview currently emit no request-ID or nonce value
// (serve.ts:1233-1285, src/admin/leadgen/quotes-handlers.ts:5328-5345).
// The config has no request timestamp (serve.ts:1200-1206,1524-1532).
// DateQuestion bounds are validation content (config-dto.ts:416-429,464-471).
// The Maps key splice reads site configuration (serve.ts:696-707).
// Keep config JSON, JS source, persistent IDs, routing reasons and authored
// strings byte-for-byte. Mask only explicit per-request slots when present.

type Token = (kind: string, value: string) => string;

// Header names are case-insensitive and fields of different names can be
// reordered. Keep duplicate values in wire order (especially Set-Cookie).
// Mask values only: removing even a volatile field is still a difference.
export const volatileHeaders = ["date", "cf-ray", "request-id", "x-request-id", "x-kodigital-request-id"] as const;
export function normaliseHeaders(headers: readonly (readonly [string, string])[]): string {
  const volatile = new Set<string>(volatileHeaders);
  const fields = headers.map(([name, value]) => {
    const key = name.toLowerCase();
    return [key, volatile.has(key) ? "<per-request>" : value] as const;
  });
  fields.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return JSON.stringify(fields);
}

const visitorIds = new Map([
  ["assignment_id", "ASSIGNMENT"], ["session_id", "SESSION"], ["ko_sid", "SESSION"],
  ["funnel_attempt_id", "ATTEMPT"], ["request_id", "REQUEST"],
]);

function normaliseScript(script: string, token: Token): string {
  const cookie = /^(\s*document\.cookie\s*=\s*(["'])ko_sid=)([\w.-]+)((?:;[^"'\r\n]*)?\2\s*;?\s*)$/;
  if (cookie.test(script)) {
    return script.replace(cookie, (_all, prefix, _quote, sid, suffix) => prefix + token("SESSION", sid) + suffix);
  }

  const assignment = /^(\s*window\.__LG_(?:ASSIGNMENT|ATTEMPT_P)__\s*=\s*)(\{[\s\S]*\})(\s*;?\s*)$/.exec(script);
  if (!assignment) return script;
  const json = assignment[2]!;
  let fields: Record<string, unknown>;
  try {
    fields = JSON.parse(json);
  } catch {
    return script;
  }
  // serve.ts serializes a flat object. Consume *all* members so a field
  // name embedded in an escaped variant label cannot be matched as an ID.
  if (Object.values(fields).some(value => value !== null && typeof value === "object")) return script;
  const members = /("(?:\\.|[^"\\])*")(\s*:\s*)("(?:\\.|[^"\\])*"|-?[\d.eE+-]+|true|false|null)/g;
  const masked = json.replace(members, (member, key: string, separator: string, literal: string) => {
    const name = key.slice(1, -1);
    if (name === "assignment_bucket" && /^(?:0|[1-9]\d{0,3})$/.test(literal)) {
      return key + separator + "0";
    }
    const kind = visitorIds.get(name);
    return kind && literal.startsWith('"') && literal.length > 2
      ? key + separator + JSON.stringify(token(kind, JSON.parse(literal)))
      : member;
  });
  return assignment[1] + masked + assignment[3];
}

const rootIds = new Map([
  ["data-request-id", "REQUEST"], ["data-assignment-id", "ASSIGNMENT"],
  ["data-funnel-attempt-id", "ATTEMPT"], ["data-attempt-id", "ATTEMPT"],
]);

export interface ShellTag {
  name: string;
  attributes: ReadonlyMap<string, string>;
  start: number;
  end: number;
  text: string;
}

const attributePattern = /(\s+([^\s=/"'<>]+))(?:(\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+))?/g;
const unquote = (raw: string) => /^['"]/.test(raw) ? raw.slice(1, -1) : raw;

/** Offsets bracket the opening tag. text retains inline script/style and other raw element bytes. */
export function* shellTags(html: string): Generator<ShellTag> {
  const tags = /<!--[\s\S]*?(?:-->|$)|<([a-z][a-z\d:-]*)(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/gi;
  for (let match = tags.exec(html); match; match = tags.exec(html)) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    const attributes = new Map<string, string>();
    for (const attr of match[0].matchAll(attributePattern)) {
      const key = attr[2]!.toLowerCase();
      if (!attributes.has(key)) attributes.set(key, unquote(attr[4] ?? ""));
    }
    const end = tags.lastIndex;
    let text = "";
    if (/^(?:script|style|title|textarea|noscript|iframe|xmp)$/.test(name)) {
      const closingTag = new RegExp(`</${name}\\s*>`, "gi");
      closingTag.lastIndex = end;
      const closing = closingTag.exec(html);
      text = html.slice(end, closing?.index ?? html.length);
      tags.lastIndex = closing ? closingTag.lastIndex : html.length;
    }
    yield { name, attributes, start: match.index, end, text };
  }
}

function normaliseTag(tag: string, { name, attributes }: ShellTag, token: Token): string {
  if (!/nonce|request-id|assignment-id|attempt-id|http-equiv/i.test(tag)) return tag;
  const root = name === "html" || name === "body" || attributes.get("id") === "lg-funnel-root";
  const csp = name === "meta" && attributes.get("http-equiv")?.toLowerCase() === "content-security-policy";
  const requestId = name === "meta" && /^(?:x-)?request-id$/i.test(attributes.get("name") ?? "");

  return tag.replace(attributePattern, (attribute, prefix: string, key: string, equals: string, raw?: string) => {
    if (raw === undefined) return attribute;
    const attr = key.toLowerCase();
    const value = unquote(raw);
    let result = value;
    if (attr === "nonce" && (name === "script" || name === "style") && /^[\w/+\-]+={0,2}$/.test(value)) {
      result = token("NONCE", value);
    } else if (csp && attr === "content") {
      result = value.replace(/('|&#39;|&#x27;|&apos;)(nonce-)([\w/+\-]+={0,2})(\1)/gi,
        (_source, open, start, nonce, close) => open + start + token("NONCE", nonce) + close);
    } else {
      const kind = requestId && attr === "content" ? "REQUEST" : root && rootIds.get(attr);
      if (kind && value !== "") result = token(kind, value);
    }
    if (result === value) return attribute;
    const quote = raw === value ? "" : raw[0]!;
    return prefix + equals + quote + result + quote;
  });
}

export function normaliseShell(html: string): string {
  const tokens = new Map<string, Map<string, string>>();
  const token: Token = (kind, value) => {
    const values = tokens.get(kind) ?? new Map<string, string>();
    tokens.set(kind, values);
    const fixed = values.get(value) ?? `__${kind}_${values.size + 1}__`;
    values.set(value, fixed);
    return fixed;
  };

  const parts: string[] = [];
  let previous = 0;
  for (const tag of shellTags(html)) {
    const opening = html.slice(tag.start, tag.end);
    const maskedTag = normaliseTag(opening, tag, token);
    const inlineScript = tag.name === "script" && !tag.attributes.has("src") &&
      /^(?:|module|(?:text|application)\/javascript)$/i.test(tag.attributes.get("type") ?? "");
    const maskedText = inlineScript ? normaliseScript(tag.text, token) : tag.text;
    if (maskedTag === opening && maskedText === tag.text) continue;
    parts.push(html.slice(previous, tag.start), maskedTag, maskedText);
    previous = tag.end + tag.text.length;
  }
  parts.push(html.slice(previous));
  return parts.join("");
}
