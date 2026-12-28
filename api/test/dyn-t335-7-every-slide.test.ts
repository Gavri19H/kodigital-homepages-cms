// T335.2. Story slides, Full-screen photo on the canvas: every slide is as high as the first, its dots stand under the photo and inside the part.
import { it } from "vitest";
import { js, phone, N } from "./helpers/dyn-t308-page";
import { alone, onCanvas, openPart } from "./helpers/dyn-t335-same";
it("T335.2 every slide of a full-screen photo keeps the room for its dots, 390 and 1280", () => alone("part-story", async (w, one) => {
  const s = await w.s.send("GET", "/sections/" + one.id), c = typeof s.content_json === "string" ? JSON.parse(s.content_json) : s.content_json;
  for (const x of c.components) if (x.type === "Story") for (const y of x.props.slides) y.picture = "allparts/right.webp";
  await w.s.send("PATCH", "/sections/" + one.id, { content_json: c });
  const p = await openPart(w, one), red: string[] = [];
  for (const width of [390, 1280] as const) {
    await onCanvas(p, one, width);
    const slides = await js<{ height: number; bottom: number; dots: number; dotsEnd: number; part: number }[]>(p, `(()=>{const d=document.querySelector("${phone}").contentDocument;return [...d.querySelectorAll('[data-lg-story-look="full_screen_photo"]')].map(e=>{const r=e.getBoundingClientRect(),q=e.querySelector('[data-lg-story-preview-dots]').getBoundingClientRect();return {height:r.height,bottom:r.bottom,dots:q.top,dotsEnd:q.bottom,part:e.parentElement.getBoundingClientRect().bottom}})})()`);
    if (slides.length < 2) red.push(width + " fewer than two slides");
    for (const x of slides) if (Math.abs(x.height - slides[0]!.height) > 1 || x.dots < x.bottom - 1 || x.dotsEnd > x.part + 1) red.push(width + " " + N(x));
  }
  if (red.length) throw Error(red.join(" | "));
}), 270_000);
