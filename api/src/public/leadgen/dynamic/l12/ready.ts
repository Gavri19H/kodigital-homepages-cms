import {
  registerDynReadyVariable, registerDynVariableSource, type DynReadyVariable, type DynVariableSource,
} from "../registry";
import { CLICK_ID_PARAMS } from "../shared/attribution";
import { readL12Settings } from "./area";

const adGroup = "Ad tracking";
const adFields = ["source", "medium", "campaign", "content", "term"];
const clickLabels: Record<(typeof CLICK_ID_PARAMS)[number], string> = {
  fbclid: "Facebook click id",
  gclid: "Google click id",
  ttclid: "TikTok click id",
  aleid: "AppLovin click id (aleid)",
  alart: "AppLovin click id (alart)",
};

function ready(id: string, label: string, group: string, valueType: DynReadyVariable["valueType"] = "text"): DynReadyVariable {
  return { lane: "l12", id: `ready:${id}`, label, group, valueType };
}

export const L12_READY_VARIABLES: DynReadyVariable[] = [
  ...adFields.map(field => ready(`ad_first_${field}`, `First ad ${field}`, adGroup)),
  ...adFields.map(field => ready(`ad_latest_${field}`, `Latest ad ${field}`, adGroup)),
  ...CLICK_ID_PARAMS.map(param => ready(`click_${param}`, clickLabels[param], adGroup)),
  ready("fbp", "Facebook browser id", adGroup),
  ready("fbc", "Facebook click cookie", adGroup),
  ready("visitor_id", "Visitor id", "Visit"),
  ready("test_visit", "Test visit (not verified)", "Visit", "bool"),
  ready("link_discount_code", "Discount code from the link", "Visit"),
  ready("link_referral_code", "Referral code from the link", "Visit"),
];

export const l12VariableSource: DynVariableSource = {
  lane: "l12",
  async list({ db, quoteId }) {
    const { ads } = await readL12Settings(db, quoteId);
    return (ads?.extra_click_ids ?? []).map(param => ({
      id: `ready:click_${param.toLowerCase()}`,
      group: adGroup,
      label: `Click id: ${param}`,
      valueType: "text",
    }));
  },
};

export function registerL12Ready(): void {
  for (const variable of L12_READY_VARIABLES) registerDynReadyVariable(variable);
  registerDynVariableSource(l12VariableSource);
}
