// S6 "Copy look from a page" panel (CONTRACT F3). Owner: "the editor imports it → proposes theme rules first, then
// exceptions only where a card breaks a rule → before/after comparison → nothing saved until Save".
// The Studio module's script runs in a node:vm context with a small fake DOM and a fake fetch that records every
// call and answers the plan and preview routes with fixed synthetic replies. Synthetic proposal: made-up words only.
//
// Planted cases (each must turn a test red when its rule is broken):
//   P1 (test 1) an autosave on preview (a PATCH /sections/:id after After) turns test 1 red.
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { copyLookModule } from "../src/admin/leadgen/looks-copy/studio";
import { validateProposalV1 } from "../src/admin/leadgen/looks-copy/proposal-schema";
import type { LookShape, ProposalV1 } from "../src/admin/leadgen/looks-copy/types";
import { SECTION_CHANGED_MESSAGE } from "../src/admin/leadgen/section-revision";
import type { LookSaveRequest } from "../src/public/leadgen/look/save";
import { LOOK_SHAPE } from "../src/public/leadgen/look/shape";
import { fakeDocument, having, one, walk, type FakeNode } from "./helpers/dyn-look-s6-dom";

type Obj = Record<string, unknown>;
type Call = { method: string; url: string; body: Obj | undefined };
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const SECTION = "sec-alpha";

const proposal = (): ProposalV1 => ({
  version: 1, funnel: "made-up-folder",
  theme: { answer_card: { "box.fill.colour": "#ABCDEF", "box.corners.all": 8 } },
  parts: [
    { card: "card-two", section: SECTION, partType: "ButtonAnswerGroup", partIndex: 1, role: "answer_card",
      key: "box.border.colour", value: "#123456" },
    { card: "card-nine", section: "sec-other", partType: "ButtonAnswerGroup", partIndex: 0, role: "answer_card",
      key: "box.border.colour", value: "#654321" },
  ],
  unmapped: [],
  counts: { rules: 2, exceptions: 2, themeKeys: 2, partKeys: 2, unmapped: 0 },
});
const content = () => ({ components: [
  { type: "ButtonAnswerGroup", props: { title: "Pick one" } },
  { type: "Columns", children: [{ type: "ButtonAnswerGroup", props: { title: "Pick another" }, look: { answer_card: { "box.corners.all": 2 } } }] },
] });

function reply(body: unknown, status = 200) {
  return { ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body };
}
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };

const planUrl = "/api/admin/leadgen/looks/plan";
const plans: { body: Obj; requests: LookSaveRequest[] }[] = [
  {
    body: { scope: "funnel", targetId: "fun-alpha", role: "answer_card", changes: { "box.corners.all": 8 } },
    requests: [
      { method: "PUT", url: "/api/admin/leadgen/funnels/fun-alpha/theme", body: { looks: { answer_card: { "box.corners.all": 8 } } } },
      { method: "PUT", url: "/api/admin/leadgen/funnels/fun-alpha/frame", body: { frame_config_json: { header: {} } } },
    ],
  },
  ...proposal().parts.map(({ section, partType, partIndex, role, key, value }) => ({
    body: { scope: "part", targetId: section, funnelId: "fun-alpha", part: { partType, partIndex }, role, changes: { [key]: value } },
    requests: [{
      method: "PATCH" as const, url: "/api/admin/leadgen/sections/" + section, headers: { "If-Match": "rev-" + section },
      body: { content_json: { components: [{ type: partType, look: { [role]: { [key]: value } } }] } },
    }],
  })),
];

