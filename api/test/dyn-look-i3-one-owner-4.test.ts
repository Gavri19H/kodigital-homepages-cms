// I3 one owner, part 4 of 5 (S0 2026-12-19: I3 split by test role so each part runs within BUDGET_MS at G2's role
// count). The cases are dyn-look-i3-one-owner.test.ts's own, for the roles of part 4 (role index % 5 === 3).
process.env.LOOKS_I3_PART_SET = "4";
await import("./dyn-look-i3-one-owner.test");
export {};
