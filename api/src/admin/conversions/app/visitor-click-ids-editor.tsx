// "Find our visitor" click IDs box and the destination "Click ID to send" choice.
// Mounted from flows.tsx (Map fields step and each destination).
import {
  applyClickIdFills,
  applyDestinationClickId,
  CHOOSE_CLICK_ID_LABEL,
  chosenClickIds,
  CLICK_ID_FILLS,
  clickIdFieldWarning,
  destinationClickIdOptions,
  missingClickIdDestinations,
  needsClickId,
} from "./visitor-click-ids";

type Item = Record<string, unknown>;

/** Lets the user pick which ad-platform click IDs the lookup reads from the visitor's landing page address. */
export function VisitorClickIdsEditor(props: { draft: Item; setDraft: (draft: Item) => void }) {
  const lookup = props.draft.visitor_lookup;
  if (lookup === null || typeof lookup !== "object") return null;
  const chosen = chosenClickIds(props.draft);
  return <section class="ko-wizard-card" aria-labelledby="visitor-click-ids-heading">
    <h4 id="visitor-click-ids-heading">Ad click IDs from the visitor's landing page</h4>
    <p>When the partner does not send a click ID back, we can read it from the address the visitor first landed on. We only fill a click ID the partner left empty, and only when we find exactly one visit.</p>
    <div class="ko-output-options">{CLICK_ID_FILLS.map((fill) => {
      const checked = chosen.includes(fill.value);
      return <label class="ko-checkbox"><input type="checkbox" checked={checked} onChange={(event) => props.setDraft(applyClickIdFills(
        props.draft,
        event.currentTarget.checked ? [...chosen, fill.value] : chosen.filter((item) => item !== fill.value),
      ))} /><span>{fill.label}</span></label>;
    })}</div>
  </section>;
}

/** The click ID a destination sends. Not shown for Facebook, which uses its own click ID. */
export function DestinationClickIdPicker(props: {
  draft: Item;
  adapterType: string;
  mapping: Item;
  setMapping: (mapping: Item) => void;
}) {
  const options = destinationClickIdOptions(props.draft, props.adapterType);
  if (options.length === 0) return null;
  const selected = typeof props.mapping.click_id_field === "string" ? props.mapping.click_id_field : "";
  const shown = selected === "" || options.some((option) => option.value === selected)
    ? options : [...options, { value: selected, label: `Field: ${selected}` }];
  const warning = selected === "" && needsClickId(props.adapterType)
    ? "No click ID is chosen, so the ad platform cannot match these conversions to its ad clicks."
    : clickIdFieldWarning(props.draft, selected);
  return <label>Click ID to send<select value={selected} onChange={(event) => props.setMapping(applyDestinationClickId(props.mapping, event.currentTarget.value))}>
    <option value="">{CHOOSE_CLICK_ID_LABEL}</option>
    {shown.map((option) => <option value={option.value}>{option.label}</option>)}
  </select>{warning !== null && <small class="ko-disabled-reason">{warning}</small>}<small>The ad platform uses this to match the conversion to its ad click.</small></label>;
}

/** Publish step warning: a Taboola, Outbrain, NewsBreak or Google destination with no click ID to send. */
export function MissingClickIdNotice(props: { draft: Item; adapterOf: (connectionId: unknown) => string }) {
  const missing = missingClickIdDestinations(props.draft, props.adapterOf);
  if (missing.length === 0) return null;
  return <div class="ko-conversions-state ko-conversions-state--warning" role="alert" data-missing-click-id>
    <p><strong>Some destinations have no click ID to send</strong></p>
    <ul>{missing.map((item) => <li key={String(item.index)}>{item.sentence}</li>)}</ul>
  </div>;
}
