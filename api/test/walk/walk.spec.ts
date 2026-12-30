import { FUNNEL, SEC } from "../helpers/dyn-look-s6-apply";
import { collect } from "./runner";
import { it } from "vitest";
import { server, labels, subjects, urls, type Walk } from "./server";

it("editor walk", async () => {
  if (process.env.WALK_GROUP === "server") {
    for (const walk of Object.keys(subjects) as Walk[]) {
      const app = await server(walk);
      try {
        console.log(walk, "seed", app.setup.status, app.setup.status === 200 ? "" : JSON.stringify(app.setup.json).slice(0, 300));
        for (const node of app.content_json.components.slice(0, -1)) {
          const role = node.type === "TextBlock" ? "helper_text" : walk === "c" ? "answer_text" : "answer_card";
          const partIndex = app.content_json.components.filter(n => n.type === node.type).indexOf(node);
          const response = await app.request(new URL("/api/admin/leadgen/looks/plan", urls.section).href, {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ scope: "part", targetId: SEC.a, funnelId: FUNNEL, role, draft: app.content_json,
              part: { partType: node.type, partIndex, questionId: node.question_id } }),
          });
          const data = await response.json() as { engine?: string; values?: object };
          console.log(walk, node.type, role, response.status, data.engine, data.values);
        }
        for (const [name, url] of Object.entries(urls)) {
          if (walk !== "e" && (name === "developer" || name === "funnel")) continue;
          const response = await app.request(url);
          const html = await response.text();
          console.log(walk, name, response.status, html.length, subjects[walk].map(p => html.includes(labels[p])));
          if (!response.ok) throw Error(name + " " + response.status + " " + html.slice(0, 160));
        }
      } finally { app.close(); }
    }
    return;
  }
  await collect(process.env.WALK_GROUP ?? "", process.env.WALK_OUTPUT ?? "");
});
