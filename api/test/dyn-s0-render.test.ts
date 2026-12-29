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
