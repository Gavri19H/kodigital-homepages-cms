import { beforeAll } from "vitest";
import { setup } from "./helpers/dyn-look-check7-pages";
import { check7Suite } from "./helpers/dyn-look-check7-suite";

// T81 measures frame text and disclosure placement. The baseline can use either
// funnel, but frame saves always redraw the one containing every part.
beforeAll(async () => {
  if (process.env.LOOKS_CHECK7_ROLES) return; // filtered runs use the main suite
  const h = await setup();
  const every = h.everyPart!;
  const { free_text } = JSON.parse(String(every.funnel.frame_config_json));
  for (const { funnel, input } of [h, every]) {
    const frame = JSON.parse(String(funnel.frame_config_json));
    const config = JSON.stringify({
      ...frame,
      free_text: free_text.map((note: object) => ({ ...note, align: "center" })),
      disclosure: { enabled: true, location: "header", link_label: "Terms", text: "Sample terms" },
    });
    funnel.frame_config_json = input.funnel.frame_config_json = config;
    h.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(config, funnel.id);
  }
});

check7Suite("legal");
