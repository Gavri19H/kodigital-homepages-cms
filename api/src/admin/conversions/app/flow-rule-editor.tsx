import {
  applyRuleValueField,
  destinationValueLabel,
  PICK_AGAIN_LABEL,
  PICK_AGAIN_VALUE,
  ruleValueOptions,
  ruleValueSelected,
  VALUE_AMOUNT_NOTE,
} from "./flow-draft-helpers";
import {
  addConditionToGroup,
  addGroupToGroup,
  addRule,
  applyOutcomeValueField,
  canAddGroupInside,
  canNest,
  canonicalDateText,
  canRemovePredicate,
  changePredicateOp,
  CONDITION_CATALOGUE,
  conditionKind,
  FACTOR_HELP,
  FIXED_AMOUNT_HELP,
  hasValueErrorOutcome,
  isGroup,
  listValues,
  LONG_LIST_WARNING,
  movePredicateAt,
  moveRule,
  OUTCOME_STATUSES,
  outcomeForStatus,
  outcomeForValueRule,
  type OutcomeTarget,
  type Path,
  plainOutcome,
  predicateAt,
  readOutcome,
  readRules,
  removePredicateAt,
  removeRule,
  replacePredicateAt,
  RULE_LIMITS,
  ruleFieldOptions,
  SAFE_SIZES,
  setOutcomeNumber,
  setValueErrorOutcome,
  updateRule,
  validateRules,
  VALUE_ERROR_HELP,
  VALUE_RULES,
  valueErrorApplies,
  wrapInGroup,
  writeOutcome,
} from "./flow-rule-helpers";
import { ListTextarea } from "./flow-transform-editor";
import { isRecord } from "./product-state";
import "./flow-editors.css";

type Item = Record<string, unknown>;

const FIELD_LIST_ID = "ko-flow-rule-fields";

function Problems(props: { items: ReadonlyArray<string> }) {
  if (props.items.length === 0) return null;
  return <div class="ko-disabled-reason" role="status"><p>To fix:</p><ul>{props.items.map((item) => <li>{item}</li>)}</ul></div>;
}

