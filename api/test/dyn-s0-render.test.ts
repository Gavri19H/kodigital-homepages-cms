import { expect, it } from "vitest";
import { renderComponent, renderSubheadline } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign as design } from "../src/public/leadgen/designs/default-funnel/tokens";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";

it("keeps literal subheadline tokens out of first paint while retaining the live template", () => {
  const html = renderSubheadline({type:"Subheadline", question_id:"s", props:{text:"Welcome {{v:name}}!"}}, design);
  expect(html).toContain('Welcome <span data-lg-pending-value hidden>{{v:name}}</span>!');
});
it("sizes the classic image inside its exact wrapper", () => {
  const html = withPlainMediaUrls(() => renderComponent({type:"ImageBlock", question_id:"pic",
    props:{source:"media",logoMediaId:"old/before.png",alt:"Bicycle"},
    design_overrides:{size:{width:{custom_px:206},height:{custom_px:124}}}},design));
  expect(html.match(/<img [^>]+>/)?.[0]).toMatch(/width:100%.*height:124px/);
  expect(html).toContain("width:206px");
});

it.each(["QuestionHeadline", "Subheadline", "TextBlock"] as const)("hides %s values before the variable pack, even inside highlights", type => {
  for (const words of [[], ["s1"], ["Hello {{v:s1}}"]]) {
    const html = renderComponent({ type, question_id:"welcome", props:{ role:"body", text:"Hello {{v:s1}} s1!",
      dyn:{highlight:{words}} } }, design);
    const visible = html.replace(/<span data-lg-pending-value hidden>.*?<\/span>/g, "").replace(/<[^>]+>/g, "");
    expect(visible).toBe("Hello  s1!");
    expect(html).toContain("<span data-lg-pending-value hidden>{{v:s1}}</span>");
    if (words.includes("s1")) expect(html).toMatch(/<strong[^>]*>s1<\/strong>!/);
  }
});
