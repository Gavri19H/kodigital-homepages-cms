// S9 F11 custom styling box (D3: "theme only, hidden by default, styles only (no scripts, no outside files), applied
// inside the funnel page only, newer engine only"). sanitizeCustomCss turns a theme's typed styles into a safe style
// sheet pinned under the scope root, or refuses them with plain-English messages. It is an allowlist: anything it does
// not understand is refused. It walks the text character by character (linear time, no regular expressions on the
// user's text), is pure and Worker-safe, and the same text always gives the same bytes.
//   1. Size cap (20 KB of UTF-8), before anything else.
//   2. Notes (/* ... */) are removed; quotes must close on their own line; no backslash, "<" or hidden control
//      characters (a "<" could close the page's style element).
//   3. Words that load outside files or run scripts are refused, in any letter case (FORBIDDEN).
//   4. Structure: only style rules, @media (holding style rules) and @keyframes (holding from / to / % steps). Every
//      selector is prefixed by the scope root (a descendant), and html, body or :root leading a selector become the
//      scope root itself; keyframe steps are not prefixed. Brackets must pair up; braces must balance.
// Issue paths are "" (validateLook names the key itself: "custom_styling").
import type { DynIssue } from "../registry";

const MAX_BYTES = 20 * 1024;
const TOO_LONG = "custom_styling_too_long";
const NOT_ALLOWED = "custom_styling_not_allowed";
const SYNTAX = "custom_styling_syntax";
const BRACKETS = "Round ( ) or square [ ] brackets do not pair up.";

/** Refused in any letter case; `then` = must follow the word (after optional spaces) to count. */
const FORBIDDEN: readonly { word: string; then?: string; message: string }[] = [
  { word: "url", then: "(", message: "Outside files are not allowed (url(...))." },
  { word: "image-set", then: "(", message: "Outside files are not allowed (image-set(...))." },
  { word: "image", then: "(", message: "Outside files are not allowed (image(...))." },
  { word: "src", then: "(", message: "Outside files are not allowed (src(...))." },
  { word: "@import", message: "Loading other style files is not allowed (@import)." },
  { word: "@font-face", message: "Outside font files are not allowed (@font-face)." },
  { word: "@namespace", message: "@namespace is not allowed." },
  { word: "expression", then: "(", message: "Scripts are not allowed (expression(...))." },
  { word: "javascript", then: ":", message: "Scripts are not allowed (javascript:)." },
  { word: "behavior", message: "Scripts are not allowed (behavior)." },
  { word: "-moz-binding", message: "Scripts are not allowed (-moz-binding)." },
];

/** Leading compounds that would mean the whole page; they become the scope root itself. */
const PAGE_ROOTS = ["html", "body", ":root"] as const;
/** Characters an @media condition may use besides letters, numbers and spaces. */
const MEDIA_MARKS = "(),:.-/>=_";

type Refused = { issues: DynIssue[] };
const refuse = (code: string, message: string): Refused => ({ issues: [{ path: "", code, message }] });

const isSpace = (c: number): boolean => c === 32 || c === 9 || c === 10 || c === 12 || c === 13;
const isDigit = (c: number): boolean => c >= 48 && c <= 57;
const isAsciiNameChar = (c: number): boolean => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || isDigit(c) || c === 45 || c === 95;
const isIdentChar = (c: number): boolean => isAsciiNameChar(c) || c >= 0x80;

function lowerAscii(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out += c >= 65 && c <= 90 ? String.fromCharCode(c + 32) : s.charAt(i);
  }
  return out;
}

/**
 * Turns a theme's custom styles into a scoped, safe style sheet, or refuses them.
 * `scope` = the scope root every rule is pinned under (LOOK_SCOPE `:is(#lg-funnel-root,.lg-preview)`).
 */
export function sanitizeCustomCss(text: string, scope: string): { css: string } | { issues: DynIssue[] } {
  if (text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES) {
    return refuse(TOO_LONG, "The custom styles are too long (the limit is 20 KB).");
  }
  const clean = stripNotes(text);
  if (typeof clean !== "string") return clean;
  if (clean.includes("/*")) return refuse(NOT_ALLOWED, "Remove /* from the style value.");
  const lower = lowerAscii(clean);
  const issues = FORBIDDEN.filter(rule => contains(lower, rule.word, rule.then))
    .map(rule => ({ path: "", code: NOT_ALLOWED, message: rule.message }));
  if (issues.length > 0) return { issues };
  return parse(clean, scope);
}

