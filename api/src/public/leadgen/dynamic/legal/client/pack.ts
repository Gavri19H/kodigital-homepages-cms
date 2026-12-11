import { FUNNEL_TOKEN_ROLES } from "../../../designs/theme";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { parseTextFragments, type Spans } from "../../l1/client/fill";
import { splitLinked } from "../../l2/shared/linked-words";
import { ACTION_OPEN_POPUP, EVENT_DYN_VARS } from "../../shared/actions";
import { hasLegalMarkup, isLegalWebUrl, matchLegalWords, type LegalLink, type LegalSettings } from "../model";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type LegalComponent = LgComponentConfig & { dyn?: { legal?: LegalSettings; vars?: { spans: Spans } } };

function linkedWords<K extends "a" | "button" | "summary">(tag: K, label: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = "lg-legal-link";
  element.textContent = label;
  element.addEventListener("click", event => event.stopPropagation());
  return element;
}

function makeLink(row: LegalLink, safeHref: RegExp | null): HTMLElement | null {
  switch (row.to) {
    case "site_page": {
      let href: string;
      if ("url" in row) {
        if (!safeHref || !isLegalWebUrl(row.url, safeHref)) return null;
        href = row.url;
      } else {
        href = "/lg/dyn/legal/page?type=" + encodeURIComponent(row.page);
      }
      const anchor = linkedWords("a", row.label);
      anchor.href = href;
      return anchor;
    }
    case "popup": {
      const button = linkedWords("button", row.label);
      button.setAttribute("type", "button");
      button.addEventListener("click", event => {
        event.preventDefault();
        // The linked-words action (l2/client/tick-box.ts:26–32) opens the saved screen.
        window.__LG_DYN__.actions[ACTION_OPEN_POPUP]?.({ section: row.popup, via: "link" });
      });
      return button;
    }
    case "text_popup": {
      // The native disclosure at presets.ts:1148–1151 also supplies its keyboard behaviour.
      const details = document.createElement("details");
      details.className = "lg-disclosure-wrap";
      const summary = linkedWords("summary", row.label);
      summary.classList.add("lg-disclosure");
      details.appendChild(summary);
      const panel = document.createElement("div");
      panel.className = "lg-disclosure-panel";
      panel.textContent = row.text;
      details.appendChild(panel);
      return details;
    }
  }
}

// Rich copy: the server drew the note as safe inline html (legal/index.ts markup). Link the words inside its text
// runs in place, keeping the bold, italic, paragraphs and the copy's own links. Each pass first turns a script-free
// preview disclosure back into its words and only adds the links still missing (L1 may refill a run).
function linkRichNote(root: HTMLElement, links: LegalLink[], safeHref: RegExp | null): void {
  root.querySelectorAll("[data-lg-legal-preview]").forEach(preview => {
    const words = preview.querySelector("summary")?.textContent ?? "";
    preview.parentNode?.replaceChild(document.createTextNode(words), preview);
  });
  const drawn = new Set<string>();
  root.querySelectorAll("[data-lg-legal-row]").forEach(el => drawn.add(el.getAttribute("data-lg-legal-row") ?? ""));
  const runs: { node: Text; text: string; linked: boolean }[] = [];
  const visit = (parent: Node, linked: boolean) => {
    parent.childNodes.forEach(child => {
      if (child.nodeType === Node.TEXT_NODE) runs.push({ node: child as Text, text: child.textContent ?? "", linked });
      else if (child instanceof Element) {
        visit(child, linked || child.tagName === "A" || child.hasAttribute("data-lg-legal-row"));
      }
    });
  };
  visit(root, false);
  const rows = links.map((row, index) => ({ row, index })).filter(({ index }) => !drawn.has(String(index)));
  const matches = matchLegalWords(runs, rows.map(({ row }) => row.label));
  // One replacement per text run, built in reading order (a run can hold several linked phrases).
  const bySegment = new Map<number, typeof matches>();
  for (const match of matches) bySegment.set(match.segment, [...(bySegment.get(match.segment) ?? []), match]);
  bySegment.forEach((list, segment) => {
    const { node, text } = runs[segment]!;
    const parent = node.parentNode;
    if (!parent) return;
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const match of list) {
      const { row, index } = rows[match.link]!;
      const element = makeLink(row, safeHref);
      if (!element) continue;
      element.setAttribute("data-lg-legal-row", String(index));
      if (match.start > cursor) fragment.appendChild(document.createTextNode(text.slice(cursor, match.start)));
      fragment.appendChild(element);
      cursor = match.start + row.label.length;
    }
    if (!cursor) return;
    if (cursor < text.length) fragment.appendChild(document.createTextNode(text.slice(cursor)));
    parent.replaceChild(fragment, node);
  });
}

