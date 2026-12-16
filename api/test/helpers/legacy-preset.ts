import { Script } from "node:vm";
import type { WidgetBinding } from "../../src/admin/leadgen/inspector/types";
import type { Data } from "./catalogue-edits";
import type { ProductionCatalogue } from "./live-shell";
import { miniDocument } from "./mini-dom";

// Drive the old editor itself. Its binding metadata alone cannot tell us,
// for instance, which motion, alignment or appearance a picture stores.
export function legacyPresets(c: ProductionCatalogue) {
  const groups = new Set(["units", "choice_units", "after_answer", "choice_look", "answer_media", "card_colour",
    "button_action", "stick", "l6_rating", "linked_words", "count_up", "compare", "show_as", "clamp", "limit",
    "input_look", "field_appearance", "hidden_typing"]);
  const script = new Script([...c.groups().filter(g => groups.has(g.key)).map(g =>
    "(function(){" + (g.v2Script ?? g.script) + "})();"), c.client(), "window.__LG_INSPECTOR__"].join("\n"));
  function panel(entry: string) {
    const markup = c.render({ sectionPublicId: null, quoteId: 16, live: false }, { entries: [entry] });
    const document = miniDocument("<body>" + markup + "</body>");
    const registered: Data = {};
    const window = { __LG_STUDIO_DYN__: { _groups: registered, group(key: string, impl: unknown) { registered[key] = impl; } } };
    for (const el of document.querySelectorAll("input,select,textarea"))
      Object.assign(el, { dispatchEvent: (event: Event) => el.fire(event.type) });
    const state = { content: { components: [] as Data[] }, continue_mode: "button" };
    let node: Data;
    const api = script.runInNewContext({
      currentHeadlineText: () => "Headline", setTimeout, clearTimeout,
      setContinueMode: (mode: string) => { state.continue_mode = mode; },
      walkTree: function walk(list: Data[], depth: number, visit: (node: Data, depth: number) => void) {
        for (const part of list) { visit(part, depth); if (part.children) walk(part.children, depth + 1, visit); }
      },
      document, window, state, CHOICE_EMOJI_PALETTE: [], Event, URL, selectedNode: () => node,
      MutationObserver: class { observe() {} disconnect() {} },
      fetch: async () => Response.json({ items: [], choices: {}, groups: [] }),
    });
    return (id: string, b: WidgetBinding, record: Data, option: string) => {
      node = structuredClone(record);
      if (entry === "part-answer-toast") (node.props.dyn ??= {}).after_answer =
        { then: "message_stay", messages: { option_1: { text: "Good" } } };
      if (b.config?.groupKey === "answer_media" || id.endsWith("icon-place")) {
        const key = String(node.choices?.[0]?.value ?? true);
        (node.props.dyn ??= {}).answer_media = { place: "left", size: "m", items: { [key]: { kind: "emoji", emoji: "🍎" } } };
      }
      state.content.components = [node];
      api.populate(entry, node, { owner: b.owner ?? "part" }, true);
      if (api.collect(node).changed) throw Error("Untouched " + id);
      const slot = b.config?.sameField ? b.covers[0] : id;
      const field = document.querySelector('[data-insp-control="' + slot + '"]');
      const button = field?.querySelectorAll("[data-insp-option]").find(o => o.getAttribute("data-insp-option") === option);
      if (!button || button.disabled) return;
      button.click();
      const edit = api.collect(node);
      return JSON.parse(JSON.stringify(edit.record));
    };
  }
  let current: string, pick: ReturnType<typeof panel>;
  return (id: string, b: WidgetBinding, record: Data, option: string) => {
    const entry = id.split("/")[0]!;
    if (current !== entry) { pick = panel(entry); current = entry; }
    return pick(id, b, record, option);
  };
}
