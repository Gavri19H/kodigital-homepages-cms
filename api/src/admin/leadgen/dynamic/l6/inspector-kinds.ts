import type { LeadgenChoice } from "../../../../public/leadgen/components/content-schema";
import type { DynAdminRoute } from "../../../../public/leadgen/dynamic/registry";
import { idSelector } from "../../offers-handlers";
import type { DynInspectorGroup } from "../slots";
import { renderVarPickerButton } from "../var-picker";
import { cycleChoicesPath, visualPicker, visualTextField } from "./inspector-formats";
import { visualKindsInspectorScript } from "./inspector-kinds-script";

const prefix = "lg-l6-detail-";

export const cycleChoicesRoute: DynAdminRoute = {
  lane: "l6", method: "GET", path: cycleChoicesPath,
  async handler(c) {
    // The quote editor also loads the Studio registrations at startup.
    const { ruleFieldEntriesOfContent } = await import("../../ui-quotes");
    const id = idSelector("quote", c.req.query("quote_id") ?? "");
    const db = c.env.DB;
    const quote = id && await db.prepare(id.column === "id"
      ? "SELECT id FROM leadgen_quotes WHERE id = ?" : "SELECT id FROM leadgen_quotes WHERE public_id = ?"
    ).bind(id.value).first<{ id: number }>();
    if (!quote) return c.json({ error: "Funnel not found" }, 404);

    // Name each question exactly as the variable picker does: its Analytics ID, else its id
    // name (answer:q_<id>), plus the id name it keeps after an Analytics ID is added.
    // First occurrence across placements wins, like the picker.
    const { answerQuestionsBySection } = await import("../../../../public/leadgen/dynamic/l1/answer-questions");
    const sections = await db.prepare(`
      SELECT s.id, s.section_name, s.content_json FROM leadgen_funnel_variant_sections p
      JOIN leadgen_sections s ON s.id = p.section_id
      WHERE p.quote_id = ? OR p.variant_id IN (
        SELECT v.id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
      )
      GROUP BY s.id ORDER BY MIN(p.variant_id IS NOT NULL), MIN(p.variant_id), MIN(p.position), s.id
    `).bind(quote.id, quote.id).all<{ id: number; section_name: string; content_json: string | null }>();
    const choices = new Map<string, Pick<LeadgenChoice, "value" | "label">[]>();
    for (const { questions } of answerQuestionsBySection(sections.results)) {
      for (const { node, key, alias } of questions) {
        const refs = [key, alias].filter((name): name is string => !!name).map(name => "answer:" + name)
          .filter(ref => !choices.has(ref));
        if (!refs.length) continue;
        const [field] = ruleFieldEntriesOfContent({ components: [node] });
        if (!field) continue;
        const list = (field.stored_choices ?? []).map(({ stored, label }, index) => {
          // The visitor sees the authored choice before auction normalization (e.g. "007").
          const raw = field.choices[index]?.value;
          return { label, value: raw !== undefined && raw !== String(stored) ? raw : stored };
        });
        for (const ref of refs) choices.set(ref, list);
      }
    }
    return c.json({ choices: Object.fromEntries(choices) });
  },
};

function segments(key: string, label: string, choices: Record<string, string>): string {
  const name = prefix + key;
  const radios = Object.entries(choices).map(([value, caption]) =>
    `<label for="${name}-${value}"><input type="radio" id="${name}-${value}" name="${name}" value="${value}"><span>${caption}</span></label>`,
  ).join("");
  return `<fieldset class="form-group lg-l6-fieldset"><legend class="form-label">${label}</legend>
    <div class="studio-segmented lg-l6-segments">${radios}</div></fieldset>`;
}

function select(id: string, label: string, choices: Record<string, string>, attr = ""): string {
  const options = Object.entries(choices).map(([value, text]) => `<option value="${value}">${text}</option>`).join("");
  return `<div class="form-group"><label class="form-label" for="${id}">${label}</label>
    <select id="${id}" class="form-input"${attr}>${options}</select></div>`;
}

