import { CONNECTORS_SCRIPT, V2_CONNECTORS_SCRIPT } from "../../../../admin/leadgen/dynamic/l11/connectors-ui";
import { PLAN_SCRIPT, V2_PLAN_SCRIPT } from "../../../../admin/leadgen/dynamic/l11/plan-script";
import { renderPlanMount } from "../../../../admin/leadgen/dynamic/l11/plan-ui";
import { ROUTES } from "../../../../admin/leadgen/dynamic/l11/routes";
import { renderConnectorsPanel } from "../../../../admin/leadgen/dynamic/l11/tab";
import { registerDynQuoteTab } from "../../../../admin/leadgen/dynamic/slots";
import { CLASSIC_VAR_PICKER_SCRIPT, VAR_PICKER_SCRIPT } from "../../../../admin/leadgen/dynamic/var-picker";
import {
  registerDynAdminRoute, registerDynCloneStep, registerDynPublicRoute, registerDynQuoteArea, registerDynReadyVariable,
  registerDynRuleFieldProvider, registerDynScheduledTask, registerDynServerRuleEvaluator,
} from "../registry";
import { L11_CLONE_STEP } from "./server/clone";
import { L11_READY } from "./server/ready";
import { RETRY_TASK } from "./server/retry";
import type { ConnectorsArea } from "./shared/model";
import { projectConnectorsArea } from "./shared/project";
import { validateConnectorsForSave } from "./shared/validate";

export function register(): void {
  registerDynCloneStep(L11_CLONE_STEP);
  registerDynQuoteArea({
    lane: "l11", area: "connectors", packs: ["l1", "l11", "l11-pixels", "l11-account"],
    validate: validateConnectorsForSave,
    project: value => projectConnectorsArea(value as ConnectorsArea),
  });
  registerDynQuoteTab({
    lane: "l11", key: "connectors", label: "Connectors",
    render: ctx => renderConnectorsPanel(ctx, { planHtml: renderPlanMount() }),
    classicScript: [CONNECTORS_SCRIPT, PLAN_SCRIPT, CLASSIC_VAR_PICKER_SCRIPT].join("\n;\n"),
    script: [V2_CONNECTORS_SCRIPT, V2_PLAN_SCRIPT, VAR_PICKER_SCRIPT].join("\n;\n"),
  });
  registerDynPublicRoute({
    lane: "l11", method: "POST", path: "events",
    handler: async c => (await import("./server/events")).eventsHandler(c),
  });
  for (const route of ROUTES) registerDynAdminRoute(route);
  registerDynScheduledTask(RETRY_TASK);
  for (const variable of L11_READY) registerDynReadyVariable(variable);
  registerDynRuleFieldProvider({
    lane: "l11",
    fields: async () => [{
      internal_field: "dyn:l11:already_customer", label: "Email is already a customer", group: "visitor",
      choices: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }],
    }],
  });
  registerDynServerRuleEvaluator({ lane: "l11", prefix: "dyn:l11:", value: () => undefined });
}