function mountPanel(conflict?: 409 | 412) {
  const calls: Call[] = [];
  let nextPlan = 0;
  const fetch = async (url: string, init?: { method?: string; body?: string }) => {
    const body = init?.body ? (JSON.parse(init.body) as Obj) : undefined;
    calls.push({ ...init, method: (init?.method ?? "GET").toUpperCase(), url, body });
    if (url === "/api/admin/leadgen/looks/plan") {
      if (body?.changes) return reply({ requests: plans[nextPlan++]?.requests });
      const role = String(body?.role);
      return reply({ scope: "funnel", targetId: body?.targetId, engine: "dyn", role, model: lookPanelRole(role),
        values: { "box.fill.colour": "#ABCDEF", "box.corners.all": 4 } });
    }
    if (url === "/api/admin/leadgen/sections/preview") {
      return reply({ preview: { css: ".made-up{}", desktop: "<p>drawn</p>", mobile: "<p>drawn</p>" } });
    }
    if (init?.method === "PATCH" && conflict) return reply({ error: SECTION_CHANGED_MESSAGE }, conflict);
    if (init?.method === "PATCH" || init?.method === "PUT") return reply({});
    return reply({ error: "Not Found" }, 404);
  };
  const registered: Record<string, { mount(root: unknown, studio: unknown): void }> = {};
  const doc = fakeDocument();
  const window = { fetch, __LG_INSPECTOR__: {
    module: (key: string, impl: never) => { registered[key] = impl; },
    funnelContext: async () => ({ public_id: "fun-alpha" }),
  } };
  runInNewContext(copyLookModule.script, { window, document: doc, console });
  expect(Object.keys(registered)).toEqual(["copy-look"]);
  const root = doc.createElement("div");
  const studio = { state: () => ({ public_id: SECTION, content: content() }), draftSection: () => ({ content: content() }) };
  registered["copy-look"]!.mount(root, studio);
  return { root, calls };
}
async function load(root: FakeNode, file: unknown) {
  const input = one(root, "data-copy-file") as FakeNode & { files: unknown[] };
  input.files = [{ name: "proposal.json", text: async () => (typeof file === "string" ? file : JSON.stringify(file)) }];
  input.fire("change");
  await settle();
}
const textOf = (n: FakeNode): string => n.textContent + n.children.map(textOf).join("");

