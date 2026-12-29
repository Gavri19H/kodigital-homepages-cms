import { contentField, localColour } from "./fields";
import { std } from "../../engine";
import type { Binding, ControlId } from "../../types";
import { textLookField, legal, partKey } from "./shared";
import { answerValueBindings } from "./part-beforeafter";
import { mechanismRows } from "../pending/mechanisms";

export const entry = "part-legal";

export const bindings: Record<ControlId, Binding> = {
  ...std(legal),
  [entry + "/content/lock-icon"]: {
    kind: "scalar", owner: "part", key: "existing:props.dyn.legal.lock", path: "props.dyn.legal.lock",
    forTypes: ["LegalNote", "TextBlock"], pruneEmpty: true,
  },
  [entry + "/style/link-decoration"]: contentField("43", {
    forTypes: ["TextBlock", "LegalNote"], absentOption: "Underlined", valueMap: [{ option: "None", stored: "none" }],
  }),
  [entry + "/style/link-colour"]: {
    kind: "scalar", owner: "part", key: "existing:props.dyn.legal.link_colour", path: "props.dyn.legal.link_colour",
    forTypes: ["TextBlock", "LegalNote"], ...localColour, pruneEmpty: true,
  },
  // content-schema.ts:1709,4492–4503 and ui-section-studio.ts:528,10663–10668 bind LegalNote.html.
  // A legal TextBlock (the walk and walk-fit legal lines) reads props.text (presets.ts:5104).
  [legal + "/content/text"]: {
    kind: "scalar", owner: "part", path: "props.html", key: "existing:props.html", forTypes: ["LegalNote"], absentOption: "",
    typePaths: { TextBlock: "props.text" },
  },
  ...answerValueBindings(entry, "part", "props.dyn.vars"),
  [entry + "/content/pop-up-text-for-partners"]: {
    kind: "widget", widget: "r6-p06-2", covers: [entry + "/content/pop-up-text-for-partners"],
    owns: ["props.dyn.legal.links"], config: { mode: "legal-popup" },
  },
  // A legal TextBlock links its phrases through linked_words (l2/tick-box.ts:259 accepts TextBlock, not LegalNote,
  // whose K6b-27 links stay pending), as part-text/content/linked-words/links does.
  [legal + "/content/links-in-the-text"]: {
    kind: "widget", owner: "part", widget: "dyn-group", covers: [legal + "/content/links-in-the-text"],
    owns: ["props.dyn.linked_words"], config: { groupKey: "linked_words" }, forTypes: ["TextBlock"],
  },
  // legal/index.ts:19 and legal/model.ts:82–86. The inspector's Brand role is brand_primary (render.ts:131).
  [legal + "/style/links"]: {
    ...partKey("K6b-28", "LegalNote"), forTypes: ["LegalNote"], absentOption: "Underlined",
    valueMap: [{ option: "Underlined, in brand colour", stored: "brand_primary" }],
  },
  // Both legal renderers read featureColor (presets.ts:4931,5101). content-schema.ts:2390–2402 validates the override.
  [legal + "/style/text-colour"]: {
    kind: "scalar", owner: "part", path: "design_overrides.featureColor", key: "existing:design_overrides.featureColor",
    colour: "theme-role", absentOption: "Theme: Muted text",
  },
  // W2-B: l3/options.ts:618,633–639 accepts stick on LegalNote with to=bottom only (a legal TextBlock has no stick).
  // Bottom writes only props.dyn.stick.to, so its room/arrival/hide details stay; After the parts removes the group.
  [legal + "/style/position"]: {
    kind: "scalar", owner: "part", forTypes: ["LegalNote"], path: "props.dyn.stick", key: "existing:props.dyn.stick",
    absentOption: "After the parts",
    valueMap: [{ option: "At the bottom of the screen", stored: "bottom", path: "props.dyn.stick.to" }],
    clears: { "After the parts": ["props.dyn.stick"] },
  },
  // Both legal renderers draw .lg-legal at 0.75rem (default-funnel/styles.ts .lg-legal), the catalogue's Extra small.
  [legal + "/style/size"]: textLookField("size", {
    forTypes: ["TextBlock", "LegalNote"], absentOption: "Extra small", valueMap: [{ option: "Small", stored: "small" }],
  }),
  [legal + "/style/alignment"]: textLookField("align", {
    forTypes: ["TextBlock", "LegalNote"], valueMap: [{ option: "Left", stored: "left" }, { option: "Centre", stored: "center" }],
  }),
};

// Reasons of this entry's pending controls. Binding a control deletes its row here in the same commit.
export const pendingReasons: Record<ControlId, string> = mechanismRows(entry, {}, "INLINE");

