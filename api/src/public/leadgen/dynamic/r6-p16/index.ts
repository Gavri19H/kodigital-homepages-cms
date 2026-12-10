import { registerDynAdminPage } from "../../../../admin/leadgen/dynamic/slots";
import { registerDynAdminRoute } from "../registry";

export function register(): void {
  registerDynAdminRoute({
    lane: "r6-p16", method: "PATCH", path: "r6-p16/quotes/:quote/connectors/:connector",
    handler: async c => (await import("./connector-field")).saveConnectorField(c),
    publicChange: { quoteId: async c => c.get("p16SavedQuoteId") ?? null },
  });
  registerDynAdminPage({
    lane: "r6-p16", path: "r6-p16/:screen", title: "Funnel offer tools",
    render: async c => (await import("./page")).editorPage(c),
  });
}
