// The visitor and the frame run the same DOM probes. Read paint, geometry
// and the effects of real input events, independently of inspector state.
import type { Frame, Page } from "playwright";
import type { Value } from "./dyn-t386-settings";
import { draw as answers } from "./dyn-t313-draw";

type Reading = { value: Value; detail?: unknown; error?: string };

export async function draw(page: Frame | Page, q: string, measure: string, target: Value): Promise<Reading> {
  if (measure === "phones" || measure === "reveal" || measure === "picked") {
    const reading = await answers(page, q, measure);
    if (!reading) throw Error("no answer measurement");
    if (typeof reading.value !== "number" && typeof reading.value !== "string") throw Error("invalid answer probe");
    return { value: reading.value, detail: reading };
  }
  return page.evaluate(async ({ id, key, want }): Promise<Reading> => {
    const win = globalThis as any, doc = win.document;
    await doc.fonts.ready;
    const paint = () => new Promise<void>(done => win.requestAnimationFrame(() => win.requestAnimationFrame(() => done())));
    const css = (el: any, pseudo?: string) => win.getComputedStyle(el, pseudo);
    const rect = (el: any) => el.getBoundingClientRect();
    const visible = (el: any) => el && el.getClientRects().length && css(el).visibility !== "hidden" && +css(el).opacity > 0;
    const root = doc.querySelector('[data-question-id="' + id + '"],[data-lg-dyn-id="' + id + '"]');
    if (!root) throw Error("part absent " + id);
    const find = (selector: string) => root.matches(selector) ? root : root.querySelector(selector);
    const all = (selector: string): any[] => [...root.querySelectorAll(selector)];
    const result = (value: Value, detail?: unknown): Reading => ({ value, detail });
    const bad = (error: string, detail?: unknown): Reading => ({ value: null, detail, error });
    const numeric = (x: string) => Number.parseFloat(x) || 0;
    const role = (el: any, name: string) => {
      const probe = doc.createElement("span");
      probe.style.color = name.startsWith("own_") ? "#" + name.slice(4)
        : "var(--lg-dyn-role-" + name + ",var(--lg-role-" + name + ",rgb(1,2,3)))";
      el.appendChild(probe);
      const color = css(probe).color;
      probe.remove();
      return color;
    };
    function ink(el: any, actual: string): Reading {
      if (want === null) return result(actual);
      const expected = role(el, String(want));
      return expected !== "rgb(1, 2, 3)" && actual === expected ? result(want, actual) : bad("colour", { actual, expected });
    }
    const button = doc.querySelector("[data-lg-continue],button.lg-continue");
    const input = find('input:not([type=hidden]),textarea');
    const field = input?.closest(".lg-field,.lg-field-boxed") || root;
    const cards = all("button[data-lg-choice]");
    const answer = cards[0];
    const label = field.querySelector(".lg-label") || find(".lg-label");
    const enter = (el: any, text: string) => {
      el.focus();
      el.value = text;
      for (const type of ["input", "change"]) el.dispatchEvent(new win.Event(type, { bubbles: true }));
      el.blur();
    };
    const disabled = () => button.disabled || button.getAttribute("aria-disabled") === "true";
    const animating = (el: any) => el.getAnimations({ subtree: true }).filter((a: any) => a.effect?.getComputedTiming().duration > 0);
    const layout = (el: any) => {
      const s = css(el), box = rect(el);
      if (numeric(s.borderBottomWidth) > 0 && !numeric(s.borderLeftWidth) && !numeric(s.borderTopWidth)) return "underline";
      const caption = (el.closest(".lg-field,.lg-field-boxed") || root).querySelector(".lg-label");
      if (!visible(caption)) return "box";
      const r = rect(caption);
      return r.bottom <= box.top + 1 ? "label_above" : r.top < box.bottom && r.bottom > box.top ? "label_inside" : "misplaced";
    };
    switch (key) {
      case "car_look": {
        if (visible(find("select,[role=combobox]")) && !cards.some(visible)) return result("dropdown");
        if (!visible(answer)) return bad("missing vehicle answers");
        const logo = answer.querySelector("img,svg:not(.lg-check-badge)");
        if (visible(logo) && (logo.naturalWidth ?? rect(logo).width)) return result("logo_tiles");
        const circle = css(answer, "::before");
        const round = !["none", "normal"].includes(circle.content) && numeric(circle.width) && numeric(circle.borderRadius);
        return result(round ? "list_circles" : "buttons", [circle.content, circle.width]);
      }
      case "textColor": {
        const text = answer?.querySelector(".lg-card-title,.lg-tscard-title,.lg-btn-text") || answer;
        return visible(text) ? ink(text, css(text).color) : bad("no answer text");
      }
      case "marker": {
        if (!answer) return bad("no selectable answer");
        const initial = css(answer).backgroundColor;
        const edge = (el: any) => [css(el).border, css(el).outline, css(el).boxShadow].join("/");
        const before = edge(answer);
        answer.click();
        await paint();
        if (!answer.matches("[aria-checked=true],[aria-pressed=true],[data-selected=true],.lg-selected,.selected")) return bad("no selection");
        const tick = [...answer.querySelectorAll(".lg-check-badge,.lg-card-check,.lg-tscard-check")].some(visible);
        const fill = css(answer).backgroundColor;
        return result(tick ? "mark" : initial !== fill ? "wash" : before !== edge(answer) ? "outline" : "unchanged", [initial, fill, tick]);
      }
      case "fade": case "bottom": case "sides": case "cap": {
        if (!visible(button) || css(button).position !== "fixed") return bad("button not pinned");
        const r = rect(button), left = Math.round(r.left), right = Math.round(doc.documentElement.clientWidth - r.right);
        const bottom = Math.round(win.innerHeight - r.bottom);
        if (key === "sides") return left === right ? result(left, [left, right]) : bad("unequal insets", [left, right]);
        if (key === "cap") return result(Math.round(r.width), [left, right]);
        if (key === "bottom") return result(bottom);
        const host = button.closest("[data-lg-section],.lg-preview") || doc.querySelector(".lg-preview");
        if (!host) return bad("no pinned host");
        const s = css(host, "::before");
        const shown = s.content !== "none" && s.display !== "none" && numeric(s.height) > 0 && +s.opacity > 0 &&
          /linear-gradient/.test(s.backgroundImage) && /255, 255, 255/.test(s.backgroundImage);
        return result(shown, [s.backgroundImage, s.height]);
      }
      case "button": case "width": case "letters": case "disabled": case "pulse": case "turns": {
        if (!visible(button)) return bad("missing Continue");
        const s = css(button);
        if (key === "letters") {
          const spaced = Math.abs(numeric(s.letterSpacing) / numeric(s.fontSize) - 0.16) < 0.01;
          return result(s.textTransform === "uppercase" && spaced ? "caps_spaced" :
            s.textTransform === "none" && !numeric(s.letterSpacing) ? "as_typed" : "other", [s.textTransform, s.letterSpacing]);
        }
        if (key === "button") {
          const bg = s.backgroundColor, edge = numeric(s.borderTopWidth);
          const clear = bg === "rgba(0, 0, 0, 0)" && s.backgroundImage === "none";
          return result(clear ? edge ? "outline" : "text_link" : bg === role(button, "surface_wash") ? "soft" :
            bg === role(button, "button_primary_bg") ? "fill" : "other", [bg, edge, s.color]);
        }
        if (key === "width") {
          const parent = button.parentElement, ps = css(parent);
          const room = parent.clientWidth - numeric(ps.paddingLeft) - numeric(ps.paddingRight);
          const w = rect(button).width;
          const range = doc.createRange();
          range.selectNodeContents(button);
          const text = rect(range).width + numeric(s.paddingLeft) + numeric(s.paddingRight) + 2 * numeric(s.borderLeftWidth);
          return result(Math.abs(w - room) < 2 ? "full" : Math.abs(w - text) < 3 ? "fit" : "other", [w, room, text]);
        }
        if (key === "pulse") {
          const loop = animating(button).find((a: any) => a.animationName === "lg-dyn-pulse" && a.effect.getTiming().iterations === Infinity);
          return loop ? result(loop.effect.getTiming().duration / 1000) : bad("no repeating pulse");
        }
        if (!disabled()) return bad("answer gate did not disable Continue");
        if (key === "disabled") return ink(button, s.backgroundColor);
        enter(doc.querySelector('input[type=email],input[data-lg-input]'), "tester@example.org");
        await paint();
        if (disabled()) return bad("valid answer did not enable Continue");
        const names = animating(button).map((a: any) => a.animationName);
        return result(names.includes("lg-dyn-pulse") ? "pulse_once" : names.includes("lg-dyn-turn-glow") ? "glow" : "none", names);
      }
      case "labelSize": case "labelWeight":
        if (!visible(label)) return bad("missing label");
        return result(numeric(key === "labelSize" ? css(label).fontSize : css(label).fontWeight));
      case "field": return visible(input) ? result(layout(input)) : bad("missing field");
      case "height": return result(Math.round(rect(input).height));
      case "radius": return result(numeric(css(input).borderTopLeftRadius));
      case "fill": return ink(field, css(input).backgroundColor);
      case "opacity": {
        const s = css(input);
        if (!numeric(s.borderBottomWidth)) return bad("no border");
        const context = doc.createElement("canvas").getContext("2d");
        context.fillStyle = s.borderBottomColor;
        context.fillRect(0, 0, 1, 1);
        return result(Math.round(context.getImageData(0, 0, 1, 1).data[3] * 100 / 255), s.borderBottomColor);
      }
      case "icon": {
        const icon = find(".lg-field-icon, .lg-input-icon, svg");
        if (!visible(icon)) return bad("no visible date icon");
        const path = icon.querySelector("path") || icon;
        const s = css(path);
        return ink(field, s.stroke && s.stroke !== "none" ? s.stroke : s.fill && s.fill !== "none" && path !== icon ? s.fill : s.color);
      }
      case "group": {
        const boxes = all("input[data-lg-input]").filter(visible);
        const positions = boxes.map(layout);
        if (boxes.length < 3 || new Set(positions).size !== 1) return bad("contact labels differ", positions);
        return result(positions[0] === "label_inside" ? "labels_inside" : positions[0]!, positions);
      }
      case "direction": case "boxes": {
        const children = all("[data-component-type]").filter(e => e.parentElement?.closest("[data-component-type]") === root);
        if (children.length < 3) return bad("missing contact children", children.length);
        if (key === "direction") {
          const boxes = children.map(rect);
          const down = boxes.slice(1).every((r, i) => r.top >= boxes[i].bottom - 1);
          const across = boxes.slice(1).every((r, i) => r.left >= boxes[i].right - 1 && r.top < boxes[i].bottom);
          return result(down ? "vertical" : across ? "horizontal" : "overlap", boxes.map(r => [r.x, r.y]));
        }
        const delays = children.map(el => {
          const s = css(el), i = s.animationName.split(", ").indexOf("lg-dyn-enter");
          return i < 0 || !numeric(s.animationDuration) ? 0 : numeric(s.animationDelay.split(", ")[i] ?? "0");
        });
        return result(delays.every((d, i) => Math.abs(d - i * delays[1]!) < 0.001) ? delays[1]! : "uneven", delays);
      }
      case "valid": {
        if (!input || visible(find("[data-l2-valid-tick]"))) return bad("no empty field");
        enter(input, "tester@example.org");
        await paint();
        if (!input.value || !input.checkValidity()) return bad("invalid sample answer");
        return result(visible(find("[data-l2-valid-tick]")) ? "tick_appears" : "none");
      }
      case "wrong": {
        if (!button) return bad("no Continue");
        const previous = new Set(doc.getAnimations());
        button.click();
        for (let i = 0; i < 5; i++) {
          await paint();
          for (const a of doc.getAnimations()) {
            const el = a.effect?.target;
            if (!el || previous.has(a) || !(el.contains(root) || root.contains(el)) || !a.effect.getComputedTiming().duration) continue;
            const x = a.effect.getKeyframes().map((k: any) => numeric(k.translate));
            if (Math.min(...x) < 0 && Math.max(...x) > 0) return result("shake", x);
          }
        }
        const error = ".lg-error,[aria-invalid=true],[data-lg-error-for]:not([hidden])";
        return root.closest(error) || visible(find(error)) || visible(field.querySelector(error)) ? result("none") : bad("no validation response");
      }
      case "live": {
        enter(input, "2000-01-02");
        await paint();
        const line = field.querySelector("[data-l1-live-line]") || doc.querySelector("[data-l1-live-line]");
        if (!visible(line) || !line.textContent.trim()) return bad("live line did not appear");
        const names = animating(line).map((a: any) => a.animationName);
        return result(names.includes("l1-live-fade-up") ? "fade_up" : names.includes("l1-live-slide-down") ? "slide_down" : "none", names);
      }
      default: throw Error("unmeasured " + key);
    }
  }, { id: q, key: measure, want: target });
}