export const legalPopupScript = String.raw`
  // Studio canvas: a click on a legal note's pop-up words opens (or closes) its text, as it does for visitors. The
  // canvas click also selects the part and cancels the summary's own toggle, and the selection can redraw the canvas,
  // so the toggle is applied after it, to the same disclosure of the same part.
  (function legalCanvasClicks() {
    if (typeof canvasFrameEl !== 'function' || typeof canvasFrameDoc !== 'function') return;
    var wanted = null;
    function apply() {
      if (!wanted || Date.now() > wanted.until) { wanted = null; return; }
      var doc = canvasFrameDoc();
      var part = doc && Array.prototype.filter.call(doc.querySelectorAll('[data-question-id]'), function (el) {
        return el.getAttribute('data-question-id') === wanted.qid;
      })[0];
      var details = part && part.querySelectorAll('[data-lg-legal-preview]')[wanted.index];
      if (details && details.open !== wanted.open) details.open = wanted.open;
    }
    function bind() {
      var doc = canvasFrameDoc();
      if (!doc || !doc.addEventListener || doc.lgLegalClicks) return;
      doc.lgLegalClicks = true;
      doc.addEventListener('click', function (event) {
        var summary = event.target && event.target.closest ? event.target.closest('[data-lg-legal-preview] > summary') : null;
        var host = summary && summary.closest('[data-question-id]');
        if (!host) return;
        wanted = { qid: host.getAttribute('data-question-id'), open: !summary.parentNode.open, until: Date.now() + 2000,
          index: Array.prototype.indexOf.call(host.querySelectorAll('[data-lg-legal-preview]'), summary.parentNode) };
        setTimeout(apply, 0);
      }, true);
      // Selecting the part can redraw the canvas just after the click: keep the picked state on the redrawn note.
      var View = doc.defaultView && doc.defaultView.MutationObserver;
      if (View && doc.body) new View(function () { if (wanted) apply(); }).observe(doc.body, { childList: true, subtree: true });
    }
    var frame = canvasFrameEl();
    if (frame && frame.addEventListener) frame.addEventListener('load', bind);
    bind();
  }());
  function legalPopup(record, slot, ctx) {
    var path = 'props.dyn.legal.links';
    var links = readPath(record, path) || [];
    var field = textOf(panelOf(slot));
    var raw = record.props && (record.type === 'TextBlock' ? record.props.text : record.props.html) || '';
    var partners = raw.match(/partners/i);
    var choices = links.filter(function (link) { return link.to === 'text_popup'; });
    var select = element(slot, 'select', 'Linked words for the text pop-up');
    var popup = element(slot, 'textarea', 'Pop-up text for "partners"');
    popup.maxLength = 2000;
    var target = choices.find(function (link) { return /partners/i.test(link.label); }) || choices[0];
    var edits = new Map();
    function addChoice(label) {
      if (!Array.from(select.querySelectorAll('option')).some(function (opt) { return opt.value === label; })) option(select, label, label);
    }
    choices.forEach(function (link) { addChoice(link.label); });
    if (partners && !links.some(function (link) { return link.label === partners[0] && link.to !== 'text_popup'; })) addChoice(partners[0]);
    if (target) select.value = target.label;
    function displayed() {
      var link = choices.find(function (link) { return link.label === select.value; });
      return edits.has(select.value) ? edits.get(select.value) : (link && link.text || '');
    }
    function refresh() {
      var hasChoice = !!select.value;
      select.hidden = select.children.length < 2;
      popup.value = displayed();
      popup.disabled = !hasChoice;
      if (!hasChoice) popup.placeholder = 'Select the linked words in Text first.';
    }
    function selection(input) {
      if (!field || input !== field || typeof field.selectionStart !== 'number') return;
      var words = field.value.slice(field.selectionStart, field.selectionEnd);
      if (!words.trim() || Array.from(words).length > 80 || links.some(function (link) {
        return link.label === words && link.to !== 'text_popup';
      })) return;
      addChoice(words);
      select.value = words;
      refresh();
    }
    visitPanel(slot, 'select', selection);
    visitPanel(slot, 'mouseup', selection);
    visitPanel(slot, 'keyup', selection);
    // Typing or pasting the legal copy before choosing a pop-up on a new part.
    visitPanel(slot, 'input', function (input) {
      if (input !== field || select.value) return;
      var match = field.value.match(/partners/i);
      if (match) { addChoice(match[0]); refresh(); }
    });
    select.addEventListener('change', refresh);
    function edit() { if (select.value) edits.set(select.value, popup.value); }
    popup.addEventListener('input', edit); popup.addEventListener('change', edit);
    refresh();
    slot.p06Collect = function (scratch) {
      if (!edits.size) return;
      var next = cloneRecord(readPath(scratch, path) || []);
      edits.forEach(function (text, label) {
        var index = next.findIndex(function (link) { return link.label === label && link.to === 'text_popup'; });
        if (index >= 0) {
          if (text === '') next.splice(index, 1);
          else next[index].text = text;
        } else if (text !== '') next.push({ label: label, to: 'text_popup', text: text });
      });
      writePath(scratch, path, next.length ? next : undefined);
    };
  }`;
