import { registerDynLibraryTile } from "../../../../admin/leadgen/dynamic/slots";
import { registerDynComponent, type DynIssue } from "../registry";
import { partRule } from "../shared/part-rule";
import { readReviewsProps } from "./model";
import { renderReviews } from "./render";

export function register(): void {
  registerDynComponent({
    lane: "reviews",
    type: "Reviews",
    catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
    packs: ["reviews"],
    validate(node) {
      const issues: DynIssue[] = [];
      readReviewsProps(node.props, issues);
      return issues;
    },
    project(node) {
      return { props: readReviewsProps(node.props), ...partRule(node) };
    },
    renderServer(node) {
      return renderReviews(readReviewsProps(node.props));
    },
  });
  registerDynLibraryTile({
    lane: "reviews",
    label: "Reviews",
    defaultType: "Reviews",
    dataName: "testimonials carousel cards slider quotes social proof",
    svg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 14h6"/></svg>',
    defaultProps: { reviews: [{ stars: 5, text: "Review text", name: "Reviewer name" }] },
    addedProps: { reviews: [] },
  });
}
