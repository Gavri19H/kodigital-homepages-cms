import { SPAN_TOKEN_RE } from "../shared/variables";

const wholeSpan = new RegExp("^" + SPAN_TOKEN_RE.source + "$");

/**
 * Every "{{" in raw starts a finding unless it starts a well-formed {{v:<key>}}
 * accepted by known(key). The index is the opening "{{". The token ends at the
 * first closing brace (including its mate for "}}"), or at the end of the text.
 * Each opener is checked even when its finding overlaps another one.
 */
export function findUnknownCodes(raw: string, known: (ref: string) => boolean): Array<{ token: string; index: number }> {
  const findings: Array<{ token: string; index: number }> = [];
  let close = -1;
  for (let index = raw.indexOf("{{"); index !== -1; index = raw.indexOf("{{", index + 1)) {
    if (close < index) {
      const next = raw.indexOf("}", index + 2);
      close = next < 0 ? raw.length : next;
    }
    const end = close + (raw[close + 1] === "}" ? 2 : 1);
    const token = raw.slice(index, end);
    const match = wholeSpan.exec(token);
    if (!match || !known(match[1]!)) findings.push({ token, index });
  }
  return findings;
}