const sheet = document.createElement("style");
sheet.textContent = `
.lg-legal .lg-legal-link{color:var(--lg-legal-link-colour,inherit);font:inherit;cursor:pointer;text-decoration:underline}
.lg-legal button.lg-legal-link{background:none;border:0;padding:0}
` + FUNNEL_TOKEN_ROLES.map(role =>
  `.lg-legal[data-legal-link-colour="${role}"]{--lg-legal-link-colour:var(--lg-dyn-role-${role},var(--lg-role-${role},currentColor))}`,
).join("");
document.head.appendChild(sheet);

// L1 can refill a whole note on screen entry or a variable change. Wrap its new
// text after that pass, as l2/client/tick-box.ts:184 does for its linked words.
const notesWithValues = new Map<HTMLElement, () => void>();
let pending = false;
function afterRefill(): void {
  if (pending || !notesWithValues.size) return;
  pending = true;
  void Promise.resolve().then(() => {
    pending = false;
    notesWithValues.forEach(draw => draw());
  });
}
window.addEventListener?.(EVENT_DYN_VARS, afterRefill);

window.__LG_DYN__.register("legal", {
  screenEnter: afterRefill,
  answer: afterRefill,
  decorateComponent(component: LegalComponent, root) {
    const links = component.dyn?.legal?.links;
    if (!links?.length || (component.type !== "LegalNote" && !(component.type === "TextBlock" && component.props.role === "legal"))) return;
    const raw = component.type === "TextBlock" ? component.props.text : component.props.html;
    if (typeof raw !== "string") return;
    const pattern = root.getAttribute("data-legal-href-pattern");
    const safeHref = pattern ? new RegExp(pattern, root.getAttribute("data-legal-href-flags") ?? "") : null;
    if (component.type === "LegalNote" && hasLegalMarkup(raw)) {
      const drawRich = () => linkRichNote(root, links, safeHref);
      if (raw.includes("{{")) notesWithValues.set(root, drawRich);
      drawRich();
      return;
    }
    // Match the first occurrence in the authored text, even when an answer
    // displayed earlier in the note happens to contain the same words.
    const parts = splitLinked(raw, links.map(row => ({ words: row.label })));
    const hasValues = raw.includes("{{");
    const draw = () => {
      if (root.querySelector(".lg-legal-link") && !root.querySelector("[data-lg-legal-preview]")) return;
      const variables = root.querySelectorAll("[data-lg-var]");
      // Use the variable pack's own split to keep its live span nodes (including
      // empty answers) in the correct link. Before L1 runs, leave its tokens intact.
      const filled = hasValues && (variables.length > 0 ||
        (root.textContent !== raw && window.__LG_DYN__.c("formatText", raw, component) !== raw));
      const runs = filled ? parseTextFragments(parts.map(part => part.text), component.dyn?.vars?.spans ?? {}) : [];
      const fragment = document.createDocumentFragment();
      let variableIndex = 0;
      parts.forEach((part, index) => {
        const row = part.link && links.find(link => link.label === part.text);
        const element = row && makeLink(row, safeHref);
        if (element) fragment.appendChild(element);
        const pieces = runs[index];
        if (!pieces) {
          if (!element) fragment.appendChild(document.createTextNode(part.text));
          return;
        }
        const label = element?.querySelector("summary") ?? element;
        if (label) label.textContent = "";
        for (const piece of pieces) {
          const node = typeof piece === "string" ? document.createTextNode(piece) : variables[variableIndex++];
          if (node) (label ?? fragment).appendChild(node);
        }
      });
      root.textContent = "";
      root.appendChild(fragment);
    };
    if (hasValues) notesWithValues.set(root, draw);
    draw();
  },
});
