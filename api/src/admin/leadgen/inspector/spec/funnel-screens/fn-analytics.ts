import { collector, screen } from "./shared";

export const entry = "fn-analytics";
const analytics = screen(entry);
const { bindings, pendingReasons } = collector();

bindings[analytics("Views", "Open")[0]!] = { kind: "link", to: "#tab=analytics" };
bindings[analytics("Views", "Period")[0]!] = { kind: "link", to: "/admin/leadgen/quotes?range=30d" };
bindings[analytics("Views", "Also")[0]!] = { kind: "link", to: "/admin/reporting" };

export { bindings, pendingReasons };
