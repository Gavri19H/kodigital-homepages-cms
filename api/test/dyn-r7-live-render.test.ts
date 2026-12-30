import { withNumber23, withoutFirstMoment, withoutNameInk } from "./helpers/recorded-page";
import { withLogoChip } from "./helpers/no-logo-chip";
import { SCRIPT_NAMES } from "./helpers/script-names";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { chromium, type Page } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import { expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { ResolvedActivatedFunnel as Funnel } from "../src/public/leadgen/resolver";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { walkFit } from "./fixtures/prod-config-fixture/r7-render.json";
import samples from "./fixtures/x1-default-samples.json";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";

const hasBrowser = existsSync(chromium.executablePath());

const live = "a79bca325d6f2d2254aac3cb908dfa28f57a4f15";
const api = join(import.meta.dirname, "..");

const widths = [390, 1280];
const fixture = join(api, "test/fixtures/dyn-r7-live-render.json");
const probe = spawnSync("git", ["cat-file", "-e", live + "^{commit}"], { cwd: api });
if (probe.error) throw probe.error;

// The old comparison supplied the live JS manifests to both builds. Pin only
// the changed asset filenames, in the generated modules, before rendering.
// Script selection, order and every byte of the resulting tags remain covered.
const liveAssets: Record<string, string> = {
  "l3-place.4db467a1.js": "l3-place.7678c630.js",
  "l9-payment.7d4797ef.js": "l9-payment.b1946cb7.js",
  "l9-onetap.63ec315d.js": "l9-onetap.4728aacf.js",
  // Release 3 filenames that no longer occur in the current manifests.
  "l1.bbd57fa7.js": "l1.6caa1ef8.js",
  "l2.ce0e912d.js": "l2.0022179c.js",
  "l6-progress.2559b91a.js": "l6-progress.a88a3096.js",
  "l6-text.e79c99b7.js": "l6-text.92081353.js",
  "l11-pixels.a397028c.js": "l11-pixels.285069c6.js",
  "engine.ed399dee.js": "engine.bbd5ca1c.js",
  "engine.8b6e790a.js": "engine.bbd5ca1c.js",
  "engine.5a30f6b1.js": "engine.bbd5ca1c.js",
  "engine.104b4b6f.js": "engine.bbd5ca1c.js",
  "l4.ec286f7e.js": "l4.ac8e0270.js",
  "l4.9f73633f.js": "l4.ac8e0270.js",
  "engine.fd5d3bb2.js": "engine.bbd5ca1c.js",
  "highlight.4b0ab627.js": "highlight.971d2bc7.js",
  "iconlist.67ebc273.js": "iconlist.b8443f56.js",
  "l1.803226f8.js": "l1.aeb6d54f.js",
  "l1-slider.17f30bec.js": "l1-slider.b8df4a6e.js",
  "l2-units.61ee7d80.js": "l2-units.4c5edb83.js",
  "l3-layout.76b0b917.js": "l3-layout.8515e041.js",
  "l3-place.eb666516.js": "l3-place.7678c630.js",
  "l3-scratch.629dfaa7.js": "l3-scratch.fefc6b6b.js",
  "l3-stick.bf3602f3.js": "l3-stick.7d2075ac.js",
  "l6-charts.b5d6d838.js": "l6-charts.6d77a61a.js",
  "l6-text.31bbfb19.js": "l6-text.f5866509.js",
  "legal.3203a801.js": "legal.03bbbd26.js",
  "reviews.5b0519ce.js": "reviews.b2d2d34a.js",
  "l1-calc.26157d97.js": "l1-calc.2892f1cc.js",
  "l1-inputs.04a4eabb.js": "l1-inputs.c2cff0db.js",
  "l3-picture.6b51d095.js": "l3-picture.9f32cc55.js",
  "l9.81e3ecc2.js": "l9.540fc791.js",
  "timer.70450ab3.js": "timer.456bef4c.js",
  "highlight.5b7a116d.js": "highlight.c2d56779.js",
  "iconlist.00c78c7f.js": "iconlist.327d81fc.js",
  "l1-slider.bfb6f9fb.js": "l1-slider.a6411cc7.js",
  "l1.b1592b52.js": "l1.6caa1ef8.js",
  "l11-account.69215867.js": "l11-account.420fa1c2.js",
  "l2-media.29419b19.js": "l2-media.0f48360c.js",
  "l2.97cab499.js": "l2.0022179c.js",
  "l6-bars.59f391c5.js": "l6-bars.cd892ee5.js",
  "l6-charts.a4a88512.js": "l6-charts.752922c2.js",
  "l6-cycle.8b5fa737.js": "l6-cycle.5b39a588.js",
  "l6-progress.2dcd36a9.js": "l6-progress.a88a3096.js",
  "l6-text.50d6625f.js": "l6-text.92081353.js",
  "l6.9defb8af.js": "l6.8c734910.js",
  "l9.bb5bc3a9.js": "l9.541baca0.js",
  "legal.ad779fd2.js": "legal.6dc3d5d0.js",
  "r6-p14.5e128f50.js": "r6-p14.0a830eaf.js",
  "timer.fd9a0c26.js": "timer.39fb92e4.js",
  "l1-phone.d5812590.js": "l1-phone.199d65da.js",
  "l3-compare.c416f229.js": "l3-compare.f77816ec.js",
  "l3-scratch.b44edb24.js": "l3-scratch.d0b2b14c.js",
  "story.94208c92.js": "story.8935c182.js",
  "engine.921ca1d6.js": "engine.bbd5ca1c.js",
  "highlight.2ae61e00.js": "highlight.c2d56779.js",
  "l1-inputs.3da4c751.js": "l1-inputs.c2cff0db.js",
  "l1-inputs.1136e84f.js": "l1-inputs.c2cff0db.js",
  "l1-slider.66982077.js": "l1-slider.a6411cc7.js",
  "l1-stepper.fe44c21d.js": "l1-stepper.e520a419.js",
  "l11-account.dd817580.js": "l11-account.420fa1c2.js",
  "l11-account.823adc79.js": "l11-account.420fa1c2.js",
  "l11.293d4c58.js": "l11.ba3beb0e.js",
  "l11-pixels.08178313.js": "l11-pixels.285069c6.js",
  "l2.8a275b2e.js": "l2.0022179c.js",
  "l2-units.a5df5460.js": "l2-units.4c5edb83.js",
  "l3-stick.b4831fb3.js": "l3-stick.afd79e49.js",
  "l3-stick.b2ee08db.js": "l3-stick.afd79e49.js",
  "l4.3356d54a.js": "l4.ac8e0270.js",
  "l4.75d7ebab.js": "l4.ac8e0270.js",
  "l5.661cfbbf.js": "l5.d0ad4e5e.js",
  "l6.2e50927e.js": "l6.8c734910.js",
  "l6-charts.de9879d2.js": "l6-charts.752922c2.js",
  "l6-cycle.29b788ef.js": "l6-cycle.5b39a588.js",
  "l9.f673959a.js": "l9.541baca0.js",
  "l9.c79e0110.js": "l9.541baca0.js",
  "l10.c6df5e09.js": "l10.9e27b8c8.js",
  "l10.5a4c893a.js": "l10.9e27b8c8.js",
  "l10.8540f60b.js": "l10.9e27b8c8.js",
  "l10.06839029.js": "l10.9e27b8c8.js",
  "l10.8deebcc7.js": "l10.9e27b8c8.js",
  "l10.5f1d3bdc.js": "l10.9e27b8c8.js",
  "l10-addons.50439284.js": "l10-addons.b042b6cd.js",
  "l10-addons.24ca76f3.js": "l10-addons.b042b6cd.js",
  "l10-addons.6f2f290d.js": "l10-addons.b042b6cd.js",
  "l10-addons.505a5aca.js": "l10-addons.b042b6cd.js",
  "l10-addons.07233180.js": "l10-addons.b042b6cd.js",
  "l10-addons.f8ccf9aa.js": "l10-addons.b042b6cd.js",
  "l10-addons.6dc16a14.js": "l10-addons.b042b6cd.js",
  "l10-checkout.ba3c669d.js": "l10-checkout.929736d6.js",
  "l10-checkout.4cc3e657.js": "l10-checkout.929736d6.js",
  "l10-checkout.ae1cac7e.js": "l10-checkout.929736d6.js",
  "l10-checkout.e098ccb6.js": "l10-checkout.929736d6.js",
  "l10-checkout.87e4267c.js": "l10-checkout.929736d6.js",
  "l10-form.8ec10ebe.js": "l10-form.6bbc4825.js",
  "l10-form.f626ae07.js": "l10-form.6bbc4825.js",
  "l10-form.ef910b58.js": "l10-form.6bbc4825.js",
  "l10-paypro.08edaa41.js": "l10-paypro.058b39ff.js",
  "l10-paypro.f02c74be.js": "l10-paypro.058b39ff.js",
  "l10-paypro.b4372be9.js": "l10-paypro.058b39ff.js",
  "l10-paypro.2f406aeb.js": "l10-paypro.058b39ff.js",
  "l10-paypro.b3a88c65.js": "l10-paypro.058b39ff.js",
  "l10-paypro.22e0509f.js": "l10-paypro.058b39ff.js",
  "l10-paypro.6b16b092.js": "l10-paypro.058b39ff.js",
  "l10-stripe.d2229ab7.js": "l10-stripe.2fb68a21.js",
  "l10-stripe.33cdd731.js": "l10-stripe.2fb68a21.js",
  "l10-stripe.6412abcf.js": "l10-stripe.2fb68a21.js",
  "l10-stripe.8d2f45b8.js": "l10-stripe.2fb68a21.js",
  "l10-stripe.c73ecee8.js": "l10-stripe.2fb68a21.js",
  "l12.2cb1868b.js": "l12.4c617857.js",
  "l9.03365153.js": "l9.541baca0.js",
  "l9.0bb7bde3.js": "l9.541baca0.js",
  "l9-guards.67044ba0.js": "l9-guards.38ce3464.js",
  "l9-memory.11a81931.js": "l9-memory.857d4f5c.js",
  "l9-memory.58c39cd8.js": "l9-memory.857d4f5c.js",
  "l9-onetap.dac038ad.js": "l9-onetap.4728aacf.js",
  "l9-onetap.ccbb4b08.js": "l9-onetap.4728aacf.js",
  "l9-onetap.36f7856f.js": "l9-onetap.4728aacf.js",
  "l9-onetap.3880e409.js": "l9-onetap.4728aacf.js",
  "l9-payment.7ffb29c2.js": "l9-payment.b1946cb7.js",
  "l9-payment.5131f150.js": "l9-payment.b1946cb7.js",
  "l9-payment.77af01dc.js": "l9-payment.b1946cb7.js",
  "l9-payment.1d588d64.js": "l9-payment.b1946cb7.js",
  "r6-p11.4605f354.js": "r6-p11.cdfc46ce.js",
  "r6-p11.898939ef.js": "r6-p11.cdfc46ce.js",
  "reviews.12732e33.js": "reviews.b2d2d34a.js",
  "l10.0115c8e9.js": "l10.9e27b8c8.js",
  "l10-addons.b0ebd591.js": "l10-addons.b042b6cd.js",
  "l10-checkout.274bdd01.js": "l10-checkout.929736d6.js",
  "l10-form.b8e487a3.js": "l10-form.6bbc4825.js",
  "l10-stripe.8993877c.js": "l10-stripe.2fb68a21.js",
  "l9.8811c1bc.js": "l9.541baca0.js",
  "l9-guards.7c4b2bf5.js": "l9-guards.38ce3464.js",
  "l9-onetap.5c83e54c.js": "l9-onetap.4728aacf.js",
  "l9-payment.373e7193.js": "l9-payment.b1946cb7.js",
  "l9.a2fa3bb9.js": "l9.541baca0.js",
  "l9.c125cdc2.js": "l9.541baca0.js",
  "l10.4bb90ae4.js": "l10.9e27b8c8.js",
  "l10-addons.41d922d4.js": "l10-addons.b042b6cd.js",
  "l10-paypro-addons.36d10389.js": "l10-paypro-addons.a35c513b.js",
  "l10-stripe.d07530b4.js": "l10-stripe.2fb68a21.js",
  "l10.d7fb2314.js": "l10.9e27b8c8.js",
  "l10-checkout.3b36f65e.js": "l10-checkout.929736d6.js",
  "l10-paypro.8a73f481.js": "l10-paypro.058b39ff.js",
  "l10.988c5c02.js": "l10.9e27b8c8.js",
  "l10-checkout.758dcb08.js": "l10-checkout.929736d6.js",
  "l10-paypro.68c95ba0.js": "l10-paypro.058b39ff.js",
  "l10-paypro-addons.38866071.js": "l10-paypro-addons.a35c513b.js",
  "l9.af9d0f49.js": "l9.541baca0.js",
  "l9.18f51ba2.js": "l9.541baca0.js",
  "l10.a6f12942.js": "l10.9e27b8c8.js",
  "l10-paypro.f1962c5e.js": "l10-paypro.058b39ff.js",
  "l9-payment.46370ea0.js": "l9-payment.b1946cb7.js",
  "l10.b972872d.js": "l10.9e27b8c8.js",
  "l10-addons.e0b03dfa.js": "l10-addons.b042b6cd.js",
  "l10-stripe.77cbe566.js": "l10-stripe.2fb68a21.js",
  "l9.c5531c0f.js": "l9.541baca0.js",
  "l9.62b6c81e.js": "l9.541baca0.js",
  "l9-guards.b18cfdb8.js": "l9-guards.38ce3464.js",
  "l9-memory.3c54de16.js": "l9-memory.857d4f5c.js",
  "r6-p14.e2411294.js": "r6-p14.0a830eaf.js",
  "l10.2e124bcd.js": "l10.9e27b8c8.js",
  "l10-addons.91ad0d35.js": "l10-addons.b042b6cd.js",
  "l10-stripe.db5ba7a8.js": "l10-stripe.2fb68a21.js",
  "l9.40645419.js": "l9.541baca0.js",
  "l9-onetap.5fca07bc.js": "l9-onetap.4728aacf.js",
  "l9-payment.e90bf75e.js": "l9-payment.b1946cb7.js",
  "l10-addons.731faaa0.js": "l10-addons.b042b6cd.js",
  "l10-stripe.512a679f.js": "l10-stripe.2fb68a21.js",
  "l9-guards.d5648850.js": "l9-guards.38ce3464.js",
  "l9-memory.abecc4c5.js": "l9-memory.857d4f5c.js",
  "l10-paypro-addons.dfd891f3.js": "l10-paypro-addons.a35c513b.js",
  "l10-paypro.f92b78c4.js": "l10-paypro.058b39ff.js",
  "l10.d269c5d5.js": "l10.9e27b8c8.js",
  "l7-triggers.5fc12f13.js": "l7-triggers.c61e478d.js",
  "l10.f2e26083.js": "l10.9e27b8c8.js",
  "l10-checkout.d2c8c998.js": "l10-checkout.929736d6.js",
  "l10-form.8d040ece.js": "l10-form.6bbc4825.js",
  "l10-paypro.91cf2ad7.js": "l10-paypro.058b39ff.js",
  "l10-paypro-addons.64b931cd.js": "l10-paypro-addons.00ef608b.js",
  "l10-stripe.de95aee1.js": "l10-stripe.2fb68a21.js",
  "l9.cc638ab8.js": "l9.541baca0.js",
  "l9-guards.0cc0f460.js": "l9-guards.38ce3464.js",
  "l9-memory.abda3b94.js": "l9-memory.857d4f5c.js",
  "l9-onetap.844ec0f4.js": "l9-onetap.4728aacf.js",
  "l9-payment.8f301863.js": "l9-payment.b1946cb7.js",
  "l10.160cc964.js": "l10.9e27b8c8.js",
  "l10-checkout.e4c1c137.js": "l10-checkout.929736d6.js",
  "l10-form.f91b2bcd.js": "l10-form.6bbc4825.js",
  "l10-paypro.34006800.js": "l10-paypro.058b39ff.js",
  "l9-guards.221132dc.js": "l9-guards.38ce3464.js",
  "l9-memory.6d034d5b.js": "l9-memory.857d4f5c.js",
  "l9-payment.d0dd45a1.js": "l9-payment.b1946cb7.js",
  "l10.38659f0e.js": "l10.9e27b8c8.js",
  "l10.c12d9bb8.js": "l10.9e27b8c8.js",
  "l12.ce950319.js": "l12.4c617857.js",
  "r6-p14.29024eab.js": "r6-p14.0a830eaf.js",
};
// The recorded name of every script of today, under which the hashes were taken; today's names stand in helpers/script-names.ts.
const recordedNames: Record<keyof typeof SCRIPT_NAMES, string> = {
  engine: "engine.bbd5ca1c.js", "f-history": "f-history.8c8ad29d.js", "get-app": "get-app.e6b2891a.js", highlight: "highlight.9f8691e8.js",
  iconlist: "iconlist.327d81fc.js", "inpage-progress": "inpage-progress.46b4a809.js", l1: "l1.6caa1ef8.js", "l1-calc": "l1-calc.2892f1cc.js",
  "l1-inputs": "l1-inputs.c2cff0db.js", "l1-maps": "l1-maps.8f44f7eb.js", "l1-phone": "l1-phone.199d65da.js", "l1-prior": "l1-prior.8f48bae6.js",
  "l1-slider": "l1-slider.a6411cc7.js", "l1-stepper": "l1-stepper.e520a419.js", "l1-text": "l1-text.6264e851.js", l10: "l10.9e27b8c8.js",
  "l10-addons": "l10-addons.b042b6cd.js", "l10-checkout": "l10-checkout.929736d6.js", "l10-form": "l10-form.6bbc4825.js",
  "l10-paypro": "l10-paypro.058b39ff.js", "l10-paypro-addons": "l10-paypro-addons.00ef608b.js", "l10-stripe": "l10-stripe.2fb68a21.js",
  l11: "l11.ba3beb0e.js", "l11-account": "l11-account.420fa1c2.js", "l11-pixels": "l11-pixels.285069c6.js", l12: "l12.4c617857.js",
  "l12-nav": "l12-nav.a94caddd.js", l2: "l2.0022179c.js", "l2-choice": "l2-choice.0a4a2ded.js", "l2-media": "l2-media.0f48360c.js",
  "l2-secret": "l2-secret.254969a3.js", "l2-secret-guard": "l2-secret-guard.9ca2fc71.js", "l2-units": "l2-units.4c5edb83.js", l3: "l3.0a81cf2a.js",
  "l3-compare": "l3-compare.f77816ec.js", "l3-containers": "l3-containers.afabc8dd.js", "l3-fold": "l3-fold.5df7b469.js",
  "l3-layout": "l3-layout.8515e041.js", "l3-picture": "l3-picture.9f32cc55.js", "l3-place": "l3-place.7678c630.js",
  "l3-prefetch": "l3-prefetch.f5e6508b.js", "l3-scratch": "l3-scratch.d0b2b14c.js", "l3-stick": "l3-stick.afd79e49.js", l4: "l4.ac8e0270.js",
  "l4-secret": "l4-secret.6193fb85.js", "l4-timing": "l4-timing.fa030e0d.js", l5: "l5.d0ad4e5e.js", "l5-look": "l5-look.089afbc8.js",
  l6: "l6.8c734910.js", "l6-bars": "l6-bars.cd892ee5.js", "l6-charts": "l6-charts.752922c2.js", "l6-cycle": "l6-cycle.5b39a588.js",
  "l6-progress": "l6-progress.a88a3096.js", "l6-rating": "l6-rating.fb43c225.js", "l6-text": "l6-text.92081353.js", l7: "l7.e1442eab.js",
  "l7-triggers": "l7-triggers.c61e478d.js", l9: "l9.541baca0.js", "l9-guards": "l9-guards.38ce3464.js", "l9-layout": "l9-layout.44da06f4.js",
  "l9-memory": "l9-memory.857d4f5c.js", "l9-onetap": "l9-onetap.4728aacf.js", "l9-payment": "l9-payment.b1946cb7.js", legal: "legal.6dc3d5d0.js",
  "loading-steps": "loading-steps.8b573329.js", "plan-stages": "plan-stages.c88a5dac.js", "r6-m08": "r6-m08.3789095d.js",
  "r6-p01": "r6-p01.e7a61d4c.js", "r6-p02-answers": "r6-p02-answers.149a75c1.js", "r6-p02-binary": "r6-p02-binary.ba07b7b5.js",
  "r6-p02-multi": "r6-p02-multi.b085995a.js", "r6-p03": "r6-p03.0ff6140b.js", "r6-p04": "r6-p04.0970b0a3.js",
  "r6-p05-highlight": "r6-p05-highlight.a346f129.js", "r6-p05-iconlist": "r6-p05-iconlist.58613264.js",
  "r6-p05-picture": "r6-p05-picture.a86fb86f.js", "r6-p06": "r6-p06.64dd3613.js", "r6-p06-trust": "r6-p06-trust.35f6a274.js",
  "r6-p07": "r6-p07.fb925783.js", "r6-p08": "r6-p08.193d2497.js", "r6-p08-stages": "r6-p08-stages.9eebca6a.js",
  "r6-p08-story": "r6-p08-story.8734ff48.js", "r6-p09": "r6-p09.cac582a3.js", "r6-p10": "r6-p10.11584b32.js", "r6-p11": "r6-p11.cdfc46ce.js",
  "r6-p12": "r6-p12.7ffbb6ac.js", "r6-p13": "r6-p13.923c4776.js", "r6-p14": "r6-p14.0a830eaf.js", reviews: "reviews.b2d2d34a.js",
  story: "story.8935c182.js", table: "table.c44fa73a.js", timer: "timer.41c23ad7.js", trust: "trust.6679db4f.js",
};
for (const [script, today] of Object.entries(SCRIPT_NAMES)) liveAssets[today] = recordedNames[script as keyof typeof SCRIPT_NAMES];

// Build the two complete dependency graphs independently. Expose the private
// shell and bundle builders only in these test modules. In particular, never
// substitute today's presets, registry, projections or styles in the baseline.
async function renderer(src: string, out: string) {
  await build({
    absWorkingDir: api, outfile: out, bundle: true, platform: "node", format: "cjs",
    nodePaths: [join(api, "node_modules")], alias: { "cloudflare:workers": join(api, "test/cloudflare-workers-shim.ts") },
    stdin: { resolveDir: join(src, "public/leadgen"), contents: `
      import { renderFunnelShell } from "./serve";
      import { composeResolvedBundle, getBundleQuote, singleControlAssignmentDims } from "./resolver";
      import { getFunnelDesign } from "./designs/registry";
      import { applyQuotePartLooks } from "./dynamic/r6-m02/looks";
      export async function resolve(db, site, funnel, variant) {
        return composeResolvedBundle(db, site.site_id, site, await getBundleQuote(db, funnel.quote_id),
          funnel, variant, singleControlAssignmentDims(variant));
      }
      export function draw(input, theme, inherited) {
        const copy = structuredClone(input);
        if (inherited) applyQuotePartLooks(copy.sections, copy.dyn);
        return renderFunnelShell(copy, getFunnelDesign(copy.variant.funnel_design_id), {}, theme, copy.saved_template_defaults);
      }` },
    plugins: [{ name: "shell", setup(builder) {
      builder.onLoad({ filter: /\/dynamic\/(client\/dyn-engine|packs)\.generated\.ts$/ }, ({ path }) => {
        let contents = readFileSync(path, "utf8");
        for (const [current, pinned] of Object.entries(liveAssets)) {
          contents = contents.replace('"' + current + '"', '"' + pinned + '"');
        }
        return { loader: "ts", contents };
      });
      builder.onLoad({ filter: /\/public\/leadgen\/(serve|resolver)\.ts$/ }, ({ path }) => {
        const name = path.endsWith("/serve.ts") ? "renderFunnelShell" : "composeResolvedBundle";
        const source = readFileSync(path, "utf8");
        return { loader: "ts", contents: source + "\nexport { " + name + " };" };
      });
    } }],
  });
  return createRequire(import.meta.url)(out) as {
    resolve(db: D1Database, site: unknown, funnel: unknown, variant: unknown): Promise<Funnel>;
    draw(input: Funnel, theme: unknown, inherited: boolean): string;
  };
}

function savedTheme(input: Funnel) {
  const id: keyof typeof themes = JSON.parse(input.funnel.theme_json ?? "{}")?.theme_id;
  return themes[id] ?? null;
}

function draw(render: Awaited<ReturnType<typeof renderer>>, input: Funnel, name: string) {
  // Contact fields use a fresh UUID for each label/input pair.
  let serial = 0;
  const uuid = vi.spyOn(crypto, "randomUUID").mockImplementation(() =>
    `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`);
  try {
    const saved = savedTheme(input);
    const theme = name.startsWith("saved default ") ? {
      ...saved, button_style: { ...("button_style" in saved && saved.button_style), fill: name.split(" ").at(-1) },
      button_defaults: { background_role: "accent" },
    } : saved;
    return render.draw(input, theme, name === "funnel look");
  } finally { uuid.mockRestore(); }
}

function cases(bundle: Funnel, sections: Funnel["sections"]) {
  const out = new Map<string, Funnel>([["stored", bundle]]);
  if (![1, 43, 45].includes(bundle.variant.id)) return out;
  // Include retired/unplaced sections in both an unframed and a themed
  // funnel, without modifying shared, placed or popup records.
  const standalone = { ...bundle, sections, popups: [] };
  out.set("library", standalone);
  // A mixed page can activate the dynamic renderer for otherwise classic
  // sections. Exercise the isolated decision for every record as well.
  if (bundle.variant.id === 1) {
    for (const item of sections) out.set("isolated " + item.section.id, { ...standalone, sections: [item] });
  }
  const section = sections[0]!.section;
  const defaults = (components: unknown[], extra = {}) => ({ section: {
    ...section, content_json: JSON.stringify({ components }), ...extra,
  }, position: 0 });
  const button = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
  if (bundle.variant.id === 45) {
    out.set("additional screens", { ...standalone, sections: [
      ...Object.values(walkFit.answers).map(node => defaults([node])),
      defaults([{ type: "Visual", question_id: "line", props: walkFit.line }]),
    ] });
  }
  const image = samples.types.ImageBlock[0]!.node;
  const plain = { ...standalone, sections: [
    defaults([]), defaults([button]), defaults([button], { design_overrides_json: '{"verticalAlign":"center"}' }),
    defaults([{ ...image, design_overrides: { size: { width: { custom_px: 420 } } } }]),
    defaults([{ type: "Stack", children: [{ ...image, props: { ...image.props, dyn: { picture: { edge_to_edge: true } } } }] }]),
    ...Object.values(samples.types).flatMap(group => group.map(({ node }) => defaults([node]))),
  ] };
  out.set("defaults", plain);
  for (const fill of ["fill", "outline", "soft"]) {
    const inline = JSON.stringify({ button_defaults: { fill, background_role: "accent" } });
    out.set("inline default " + fill, { ...plain, funnel: { ...plain.funnel, theme_json: inline } });
    if (bundle.variant.id !== 1) out.set("saved default " + fill, plain);
  }
  out.set("legacy lander", { ...plain, variant: { ...bundle.variant, lander_enabled: 1, lander_headline: "Start" } });
  out.set("funnel look", { ...plain, dyn: { quote: { part_looks: {
    "part-text": { "design_overrides.featureColor": "success" },
    "part-picture": { "props.image_fit": "contain" },
  } } } });
  return out;
}

type Rendered = Map<string, { html: string; ids: number[]; themed: boolean }>;

it("matches live HTML and CSS hashes for every stored section and funnel default", async () => {
  checkHashes(await renderCases(false), true);
}, 120_000);

it.skipIf(probe.status !== 0)("reproduces the hashes from live git and compares browser styles when installed", async () => {
  const baseline = await renderCases(true);
  checkHashes(baseline);
  if (!hasBrowser) return;
  const current = await renderCases(false);
  const browser = await chromium.launch({ args: browserArgs });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "reduce" });
    await context.route("**/*", route => route.abort());
    const left = await context.newPage(), right = await context.newPage();
    for (const [label, { html, ids }] of baseline) {
      const [previous, next] = await Promise.all([paint(left, outlineMarkup(html, label, true)), paint(right, current.get(label)!.html)]);
      for (const width of widths) {
        expect(previous[width]?.length, label).toBe(ids.length);
        expect(next[width], label + " CSS at " + width).toEqual(previous[width]);
      }
    }
  } finally { await browser.close(); }
}, 120_000);

