import type { DynInspectorGroup } from "../slots";

export const showAsGroup: DynInspectorGroup = {
  lane: "l7",
  key: "l7_show_as",
  target: { kind: "section" },
  tab: "content",
  title: "Show as",
  html: () => `
    <div role="radiogroup" aria-label="Show as" aria-describedby="lg-l7-show-as-help">
      <label class="lg-check"><input type="radio" id="lg-l7-show-as-screen" name="lg-l7-show-as" value="screen" checked> Screen</label>
      <label class="lg-check"><input type="radio" id="lg-l7-show-as-popup" name="lg-l7-show-as" value="popup"> Pop-up</label>
    </div>
    <p class="form-help" id="lg-l7-show-as-help">A pop-up is not a step and does not go on a page. Add it in Quote › Pop-ups, where you choose when it opens; a button or a linked word can open it too.</p>
    <p class="form-help" id="lg-l7-show-as-warning" hidden>Answers typed into a pop-up are not saved with the visitor's answers.</p>`,
  script: `
    window.__LG_STUDIO_DYN__.group('l7_show_as', {
      populate: function (state, root) {
        function hasQuestion(parts) {
          return Array.isArray(parts) && parts.some(function (part) {
            return part && (isQuestionType(part.type) || hasQuestion(part.children));
          });
        }
        var popup = state.display_mode === 'popup';
        root.querySelector('#lg-l7-show-as-screen').checked = !popup;
        root.querySelector('#lg-l7-show-as-popup').checked = popup;
        root.lgShowAsPopup = popup;
        root.querySelector('#lg-l7-show-as-warning').hidden = !hasQuestion(state.content && state.content.components);
      },
      collect: function (state, root) {
        var popup = root.querySelector('#lg-l7-show-as-popup').checked;
        if (popup === root.lgShowAsPopup) { return; }
        state.display_mode = popup ? 'popup' : 'screen';
        root.lgShowAsPopup = popup;
      }
    });`,
};
