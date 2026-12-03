import { useEffect, useState } from "preact/hooks";
import { timeZoneOptions } from "./flow-draft-helpers";
import {
  addLookupRow,
  changeTransformOp,
  defaultTransform,
  formatList,
  isEditableTransform,
  listValues,
  LONG_LIST_WARNING,
  lookupEntries,
  moveItem,
  parseList,
  removeItem,
  removeLookupRow,
  RULE_LIMITS,
  SAFE_SIZES,
  TIMESTAMP_FORMATS,
  TRANSFORM_CATALOGUE,
  transformKind,
  updateLookupRow,
  validateTransforms,
} from "./flow-rule-helpers";
import "./flow-editors.css";

type Item = Record<string, unknown>;

/** A list typed one item per line. Keeps the text as typed (blank lines too) while the saved list is cleaned. */
export function ListTextarea(props: {
  label: string;
  help: string;
  values: ReadonlyArray<string>;
  onChange: (values: string[]) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState(() => formatList(props.values));
  const saved = JSON.stringify(props.values);
  useEffect(() => {
    if (JSON.stringify(parseList(text)) !== saved) setText(formatList(props.values));
  }, [saved]);
  return <label class="ko-config-field"><span>{props.label}</span>
    <textarea rows={Math.min(8, Math.max(3, props.values.length + 1))} value={text} disabled={props.disabled} onInput={(event) => {
      const next = event.currentTarget.value;
      setText(next);
      props.onChange(parseList(next));
    }} />
    <small>{props.help}</small>
  </label>;
}

function wholeNumber(text: string, fallback: unknown): unknown {
  const number = Number(text);
  return text.trim() !== "" && Number.isFinite(number) ? Math.trunc(number) : fallback;
}

function StepSettings(props: { step: Item; onChange: (next: Item) => void; disabled?: boolean }) {
  const { step, onChange, disabled } = props;
  const kind = transformKind(step.op);
  switch (kind?.params) {
    case "text":
      return <label class="ko-config-field"><span>Text to add</span><input value={String(step.value ?? "")} maxLength={RULE_LIMITS.maxText} disabled={disabled} onInput={(event) => onChange({ ...step, value: event.currentTarget.value })} /></label>;
    case "substring":
      return <div class="ko-config-grid">
        <label class="ko-config-field"><span>Start at character</span><input type="number" min={0} max={16384} step={1} value={String(step.start ?? "")} disabled={disabled} onInput={(event) => onChange({ ...step, start: wholeNumber(event.currentTarget.value, step.start) })} /><small>0 is the first character.</small></label>
        <label class="ko-config-field"><span>Number of characters to keep</span><input type="number" min={0} max={4096} step={1} value={String(step.length ?? "")} disabled={disabled} onInput={(event) => onChange({ ...step, length: wholeNumber(event.currentTarget.value, step.length) })} /></label>
      </div>;
    case "split":
      return <div class="ko-config-grid">
        <label class="ko-config-field"><span>Separator</span><input value={String(step.separator ?? "")} maxLength={64} disabled={disabled} onInput={(event) => onChange({ ...step, separator: event.currentTarget.value })} /><small>For example a comma or |.</small></label>
        <label class="ko-config-field"><span>Most parts allowed</span><input type="number" min={1} max={100} step={1} value={String(step.max_parts ?? "")} disabled={disabled} onInput={(event) => onChange({ ...step, max_parts: wholeNumber(event.currentTarget.value, step.max_parts) })} /><small>From 1 to 100.</small></label>
      </div>;
    case "join":
      return <label class="ko-config-field"><span>Put this between the parts</span><input value={String(step.separator ?? "")} maxLength={64} disabled={disabled} onInput={(event) => onChange({ ...step, separator: event.currentTarget.value })} /><small>Leave empty to join the parts with nothing between them.</small></label>;
    case "timestamp": {
      const format = step.format === "iso_8601" ? "iso8601" : String(step.format ?? "");
      const anyZone = TIMESTAMP_FORMATS.find((item) => item.value === format)?.anyZone ?? true;
      return <div class="ko-config-grid">
        <label class="ko-config-field"><span>How the date is written</span><select value={String(step.format ?? "")} disabled={disabled} onChange={(event) => {
          const value = event.currentTarget.value;
          const zoneFree = TIMESTAMP_FORMATS.find((item) => item.value === value)?.anyZone ?? true;
          onChange({ ...step, format: value, timezone: zoneFree ? step.timezone : "UTC" });
        }}>
          {!TIMESTAMP_FORMATS.some((item) => item.value === step.format) && <option value={String(step.format ?? "")}>{step.format === "iso_8601" ? TIMESTAMP_FORMATS[1]?.label : `Saved format: ${String(step.format ?? "none")}`}</option>}
          {TIMESTAMP_FORMATS.map((item) => <option value={item.value}>{item.label}</option>)}
        </select></label>
        <label class="ko-config-field"><span>Time zone</span><select value={String(step.timezone ?? "")} disabled={disabled || !anyZone} onChange={(event) => onChange({ ...step, timezone: event.currentTarget.value })}>
          {(anyZone ? timeZoneOptions(step.timezone) : ["UTC"]).map((zone) => <option value={zone}>{zone}</option>)}
        </select><small>{anyZone ? "Used only when the time has no time zone of its own." : "Exact formats are read as UTC."}</small></label>
      </div>;
    }
    case "boolean":
      return <div class="ko-config-grid">
        <ListTextarea label="Words that mean yes" help={`One per line, up to ${RULE_LIMITS.maxWords}.`} values={listValues(step.true_values)} disabled={disabled} onChange={(values) => onChange({ ...step, true_values: values })} />
        <ListTextarea label="Words that mean no" help={`One per line, up to ${RULE_LIMITS.maxWords}.`} values={listValues(step.false_values)} disabled={disabled} onChange={(values) => onChange({ ...step, false_values: values })} />
      </div>;
    case "lookup": {
      const rows = lookupEntries(step.entries);
      return <div class="ko-flow-lookup">
        {rows.map((row, index) => <div class="ko-flow-lookup-row">
          <label class="ko-config-field"><span>From</span><input value={row.from} maxLength={RULE_LIMITS.maxText} disabled={disabled} onInput={(event) => onChange(updateLookupRow(step, index, { from: event.currentTarget.value }))} /></label>
          <label class="ko-config-field"><span>To</span><input value={row.to} maxLength={RULE_LIMITS.maxText} disabled={disabled} onInput={(event) => onChange(updateLookupRow(step, index, { to: event.currentTarget.value }))} /></label>
          <button class="ko-button ko-button--small" type="button" disabled={disabled || rows.length <= 1} onClick={() => onChange(removeLookupRow(step, index))}>Remove row</button>
        </div>)}
        <div class="ko-button-row"><button class="ko-button ko-button--small" type="button" disabled={disabled || rows.length >= RULE_LIMITS.maxLookupRows} onClick={() => onChange(addLookupRow(step))}>Add row</button><small>{rows.length} of {RULE_LIMITS.maxLookupRows} rows</small></div>
        {rows.length > SAFE_SIZES.lookupRows && <p class="ko-disabled-reason">{LONG_LIST_WARNING}</p>}
      </div>;
    }
    case "keyed_hash":
      return <label class="ko-config-field"><span>Key name</span><input value={String(step.key_reference ?? "")} maxLength={128} disabled={disabled} onInput={(event) => onChange({ ...step, key_reference: event.currentTarget.value })} /></label>;
    default:
      return null;
  }
}

/**
 * Edits one field's list of steps (transforms). Steps this screen can't read are shown as they
 * are saved and kept; they can only be moved or removed.
 */
export function TransformListEditor(props: {
  label: string;
  transforms: ReadonlyArray<unknown>;
  onChange: (next: Array<Record<string, unknown>>) => void;
  disabled?: boolean;
}) {
  // Steps this screen can't read are passed back exactly as they were saved.
  const steps = props.transforms as ReadonlyArray<Item>;
  const allProblems = validateTransforms(props.transforms);
  const listProblems = allProblems.filter((problem) => !problem.startsWith("Step "));
  const stepProblems = (index: number) => {
    const prefix = `Step ${index + 1}: `;
    return allProblems.filter((problem) => problem.startsWith(prefix)).map((problem) => problem.slice(prefix.length));
  };
  const change = (index: number, next: Item) => props.onChange(steps.map((step, item) => (item === index ? next : step)));
  return <fieldset class="ko-flow-steps"><legend>{props.label}</legend>
    {steps.length === 0 && <p class="ko-flow-muted">No steps. The value is used as it arrives.</p>}
    {steps.length > 0 && <ol class="ko-flow-step-list">{steps.map((step, index) => {
      const editable = isEditableTransform(step);
      const op = editable ? String(step.op) : "";
      const problems = stepProblems(index);
      return <li class="ko-flow-step">
        <div class="ko-flow-step__head">
          <span class="ko-flow-step__number" aria-hidden="true">{index + 1}</span>
          {editable
            ? <label class="ko-config-field"><span>Step {index + 1}</span><select value={op} disabled={props.disabled} onChange={(event) => change(index, changeTransformOp(step, event.currentTarget.value))}>
              {TRANSFORM_CATALOGUE.map((kind) => <option value={kind.op} disabled={!kind.available && kind.op !== op}>{kind.available ? kind.label : `${kind.label} (not available yet)`}</option>)}
            </select>{transformKind(op)?.available !== false && transformKind(op)?.help ? <small>{transformKind(op)?.help}</small> : null}</label>
            : <div class="ko-config-field"><span>Step {index + 1}: saved in a form this screen can't edit</span><code class="ko-flow-raw">{JSON.stringify(step)}</code></div>}
          <div class="ko-flow-item-actions">
            <button class="ko-button ko-button--small" type="button" aria-label={`Move step ${index + 1} up`} disabled={props.disabled || index === 0} onClick={() => props.onChange(moveItem(steps, index, -1))}>Up</button>
            <button class="ko-button ko-button--small" type="button" aria-label={`Move step ${index + 1} down`} disabled={props.disabled || index === steps.length - 1} onClick={() => props.onChange(moveItem(steps, index, 1))}>Down</button>
            <button class="ko-button ko-button--small" type="button" aria-label={`Remove step ${index + 1}`} disabled={props.disabled} onClick={() => props.onChange(removeItem(steps, index))}>Remove</button>
          </div>
        </div>
        {editable && <StepSettings step={step} disabled={props.disabled} onChange={(next) => change(index, next)} />}
        {problems.length > 0 && <div class="ko-disabled-reason" role="status"><ul>{problems.map((problem) => <li>{problem}</li>)}</ul></div>}
      </li>;
    })}</ol>}
    <div class="ko-button-row">
      <button class="ko-button ko-button--small" type="button" disabled={props.disabled || steps.length >= RULE_LIMITS.maxTransforms} onClick={() => props.onChange([...steps, defaultTransform("trim")])}>Add step</button>
      {steps.length >= RULE_LIMITS.maxTransforms && <small class="ko-disabled-reason">A field can have at most {RULE_LIMITS.maxTransforms} steps.</small>}
    </div>
    {listProblems.length > 0 && <div class="ko-disabled-reason" role="status"><ul>{listProblems.map((problem) => <li>{problem}</li>)}</ul></div>}
  </fieldset>;
}
