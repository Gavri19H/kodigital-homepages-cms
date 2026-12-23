// B5 words: a part has one plain name, the approved drawing's, and it stands in the catalogue: Layers, Add part and the panel read it
// there (S0, REQUESTS line 2134). Someone who types the old name in Add part still finds the part first.
// And six settings say the drawing's word in a part's panel, while their ids stay (S0, REQUESTS line 2099 (4)).
// Red on the base: every name and every word.
import { expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { shownTabs } from "../src/admin/leadgen/inspector/render";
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

it.each([
  ["part-text/content/role", "Kind"], ["part-trust/content/role", "Kind"], ["part-text/content/shorten-long-text", "More / Less"],
  ["part-headline/content/values-from-answers", "+ Variable"], ["part-card/content/parts-inside", "Inside"], ["part-sticky/content/parts-inside", "Inside"],
  ["part-card/action/limits-and-reveal/show-at-most", "Show up to"], ["part-bars-chart/content/show-at-most", "Show up to"],
  ["part-plan-cards/style/layout", "Plans look"],
])("%s says %s", (id, word) => {
  const entry = CATALOGUE.find(one => id.startsWith(one.id + "/"))!;
  const rows = shownTabs(entry).flatMap(tab => tab.controls).flatMap(row => [row, ...(row.items ?? [])]);
  expect(rows.filter(row => row.id === id).map(row => row.label)).toEqual([word]);
});
