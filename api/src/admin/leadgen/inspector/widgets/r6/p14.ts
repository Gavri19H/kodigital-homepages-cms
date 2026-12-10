import { embedFn } from "../../../embed-fn";
import { registrationParts } from "../../../../../public/leadgen/dynamic/r6-p14/form";
import { ACCOUNT_CSS, drawAccount, installForm, installSettings, installCanvas, installFlow }
  from "../../../../../public/leadgen/dynamic/r6-p14/studio-browser.mjs";
import { validateAccountSettings } from "../../../../../public/leadgen/dynamic/r6-p14/settings";
import { inspectorWidgets, registerInspectorWidget, widgetServerHtml } from "../../adapter";
import { IDS } from "./p14-ids";

registerInspectorWidget({ id: IDS[0], lane: "9a", owns: ["content.components"], source: {
  kind: "script", html: () => "", script: `${embedFn(installForm)}(window.__LG_INSPECTOR__, ${embedFn(registrationParts)});`,
} });

registerInspectorWidget({ id: IDS[1], lane: "9a", owns: ["dyn.create_account"], source: {
  kind: "script", html: () => "", script: `
    const resolveAccount = ${embedFn(registrationParts)};
    ${embedFn(installSettings)}(window.__LG_INSPECTOR__, resolveAccount, ${embedFn(validateAccountSettings)});
    Promise.resolve().then(() => ${embedFn(installCanvas)}(window.__LG_INSPECTOR__, resolveAccount,
      ${embedFn(drawAccount)}, ${JSON.stringify(ACCOUNT_CSS)}));`,
} });

registerInspectorWidget({ id: IDS[2], lane: "9a", owns: ["report_name", "show_when"], source: {
  kind: "script", html: () => widgetServerHtml(inspectorWidgets().find(def => def.id === "flow-screen")!),
  script: `${embedFn(installFlow)}(window.__LG_INSPECTOR__, widgets["flow-screen"]);`,
} });
