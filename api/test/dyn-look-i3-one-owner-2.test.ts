// I3 one owner, part 2 of 5 (S0 2026-12-19: I3 split by test role so each part runs within BUDGET_MS at G2's role
// count). The cases are dyn-look-i3-one-owner.test.ts's own, for the roles of part 2 (role index % 5 === 1).
process.env.LOOKS_I3_PART_SET = "2";
await import("./dyn-look-i3-one-owner.test");
export {};