/** One condition, or a group with the conditions inside it. `root` is the rule's whole condition. */
function ConditionEditor(props: { root: unknown; path: Path; onChange: (root: Item) => void }) {
  const { root, path, onChange } = props;
  const node = predicateAt(root, path);
  const kind = isRecord(node) ? conditionKind(node.op) : undefined;
  const replace = (next: Item) => onChange(replacePredicateAt(root, path, next));
  const nestable = canNest(path);
  const typeSelect = <label class="ko-config-field"><span>{path.length === 0 ? "Condition" : "Type"}</span>
    <select value={kind?.op ?? ""} onChange={(event) => replace(changePredicateOp(node, event.currentTarget.value))}>
      {kind === undefined && <option value="" disabled>Choose a condition</option>}
      {CONDITION_CATALOGUE.map((item) => {
        const blocked = item.input === "group" && !nestable;
        return <option value={item.op} disabled={blocked}>{blocked ? `${item.label} (too deep for another group)` : item.label}</option>;
      })}
    </select>
    {kind !== undefined && kind.input !== "group" && <small>{kind.help}</small>}
  </label>;

  if (kind === undefined || !isRecord(node)) {
    return <div class="ko-flow-condition ko-flow-condition--unknown">
      {typeSelect}
      <div class="ko-config-field"><span>Saved in a form this screen can't edit (kept as it is)</span><code class="ko-flow-raw">{JSON.stringify(node ?? null)}</code></div>
    </div>;
  }

  if (isGroup(node)) {
    const children = node.predicates;
    const groupAllowedInside = canAddGroupInside(path);
    return <div class="ko-flow-group">
      <div class="ko-flow-condition">{typeSelect}</div>
      <p class="ko-flow-muted">{kind.help}</p>
      <ol class="ko-flow-group__list">{children.map((_, index) => {
        const childPath = [...path, index];
        return <li class="ko-flow-group__item">
          <ConditionEditor root={root} path={childPath} onChange={onChange} />
          <div class="ko-flow-item-actions">
            <button class="ko-button ko-button--small" type="button" disabled={index === 0} aria-label={`Move condition ${index + 1} up`} onClick={() => onChange(movePredicateAt(root, childPath, -1))}>Up</button>
            <button class="ko-button ko-button--small" type="button" disabled={index === children.length - 1} aria-label={`Move condition ${index + 1} down`} onClick={() => onChange(movePredicateAt(root, childPath, 1))}>Down</button>
            <button class="ko-button ko-button--small" type="button" disabled={!canRemovePredicate(root, childPath)} aria-label={`Remove condition ${index + 1}`} onClick={() => onChange(removePredicateAt(root, childPath))}>Remove</button>
          </div>
        </li>;
      })}</ol>
      <div class="ko-button-row">
        <button class="ko-button ko-button--small" type="button" disabled={children.length >= RULE_LIMITS.maxGroupItems} onClick={() => onChange(addConditionToGroup(root, path))}>Add condition</button>
        <button class="ko-button ko-button--small" type="button" disabled={!groupAllowedInside || children.length >= RULE_LIMITS.maxGroupItems} onClick={() => onChange(addGroupToGroup(root, path))}>Add group</button>
      </div>
      {!groupAllowedInside && <p class="ko-disabled-reason">Groups can be nested at most {RULE_LIMITS.maxGroupLevel} deep, so only plain conditions can go here.</p>}
    </div>;
  }

  const values = listValues(node.values);
  return <div class="ko-flow-condition-block">
    <div class="ko-flow-condition">
      {typeSelect}
      {kind.input !== "none" && <label class="ko-config-field"><span>Field</span><input list={FIELD_LIST_ID} value={String(node.field ?? "")} maxLength={128} onInput={(event) => replace({ ...node, field: event.currentTarget.value })} /><small>A field from Map fields.</small></label>}
      {kind.input === "value" && kind.format === "date" && <label class="ko-config-field"><span>Date</span><input value={String(node.value ?? "")} placeholder="2026-11-03" maxLength={RULE_LIMITS.maxCompareText} onInput={(event) => replace({ ...node, value: event.currentTarget.value })} onBlur={(event) => {
        const tidy = canonicalDateText(event.currentTarget.value);
        if (tidy !== event.currentTarget.value) replace({ ...node, value: tidy });
      }} /></label>}
      {kind.input === "value" && kind.format === "number" && <label class="ko-config-field"><span>Number</span><input inputMode="decimal" value={String(node.value ?? "")} placeholder="12.50" maxLength={32} onInput={(event) => replace({ ...node, value: event.currentTarget.value })} /></label>}
      {kind.input === "value" && kind.format === "text" && <label class="ko-config-field"><span>Value</span><input value={String(node.value ?? "")} maxLength={RULE_LIMITS.maxCompareText} onInput={(event) => replace({ ...node, value: event.currentTarget.value })} /></label>}
      {kind.input === "range" && <>
        <label class="ko-config-field"><span>Lowest number</span><input inputMode="decimal" value={String(node.minimum ?? "")} placeholder="10" maxLength={32} onInput={(event) => replace({ ...node, minimum: event.currentTarget.value })} /></label>
        <label class="ko-config-field"><span>Highest number</span><input inputMode="decimal" value={String(node.maximum ?? "")} placeholder="100" maxLength={32} onInput={(event) => replace({ ...node, maximum: event.currentTarget.value })} /></label>
      </>}
    </div>
    {kind.input === "values" && <>
      <ListTextarea label="Values" help={`One per line, up to ${RULE_LIMITS.maxListValues}. Now ${values.length}.`} values={values} onChange={(next) => replace({ ...node, values: next })} />
      {values.length > SAFE_SIZES.listValues && <p class="ko-disabled-reason">{LONG_LIST_WARNING}</p>}
    </>}
    {path.length === 0 && kind.op !== "always" && <div class="ko-button-row">
      <button class="ko-button ko-button--small" type="button" onClick={() => onChange(wrapInGroup(root, path, "all"))}>Add another condition</button>
    </div>}
  </div>;
}

