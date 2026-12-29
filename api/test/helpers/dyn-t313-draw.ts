// Read the same answer DOM on both sides of the Studio frame. No inspector
// values or stored properties are used to infer the result of a press.
import type { Page, Frame } from "playwright";
import type { Setting } from "./dyn-t313-settings";

export async function draw(page: Page | Frame, q: string, measure: Setting["measure"]) {
  return page.evaluate(async ({ id, key }) => {
    const win = globalThis as any, doc = win.document;
    await doc.fonts.ready;
    const root = doc.querySelector('[data-question-id="' + id + '"],[data-lg-dyn-id="' + id + '"]');
    const cards: any[] = Array.from(root?.querySelectorAll('button[data-lg-choice]') || []);
    if (cards.length < 2) throw Error("missing answer buttons " + id);
    const [card, next] = cards;
    const css = (el: any, pseudo?: string) => win.getComputedStyle(el, pseudo);
    const rect = (el: any) => el.getBoundingClientRect();
    const paint = () => new Promise<void>(resolve => win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve())));
    const before = css(card, "::before"), title = card.querySelector(".lg-card-title,.lg-tscard-title");
    const photo = [...card.querySelectorAll("img")].find(i => i.getClientRects().length);
    if (photo) await photo.decode().catch(() => {});
    const box = rect(card), pic = photo && rect(photo);
    const style = css(card);
    const result = (value: unknown, detail: unknown = "") => ({ value, detail });
    if (box.width <= 0 || box.height <= 0) throw Error("invisible answer");
    switch (key) {
      case "align": {
        // A text-align declaration can lose to a flex/grid layout. Measure
        // the actual text run relative to the available width.
        const walker = doc.createTreeWalker(title || card, 4);
        let node;
        while ((node = walker.nextNode()) && !node.textContent.trim()) { /* whitespace */ }
        if (!node) throw Error("no answer label");
        const range = doc.createRange();
        range.selectNodeContents(node);
        const r = rect(range);
        const dx = r.left + r.right - box.left - box.right;
        return result(!r.width ? "hidden" : Math.abs(dx) < 4 ? "center" : dx < 0 ? "left" : "right",
          [style.textAlign, Math.round(dx)]);
      }
      case "columns": case "phones": {
        const xs = cards.map(c => Math.round(rect(c).left));
        const columns = new Set(xs).size;
        return result(columns, xs);
      }
      case "circle": case "diameter": {
        const present = !["none", "normal"].includes(before.content) && parseFloat(before.width) > 0 && before.display !== "none";
        return result(!present ? "missing" : key === "diameter" ? parseFloat(before.width)
          : Number(before.order) > 0 ? "right" : "left", [before.order, before.width, before.height]);
      }
      case "fit": case "place": case "edge": case "shape": {
        if (!photo?.naturalWidth || !pic?.width || !pic.height) return result("no picture");
        const img = css(photo);
        if (key === "fit") return result(img.objectFit, [pic.width, pic.height]);
        if (key === "shape") {
          const radius = img.borderTopLeftRadius;
          return result(before.borderRadius === "50%" && img.objectFit === "contain" && style.display === "grid" ? "round_pop"
            : radius === "50%" && Math.abs(pic.height - pic.width) < 2 ? "round"
            : radius === "16px" ? "rounded" : radius === "0px" ? "square" : "unknown", [radius, img.aspectRatio]);
        }
        const gap = pic.left - box.left - parseFloat(style.borderLeftWidth);
        if (key === "edge") return result(Math.abs(gap) < 2, Math.round(gap));
        const range = doc.createRange();
        range.selectNodeContents(title || card);
        const label = [...range.getClientRects()].reverse().find((r: any) => r.width && r.height && r.height < pic.height);
        if (!label) return result("no label");
        const cx = label.left + label.width / 2, cy = label.top + label.height / 2;
        return result(pic.right <= cx ? "left" : pic.left >= cx ? "right" : pic.bottom <= cy ? "top" :
          pic.top < cy && pic.bottom > cy ? "background" : "unknown", [pic.x, pic.y, cx, cy].map(Math.round));
      }
      case "label": {
        const label = css(title);
        return result(parseFloat(label.borderRadius) >= 100 ? "pill" :
          label.display === "flex" && rect(title).width >= box.width - 5 && label.backgroundColor !== "rgba(0, 0, 0, 0)"
            ? "band" : label.backgroundColor === "rgba(0, 0, 0, 0)" ? "plain" : "unknown",
          [label.borderRadius, label.backgroundColor]);
      }
      case "band": {
        card.click();
        await paint();
        const selected = card.matches('[aria-checked="true"],[aria-pressed="true"],[data-selected=true]');
        return result(selected ? css(title).backgroundColor : "not picked", css(next.querySelector(".lg-card-title")).backgroundColor);
      }
      case "reveal": case "gap": {
        const delay = (el: any) => {
          const s = css(el), i = s.animationName.split(", ").indexOf("lg-dyn-enter");
          return i < 0 || !parseFloat(s.animationDuration) ? null : Number.parseFloat(s.animationDelay.split(", ")[i] || "0");
        };
        const delays = cards.map(delay);
        return result(delays.every(x => x === null) ? 0 : delays.every((x, i) => x !== null &&
          Math.abs(x - i * Number(delays[1])) < 0.001) && delays[1] ? delays[1] : "bad stagger", delays);
      }
      case "picked": case "wrong": {
        // Observe the replay itself, including WAAPI's short invalid-answer
        // translation, before it can finish. A CSS attribute alone is insufficient.
        const invalid = key === "wrong";
        const target = invalid ? doc.querySelector("[data-lg-continue]") : card;
        if (!target) return result("no Continue");
        const prior = new Set(doc.getAnimations());
        target.click();
        const names = new Set<string>();
        for (let i = 0; i < 5; i++) {
          await paint();
          for (const a of doc.getAnimations()) {
            const el = a.effect?.target;
            if (prior.has(a) || !el || !(el.contains(card) || root.contains(el)) || !a.effect.getComputedTiming().duration) continue;
            if (a.animationName?.startsWith("lg-l2-pick-")) names.add(a.animationName.slice("lg-l2-pick-".length));
            if (a.effect.getKeyframes().some((f: any) => f.translate?.includes("-")) &&
              a.effect.getKeyframes().some((f: any) => parseFloat(f.translate) > 0)) names.add("shake");
          }
        }
        const acted = invalid ? root.matches(".lg-error,[aria-invalid=true]") || root.closest(".lg-error") ||
          root.querySelector(".lg-error,[aria-invalid=true]") || doc.querySelector(".lg-error,[aria-invalid=true]")
          : card.matches('[aria-checked=true],[aria-pressed=true],[data-selected=true],.selected,.is-selected') ||
            root.querySelector('input:checked');
        const effect = [...names].join(",") || "none";
        return result(!acted && !names.size ? "no response" : effect === "draw" ? "tick_draws" :
          effect === "zoom" ? "zoom_the_photo" : effect, [...names]);
      }
    }
  }, { id: q, key: measure });
}
