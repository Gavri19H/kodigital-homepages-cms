// The drawing helpers refuse a funnel whose saved theme the test did not bring (helpers/dyn-look-theme-there.ts).
import { expect, it } from "vitest";
import { themesThere } from "./helpers/dyn-look-theme-there";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";

const store = (themes?: object) => ({ get: async (key: string) => key === "lg-funnel-themes" && themes ? JSON.stringify(themes) : null });
const funnel = (theme: object | null) => {
  const db = seed();
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(theme && JSON.stringify(theme), FUNNEL);
  return db;
};
it("a named theme that is not there is red, by the funnel's and the theme's name", async () => {
  const db = funnel({ theme_id: "thm_walk" });
  await expect(themesThere(db, store())).rejects.toThrow(`${FUNNEL} (thm_walk)`);
  await expect(themesThere(db, store({ thm_other: {} })), "another theme is no help").rejects.toThrow("thm_walk");
});
it("the theme is there, or the funnel names none: nothing to say", async () => {
  await themesThere(funnel({ theme_id: "thm_walk" }), store({ thm_walk: { id: "thm_walk" } }));
  await themesThere(funnel({ palette: {} }), store());
  await themesThere(funnel(null), store());
});
