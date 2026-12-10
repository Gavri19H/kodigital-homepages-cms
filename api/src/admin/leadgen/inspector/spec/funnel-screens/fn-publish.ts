import { collector, screen } from "./shared";

export const entry = "fn-publish";
const publish = screen(entry);
const { bindings, pendingReasons, bind } = collector();

function publishRow(tab: string, label: string, use: string) {
  bind({ kind: "widget", widget: "publish", config: { use }, owns: [], covers: publish(tab, label) });
}
publishRow("Sites", "insurissimo.com", "sites");
publishRow("Sites", "Address", "address");
publishRow("Sites", "Visitors open", "visitors");
publishRow("Sites", "Save", "actions");
publishRow("Per site", "Analytics ID for this funnel on this site", "analytics");
publishRow("Per site", "Branding read from the site", "branding");
publishRow("Per site", "Open site settings ›", "site-settings");
publishRow("Live funnel", "Then", "then");
publishRow("Status", "Check", "check");
publishRow("Status", "Funnel status", "status");

export { bindings, pendingReasons };
