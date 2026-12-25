import { FUNNEL_TOKEN_ROLES, funnelTokenRoleLabel } from "../../../../public/leadgen/designs/theme";
import type { DynInspectorGroup } from "../slots";
import { visualPicker, visualTextField } from "./inspector-formats";
import { visualInspectorScript, visualStyleScript } from "./inspector-script";
import { visualCanvasPreviewScript } from "./tile";

function radioGroup(name: "kind" | "fill", label: string, choices: Record<string, string>): string {
  const options = Object.entries(choices).map(([value, text], index) => {
    const id = `lg-l6-${name}-${value}`;
    return `<label for="${id}"><input type="radio" id="${id}" name="lg-l6-${name}" value="${value}"${index === 0 ? " checked" : ""}><span>${text}</span></label>`;
  }).join("");
  return `<fieldset class="form-group lg-l6-fieldset">
    <legend class="form-label">${label}</legend>
    <div class="studio-segmented lg-l6-segments">${options}</div>
  </fieldset>`;
}

function valueRow(key: string, label: string): string {
  const id = `lg-l6-${key}`;
  return `<div class="form-group" data-l6-value="${key}">
    <label class="form-label" id="${id}-label" for="${id}-var">${label}</label>
    <div class="lg-l6-actions">
      <input type="text" id="${id}-var" class="lg-l6-pick" readonly data-dyn-pick-only data-l6-format-type="number" tabindex="-1">
      ${visualPicker(id + "-var")}
      <label class="form-help" id="${id}-num-label" for="${id}-num">or a number</label>
      <input type="number" class="form-input" step="any" id="${id}-num" aria-labelledby="${id}-label ${id}-num-label">
      <button type="button" class="studio-link-btn" data-l6-clear="${key}" aria-label="Clear ${label.toLowerCase()}">Clear</button>
    </div>
  </div>`;
}

function messageRow(number: number): string {
  const id = `lg-l6-message-${number}`;
  return `<div class="form-group" data-l6-message="${number}" data-l6-text-row hidden>
    <label class="form-label" for="${id}">Message ${number}</label>
    <input type="text" class="form-input" id="${id}" data-l6-span-text maxlength="120">
    <div class="lg-l6-actions">
      ${visualPicker(id)}
      <button type="button" class="studio-link-btn" data-l6-remove="${number}" aria-label="Remove message ${number}">Remove</button>
    </div>
    <span class="form-help" data-l6-message-status data-l6-text-status role="status"></span>
  </div>`;
}

export const visualInspector: DynInspectorGroup = {
  lane: "l6", key: "l6_visual", target: { kind: "component", forTypes: ["Visual"] }, tab: "content", title: "Visual",
  html() {
    return `<style>
      .lg-l6-fieldset{border:0;padding:0;min-width:0}
      .lg-l6-segments{flex-wrap:wrap}
      .lg-l6-segments label{position:relative;flex:1;text-align:center;cursor:pointer}
      .lg-l6-segments span{display:block;padding:6px 4px;border-radius:5px;font-size:12px;font-weight:600;color:var(--c-muted)}
      .lg-l6-segments input{position:absolute;inset:0;z-index:1;width:100%;height:100%;margin:0;padding:0;opacity:0;cursor:pointer}
      .lg-l6-pick{position:absolute;width:1px;height:1px;margin:0;padding:0;overflow:hidden;clip-path:inset(50%)}
      .lg-l6-segments input:checked + span{background:var(--c-bg);color:var(--c-primary)}
      .lg-l6-segments input:focus-visible + span,.lg-l6-pick:focus-visible ~ [data-dyn-var-target]{outline:2px solid var(--c-primary)}
      .lg-l6-actions{position:relative;display:flex;align-items:center;flex-wrap:wrap;gap:6px}
      .lg-l6-actions input[type="number"]{flex:1 1 5em;min-width:0;width:5em}
      [data-l6-value]:has([data-dyn-var-clear]) [data-l6-clear]{display:none}
    </style>
    ${radioGroup("kind", "Kind", { line: "Line", bars: "Bars", scale: "Scale", ring: "Ring", cycle: "Cycle" })}
    ${valueRow("start", "Starts at")}${valueRow("end", "Ends at")}
    ${valueRow("min", "Lowest")}${valueRow("max", "Highest")}
    <fieldset class="form-group lg-l6-fieldset" data-l6-axis-ticks>
      <legend class="form-label">Axis</legend>
      <div class="form-group">
        <label class="form-label" for="lg-l6-axis-kind">Under the line</label>
        <select class="form-input" id="lg-l6-axis-kind">
          <option value="dates">Months between the dates</option><option value="weeks">Weeks (Week 1 to N, one per point)</option>
        </select>
      </div>
      ${visualTextField("lg-l6-axis-start-label", "Start label", 40, true)}
      ${visualTextField("lg-l6-axis-goal-label", "Goal label", 40, true)}
      ${visualTextField("lg-l6-axis-week-word", "Week word", 40).replace('maxlength="40"', 'maxlength="40" placeholder="Week"')}
      <label><input type="checkbox" id="lg-l6-axis-every-month" checked> Label every month</label>
    </fieldset>
    ${radioGroup("fill", "Fill", { value: "To a value", time: "Over a set time" })}
    <div class="form-group">
      <label class="form-label" for="lg-l6-seconds">Seconds</label>
      <input type="number" class="form-input" id="lg-l6-seconds" min="0.2" max="60" step="0.1">
    </div>
    <div class="form-group">
      <label for="lg-l6-pause-popup"><input type="checkbox" id="lg-l6-pause-popup"> Pause while a pop-up is open</label>
    </div>
    <div class="form-group">
      <label class="form-label" for="lg-l6-show">Show</label>
      <select class="form-input" id="lg-l6-show">
        <option value="none">None</option><option value="percent">Counting %</option><option value="number">Counting number</option>
      </select>
    </div>
    <fieldset class="form-group lg-l6-fieldset">
      <legend class="form-label">Messages under it</legend>
      ${Array.from({ length: 8 }, (_, i) => messageRow(i + 1)).join("")}
      <button type="button" class="btn btn-secondary btn-sm" data-l6-add>Add message</button>
    </fieldset>
    ${visualTextField("lg-l6-title", "Title for screen readers", 120)}`;
  },
  script: visualInspectorScript(false) + "\n" + visualCanvasPreviewScript,
  v2Script: visualInspectorScript(true) + "\n" + visualCanvasPreviewScript,
};

export const visualStyleInspector: DynInspectorGroup = {
  lane: "l6", key: "l6_visual_style", target: { kind: "component", forTypes: ["Visual"] }, tab: "style", title: "Visual",
  html() {
    const roles = FUNNEL_TOKEN_ROLES.map(role => `<option value="${role}">${funnelTokenRoleLabel(role)}</option>`).join("");
    return `<div class="form-group">
      <label class="form-label" for="lg-l6-feature-colour">Visual colour</label>
      <select class="form-input" id="lg-l6-feature-colour">
        <option value="">Inherited from theme</option>${roles}<option value="custom">Custom colour</option>
      </select>
    </div>
    <div class="form-group" data-l6-custom-colour hidden>
      <label class="form-label" for="lg-l6-feature-hex">Custom colour (hex)</label>
      <input type="text" class="form-input" id="lg-l6-feature-hex" placeholder="#RRGGBB" aria-describedby="lg-l6-hex-help">
      <span class="form-help" id="lg-l6-hex-help" role="status"></span>
    </div>`;
  },
  script: visualStyleScript,
};