/** Removes notes, checks quotes close on their line, refuses backslash, "<" and control characters. */
function stripNotes(text: string): string | Refused {
  const kept: string[] = [];
  let from = 0;
  let quote = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    const c = text.charCodeAt(i);
    if (ch === "\\") return refuse(NOT_ALLOWED, "Backslashes (\\) are not allowed.");
    if (ch === "<") return refuse(NOT_ALLOWED, "The < sign is not allowed.");
    if ((c < 32 && !isSpace(c)) || c === 127) return refuse(NOT_ALLOWED, "Hidden control characters are not allowed.");
    if (quote) {
      if (ch === quote) quote = "";
      else if (c === 10 || c === 12 || c === 13) return refuse(SYNTAX, "Text in quotes must close on the same line it opens.");
    } else if (ch === "\"" || ch === "'") {
      quote = ch;
    } else if (ch === "/" && text.charAt(i + 1) === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) return refuse(SYNTAX, "A note that starts with /* is never closed with */.");
      kept.push(text.slice(from, i));
      from = end + 2;
      i = end + 1;
    }
  }
  if (quote) return refuse(SYNTAX, "Text in quotes is never closed.");
  kept.push(text.slice(from));
  return kept.join("");
}

/** True when `word` occurs and (if given) `then` follows it after optional spaces. */
function contains(lower: string, word: string, then: string | undefined): boolean {
  for (let at = lower.indexOf(word); at >= 0; at = lower.indexOf(word, at + word.length)) {
    if (then === undefined) return true;
    let j = at + word.length;
    while (isSpace(lower.charCodeAt(j))) j++;
    if (lower.charAt(j) === then) return true;
  }
  return false;
}

/** One walk over the note-free text: checks the structure and writes the scoped sheet. */
function parse(src: string, scope: string): { css: string } | Refused {
  const out: string[] = [];
  let block: "top" | "media" | "keyframes" = "top"; // the @-block we are in
  let inRule = false; // inside a rule's { } (its styles)
  let start = 0; // where the current prelude or style list began
  let pieceStart = 0; // where the current selector (split at ",") or style (split at ";") began
  let pieces: string[] = [];
  let styles: string[] = [];
  let blank = true; // only spaces since `start`
  const closers: string[] = []; // the ) and ] still to come

  for (let i = 0; i < src.length; i++) {
    const ch = src.charAt(i);
    if (ch === "\"" || ch === "'") { i = src.indexOf(ch, i + 1); blank = false; continue; } // closed: stripNotes checked
    if (isSpace(src.charCodeAt(i))) continue;
    switch (ch) {
      case "(": closers.push(")"); break;
      case "[": closers.push("]"); break;
      case ")": case "]":
        if (closers.pop() !== ch) return refuse(SYNTAX, BRACKETS);
        break;
      case "/":
        if (src.charAt(i + 1) === "*") return refuse(SYNTAX, "Notes (/* ... */) cannot be glued between / and *.");
        break;
      case "@":
        if (block !== "top" || inRule || !blank || closers.length > 0) {
          return refuse(NOT_ALLOWED, block === "media" && !inRule && blank
            ? "Only plain style rules can go inside @media."
            : "The @ sign can only start @media or @keyframes, outside any other rule.");
        }
        break;
      case ",":
        if (!inRule && closers.length === 0) { pieces.push(src.slice(pieceStart, i)); pieceStart = i + 1; }
        break;
      case ";": {
        if (closers.length > 0) return refuse(SYNTAX, BRACKETS);
        if (!inRule) return stray(src.slice(start, i), block, "A ; is out of place (it can only end a style inside { }).");
        const problem = addStyle(styles, src.slice(pieceStart, i));
        if (problem) return problem;
        pieceStart = i + 1;
        continue;
      }
      case "{": {
        if (closers.length > 0) return refuse(SYNTAX, BRACKETS);
        if (inRule) return refuse(SYNTAX, "A rule cannot sit inside another rule's { } (only @media can hold rules).");
        const prelude = src.slice(start, i).trim();
        if (block === "top" && prelude.startsWith("@")) {
          const { name, rest } = atRule(prelude);
          if (name === "media") {
            if (!mediaOk(rest)) return refuse(NOT_ALLOWED, "The @media condition can only use letters, numbers, spaces and ( ) : , . - / > =.");
            out.push(`@media ${rest}{`);
            block = "media";
          } else if (name === "keyframes") {
            if (!isKeyframesName(rest)) return refuse(SYNTAX, "@keyframes needs a simple name made of letters, numbers and dashes.");
            out.push(`@keyframes ${rest}{`);
            block = "keyframes";
          } else {
            return atRuleRefused(name);
          }
        } else {
          pieces.push(src.slice(pieceStart, i));
          const heads: string[] = [];
          for (const piece of pieces) {
            const head = piece.trim();
            if (block === "keyframes") {
              if (!isStep(head)) return refuse(SYNTAX, "Inside @keyframes, each step must be from, to or a percentage like 50%.");
              heads.push(head);
              continue;
            }
            if (head === "") return refuse(SYNTAX, "A rule is missing its selector (check for an extra comma).");
            const scoped = scopeSelector(head, scope);
            if (scoped === null) return refuse(NOT_ALLOWED, "A selector cannot start with >, +, ~ or | (it would reach outside the funnel page).");
            heads.push(scoped);
          }
          out.push(`${heads.join(",")}{`);
          inRule = true;
          styles = [];
        }
        pieces = [];
        start = pieceStart = i + 1;
        blank = true;
        continue;
      }
      case "}": {
        if (closers.length > 0) return refuse(SYNTAX, BRACKETS);
        if (inRule) {
          const problem = addStyle(styles, src.slice(pieceStart, i));
          if (problem) return problem;
          out.push(`${styles.join(";")}}`);
          inRule = false;
        } else if (!blank) {
          return stray(src.slice(start, i), block, "");
        } else if (block === "top") {
          return refuse(SYNTAX, "There is a } without a matching {.");
        } else {
          out.push("}");
          block = "top";
        }
        pieces = [];
        start = pieceStart = i + 1;
        blank = true;
        continue;
      }
    }
    blank = false;
  }
  if (closers.length > 0) return refuse(SYNTAX, BRACKETS);
  if (inRule || block !== "top") return refuse(SYNTAX, "A { is never closed with a matching }.");
  if (!blank) return stray(src.slice(start), block, "");
  return { css: out.join("") };
}

