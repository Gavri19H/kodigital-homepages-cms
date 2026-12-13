// People page (FIXES-NEEDED #14) visual + behaviour check against the BUILT
// conversions bundle, with the JSON routes faked. Run from api/ after
// `npm run build:conversions-admin`:
//   node test/conversions-people-browser.mjs [screenshot-dir]
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const outDir = process.argv[2] ?? "/tmp";
mkdirSync(outDir, { recursive: true });
const manifest = readFileSync(new URL("../src/admin/conversions/asset-manifest.generated.ts", import.meta.url), "utf8");
const jsName = manifest.match(/fileName: "(conversions\.[a-f0-9]{16}\.js)"/u)?.[1];
const cssName = manifest.match(/fileName: "(conversions\.[a-f0-9]{16}\.css)"/u)?.[1];
if (!jsName || !cssName) throw new Error("active conversions assets are missing from the generated manifest");
const js = readFileSync(new URL(`../public/assets/admin/conversions/${jsName}`, import.meta.url), "utf8");
const css = readFileSync(new URL(`../public/assets/admin/conversions/${cssName}`, import.meta.url), "utf8");

const OWNER = "0198f0aa-0000-7000-8000-000000000001";
const ADMIN = "0198f0aa-0000-7000-8000-000000000002";
const FORMER = "0198f0aa-0000-7000-8000-000000000003";
const NEW_ID = "0198f0aa-0000-7000-8000-000000000004";

function initialPeople() {
  return [
    { principal_id: ADMIN, email: "dana.admin@kodigital.io", display_name: "Dana Admin", role: "administrator", status: "active", is_accountable_owner: false, subject_bound: true, is_you: false, added_at: 1 },
    { principal_id: FORMER, email: "former.reporter@kodigital.io", display_name: "Former Reporter", role: "reporter", status: "disabled", is_accountable_owner: false, subject_bound: false, is_you: false, added_at: 1 },
    { principal_id: OWNER, email: "owner@kodigital.io", display_name: "The Owner", role: "accountable_owner", status: "active", is_accountable_owner: true, subject_bound: true, is_you: true, added_at: 1 },
  ];
}

const json = (status, body) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

async function openPage(browser, viewport, { owner }) {
  const people = initialPeople();
  const posts = [];
  const page = await browser.newPage({ viewport });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.resourceType() === "document") {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/assets/admin/conversions/${cssName}"></head><body style="margin:0;padding:16px;font-family:system-ui,sans-serif"><div id="ko-conversions-root" data-page="people" data-bootstrap-active="false"></div><script type="module" src="/assets/admin/conversions/${jsName}"></script></body></html>`,
      });
      return;
    }
    if (url.pathname === `/assets/admin/conversions/${jsName}`) return route.fulfill({ status: 200, contentType: "text/javascript", body: js });
    if (url.pathname === `/assets/admin/conversions/${cssName}`) return route.fulfill({ status: 200, contentType: "text/css", body: css });
    if (url.pathname === "/api/admin/conversions/people" && request.method() === "GET") {
      if (!owner) return route.fulfill(json(403, { error: { code: "forbidden", message: "You don't have permission to add or remove people." } }));
      return route.fulfill(json(200, { schema_version: "cms_conversion_people.v1", can_manage: true, people }));
    }
    if (url.pathname === "/api/admin/conversions/people" && request.method() === "POST") {
      const body = request.postDataJSON();
      posts.push({ path: url.pathname, body, contentType: request.headers()["content-type"] });
      const added = { principal_id: NEW_ID, email: body.email, display_name: body.display_name, role: body.role, status: "active", is_accountable_owner: false, subject_bound: false, is_you: false, added_at: 2 };
      people.unshift(added);
      return route.fulfill(json(201, { result: "added", person: added }));
    }
    const disable = url.pathname.match(/^\/api\/admin\/conversions\/people\/([0-9a-f-]{36})\/disable$/u);
    if (disable && request.method() === "POST") {
      posts.push({ path: url.pathname, body: request.postDataJSON(), contentType: request.headers()["content-type"] });
      const target = people.find((person) => person.principal_id === disable[1]);
      target.status = "disabled";
      return route.fulfill(json(200, { result: "disabled", person: target }));
    }
    return route.fulfill(json(404, { error: "Not Found" }));
  });
  await page.goto("https://cms.example.test/admin/conversions/people");
  return { page, posts };
}

async function noHorizontalScroll(page, label) {
  const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  assert.ok(sizes.scroll <= sizes.client, `${label}: page scrolls sideways (${sizes.scroll} > ${sizes.client})`);
}

const browser = await chromium.launch({ headless: true });
try {
  for (const [width, height] of [[1280, 900], [770, 1000], [375, 812]]) {
    const { page, posts } = await openPage(browser, { width, height }, { owner: true });
    await page.locator(".ko-resource-list").waitFor();
    await page.getByText("Dana Admin").locator("visible=true").first().waitFor();
    await page.screenshot({ path: join(outDir, `people-owner-${width}.png`), fullPage: true });
    await noHorizontalScroll(page, `owner list ${width}`);

    await page.getByRole("button", { name: "Add person" }).click();
    await page.getByLabel("Work email").fill("someone@example.com");
    await page.getByText("Only @kodigital.io email addresses can be added.").waitFor();
    assert.equal(await page.locator("form button[type=submit]").isDisabled(), true);
    await page.screenshot({ path: join(outDir, `people-add-invalid-${width}.png`), fullPage: true });
    await noHorizontalScroll(page, `add form ${width}`);
    await page.getByLabel("Work email").fill("  New.Person@KODigital.io ");
    await page.getByLabel("Name").fill("New Person");
    await page.getByLabel("Role").selectOption("administrator");
    await page.locator("form button[type=submit]").click();
    await page.getByText("New Person was added as Administrator.", { exact: false }).waitFor();
    assert.deepEqual(posts.at(-1).body, { email: "new.person@kodigital.io", display_name: "New Person", role: "administrator" });
    assert.match(posts.at(-1).contentType, /^application\/json/u);

    await page.locator(`:is(table,.ko-resource-cards) button:visible`, { hasText: "Remove access" }).first().click();
    await page.getByRole("dialog").waitFor();
    await page.screenshot({ path: join(outDir, `people-confirm-${width}.png`) });
    await noHorizontalScroll(page, `confirm dialog ${width}`);
    await page.getByRole("dialog").getByRole("button", { name: "Remove access" }).click();
    await page.getByText("can no longer open Conversions.", { exact: false }).waitFor();
    assert.match(posts.at(-1).path, /\/people\/[0-9a-f-]{36}\/disable$/u);
    assert.deepEqual(posts.at(-1).body, {});
    // The owner row never offers removal.
    const ownerRemove = await page.locator("tr", { hasText: "owner@kodigital.io" }).getByRole("button", { name: "Remove access" }).count();
    assert.equal(ownerRemove, 0);
    await page.screenshot({ path: join(outDir, `people-after-${width}.png`), fullPage: true });
    await page.close();

    const viewer = await openPage(browser, { width, height }, { owner: false });
    await viewer.page.getByRole("heading", { name: "You don't have permission to add or remove people." }).waitFor();
    assert.equal(await viewer.page.getByRole("button", { name: "Add person" }).count(), 0);
    await viewer.page.screenshot({ path: join(outDir, `people-not-owner-${width}.png`), fullPage: true });
    await noHorizontalScroll(viewer.page, `not owner ${width}`);
    await viewer.page.close();
  }
  console.log(`conversions-people-browser PASS — screenshots in ${outDir}`);
} finally {
  await browser.close();
}
