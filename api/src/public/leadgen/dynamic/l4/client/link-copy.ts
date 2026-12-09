import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { resolveCopyText } from "../shared/copy-text";
import { devicePlatform, pickLink } from "../shared/device";
import { tapLabel } from "./nav";
import { onTyping } from "./on-typing";
import { secretText, secretValue } from "./secret-text";
import { L4_KEYS, type ButtonAction } from "../shared/types";

type ButtonComponent = LgComponentConfig & { dyn?: { [L4_KEYS.action]?: ButtonAction; [L4_KEYS.secret]?: string } };

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
const visibilityChecks: (() => void)[] = [];
let sectionId: string;

function copyText(comp: ButtonComponent, copy: NonNullable<ButtonAction["copy"]>): string {
  return resolveCopyText(copy.text, copy.spans, (key, span) => {
    const secret = secretValue(span.var);
    if (secret !== undefined) return secret;

    const source = { ...comp, dyn: { vars: { spans: { [key]: span } } } };
    // formatText hooks chain: with no formatter on the page the token comes back unchanged.
    const token = `{{v:${key}}}`;
    const formatted = runtime.c("formatText", token, source);
    return typeof formatted === "string" && formatted !== token ? formatted : String(runtime.vars(span.var) ?? "");
  });
}

async function writeClipboard(text: string, isCurrent: () => boolean): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // The browser can expose the Clipboard API and still deny the write.
  }

  if (!isCurrent()) return false;
  const field = document.createElement("textarea");
  const previousFocus = document.activeElement as HTMLElement | null;
  field.readOnly = true;
  field.tabIndex = -1;
  field.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0";
  field.value = text;
  document.body.appendChild(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.value = "";
    document.body.removeChild(field);
    previousFocus?.focus?.({ preventScroll: true });
  }
}

function emptyVisibility(comp: ButtonComponent, el: HTMLElement): (empty: boolean) => void {
  if (!comp.conditional) return empty => { el.hidden = empty; };

  // A later engine repaint can write Show-if without dispatching another hook.
  // Keep the empty-value display mask independent from that native hidden bit.
  const display = el.style.display;
  let empty = false;
  let pending = false;
  return valueIsEmpty => {
    empty = valueIsEmpty;
    el.style.display = empty ? "none" : display;
    if (!empty) {
      // The engine removes hidden or writes hidden="". Only release our own write.
      if (el.getAttribute("hidden") === "hidden") el.hidden = false;
      return;
    }
    if (pending) return;
    pending = true;
    void Promise.resolve().then(() => {
      pending = false;
      if (empty && !el.hidden) el.setAttribute("hidden", "hidden");
    });
  };
}

function showCopyFeedback(el: HTMLElement, label: Element | null, text: string): () => void {
  // L1 may refill the original label during these two seconds. Keep its node
  // and leave adjacent icons in place while the confirmation is displayed.
  let original: Node | undefined = label ?? undefined;
  if (!original) {
    const children = Array.from(el.childNodes ?? []);
    original = children.find(node => node.nodeType === 3 && node.textContent?.trim());
    if (!original && children.length) original = el.appendChild(document.createTextNode(""));
  }
  if (original?.parentNode) {
    const liveLabel = original;
    const confirmation = document.createElement("span");
    confirmation.className = "lg-btn-label";
    confirmation.setAttribute("aria-live", "polite");
    confirmation.textContent = text;
    original.parentNode.replaceChild(confirmation, original);
    return () => { confirmation.parentNode?.replaceChild(liveLabel, confirmation); };
  }
  const target = label ?? el;
  const previous = target.textContent;
  target.textContent = text;
  return () => { target.textContent = previous; };
}

function refreshVisibility(): void {
  for (const check of visibilityChecks) check();
}

export const hooks: Partial<LgDynHooks> = {
  boot() {
    visibilityChecks.length = 0;
  },
  decorateSection(section) {
    sectionId = section.section_public_id;
  },
  decorateComponent(comp: ButtonComponent, el) {
    if (comp.type === "GetApp") return; // The get-app pack handles its store links.
    const action = comp.dyn?.[L4_KEYS.action];
    if (action?.do !== "link" && action?.do !== "copy") return;
    const section = sectionId;
    const label = el.querySelector(".lg-btn-label");
    // Use the authored label in moments, even when its displayed text contains an answer.
    const authoredLabel = tapLabel(comp, el, label);
    if (authoredLabel === undefined) return;
    const tapped = () => runtime.emit("button_tapped", {
      section, part: comp.question_id, action: action.do, label: authoredLabel,
    });

    let onTap: () => void;
    const { links, copy } = action;
    if (action.do === "link" && links) {
      onTap = () => {
        const platform = devicePlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
        const url = pickLink(links, platform);
        runtime.emit("app_link_opened", { platform, url });
        tapped();
        if (action.new_tab) window.open(url, "_blank", "noopener");
        else location.assign(url);
      };
    } else if (action.do === "copy" && (copy || comp.dyn?.[L4_KEYS.secret])) {
      const ref = comp.dyn?.[L4_KEYS.secret];
      const readText = () => ref ? secretText(ref) : copyText(comp, copy!);
      const setEmpty = action.hide_when_empty !== false ? emptyVisibility(comp, el) : undefined;
      if (setEmpty) {
        visibilityChecks.push(() => setEmpty(readText() === ""));
        // A hidden answer typed on this same screen shows the button at once.
        onTyping(refreshVisibility);
      }
      let restoreLabel: (() => void) | undefined;
      let restoreTimer: number | undefined;
      let attempt = 0;
      onTap = async () => {
        const currentAttempt = ++attempt;
        tapped();
        const text = readText();
        if (text === "" && setEmpty) {
          setEmpty(true);
          return;
        }
        const copied = await writeClipboard(text, () => currentAttempt === attempt);
        if (currentAttempt !== attempt) return;
        if (restoreLabel) {
          clearTimeout(restoreTimer);
          restoreLabel();
        }
        restoreLabel = showCopyFeedback(el, label, copied ? action.copied_label || "Copied" : "Copy failed. Try again.");
        restoreTimer = setTimeout(() => {
          restoreLabel?.();
          restoreLabel = undefined;
        }, 2000);
      };
    } else return;

    el.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      onTap();
    });
  },
  screenEnter: refreshVisibility,
  answer: refreshVisibility,
};
export const css = "";
