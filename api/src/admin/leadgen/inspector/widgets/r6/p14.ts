import { ACCOUNT_CSS } from "../../../../../public/leadgen/dynamic/r6-p14/studio-browser.mjs";
import { inspectorWidgets, registerInspectorWidget, widgetServerHtml } from "../../adapter";
import { IDS } from "./p14-ids";
// FULL-INT2: the P14 browser functions are embedded as ES5-token sources generated from their TypeScript
// (scripts/inspector/build-p14-es5.ts); the inspector's inline script allows no const / let / arrows / async.
import { P14_ES5 } from "./p14-es5.generated";

registerInspectorWidget({ id: IDS[0], lane: "9a", owns: ["content.components"], source: {
  kind: "script", html: () => "", script: `${P14_ES5.installForm}(window.__LG_INSPECTOR__, ${P14_ES5.registrationParts});`,
} });

registerInspectorWidget({ id: IDS[1], lane: "9a", owns: ["dyn.create_account"], source: {
  kind: "script", html: () => "", script: `
    var resolveAccount = ${P14_ES5.registrationParts};
    ${P14_ES5.installSettings}(window.__LG_INSPECTOR__, resolveAccount, ${P14_ES5.validateAccountSettings});
    Promise.resolve().then(function () { ${P14_ES5.installCanvas}(window.__LG_INSPECTOR__, resolveAccount,
      ${P14_ES5.drawAccount}, ${JSON.stringify(ACCOUNT_CSS)}, ${P14_ES5.accountWidthCss}); });`,
} });

registerInspectorWidget({ id: IDS[2], lane: "9a", owns: ["report_name", "show_when"], source: {
  kind: "script", html: () => widgetServerHtml(inspectorWidgets().find(def => def.id === "flow-screen")!),
  script: `${P14_ES5.installFlow}(window.__LG_INSPECTOR__, widgets["flow-screen"]);`,
} });
