import { openCatalogue } from "./catalogue-store";
import { visitor } from "./catalogue-page";
import type { Data } from "./catalogue-edits";

// Accept the nodes produced by the real Studio callbacks. Only the admin
// read-back is allowed to supply components to the public renderer.
export async function savedParts(components: unknown[]) {
  const db = await openCatalogue();
  try {
    const saved = await db.save("section", { content: { components }, display_mode: "screen" }, "content");
    const rendered = visitor("section",saved);
    return { html: rendered.html, nodes: (rendered.data as Data).components as Data[] };
  } finally { db.close(); }
}
