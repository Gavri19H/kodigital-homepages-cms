

import { afterAll, beforeAll, it } from "vitest";
import { chooseElement, openParents } from "./helpers/part-style";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
const out: string[] = []; const say = (s: string) => { out.push(s.slice(0, 1500)); process.stdout.write("ZZ " + s.slice(0, 1500) + "\n"); };
let editor: Editor; beforeAll(async () => { editor = await startEditor(); }, 120_000); afterAll(() => editor?.stop());
it("canvas", async () => {
  const entry = "part-choice", before = editor.part(entry), qid = before.question_id;
  const p = structuredClone(before) as any; delete p.props.choice_text; p.look = { ...(p.look ?? {}), answer_text: { ...(p.look?.answer_text ?? {}), "text.size": 22 } }; delete p.look.answer_text["text.scale"];
  editor.setPart(entry, p);
  say("stored " + qid + " " + JSON.stringify(editor.part(entry).look));
  const find = (o: any): any => { if (Array.isArray(o)) { for (const x of o) { const f = find(x); if (f) return f; } } else if (o && typeof o === "object") { if (o.question_id === qid && o.type) return o; for (const x of Object.values(o)) { const f = find(x); if (f) return f; } } };
  editor.page.on("response", async r => { if (!r.url().endsWith("/sections/preview")) return; try {
    const b = r.request().postDataJSON(), n = find(JSON.parse(b.content_json)), j = await r.json() as any, css = (j.preview?.css ?? "") + (j.preview?.html ?? "");
    say(`preview ${r.status()} rb=${b.look_read_back} pe=${b.picture_editor} sec=${b.section_public_id} frame=${JSON.stringify(b.frame_context)} | field ${JSON.stringify(n?.props?.choice_text)} look ${JSON.stringify(n?.look)} unm ${JSON.stringify(n?.unmatched_presets)} | 22px rules ${(css.match(/font-size:22px/g) ?? []).length}`);
  } catch (e) { say("err " + String(e).slice(0, 200)); } });
  const style = editor.page.locator(`[data-insp-entry="${entry}"] [data-insp-tab="Style"]`);
  const chips = style.locator(`[data-look-preset="${entry}/style/answer-text-size"] [data-look-control="chips"]`);
  await editor.open(entry, 1280); await editor.tab("Style"); await chooseElement(style, "answer_text"); await editor.page.waitForTimeout(1500);
  if (0) say("dom " + await editor.page.evaluate(() => JSON.stringify([...document.querySelectorAll("*")].filter(e => [...e.attributes].some(a => a.name !== "data-insp-bindings" && a.value.length < 200 && a.value.includes("answer-text-size"))).slice(0, 8).map(e => (e.cloneNode(false) as Element).outerHTML.slice(0, 220) + (e as HTMLElement).innerText?.slice(0, 40)))));
  const large = editor.page.locator('[data-insp-entry="part-choice"] [data-insp-tab="Style"] button', { hasText: /^Large$/ });
  if (0) say("large " + await large.count() + " " + JSON.stringify(await large.evaluateAll(l => l.map(e => (e.closest("[data-insp-control],[data-look-preset],[data-control]") as Element)?.cloneNode(false)).map((e: any) => e?.outerHTML?.slice(0, 200)))));
  await editor.page.waitForTimeout(1500);
  const drawn = () => editor.page.evaluate(q => { const d = (document.getElementById("lg-studio-canvas-frame") as HTMLIFrameElement)?.contentDocument; const e = d?.querySelector(`[data-question-id="${q}"] .lg-btn-answer, [data-lg-question-id="${q}"] .lg-btn-answer`) ?? d?.querySelector(".lg-btn-answer"); return e ? getComputedStyle(e).fontSize : "none"; }, qid);
  say("opened: drawn " + await drawn());
  const box = editor.page.locator('[data-insp-entry="part-choice"] [data-insp-control="part-choice/style/answer-text-size"], [data-insp-entry="part-choice"] [data-look-preset="part-choice/style/answer-text-size"]').first();
  const pick = box.locator("button", { hasText: /^Large$/ }).first(); if (!(await pick.isVisible())) await openParents(pick); await pick.click({ timeout: 8000 }); say("-- picked Large");
  await editor.page.waitForTimeout(3000); say("after pick: drawn " + await drawn() + " picked " + (await box.locator('button[aria-pressed="true"]').allInnerTexts()));
  await editor.save(); for (const w of editor.writes.filter(w => w.method !== "GET" && w.path.includes("/sections/lgs") )) { const b = JSON.parse(w.body), n = find(typeof b.content_json === "string" ? JSON.parse(b.content_json) : b.content_json); say("write " + w.method + " " + w.path.slice(-20) + " " + JSON.stringify([n?.props?.choice_text, n?.look])); }
  say("saved " + JSON.stringify(editor.part(entry).look?.answer_text) + JSON.stringify(editor.part(entry).props?.choice_text));
}, 150_000);
