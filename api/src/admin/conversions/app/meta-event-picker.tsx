// Standard Facebook event picker (Part B, L8). Facebook optimises and reports
// best on its standard event names, so they are offered by name; anything else
// is still possible as a custom event. Mounted by the Flow destination step.
import { useState } from "preact/hooks";

import { META_STANDARD_EVENTS, metaCustomEventProblem } from "./meta-event-catalog";

const STANDARD = new Set<string>(META_STANDARD_EVENTS.map((event) => event.value));
const CUSTOM = "__custom__";

export function MetaEventPicker(props: { id?: string; value: string; disabled?: boolean; onChange: (value: string) => void }) {
  const [custom, setCustom] = useState(!STANDARD.has(props.value));
  const id = props.id ?? "meta-event-name";
  const problem = custom ? metaCustomEventProblem(props.value) : null;
  return (
    <div class="ko-config-field">
      <label for={id}><span>Facebook event</span></label>
      <select id={id} disabled={props.disabled} value={custom ? CUSTOM : props.value} onChange={(event) => {
        const next = event.currentTarget.value;
        if (next === CUSTOM) {
          setCustom(true);
          props.onChange(STANDARD.has(props.value) ? "" : props.value);
        } else {
          setCustom(false);
          props.onChange(next);
        }
      }}>
        {META_STANDARD_EVENTS.map((event) => <option value={event.value}>{event.label}</option>)}
        <option value={CUSTOM}>Custom event…</option>
      </select>
      {custom && <label class="ko-config-field" for={`${id}-custom`}><span>Custom event name</span>
        <input id={`${id}-custom`} value={props.value} disabled={props.disabled} maxLength={50} autocomplete="off"
          onInput={(event) => props.onChange(event.currentTarget.value)} /></label>}
      <small>{problem ?? "Standard events work best in Facebook reports and ad optimisation."}</small>
    </div>
  );
}
