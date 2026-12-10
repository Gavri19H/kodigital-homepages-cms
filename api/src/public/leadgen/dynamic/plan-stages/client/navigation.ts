// The optional presentation pack and the native tab controller can hydrate in either order.
export interface PlanNavigation {
  stages: HTMLElement[];
  panel: HTMLElement;
  inactive: HTMLElement;
  index(): number;
  advance(): boolean;
}

export interface PlanHost extends HTMLElement {
  lgPlanNavigation?: PlanNavigation;
  lgPlanChanged?(index: number, previous: number): void;
}
