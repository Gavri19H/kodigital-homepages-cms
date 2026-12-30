// The older editor (?inspector=1) prints release 1's message box and row menu; the newer editor keeps its own.
import { afterAll, beforeAll, expect, it } from "vitest";
import { dashboardPage } from "../src/admin/templates/dashboard";
import { openKit } from "./helpers/t02-nothing-lost";

let kit: Awaited<ReturnType<typeof openKit>>;
let section: string, quote: string;

beforeAll(async () => {
  kit = await openKit();
  const made = await kit.quote("Synthetic", [{ headline: "Choose", parts: [
    { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } },
  ] }]);
  section = "sections/" + made.sections[0] + "/edit";
  quote = "quotes/" + made.id + "/edit";
}, 60_000);
afterAll(async () => { await kit?.close(); kit?.database.close(); });

const release1 = {
  look: `
    toast.style.background = '#10b981';
  `,
  place: `
  container.appendChild(toast);
  `,
  menu: `
    `,
};
const newer = {
  look: `
    toast.style.background = '#166534';
    toast.setAttribute('role', 'status');
    toast.style.boxShadow = 'none';
    toast.style.animation = 'none';
    toast.style.overflowWrap = 'anywhere';
  `,
  place: `
  var builder = document.querySelector('[data-builder]');
  if (type === 'success' && builder) builder.prepend(toast);
  else container.appendChild(toast);
  `,
  menu: `
    var box = menu.getBoundingClientRect();
    if (!location.search.includes('inspector=1') && box.bottom > window.innerHeight) {
      menu.style.top = Math.max(0, r.top - box.height) + 'px';
    }
    if (!location.search.includes('inspector=1') && box.left < 0) { menu.style.left = '0'; menu.style.right = 'auto'; }
    `,
};

/** The text between two marks; each page prints the first mark once. */
function between(html: string, from: string, to: string) {
  const parts = html.split(from);
  expect(parts.length, "printed once: " + from).toBe(2);
  return parts[1]!.slice(0, parts[1]!.indexOf(to));
}
const box = (html: string) => {
  const text = between(html, "\nfunction showToast(message, type, duration) {", "\nwindow.showToast = showToast;");
  return {
    look: between(text, "if (type === 'success') {", "} else if (type === 'error')"),
    place: between(text, "toast.appendChild(label);", "setTimeout("),
  };
};
const menu = (html: string) => between(html, "menu.style.left = 'auto';\n    menu.hidden = false;", "toggle.setAttribute('aria-expanded', 'true');");

async function page(path: string) {
  const response = await kit.ask("/admin/leadgen/" + path, { method: "GET" });
  expect(response.status, path).toBe(200);
  return response.text();
}

const editors = () => [section, "sections/new", quote, "quotes/new", "themes", "themes?embed=1"];
const lists = ["sections", "quotes", "offers", "auction"];
const old = (path: string) => path + (path.includes("?") ? "&" : "?") + "inspector=1";

it("prints release 1's message box and menu on the older pages", async () => {
  for (const path of [...editors(), ...lists].map(old)) {
    const html = await page(path);
    expect(box(html), path).toEqual({ look: release1.look, place: release1.place });
    if (lists.some(list => path === old(list))) expect(menu(html), path).toBe(release1.menu);
  }
});

it("keeps today's message box and menu on the newer pages", async () => {
  for (const path of [...editors(), ...lists]) {
    const html = await page(path);
    expect(box(html), path).toEqual({ look: newer.look, place: newer.place });
    if (lists.includes(path)) expect(menu(html), path).toBe(newer.menu);
  }
});

it("prints release 1's message box on an admin page outside the editor", () => {
  const html = dashboardPage({ sites: 0, totalArticles: 0, published: 0, drafts: 0, pages: 0, mediaFiles: 0, categories: 0 }, []);
  expect(box(html)).toEqual({ look: release1.look, place: release1.place });
});
