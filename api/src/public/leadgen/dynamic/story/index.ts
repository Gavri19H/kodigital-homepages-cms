import { registerDynLibraryTile } from "../../../../admin/leadgen/dynamic/slots";
import { inPlainMediaScope } from "../../../templates/responsive-img";
import { showAsOption, type ShowAsOptions } from "../l3/options";
import { readStorySettings } from "../r6-p08/story";
import { registerDynComponent, type DynIssue } from "../registry";
import { partRule } from "../shared/part-rule";
import { readStoryProps, type StoryProps } from "./model";
import { renderStory } from "./render";

function deckOptions(node: Record<string, unknown>, props: StoryProps): Extract<ShowAsOptions, { mode: "slides" }> {
  const settings = node.props as { dyn?: { show_as?: unknown; story_settings?: unknown } } | undefined;
  const types = showAsOption.forTypes;
  const authored = types === "*" || types.includes("Story") ? showAsOption.project(settings?.dyn?.show_as, node) : undefined;
  const storySettings = readStorySettings(settings?.dyn?.story_settings);
  const authoredDeck = authored?.mode === "slides" ? authored : undefined;
  const fallback = authoredDeck?.autoplay_s || 3;
  return { ...authoredDeck, mode: "slides", times: props.slides.map(slide => slide.time ?? fallback),
    ...(authoredDeck?.transition && authoredDeck.transition_s === undefined && storySettings.transition_s !== undefined
      && { transition_s: storySettings.transition_s }) };
}

export function register(): void {
  registerDynComponent({
    lane: "story", type: "Story",
    catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
    packs: ["l1", "story", "l3-containers"],
    validate(node) {
      const issues: DynIssue[] = [];
      readStoryProps(node.props, issues);
      return issues;
    },
    project(node) {
      const props = readStoryProps(node.props);
      return { props, dyn: { show_as: deckOptions(node, props) }, ...partRule(node) };
    },
    renderServer(node) {
      const props = readStoryProps(node.props);
      // config-dto.ts:584–600 replaces the derived dyn bag whenever a part has authored option groups.
      const settings = node.props;
      const hasOptions = settings !== null && typeof settings === "object" && Object.hasOwn(settings, "dyn");
      const options = (settings as { dyn?: { story_settings?: unknown } } | undefined)?.dyn;
      const deck = deckOptions(node, props);
      return renderStory(props, hasOptions ? deck : undefined, readStorySettings(options?.story_settings), inPlainMediaScope());
    },
  });
  registerDynLibraryTile({
    lane: "story", label: "Story slides", dataName: "slides auto advancing journey story slideshow photos captions",
    defaultType: "Story", defaultProps: { slides: [{ text: "First slide", time: 3 }, { text: "Second slide", time: 3 }] },
    addedProps: { slides: [] },
    svg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="5" width="15" height="14" rx="2"/><path d="M21 8v8M9 9l5 3-5 3z"/></svg>',
  });
}