/** Text that ended (at ";", "}" or the end) without opening a { }. */
function stray(prelude: string, block: string, emptyMessage: string): Refused {
  const text = prelude.trim();
  if (block === "top" && text.startsWith("@")) {
    const { name } = atRule(text);
    if (name !== "media" && name !== "keyframes") return atRuleRefused(name);
    return refuse(SYNTAX, `@${name} must be followed by { } holding its rules.`);
  }
  if (text === "" && emptyMessage) return refuse(SYNTAX, emptyMessage);
  return refuse(SYNTAX, "Some text is not a complete rule (a rule looks like .name { color: red }).");
}

function atRule(prelude: string): { name: string; rest: string } {
  let j = 1;
  while (j < prelude.length && isIdentChar(prelude.charCodeAt(j))) j++;
  return { name: lowerAscii(prelude.slice(1, j)), rest: prelude.slice(j).trim() };
}

function atRuleRefused(name: string): Refused {
  return refuse(NOT_ALLOWED, name
    ? `Only @media and @keyframes are allowed (found @${name.slice(0, 40)}).`
    : "The @ sign can only start @media or @keyframes.");
}

/** One "name: value" style of a rule; blank pieces (from ";;") are skipped. */
function addStyle(styles: string[], piece: string): Refused | null {
  const text = piece.trim();
  if (text === "") return null;
  const colon = text.indexOf(":");
  if (colon < 0) return refuse(SYNTAX, "Each style must look like name: value (for example color: red).");
  const name = text.slice(0, colon).trim();
  let ok = name.length > 0 && !isDigit(name.charCodeAt(0));
  for (let i = 0; ok && i < name.length; i++) ok = isIdentChar(name.charCodeAt(i));
  if (!ok) return refuse(SYNTAX, "A style name can only use letters, numbers, - and _ (for example background-color).");
  styles.push(`${name}:${text.slice(colon + 1).trim()}`);
  return null;
}

/** Pins one selector under the scope root; null = it starts with a combinator that could leave the scope. */
function scopeSelector(selector: string, scope: string): string | null {
  const first = selector.charAt(0);
  if (first === ">" || first === "+" || first === "~" || first === "|") return null;
  for (const root of PAGE_ROOTS) {
    if (lowerAscii(selector.slice(0, root.length)) !== root || isIdentChar(selector.charCodeAt(root.length))) continue;
    // html / body / :root is the whole leading compound: it becomes the scope root itself, unless a sibling
    // combinator (+ ~ ||) follows, which would reach next to the scope root (then it is only prefixed, below).
    const rest = selector.slice(root.length);
    let j = 0;
    while (j < rest.length && isSpace(rest.charCodeAt(j))) j++;
    const next = rest.charAt(j);
    if (j === rest.length) return scope;
    if (next === ">" || (j > 0 && next !== "+" && next !== "~" && next !== "|")) return scope + rest;
    break;
  }
  return `${scope} ${selector}`;
}

/** from, to or a percentage (50%, 12.5%, .5%). */
function isStep(step: string): boolean {
  const lower = lowerAscii(step);
  if (lower === "from" || lower === "to") return true;
  if (!step.endsWith("%")) return false;
  let digits = 0, afterDot = 0, dot = false;
  for (let i = 0; i < step.length - 1; i++) {
    const c = step.charCodeAt(i);
    if (isDigit(c)) { digits++; if (dot) afterDot++; } else if (c === 46 && !dot) dot = true;
    else return false;
  }
  return digits > 0 && (!dot || afterDot > 0);
}

function isKeyframesName(name: string): boolean {
  if (name === "" || isDigit(name.charCodeAt(0))) return false;
  for (let i = 0; i < name.length; i++) if (!isAsciiNameChar(name.charCodeAt(i))) return false;
  return true;
}

function mediaOk(condition: string): boolean {
  for (let i = 0; i < condition.length; i++) {
    const c = condition.charCodeAt(i);
    if (!isAsciiNameChar(c) && !isSpace(c) && !MEDIA_MARKS.includes(condition.charAt(i))) return false;
  }
  return true;
}