/** Status and value of one outcome: a rule's own, its "If the value can't be read" fallback, or the default. */
function OutcomeEditor(props: { draft: Item; setDraft: (draft: Item) => void; target: OutcomeTarget; label: string }) {
  const outcome = readOutcome(props.draft, props.target) ?? plainOutcome("invalid");
  const index = props.target.kind === "default" ? -1 : props.target.index;
  const status = String(outcome.status ?? "");
  const value = isRecord(outcome.value) ? outcome.value : {};
  const current = String(value.field ?? "");
  const selected = ruleValueSelected(props.draft, current);
  const options = <>
    {selected === PICK_AGAIN_VALUE && <option value={PICK_AGAIN_VALUE} disabled>{PICK_AGAIN_LABEL}</option>}
    {current === "" && <option value="" disabled>Choose a field</option>}
    {ruleValueOptions(props.draft, current).map((field) => <option value={field}>{destinationValueLabel(props.draft, field)}</option>)}
  </>;
  return <div class="ko-flow-condition">
    <label class="ko-config-field"><span>{props.label}</span><select value={status} onChange={(event) => props.setDraft(writeOutcome(props.draft, props.target, outcomeForStatus(event.currentTarget.value, outcome)))}>
      {!OUTCOME_STATUSES.some((item) => item.value === status) && <option value={status} disabled>Choose an outcome</option>}
      {OUTCOME_STATUSES.map((item) => <option value={item.value}>{item.label}</option>)}
    </select></label>
    {status === "qualified" && <label class="ko-config-field"><span>Value</span><select value={String(outcome.effective_value_rule ?? "")} onChange={(event) => props.setDraft(writeOutcome(props.draft, props.target, outcomeForValueRule(event.currentTarget.value, outcome)))}>
      {!VALUE_RULES.some((item) => item.value === outcome.effective_value_rule) && <option value={String(outcome.effective_value_rule ?? "")} disabled>Choose how the value is worked out</option>}
      {VALUE_RULES.map((item) => <option value={item.value}>{item.label}</option>)}
    </select></label>}
    {status === "qualified" && (value.kind === "field" || value.kind === "multiply") && <label class="ko-config-field"><span>Value field</span>
      {props.target.kind === "rule"
        ? <select value={selected} onChange={(event) => props.setDraft(applyRuleValueField(props.draft, index, event.currentTarget.value))}>{options}</select>
        : <select value={selected} onChange={(event) => props.setDraft(applyOutcomeValueField(props.draft, props.target, event.currentTarget.value))}>{options}</select>}
      <small>{VALUE_AMOUNT_NOTE}</small></label>}
    {status === "qualified" && value.kind === "multiply" && <label class="ko-config-field"><span>Multiply by</span><input inputMode="decimal" value={String(value.factor ?? "")} placeholder="0.5" maxLength={32} onInput={(event) => props.setDraft(writeOutcome(props.draft, props.target, setOutcomeNumber(outcome, "factor", event.currentTarget.value)))} /><small>{FACTOR_HELP}</small></label>}
    {status === "qualified" && value.kind === "fixed" && <label class="ko-config-field"><span>Fixed amount</span><input inputMode="decimal" value={String(value.amount ?? "")} placeholder="25.00" maxLength={32} onInput={(event) => props.setDraft(writeOutcome(props.draft, props.target, setOutcomeNumber(outcome, "amount", event.currentTarget.value)))} /><small>{FIXED_AMOUNT_HELP}</small></label>}
  </div>;
}