function numberInput(id: string, label: string, constraints: string): string {
  return `<div class="form-group"><label class="form-label" for="${id}">${label}</label>
    <input type="number" class="form-input" id="${id}" ${constraints}></div>`;
}

function checkbox(key: string, label: string): string {
  const id = prefix + key;
  return `<div class="form-group"><label for="${id}"><input type="checkbox" id="${id}"> ${label}</label></div>`;
}

function pickOnly(id: string, type?: "date" | "number"): string {
  return `<input type="text" class="lg-l6-pick" id="${id}" readonly data-dyn-pick-only${type ? ` data-l6-format-type="${type}"` : ""} tabindex="-1">
    ${type ? visualPicker(id) : renderVarPickerButton(id)}`;
}

function valueRow(id: string, label: string, type: "date" | "number"): string {
  return `<div class="form-group" data-l6-value-pair>
    <label class="form-label" id="${id}-label" for="${id}-var">${label}</label>
    <div class="lg-l6-actions">${pickOnly(id + "-var", type)}
      <label class="form-help" id="${id}-or" for="${id}">or a ${type}</label>
      <input class="form-input" type="${type}" id="${id}" data-l6-literal aria-labelledby="${id}-label ${id}-or"
        ${type === "number" ? 'step="any" placeholder="0"' : ""}>
    </div></div>`;
}

function annotation(key: "zone" | "callout"): string {
  const id = prefix + key;
  const zone = key === "zone";
  return `<div data-l6-annotation="${key}">
    ${select(id, zone ? "Zone after a point" : "Callout on a point", {
      off: "Off", end: zone ? "After the last point" : "Last point", point: zone ? "After point N" : "Point N",
    })}
    <div data-l6-annotation-fields hidden>
      <div data-l6-point-number hidden>${numberInput(id + "-point", "Point number", 'min="1" step="1"')}</div>
      ${visualTextField(id + "-text", zone ? "Zone label" : "Callout text", zone ? 60 : 80)}
    </div></div>`;
}

function lineControls(): string {
  return `<fieldset class="form-group lg-l6-fieldset"><legend class="form-label">Across</legend>
    ${valueRow(prefix + "from-date", "From date", "date")}${valueRow(prefix + "to-date", "To date", "date")}
    </fieldset>
    ${segments("shape", "Shape", { ease_out: "Ease out", straight: "Straight", steps: "Steps" })}
    ${numberInput(prefix + "points", "Points", 'min="2" max="12" step="1"')}
    ${segments("labels", "Labels", { ends: "Start + end", every: "Every point", none: "None", words: "Words at start and end" })}
    <div data-l6-words hidden>${visualTextField(prefix + "start-word", "Word at the start", 40)}${visualTextField(prefix + "end-word", "Word at the end", 40)}</div>
    ${checkbox("area", "Fill under the line")}${checkbox("gradient", "Colour changes from start to end")}
    ${annotation("zone")}${annotation("callout")}`;
}

function list(label: string, item: string, min: number, max: number, fields: (id: string) => string): string {
  const rows = Array.from({ length: max }, (_, index) => {
    const position = index + 1;
    const name = `${item} ${position}`;
    const button = (action: string, caption: string, aria: string) =>
      `<button type="button" class="studio-link-btn" data-l6-list-action="${action}" aria-label="${aria}">${caption}</button>`;
    return `<fieldset class="form-group lg-l6-fieldset" data-l6-row="${position}" hidden>
      <legend class="form-label">${name}</legend>
      ${fields(prefix + item.toLowerCase() + "-" + position)}
      <div class="lg-l6-actions">
        ${item === "Bar" ? button("up", "Up", `Move ${name} up`) + button("down", "Down", `Move ${name} down`) : ""}
        ${button("remove", "Remove", "Remove " + name)}
      </div></fieldset>`;
  }).join("");
  return `<fieldset class="form-group lg-l6-fieldset" data-l6-list data-l6-min="${min}">
    <legend class="form-label">${label}</legend>${rows}
    <button type="button" class="btn btn-secondary btn-sm" data-l6-list-action="add">Add ${item.toLowerCase()}</button></fieldset>`;
}

