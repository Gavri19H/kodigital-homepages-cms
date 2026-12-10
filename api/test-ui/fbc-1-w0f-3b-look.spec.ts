import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import admin from "../src/admin/router";
import { std } from "../src/admin/leadgen/inspector/engine";
import { TYPE_MAPS } from "../src/admin/leadgen/inspector/spec";
import { spec as questions } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { createDb, env, page as renderAdminPage, type SqliteDb } from "../test/helpers/x06-a2-sqlite";

const sectionsFile = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const choice = "part-choice";
const dropdown = "part-dropdown";
const navy = "rgb(27, 58, 92)";
const tint = "rgb(234, 240, 246)";
let db: SqliteDb;
let editPath: string;
let editorHtml: string;

function scalar(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: "existing:" + path, ...options };
}

test.beforeAll(async () => {
  // Copy the actual row, including its saved component tree, to an isolated D1 adapter.
  const sections = JSON.parse(readFileSync(sectionsFile, "utf8")) as Record<string, string | number | null>[];
  const row = sections.find(item => item.id === 59 && item.section_name === "Car · Coverage");
  if (!row) throw new Error("The W0 live copy is missing section 59, Car · Coverage");
  db = createDb();
  const columns = (db.prepare("PRAGMA table_info(leadgen_sections)").all() as { name: string }[])
    .map(col => col.name).filter(name => Object.hasOwn(row, name));
  db.prepare(`INSERT INTO leadgen_sections (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
    .run(...columns.map(name => row[name]));
  editPath = `/admin/leadgen/sections/${row.public_id}/edit`;

  // The W0 question lane has no type map or bindings yet. Supply just this
  // route render with real storage paths and the engine's standard controls.
  // The browser receives the complete production HTML, styles and Studio scripts.
  const originalBindings = questions.bindings;
  const maps = TYPE_MAPS as Readonly<Record<string, string>>[];
  maps.push({ ButtonAnswerGroup: choice, DropdownQuestion: dropdown });
  try {
    questions.bindings = {
      ...originalBindings, ...std(choice), ...std(dropdown),
      [choice + "/style/answers-per-row"]: scalar("design_overrides.columns", {
        valueMap: [1, 2, 3, 4, 5].map(stored => ({ option: String(stored), stored })),
      }),
      [choice + "/style/picked-answer-looks"]: scalar("props.selected_marker", {
        absentOption: "Funnel default",
        valueMap: [{ option: "Tick mark", stored: "mark" }, { option: "Filled", stored: "wash" }],
      }),
      [choice + "/style/picked-answer-colour"]: scalar("design_overrides.buttonBackground", {
        colour: "theme-role", absentOption: "Funnel default",
      }),
      [choice + "/action/must-be-answered"]: scalar("required"),
      [dropdown + "/content/question-label"]: scalar("props.label"),
      [dropdown + "/content/placeholder"]: scalar("props.placeholder"),
    };
    editorHtml = await renderAdminPage(db, editPath + "?inspector=2");
  } finally {
    questions.bindings = originalBindings;
    maps.pop();
  }
});

test.afterAll(() => db?.close());

for (const width of [1280, 375]) {
  test(`the saved Coverage section shows its values, rules and picked controls at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 900 });
    const origin = new URL(baseURL!).origin;
    const fixtureEnv = env(db);
    await page.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin && url.pathname === editPath && request.method() === "GET") {
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: editorHtml });
      }
      if (url.origin === origin && url.pathname.startsWith("/api/admin/leadgen/") &&
          (request.method() === "GET" || (request.method() === "POST" && url.pathname === "/api/admin/leadgen/sections/preview"))) {
        const response = await admin.request(url.pathname + url.search, {
          method: request.method(), headers: request.headers(), body: request.postData() ?? undefined,
        }, fixtureEnv);
        return route.fulfill({
          status: response.status, headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()),
        });
      }
      return route.abort();
    });

    const field = (id: string) => page.locator(`[data-insp-control="${id}"]`);
    const tab = (entry: string, name: string) => page.locator(`[data-insp-entry="${entry}"]`).getByRole("tab", { name, exact: true });
    // The saved-part deep link selects the conditional dropdown even when the
    // current preview answers would keep it hidden on the visitor page.
    await page.goto(editPath + "?inspector=2&q=q_insurer", { waitUntil: "domcontentloaded" });
    await expect(field(dropdown + "/content/question-label").getByRole("textbox")).toHaveValue("Who insures you?");
    await expect(field(dropdown + "/content/placeholder").getByRole("textbox")).toHaveValue("Choose your insurer");
    await expect(field(dropdown + "/content/answers")).not.toContainText("California");
    await tab(dropdown, "Action").click();
    const summary = field(dropdown + "/action/show-when").locator("[data-insp-rule-summary]");
    await expect(summary).toBeVisible();
    await expect(summary).toContainText("Do you have car insurance now?");
    await expect(summary).toContainText(/\bis yes\b/i);
    await test.info().attach(`saved-rule-${width}.png`, {
      body: await field(dropdown + "/action/show-when").screenshot(), contentType: "image/png",
    });

    await page.goto(editPath + "?inspector=2&q=q_ins", { waitUntil: "domcontentloaded" });
    await expect(tab(choice, "Content")).toHaveAttribute("aria-selected", "true");
    await expect(tab(choice, "Content")).toHaveCSS("background-color", tint);
    const answers = field(choice + "/content/answers");
    await expect(answers).toContainText("Not available yet");
    await expect(answers.locator("tbody tr")).toHaveCount(0);
    await expect(answers).not.toContainText("Lose weight");

    await tab(choice, "Style").click();
    await expect(tab(choice, "Style")).toHaveCSS("background-color", tint);
    await expect(tab(choice, "Content")).toHaveAttribute("aria-selected", "false");
    await expect(tab(choice, "Content")).not.toHaveCSS("background-color", tint);
    const columns = field(choice + "/style/answers-per-row");
    const two = columns.getByRole("button", { name: "2", exact: true });
    const one = columns.getByRole("button", { name: "1", exact: true });
    await expect(two).toHaveAttribute("aria-pressed", "true");
    await expect(two).toHaveCSS("background-color", navy);
    await expect(one).not.toHaveCSS("background-color", navy);
    await one.click();
    await expect(one).toHaveAttribute("aria-pressed", "true");
    await expect(one).toHaveCSS("background-color", navy);
    await expect(two).not.toHaveCSS("background-color", navy);

    const look = field(choice + "/style/look");
    await expect(look.locator('[data-insp-option="Buttons"] [data-insp-drawing] .m-col > span')).toHaveCount(3);
    await expect(look.locator('[data-insp-option="Buttons"] .m-col > span').first()).toHaveCSS("height", "6px");
    await expect(look.locator('[data-insp-option="List with circles"] [data-insp-drawing] span[style]').first()).toBeVisible();
    const picked = field(choice + "/style/picked-answer-looks");
    const defaultLook = picked.getByRole("button", { name: "Funnel default", exact: true });
    const tick = picked.getByRole("button", { name: "Tick mark", exact: true });
    await expect(defaultLook).toHaveAttribute("aria-pressed", "true");
    await expect(defaultLook).toHaveCSS("border-top-width", "2px");
    await tick.click();
    await expect(tick).toHaveAttribute("aria-pressed", "true");
    await expect(tick).toHaveCSS("border-top-color", navy);
    await expect(tick).toHaveCSS("border-top-width", "2px");
    await expect(defaultLook).toHaveCSS("border-top-width", "1px");
    await expect(page.locator(`details[data-insp-group="${choice}/style/pictures-and-icons-on-the-answers"]`)).toHaveJSProperty("open", true);
    const colour = field(choice + "/style/picked-answer-colour");
    const swatch = colour.locator("[data-insp-swatch]");
    await colour.getByRole("combobox").selectOption("accent");
    const accent = JSON.parse((await page.locator("#lg-studio-meta").textContent())!).roles.accent as string;
    expect(accent).toMatch(/^#[\da-f]{6}$/i);
    const channels = accent.match(/[\da-f]{2}/gi)!.map(byte => parseInt(byte, 16));
    await expect(swatch).toBeVisible();
    await expect(swatch).toHaveCSS("width", "16px");
    await expect(swatch).toHaveCSS("background-color", `rgb(${channels.join(", ")})`);
    const actions = field(choice + "/style/look-for-the-whole-funnel").getByRole("button");
    await expect(actions.first()).toHaveCSS("background-color", navy);
    await expect(actions.nth(1)).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await test.info().attach(`choice-style-${width}.png`, {
      body: await page.locator(`[data-insp-entry="${choice}"]`).screenshot(), contentType: "image/png",
    });

    await tab(choice, "Action").click();
    const savedAs = field(choice + "/action/save-the-answer-as");
    await expect(savedAs).toContainText("Not available yet");
    await expect(savedAs.getByRole("textbox")).toBeDisabled();
    await expect(savedAs.getByRole("textbox")).toHaveValue("");
    const required = field(choice + "/action/must-be-answered").getByRole("switch");
    await expect(required).toBeChecked();
    await expect(required).toHaveCSS("background-color", navy);
    await expect(field(choice + "/action/show-when").locator("[data-insp-rule-summary]")).toHaveText("Always");
  });
}
