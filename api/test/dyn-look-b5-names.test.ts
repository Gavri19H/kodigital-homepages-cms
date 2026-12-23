// B5 words: a part has one plain name, the approved drawing's, and it stands in the catalogue: Layers, Add part and the panel read it
// there (S0, REQUESTS line 2134). Someone who types the old name in Add part still finds the part first.
// Red on the base: every name.
import { expect, it } from "vitest";
import { searchParts } from "../src/admin/leadgen/studio/add-part";

it.each([
  ["part-headline", "Title", "Headline"], ["part-subheadline", "Subtitle", "Subheadline"], ["part-picture-answers", "Picture cards", "Picture answers"],
  ["part-foldout", "Fold-out list", "Fold-out (FAQ)"], ["part-sticky", "Sticky bar", "Sticky area"], ["part-group", "Group", "Group (stack)"],
  ["part-rating", "Stars", "Rating"], ["part-legal", "Fine print", "Legal line"], ["part-bars-chart", "Bar chart", "Bars chart"],
  ["part-divider", "Spacer", "Divider"], ["part-iconlist", "Icon list", "Benefits list"], ["part-trust", "Trust badges", "Logo strip"],
  ["part-highlight", "Highlight", "Big stat"], ["part-tick-box", "Tick box", "Tick box (consent)"],
])("%s is called %s, and %s still finds it", (entryId, name, old) => {
  expect(searchParts(name)[0]).toMatchObject({ entryId, name });
  expect(searchParts(old)[0]).toMatchObject({ entryId, name });
});