function cycleNode(id: string): string {
  return `${visualTextField(id + "-label", "Label", 40)}
    <fieldset class="form-group lg-l6-fieldset"><legend class="form-label">Lights up when</legend>
      <div class="lg-l6-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-l6-always aria-pressed="true">Always</button>
        <button type="button" class="btn btn-secondary btn-sm" data-l6-never aria-pressed="false">Never</button>
        <label class="lg-l6-pick" for="${id}-var">Condition variable</label>${pickOnly(id + "-var")}
      </div>
      <div data-l6-comparison hidden>
        ${select(id + "-op", "Comparison", { eq: "is", neq: "is not", in: "is one of", has_any: "includes any of", gt: "more than", lt: "less than" }, " data-l6-condition-operator")}
        <label class="form-label" for="${id}-value">Value</label>
        <select class="form-input" id="${id}-value" data-l6-condition-value aria-describedby="${id}-values-help"></select>
        <span class="form-help" id="${id}-values-help" data-l6-values-help role="status"></span>
      </div></fieldset>`;
}

// Live screen 03: an emoji or a picture above the ring's number and a small
// word under it. The theme colours them; nothing here is a colour or a size.
function ringControls(): string {
  const id = prefix + "picture";
  return `${select(prefix + "centre", "Above the number", { "": "Nothing", emoji: "Emoji", picture: "Picture" })}
    <div data-l6-centre="emoji" hidden><div class="form-group"><label class="form-label" for="${prefix}emoji">Emoji</label>
      <input type="text" class="form-input" id="${prefix}emoji" maxlength="16"></div></div>
    <div data-l6-centre="picture" hidden><div class="form-group"><span class="form-label">Picture</span>
      <input type="hidden" id="${id}">
      <div class="lg-l6-actions"><img class="lg-choice-thumb" data-l6-picture-preview alt="" hidden>
        <button type="button" class="btn btn-secondary btn-sm" data-l6-picture-pick>Choose picture</button></div></div></div>
    ${visualTextField(prefix + "word", "Word under the number", 24)}`;
}

export const visualKindsInspector: DynInspectorGroup = {
  lane: "l6", key: "l6_visual_kind", target: { kind: "component", forTypes: ["Visual"] }, tab: "content", title: "Visual details",
  html() {
    return `<div data-l6-details="line" hidden>${lineControls()}</div>
      <div data-l6-details="bars" hidden>
        ${segments("direction", "Direction", { across: "Across", up: "Up" })}
        ${list("Items", "Bar", 1, 8, id => visualTextField(id + "-label", "Label", 60) + valueRow(id + "-value", "Value", "number"))}
        ${checkbox("shares", "Show as shares of 100")}
        ${checkbox("tick", "Tick when full")}
      </div>
      <div data-l6-details="scale" hidden>
        ${list("Zones", "Zone", 2, 6, id => numberInput(id + "-upto", "Up to", 'step="any" required') +
          visualTextField(id + "-label", "Label", 40) +
          select(id + "-tone", "Colour", { "": "Automatic", good: "Good", mid: "Middle", bad: "Bad", highlight: "Highlight" }, " data-l6-zone-tone"))}
        <p class="form-help">Enter zone limits from lowest to highest.</p>
        ${visualTextField(prefix + "you-label", '"You" label', 40)}
        <p class="form-help">The marker value comes from &ldquo;Starts at&rdquo;.</p>
      </div>
      <div data-l6-details="ring" hidden>${ringControls()}</div>
      <div data-l6-details="cycle" hidden>
        ${list("Nodes", "Node", 3, 8, cycleNode)}
        ${segments("reveal", "Reveal", { one_by_one: "One by one", all: "All at once" })}
      </div>`;
  },
  script: visualKindsInspectorScript(false),
  v2Script: visualKindsInspectorScript(true),
};
