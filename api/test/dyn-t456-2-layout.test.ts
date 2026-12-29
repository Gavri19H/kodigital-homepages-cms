import { describe, it } from "vitest";
import { editSection, next } from "./helpers/t39-stage";
import { check, dot, openAt, settle } from "./helpers/dyn-t308-pieces";
import { see, until } from "./helpers/dyn-t233-page";
import { normalTabs } from "./helpers/dyn-t499-tabs";
import { create, inspectors, list, name, sections, settings, stage, survey, cards, titleBar, titlePaint, siteTabs,
  siteSaves, siteRetry, standalone, connections, longName, siteName, cardFaults, editorFaults, editorPlaces, lateSave, badConfirmation } from "./helpers/dyn-t456-b";

function cases(width: number, long: boolean) {
  const row = (n: number, what: string) => `T456.2-${n}${long ? "-longest" : ""} ${what} ${width}px`;
  const state = long ? "-longest" : "";
  it(row(7, "Section cards and metric lines"), async () => {
    const w = await list(width);
    try {
      const { p } = w;
      if (long) {
        await w.stage.section(longName, [next()]);
        await p.reload();
        await until(p, sections, "the longest section", x => x.names.includes(longName));
      }
      await see(p, sections);
      // Only tbody paints cards. The clipped one-pixel table head is for screen readers.
      const bad = await survey(p, "sections" + state, { root: "[data-builder-rows] tbody", content: "[data-row-name]" });
      bad.unshift(...await cards(p));
      if (!long) await cardFaults(p);
      check(!bad.length, "Section cards", bad);
    } finally { await w.close(); }
  }, 90000);
  it(row(8, "Section name in the top bar"), async () => {
    const s = await stage();
    try {
      const p = await create(s, width);
      const bad: string[] = [];
      const bar = { root: "[data-studio-topbar]", fits: true };
      let paint: Awaited<ReturnType<typeof titlePaint>> | undefined;
      if (long) {
        // cms-design classifies inputs by width, even after blur or reload.
        // Judge a short populated title, then check the long title against it.
        await name(p).fill("May");
        await name(p).blur();
        check(!await dot(p, true), "unsaved short title", await name(p).inputValue());
        check(await name(p).inputValue() === "May", "short section title", await name(p).inputValue());
        bad.push(...await survey(p, "new-section-short", bar), ...await titleBar(p));
        paint = await titlePaint(p);
        await name(p).fill(longName);
        await settle(p);
        check(await name(p).inputValue() === longName, "section name", await name(p).inputValue());
        check(!await dot(p, true), "unsaved section", await name(p).inputValue());
        bad.push(...await titleBar(p), ...await editorPlaces(p));
        await name(p).blur();
        await settle(p);
        check(await name(p).inputValue() === longName, "section name at rest", await name(p).inputValue());
      }
      const region = long ? { ...bar, content: "#lg-section-name" } : bar;
      bad.push(...await survey(p, "new-section" + state, region));
      bad.unshift(...await titleBar(p, paint), ...await editorPlaces(p));
      if (long) {
        const id = await s.section(longName, [next()]);
        const saved = await openAt(s, editSection(id), width, "#lg-section-name");
        check(await name(saved).inputValue() === longName, "stored section title", await name(saved).inputValue());
        const dirty = await dot(saved, false);
        check(!dirty, "stored section at rest", dirty);
        bad.push(...await survey(saved, "saved-section" + state, region), ...await titleBar(saved, paint), ...await editorPlaces(saved));
      } else await editorFaults(p);
      check(!bad.length, "New section", bad);
    } finally { await s.close(); }
  }, 90000);
  it(row(9, "Site settings"), async () => {
    const s = await stage();
    try {
      const site = await settings(s, width), { p } = site;
      if (long) {
        await siteName(p).fill(longName);
        await settle(p);
        check(await siteName(p).inputValue() === longName, "site name", await siteName(p).inputValue());
      }
      const bad = await normalTabs(p);
      bad.push(...await siteTabs(p, state));
      if (!long) bad.push(...await siteSaves(site));
      check(!bad.length, "Site settings", bad);
    } finally { await s.close(); }
  }, 90000);
  it(row(10, "Funnel rules, Answer mapping and Connections"), async () => {
    const bad: string[] = [], summary: string[] = [];
    await inspectors(width, long, async (p, screen) => {
      const findings = await standalone(p, screen, state);
      if (findings.length) {
        summary.push(screen + " " + findings[0]);
        bad.push(...findings.map(f => screen + " " + f));
      }
    });
    check(!bad.length, "Standalone pages", { summary, bad });
  }, 90000);
}

for (const width of [390, 1280]) describe(width + "px", () => {
  for (const long of [false, true]) cases(width, long);
  it(`T456.2-9 Save and reload, second press while saving ${width}px`, async () => {
    const s = await stage();
    try { await lateSave(await settings(s, width)); } finally { await s.close(); }
  }, 90000);
  for (const fault of ["another site", "missing site name", "empty body"] as const) {
    it(`T456.2-9 Unconfirmed Save with HTTP 200 (${fault}) reads before retry ${width}px`, async () => {
      const s = await stage();
      try { await badConfirmation(s, width, fault); } finally { await s.close(); }
    }, 90000);
  }
  for (const mode of ["lost", "offline", "correct"] as const) {
    it(`T456.2-9 Read before retry after an unconfirmed Save (${mode}) ${width}px`, async () => {
      const s = await stage();
      try { await siteRetry(await settings(s, width), mode); } finally { await s.close(); }
    }, 90000);
  }
  it(`T456.2-10 Connections selected tab by mouse, Tab, arrows and reload ${width}px`, async () => {
    await connections(width);
  }, 90000);
});