describe("dyn-look-s6-copy: copy look from a page", () => {
  it("1. loading + preview stores nothing (0 PATCH/PUT)", async () => {
    // The synthetic proposal is one the server-side validator accepts.
    expect(validateProposalV1(proposal(), LOOK_SHAPE as unknown as LookShape)).toEqual([]);
    const { root, calls } = mountPanel();

    // The runner command for the two addresses; the panel never fetches the address itself.
    const ref = one(root, "data-copy-reference");
    ref.value = "https://made-up.example/quiz";
    ref.fire("input");
    const ours = one(root, "data-copy-ours");
    ours.value = "https://ours.example/quiz";
    ours.fire("input");
    expect(one(root, "data-copy-command").textContent)
      .toBe("npm run looks:copy -- --reference 'https://made-up.example/quiz' --ours 'https://ours.example/quiz' --out looks-copy-out --hosts <hosts file>");

    // A version 2 file is refused in plain words, before any call.
    await load(root, { ...proposal(), version: 2 });
    expect(one(root, "data-copy-message").textContent).toMatch(/version 1/);
    expect(having(root, "data-copy-rule")).toHaveLength(0);
    expect(calls).toEqual([]);

    await load(root, proposal());
    expect(one(root, "data-copy-message").hidden).toBe(true);
    // Rules first (theme), then exceptions, each with its plain words.
    const rows = walk(root).filter((n) => n.hasAttribute("data-copy-rule") || n.hasAttribute("data-copy-exception"));
    expect(rows.map((n) => (n.hasAttribute("data-copy-rule") ? "rule" : "exception"))).toEqual(["rule", "rule", "exception", "exception"]);
    expect(rows.map((n) => n.getAttribute("data-copy-rule") ?? n.getAttribute("data-copy-exception")))
      .toEqual(["answer_card box.fill.colour", "answer_card box.corners.all", "answer_card box.border.colour", "answer_card box.border.colour"]);
    expect(rows.slice(0, 2).map((n) => one(n, "data-copy-compare").textContent)).toEqual(["same", "change"]);
    expect(textOf(rows[2]!)).toContain("card-two");
    expect(one(root, "data-copy-theme-note").textContent).toMatch(/theme/i);

    one(root, "data-copy-preview", "after").fire("click");
    await settle();
    one(root, "data-copy-preview", "before").fire("click");
    await settle();

    const previews = calls.filter((c) => c.url === "/api/admin/leadgen/sections/preview");
    expect(previews.length).toBeGreaterThanOrEqual(2);
    const after = previews.find((c) => JSON.stringify(c.body).includes("#123456"))!;
    expect(after.body).toMatchObject({ engine: "dyn" });
    const want = content() as { components: Obj[] };
    ((want.components[1]!["children"] as Obj[])[0]!)["look"] = { answer_card: { "box.corners.all": 2, "box.border.colour": "#123456" } };
    expect(after.body!["content_json"]).toEqual(want);
    // Another section's exception never reaches this preview; Before draws the section as it is.
    expect(JSON.stringify(previews.map((c) => c.body))).not.toContain("#654321");
    expect(previews.at(-1)!.body!["content_json"]).toEqual(content());

    // Nothing is stored: only the read-only plan and preview routes are called.
    expect(calls.filter((c) => ["PATCH", "PUT", "DELETE"].includes(c.method))).toEqual([]);
    expect([...new Set(calls.map((c) => `${c.method} ${c.url}`))].sort())
      .toEqual(["POST /api/admin/leadgen/looks/plan", "POST /api/admin/leadgen/sections/preview"]);
    expect(clone(calls.filter((c) => c.url.endsWith("/looks/plan")).map((c) => c.body)))
      .toEqual([{ scope: "funnel", targetId: "fun-alpha", role: "answer_card" }]);
  });

  it("2. lists all theme rules in file order before any exceptions", async () => {
    const { root, calls } = mountPanel();
    const p = proposal();
    p.theme = { answer_text: { "text.size": 18 }, ...p.theme };
    await load(root, p);
    expect(walk(root).filter(n => n.tagName === "LI").map(n => n.getAttribute("data-copy-rule") ?? "exception"))
      .toEqual(["answer_text text.size", "answer_card box.fill.colour", "answer_card box.corners.all", "exception", "exception"]);
    expect(calls.map(c => [c.method, c.url, c.body?.changes])).toEqual([
      ["POST", planUrl, undefined], ["POST", planUrl, undefined], ["POST", "/api/admin/leadgen/sections/preview", undefined],
    ]);
  });

  it("3. plans each change in display order and sends exactly its requests before planning the next", async () => {
    const { root, calls } = mountPanel();
    await load(root, proposal());
    const before = calls.length;
    one(root, "data-copy-save").fire("click");
    await settle();
    const headers = { Accept: "application/json", "Content-Type": "application/json" };
    expect(calls.slice(before)).toEqual(plans.flatMap(({ body, requests }) => [
      { method: "POST", url: planUrl, body, credentials: "same-origin", headers },
      ...requests.map(r => ({ ...r, credentials: "same-origin", headers: { ...headers, ...r.headers } })),
    ]));
    expect(one(root, "data-copy-status").textContent).toBe("Saved — re-measure with the copy tool");
  });

  it("4. reports a refused revision and stops before the next exception", async () => {
    for (const conflict of [409, 412] as const) {
      const { root, calls } = mountPanel(conflict);
      await load(root, proposal());
      const before = calls.length;
      one(root, "data-copy-save").fire("click");
      await settle();
      expect(calls.slice(before).map(c => c.method)).toEqual(["POST", "PUT", "PUT", "POST", "PATCH"]);
      expect(calls.at(-1)).toMatchObject(plans[1]!.requests[0]!);
      expect(one(root, "data-copy-status").textContent).toContain(SECTION_CHANGED_MESSAGE);
    }
  });

  it("5. ignores a second Save during and after a successful save", async () => {
    const { root, calls } = mountPanel();
    await load(root, proposal());
    const save = one(root, "data-copy-save");
    save.fire("click");
    save.fire("click");
    await settle();
    expect(one(root, "data-copy-status").textContent).toBe("Saved — re-measure with the copy tool");
    expect(calls.filter(c => c.body?.changes)).toHaveLength(plans.length);
    const count = calls.length;
    save.fire("click");
    await settle();
    expect(calls).toHaveLength(count);
  });
});