async function renderCases(fromLive: boolean): Promise<Rendered> {
  const temp = mkdtempSync(join(tmpdir(), "r7-live-"));
  const db = createDb();
  try {
    if (fromLive) {
      const archive = execFileSync("git", ["archive", live + ":api/src"], { cwd: join(api, ".."), maxBuffer: 128 << 20 });
      execFileSync("tar", ["-xf", "-", "-C", temp], { input: archive });
    }
    const render = await renderer(fromLive ? temp : join(api, "src"), join(temp, "render.cjs"));
    (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
    const d1 = env(db).DB;
    const sections = (db.prepare("SELECT * FROM leadgen_sections ORDER BY id").all() as Funnel["sections"][number]["section"][])
      .map((section, position) => ({ section, position }));
    const variants = db.prepare("SELECT * FROM leadgen_funnel_variants ORDER BY id").all() as Funnel["variant"][];
    expect(sections).toHaveLength(130);
    expect(variants).toHaveLength(25);
    // DateQuestion bounds and defaults resolve against the UTC day of the fixture.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
    const pages: Rendered = new Map();
    for (const variant of variants) {
      const funnel = db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(variant.funnel_id) as Funnel["funnel"];
      const site = db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
        ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
      const bundle = await render.resolve(d1, site, funnel, variant);
      for (const [name, input] of cases(bundle, sections)) {
        const html = draw(render, input, name);
        pages.set(variant.id + " " + name, {
          html: fromLive ? html.replaceAll("/lg/runtime/24.js", "/lg/runtime/23.js") : html, themed: savedTheme(input) !== null,
          ids: [...input.sections, ...(input.popups ?? [])].map(item => item.section.id),
        });
      }
    }
    return pages;
  } finally {
    vi.useRealTimers();
    db.close();
    rmSync(temp, { recursive: true, force: true });
  }
}

function checkHashes(pages: Rendered, current = false) {
  const hashes: Record<string, { html: string; css: string }> = {};
  let stored = 0, total = 0;
  for (const [label, { html: today, ids, themed }] of pages) {
    const recorded = current ? outlineMarkup(today, label, false) : today;
    const html = withoutFirstMoment(withoutNameInk(withNumber23(themed ? recorded : withLogoChip(recorded)))); // a page with a saved theme never had the chip
    const starts = [...html.matchAll(/<section data-lg-section /g)].map(match => match.index);
    expect(starts, label).toHaveLength(ids.length);
    total += ids.length;
    if (label.endsWith(" stored")) stored += ids.length;

    // The server sends identical bytes to both viewports, including all
    // media queries. Include the shared stylesheets and each screen's inline
    // styles. The raw HTML slices also cover every byte, including the shell
    // before the first screen and the config/scripts after the last one.
    const sheets = createHash("sha256");
    for (const [style] of html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/g)) sheets.update(style);
    for (let i = 0; i < Math.max(1, ids.length); i++) {
      const chunk = html.slice(i === 0 ? 0 : starts[i], starts[i + 1]);
      const css = sheets.copy();
      for (const [style] of chunk.matchAll(/\sstyle="[^"]*"/g)) css.update(style);
      const pair = { html: createHash("sha256").update(chunk).digest("hex"), css: css.digest("hex") };
      for (const width of widths) hashes[`${label} / ${i} section ${ids[i] ?? "empty"} / ${width}`] = pair;
    }
  }
  console.info(pages.size, "cases,", stored, "stored screens including pop-ups,", total,
    "screens per viewport,", Object.keys(hashes).length * 2, "hashes");
  const expected: typeof hashes = JSON.parse(readFileSync(fixture, "utf8"));
  expect(Object.keys(hashes).length).toBe(Object.keys(expected).length);
  for (const [key, pair] of Object.entries(hashes)) expect(pair, key).toEqual(expected[key]);
}

// T350 changes only the five synthetic Outline defaults in this corpus.
// Compare current hashes with the original bytes, and browser styles with
// the ordered change applied to live. Never transform a stored page.
function outlineMarkup(html: string, label: string, forward: boolean) {
  if (!/^(?:1 inline|(?:43|45) (?:inline|saved)) default outline$/.test(label)) return html;
  const frame = label.startsWith("43 saved") ? "#0F1F3D" : label.startsWith("45 saved") ? "#A00101" : "#1B3A5C";
  const scope = '[data-funnel-design="default-funnel"] .lg-continue[data-btn-fill="outline"]';
  const oldRule = `color:${frame};border:2px solid ${frame}}`;
  const newRule = `color:${frame};--lg-outline-frame:${frame};--lg-outline-ink:var(--lg-outline-frame);border:2px solid ${frame}}
${scope} > .lg-btn-label{--lg-outline-ink:currentColor;color:var(--lg-outline-ink,var(--lg-filled-ink,inherit))}
${scope}[data-loading="true"] .lg-btn-spinner{border-color:transparent currentColor currentColor}`;
  const oldInk = 'data-btn-fill="outline" style="color:#FFFFFF"';
  const newInk = 'data-btn-fill="outline" style="color:var(--lg-outline-ink,#FFFFFF);--lg-filled-ink:#FFFFFF"';
  expect(html.split(forward ? oldInk : newInk).length - 1, label).toBe(73);
  expect(html, label).toContain(forward ? oldRule : newRule);
  return forward ? html.replace(oldRule, newRule).replaceAll(oldInk, newInk)
    : html.replace(newRule, oldRule).replaceAll(newInk, oldInk);
}

// Server markup includes every stylesheet. Also select each screen in the
// real cascade so mobile/desktop rules and :has() see an active section.
// No network or scripts, including the visitor runtime, are needed here.
async function paint(page: Page, html: string) {
  await page.setContent(html, { waitUntil: "domcontentloaded" });
  const screens: Record<number, string[]> = {};
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    screens[width] = await page.evaluate(expected => {
      const w = globalThis as any;
      if (w.innerWidth !== expected) throw Error("Incorrect viewport");
      const sections: any[] = [...w.document.querySelectorAll("section[data-lg-section]")];
      const frame = [...w.document.querySelectorAll("#lg-funnel-root,.lg-frame-progress,.lg-content,.lg-frame-slot")];
      return sections.map((section, index) => {
        sections[index ? index - 1 : sections.length - 1].hidden = true;
        section.hidden = false;
        const values = [];
        for (const el of [...frame, section, ...section.querySelectorAll("*")]) {
          const css = w.getComputedStyle(el);
          values.push(css.display, css.position, css.gridTemplateRows, css.width, css.height, css.minHeight,
            css.margin, css.padding, css.borderRadius, css.backgroundColor, css.color, css.font, css.lineHeight);
        }
        return values.join("|");
      });
    }, width);
  }
  return screens;
}
