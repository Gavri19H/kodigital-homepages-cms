import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { buildSync } from "esbuild";
import { beforeAll, expect, it, vi } from "vitest";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { PHONE_MAX } from "../src/public/leadgen/dynamic/l2/shared/choice-look-css";
import { multiCss } from "../src/public/leadgen/dynamic/r6-p02/multi-css";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(ensureDynamicRegistered);

// Snapshot 3, section 14. This field really has two false/false rows.
const fixture: LeadgenComponentNode = {
  question_id: "q_mruk20kn_l4q4", type: "ButtonAnswerGroup", internal_field: "field_mruk20kn_l4q4",
  required: false, answer_type: "enum", design_overrides: { columns: 1 },
  choices: [
    { label: "Yes", value: "true", analytics_id: "true" },
    { label: "No", value: "false", analytics_id: "false" },
    { label: "Opening one soon", value: "false", analytics_id: "false" },
  ],
};
const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
function realPart(): LeadgenComponentNode {
  if (!existsSync(snapshot)) return structuredClone(fixture);
  const row = JSON.parse(readFileSync(snapshot, "utf8")).find((s: { id: number }) => s.id === 14);
  return JSON.parse(row.content_json).components.find((p: LeadgenComponentNode) => p.question_id === fixture.question_id);
}

function bundle(file: string, format: "iife" | "cjs") {
  const entry = new URL("../src/public/leadgen/dynamic/" + file, import.meta.url);
  return buildSync({ entryPoints: [fileURLToPath(entry)], bundle: true, format, write: false, logLevel: "silent" }).outputFiles[0]!.text;
}
const shuffleModule = bundle("l2/client/only-this.ts", "cjs");
const scripts = {
  media: bundle("r6-p02/client/pack-answers.ts", "iife"),
  marker: bundle("r6-p02/client/pack-multi.ts", "iife"),
};
type Pack = { boot?(engine: unknown): void; decorateComponent(component: object, host: MiniNode): void };

const cases = (["media", "marker"] as const).flatMap(kind =>
  (["fixed", "shuffled", "shuffled-blocked", "late", "late-same", "late-blocked"] as const).map(order => ({kind, order})));
it.each(cases)("keeps $kind on the original row in $order order", ({kind, order}) => {
  const node = realPart();
  const [, no, opening] = node.choices!;
  expect([no!.value, no!.analytics_id]).toEqual([opening!.value, opening!.analytics_id]);
  const late = order.startsWith("late");
  const blocked = order.endsWith("blocked");
  const sameLabel = order === "shuffled-blocked" || order === "late-same";
  if (sameLabel) opening!.label = no!.label;
  const dyn: Record<string, unknown> = { answer_order: { order: order === "fixed" ? "as_listed" : "shuffled" } };
  if (kind === "media") {
    dyn.hidden_answer_media = { rows: [{ value: "false", analytics_id: "false", occurrence: 1, item: { kind: "emoji", emoji: "⭐" } }] };
  } else {
    node.type = "MultiChoiceCardGroup";
    opening!.style = { selected_marker: "wash" };
    dyn.multi_style = { picked_look: "outline" };
  }
  node.props = { ...node.props, dyn };
  const projected = projectSectionComponents([node])[0]!;
  const doc = miniDocument("<html><head></head><body>" + renderComponent(node, defaultFunnelDesign) + "</body></html>");
  doc.readyState = late ? "complete" : "interactive";
  const host = doc.querySelector("[data-question-id]")!;
  const answers = host.querySelectorAll("button[data-lg-choice]");
  const [yesButton, noButton, openingButton] = answers;
  Object.assign(doc.head!, { append: (child: MiniNode) => doc.head!.appendChild(child) });
  Object.assign(host, { prepend: (...children: MiniNode[]) => children.forEach(child => host.appendChild(child)) });
  for (const button of answers) {
    Object.assign(button.style, { getPropertyValue: () => "", setProperty() {} });
    Object.assign(button, {
      toggleAttribute(key: string, on: boolean) { if (on) button.setAttribute(key, ""); else button.removeAttribute(key); },
      insertAdjacentHTML(position: string, html: string) {
        expect(position).toBe("afterbegin");
        const old = [...button.childNodes];
        button.appendChild(parseHtml(html).children[0]!);
        old.forEach(child => button.appendChild(child));
      },
    });
  }
  let decorate: Pack | undefined;
  const storage = { getItem() { if (blocked) throw Error("storage denied"); return "[0,2,1]"; },
    setItem() { if (blocked) throw Error("storage denied"); } };
  const win = { sessionStorage: storage, __LG_DYN__: { register(_name: string, hooks: Pack) { decorate = hooks; } } };
  const context = { window: win, document: doc, Math: Object.assign(Object.create(Math), { random: () => 0.5 }) };
  const mod = { exports: {} as { hooks: Pack } };
  runInNewContext(shuffleModule, { ...context, module: mod, exports: mod.exports });
  const engine = { config: { funnel_variant_id: "lgn_test" } };
  if (!late) runInNewContext(scripts[kind], context);
  mod.exports.hooks.boot!(engine);
  mod.exports.hooks.decorateComponent(projected, host);
  if (order !== "fixed") expect(host.querySelectorAll("button[data-lg-choice]").map(b => answers.indexOf(b))).toEqual([0, 2, 1]);
  if (late) runInNewContext(scripts[kind], context);
  decorate!.boot?.(engine);
  decorate!.decorateComponent(projected, host);
  const flag = kind === "media" ? "data-p02-media-hidden" : "data-multi-own-marker";
  expect([yesButton, noButton, openingButton].map(b => b!.hasAttribute(flag)), order).toEqual([false, false, true]);
  if (kind === "media") expect(openingButton!.querySelector("[data-p02-answer-art]")!.textContent).toBe("⭐");
});

it("stacks Buttons on desktop and preserves the independent phone columns", () => {
  const node = realPart();
  node.type = "MultiChoiceCardGroup";
  delete node.design_overrides;
  node.props = { dyn: { multi_style: { buttons: true }, choice_look: { phone_cols: 2 } } };
  const html = renderComponent(node, defaultFunnelDesign);
  expect(html).toContain('data-multi-buttons="stack"');
  expect(html).toContain('data-l2-phone-cols="2"');
  expect(multiCss).toMatch(/\[data-multi-buttons="stack"\]\.lg-card-grid\{display:flex;flex-direction:column\}/);
  expect(multiCss.replace(/\s/g, "")).toContain('@media(max-width:' + PHONE_MAX + '){[data-multi-buttons="stack"].lg-card-grid[data-l2-phone-cols]{display:grid}');
});
