import { Script } from "node:vm";
import { inspectorClientScript, renderInspectorV2 } from "../../src/admin/leadgen/inspector/engine";
import { dynInspectorGroups } from "../../src/admin/leadgen/dynamic/slots";
import type { WidgetBinding } from "../../src/admin/leadgen/inspector/types";
import { styleMembers } from "../../src/admin/leadgen/inspector/spec/exact-style";
import { miniDocument } from "./mini-dom";
import { bindings, get, type Data } from "./catalogue-edits";
import { isDeepStrictEqual } from "node:util";

export const widgets = new Map<string, WidgetBinding>();
for (const b of Object.values(bindings)) if (b.kind === "widget") {
  for (const id of b.covers) widgets.set(id, b);
}

let script: Script;
export function panel(entry: string) {
  const required = new Set(["units", "choice_units", "after_answer", "choice_look", "answer_media", "card_colour",
    "button_action", "stick", "l6_rating", "linked_words", "count_up", "compare", "show_as", "clamp", "limit", "input_look", "field_appearance", "hidden_typing"]);
  script ??= new Script([...dynInspectorGroups().filter(g => required.has(g.key)).map(g =>
    "(function () {" + (g.v2Script ?? g.script) + "})();"), inspectorClientScript(), "window.__LG_INSPECTOR__"].join("\n"));
  const markup = renderInspectorV2({ sectionPublicId: null, quoteId: 16, live: false }, { entries: [entry] });
  const document = miniDocument("<body>" + markup + "</body>");
  const groups: Data = {};
  const window = { __LG_STUDIO_DYN__: { _groups: groups, group(key: string, impl: unknown) { groups[key] = impl; } } };
  for (const el of document.querySelectorAll("input,select,textarea")) {
    Object.assign(el, { dispatchEvent: (event: Event) => el.fire(event.type) });
  }
  const state = { content: { components: [] as Data[] }, continue_mode: "button" };
  let node: Data;
  const api = script.runInNewContext({
    currentHeadlineText: () => "Headline", setTimeout, clearTimeout,
    setContinueMode: (mode: string) => { state.continue_mode = mode; },
    walkTree: function walkTree(list: Data[], depth: number, callback: (node: Data, depth: number) => void) {
      for (const part of list) { callback(part, depth); if (part.children) walkTree(part.children, depth+1, callback); }
    },
    document, window, state, CHOICE_EMOJI_PALETTE: [], Event, URL, selectedNode: () => node, MutationObserver: class { observe() {} disconnect() {} },
    fetch: async () => Response.json({ items: [], choices: {}, groups: [] }),
  });
  return (id: string, b: WidgetBinding, before: Data, option?: string) => {
    if (entry === "part-answer-toast") (before.props.dyn ??= {}).after_answer =
      { then: "message_stay", messages: { option_1: { text: "Good" } } };
    if (id.endsWith("/pulse-period")) (before.props.dyn ??= {}).motion = { loop: "pulse" };
    if (b.config?.groupKey === "answer_media" || id.endsWith("icon-place")) {
      const key = String(before.choices?.[0]?.value ?? true);
      (before.props.dyn ??= {}).answer_media = { place: "left", size: "m", items: { [key]: { kind: "emoji", emoji: "🍎" } } };
    }
    node = structuredClone(before);
    state.content.components = [node];
    api.populate(entry, node, { owner: b.owner ?? "part" }, true);
    if (api.collect(node).changed) throw Error("Untouched write");
    const parent = Object.keys(styleMembers).find(key => Object.values(styleMembers[key]!).includes(id));
    const field = document.querySelector('[data-insp-control="' + (parent ?? (b.config?.sameField ? b.covers[0] : id)) + '"]')!;
    const pixels = b.widget === "r6-p05-2" && id.includes("/exact-");
    if (pixels) field.querySelector("[data-exact-custom]")!.click();
    const preferred: Data = {
      "how-it-appears": "Fade up", starts: "When scrolled into view", "keeps-drawing-attention": "Pulse",
      height: "Large", width: "Small",
    };
    const options = field.querySelectorAll("[data-insp-option]").filter(o => o.getAttribute("aria-pressed") !== "true" && !o.disabled);
    const pick = options.find(o => o.getAttribute("data-insp-option") === (option ?? preferred[id.split("/").at(-1)!])) ??
      options.find(o => !/^(None|No|Default|Auto|Funnel default|Off|Full|Theme)/.test(o.getAttribute("data-insp-option")!));
    const input = pixels ? field.querySelector('[data-inline-key="' + b.config!.mode + '"]') : field.querySelector("input,textarea,select");
    if (b.config?.groupKey === "answer_media" && id.endsWith("/place")) {
      for (const radio of field.querySelectorAll('input[type="radio"]')) radio.checked = radio.value === "right";
      field.querySelector('input[value="right"]')!.fire("change");
    } else if (pick && !pixels) pick.click();
    else if (input) {
      if (input.tagName === "SELECT") {
        const choice = input.querySelectorAll("option").find(o => o.value && o.value !== input.value && !o.disabled);
        if (!choice) throw Error("no options");
        input.value = choice.value;
      } else if (input.getAttribute("type") === "checkbox" || input.getAttribute("role") === "switch") input.checked = !input.checked;
      else if (input.getAttribute("type") === "number") {
        // The toast used to clamp 2 to 8. The merged editor can also store
        // 2 in exact_style, so exercise the native minimum directly.
        input.value = pixels ? "111" : id === "part-answer-toast/style/text-size" ? "8" : id.endsWith("stage-change-takes") ? "0.5" : "2";
      } else input.value = /link|url/.test(id) ? "https://example.org/sample" : "Sample edit";
      input.fire("input");
      input.fire("change");
    } else throw Error("custom");
    const edit = api.collect(node);
    const record = JSON.parse(JSON.stringify(edit.record));
    if (!edit.changed || isDeepStrictEqual(record, before)) throw Error("unchanged");
    const owned = b.widget === "r6-p05-2" && id.includes("/exact-") ? ["design_overrides.size." + b.config!.mode] : b.owns;
    const destination = owned.find(path => !isDeepStrictEqual(get(record, path), get(before, path)));
    if (!destination) throw Error("unowned");
    if (id === "part-answer-toast/style/text-size" && record.props.dyn.answer_toast.text_size_px !== 8) {
      throw Error("Missing native toast size");
    }
    return { record, destination, expected: get(record, destination) };
  };
}
