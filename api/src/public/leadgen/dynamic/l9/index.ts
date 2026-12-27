import { CHECKOUT_THEME_INSPECTOR_SCRIPT, checkoutInspector } from "../../../../admin/leadgen/dynamic/l9/inspector";
import { checkoutThemeTab } from "../../../../admin/leadgen/dynamic/l9/theme-tab";
import { registerDynInspectorGroup, registerDynLibraryTile, registerDynThemeTab } from "../../../../admin/leadgen/dynamic/slots";
import { VAR_PICKER_SCRIPT } from "../../../../admin/leadgen/dynamic/var-picker";
import { COMPONENT_CATALOG } from "../../components/registry";
import {
  registerDynComponent, registerDynReadyVariable, registerDynRuleFieldProvider, registerDynServerRuleEvaluator, registerDynThemeGroup,
} from "../registry";
import { CHECKOUT_DEFAULTS, projectCheckout, renderCheckoutSkeleton, validateCheckout } from "./model";
import { checkoutPickerExamples, checkoutPickerExamplesById, checkoutReadyVariables, checkoutRuleEvaluator, checkoutRuleFields } from "./rules";
import { checkoutThemeGroup } from "./theme";

export function register(): void {
  const { category, scope, tokenSlots } = COMPONENT_CATALOG.TextBlock;
  registerDynComponent({
    lane: "l9",
    type: "Checkout",
    catalog: { category, scope, produces: "", tokenSlots },
    validate: validateCheckout,
    project(node) {
      const { props } = projectCheckout(node);
      if (props.timed_list && props.timed_list.timer === undefined) delete props.timed_list;
      return { props, ...(node.conditional !== undefined && { conditional: node.conditional }) };
    },
    renderServer: renderCheckoutSkeleton,
    packs: ["l9-memory", "l9-guards", "l9-layout", "l9-payment", "l9", "l9-onetap", "l10"],
  });
  registerDynLibraryTile({
    lane: "l9",
    dataName: "checkout",
    label: "Checkout",
    defaultType: "Checkout",
    svg: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M6 15h4"/></svg>',
    defaultProps: {
      ...CHECKOUT_DEFAULTS,
      show: { plans: true, summary: false, payment: true, guarantee: false },
    },
  });
  const pickerScript = VAR_PICKER_SCRIPT.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  // X5: the full editor's script (v2Script) finds rows by id; the classic Studio keeps its bytes.
  registerDynInspectorGroup({ ...checkoutInspector, script: checkoutInspector.script + "\n" + checkoutPickerExamples + "\n" + pickerScript,
    ...(checkoutInspector.v2Script !== undefined && { v2Script: checkoutInspector.v2Script + "\n" + checkoutPickerExamplesById + "\n" + pickerScript }) });
  registerDynThemeGroup(checkoutThemeGroup);
  registerDynThemeTab({ ...checkoutThemeTab, script: CHECKOUT_THEME_INSPECTOR_SCRIPT });
  registerDynRuleFieldProvider(checkoutRuleFields);
  registerDynServerRuleEvaluator(checkoutRuleEvaluator);
  for (const variable of checkoutReadyVariables) registerDynReadyVariable(variable);
}