/**
 * The Flow's qualification rules: checked top to bottom, the first rule whose condition matches
 * decides the outcome; the default outcome is used when none matches.
 */
export function QualificationEditor(props: { draft: Item; setDraft: (draft: Item) => void }) {
  const rules = readRules(props.draft);
  const problems = validateRules(props.draft);
  return <section class="ko-wizard-card"><h4>Qualification rules</h4>
    <p>Rules are checked from top to bottom. The first rule whose condition is true decides whether a record is qualified (counts as a conversion), waiting, ignored or invalid, and what its value is. If no rule matches, the choice at the bottom is used.</p>
    <datalist id={FIELD_LIST_ID}>{ruleFieldOptions(props.draft).map((field) => <option value={field} />)}</datalist>
    {rules.ordered.map((rule, index) => {
      const fallbackOn = hasValueErrorOutcome(rule);
      return <fieldset class="ko-rule-card ko-flow-rule"><legend>Rule {index + 1}</legend>
        <div class="ko-flow-rule__bar">
          <label class="ko-config-field"><span>Rule name</span><input value={String(rule.id ?? "")} maxLength={128} onInput={(event) => props.setDraft(updateRule(props.draft, index, { id: event.currentTarget.value }))} /><small>Lowercase letters, numbers and _ . : - only. Each rule needs its own name.</small></label>
          <div class="ko-flow-item-actions">
            <button class="ko-button ko-button--small" type="button" disabled={index === 0} aria-label={`Move rule ${index + 1} up`} onClick={() => props.setDraft(moveRule(props.draft, index, -1))}>Move up</button>
            <button class="ko-button ko-button--small" type="button" disabled={index === rules.ordered.length - 1} aria-label={`Move rule ${index + 1} down`} onClick={() => props.setDraft(moveRule(props.draft, index, 1))}>Move down</button>
            <button class="ko-button ko-button--small" type="button" disabled={rules.ordered.length <= 1} onClick={() => props.setDraft(removeRule(props.draft, index))}>Remove rule</button>
          </div>
        </div>
        <div class="ko-flow-section"><h5>When</h5>
          <ConditionEditor root={rule.predicate} path={[]} onChange={(predicate) => props.setDraft(updateRule(props.draft, index, { predicate }))} />
        </div>
        <div class="ko-flow-section"><h5>Then</h5>
          <OutcomeEditor draft={props.draft} setDraft={props.setDraft} target={{ kind: "rule", index }} label="Outcome" />
        </div>
        {(valueErrorApplies(rule) || fallbackOn) && <div class="ko-flow-section">
          <label class="ko-checkbox"><input type="checkbox" checked={fallbackOn} onChange={(event) => props.setDraft(updateRule(props.draft, index, setValueErrorOutcome(rule, event.currentTarget.checked)))} /><span>If the value can't be read, use a different outcome{" "}<small>{VALUE_ERROR_HELP}</small></span></label>
          {fallbackOn && <OutcomeEditor draft={props.draft} setDraft={props.setDraft} target={{ kind: "fallback", index }} label="Outcome when the value can't be read" />}
        </div>}
        <Problems items={problems.byRule[index] ?? []} />
      </fieldset>;
    })}
    <div class="ko-button-row">
      <button class="ko-button ko-button--small" type="button" disabled={rules.ordered.length >= RULE_LIMITS.maxRules} onClick={() => props.setDraft(addRule(props.draft))}>Add rule</button>
      {rules.ordered.length >= RULE_LIMITS.maxRules && <small class="ko-disabled-reason">A Flow can have at most {RULE_LIMITS.maxRules} rules.</small>}
    </div>
    <fieldset class="ko-rule-card ko-flow-rule"><legend>When no rule matches</legend>
      <OutcomeEditor draft={props.draft} setDraft={props.setDraft} target={{ kind: "default" }} label="Outcome" />
      <Problems items={problems.defaultOutcome} />
    </fieldset>
    <Problems items={problems.overall} />
  </section>;
}
