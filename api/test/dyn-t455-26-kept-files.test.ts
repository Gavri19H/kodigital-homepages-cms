// T455 / S0-1081: a page of the live version 84deeef36 (release 1) that is still open in a browser, or kept in a cache, asks for
// its script files by name. After the next release each of those names must still answer, with the bytes that version served.
// The list was made once from 84deeef36 and stays as it is: a new build doesn't renew it. Don't take the names from today's code.
// - A dynamic page names the engine and the packs its parts need (serve.ts dynamicRuntimeTags). It asks for others later: from
//   its configuration (l12/area.ts nav_pack, progress_pack, stick_pack; reviews/render.ts data-lg-review-slides) and from the
//   payment replies (l10/index.ts X-Lg-Checkout-Pack, X-Lg-Form-Pack; l10/server/intent.ts). Every one of these names comes from
//   that version's LG_DYN_PACKS, so the whole list is here: 92 packs and the engine, 93 files.
// - A page on the older engine names /lg/runtime/25.js; 24.js is the number before it, which 84deeef36 served too.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { LG_DYN_LEGACY_FILES } from "../src/public/leadgen/dynamic/client/dyn-legacy.generated";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";

type Kept = readonly [name: string, sha256: string];

const NUMBERED: readonly Kept[] = [
  ["25.js", "b86a685e00888bd21dfb4989b9a624ebf4161aec83dd79d9759beff419f31633"],
  ["24.js", "1a49fa1e361999f6d0c4163fe1c78484b4051859fe610753a2acedb18f51655f"],
];
const ENGINE: Kept = ["engine.ed399dee.js", "ed399deeb25ff1776b6584b204d306f34ae1a44e1d323264bbd596f584e75cd9"];
const PACKS: readonly Kept[] = [
  ["f-history.8c8ad29d.js", "8c8ad29d8b0e67fe0439c80588e82f8bbc02803d2d3479c214f4ea2b3c42e4e8"],
  ["get-app.e6b2891a.js", "e6b2891a53fbcd24cca4489f94aaa907703844dcbbd718ab19bd7cc0fab042b6"],
  ["highlight.06266355.js", "062663553623f6c1e11bd7e1cb309ad740d4233d0b79bd21725147cd9a422945"],
  ["iconlist.00c78c7f.js", "00c78c7f8cc60a5597cfec4dcfd17eabfef46d6338e61acdd8209464ae7ea64a"],
  ["inpage-progress.9e434156.js", "9e43415608d4585e6112ca6442146009528847053421be8458b0eb3504426c1b"],
  ["l1.508d2c73.js", "508d2c73f589e0df1af376c7fe0cb57da12a271bda0f71d24def9dc1980036bc"],
  ["l1-calc.26157d97.js", "26157d979787f5d263615c45f373247d87328be0fa24996e4ef5df9b07fb1504"],
  ["l1-inputs.3da4c751.js", "3da4c751768ebe8375af982ae03ec29f6abeef6d5aab4454200aa5733e569de2"],
  ["l1-maps.8f44f7eb.js", "8f44f7ebb607dc5c2225b280d46554463b218a38c582a0519451b718baa4dddb"],
  ["l1-phone.d5812590.js", "d5812590128c7c593721ab979af04348fefeef4c1c257294266915b43fb8a4e6"],
  ["l1-prior.8e2403e6.js", "8e2403e6b780bef03c36b44bcfb35cb9880cf47d94ec551003c04a2bdd170eae"],
  ["l1-slider.66982077.js", "66982077e8dff9e37057b18fbd632f4139f5a462d9391093a990b77f2609756a"],
  ["l1-stepper.fe44c21d.js", "fe44c21d26a94994a826c5744eaf8ea7f7d43e4c1435cd368d7f842c740badd6"],
  ["l1-text.6264e851.js", "6264e851f6ebf1beb51e6609e30b39406ae4d1a70b3e9d44efd175d00e80feeb"],
  ["l10.3be9f1e0.js", "3be9f1e04c19c3b42d060ca6ad75a8aaca3080bd7e743fdbb91803c840b3b236"],
  ["l10-addons.5ab26765.js", "5ab267658ee4a8aaf6c53d61059219d25544a8c6744f9e9dc8172c7d879991e5"],
  ["l10-checkout.ccf10b42.js", "ccf10b424fb080fac0e4f991f6848abd38dccba819a980b4a989775e3df1f955"],
  ["l10-form.4c016d6e.js", "4c016d6e095a28d0d9739d58e17e43c5a8f7b54a448bad622613686232feba62"],
  ["l10-paypro.f21b010c.js", "f21b010ce7e58c98b23020b44c361c2e7fbcdd43e6ede525dcd2c2263c037b07"],
  ["l10-paypro-addons.40f6eb90.js", "40f6eb90f9517e4c41b72e7330740582afff7e0634f1f6917b0d48c742371ba1"],
  ["l10-stripe.84ef0a85.js", "84ef0a8579a238013c58baf08ca76091e0f31b6df17bee7b00614614bdeb69c9"],
  ["l11.293d4c58.js", "293d4c58bdad512f6a16fefa7063b7794cdf7bf94f0e6e573746c86aa609de34"],
  ["l11-account.823adc79.js", "823adc79f317bbd9fb68697dfb86e421a9e93e3cd7af921929d9e1a14a8d7560"],
  ["l11-pixels.08178313.js", "08178313c44f70ff234ca120302a2f0503dbbef67eda400541e582f627255145"],
  ["l12.ce950319.js", "ce9503194758c3fba1f6d4ea43c23ec431f4613dda06b4c7084acb98d61863fa"],
  ["l12-nav.a94caddd.js", "a94caddda9c1896a674ec0ef6e76dd3a15b8a5e31b7243588069d5a4676f2d38"],
  ["l2.ea6fd156.js", "ea6fd15661d729f06d6307721377147232307064d4bcbce6aa722e01e02b56df"],
  ["l2-choice.0a4a2ded.js", "0a4a2ded95bbe4cd8e7301fd7d3090b380983cca80faff3f244892e7823960aa"],
  ["l2-media.29419b19.js", "29419b193dd18774c11f2b8965587af9469c8f784185f3fadab07524c0576060"],
  ["l2-secret.254969a3.js", "254969a3aa12da012bdfdb508cb803923fe54ea07e0ee34536846096b4a3e6d6"],
  ["l2-secret-guard.9ca2fc71.js", "9ca2fc712d05cd4128364488b3e2c047b3f45a5e74f6d97d911630916670de77"],
  ["l2-units.7ec92b5e.js", "7ec92b5e67bf6113a06a1d5bd5cdf61b7814fcf5978cd7b354d010feaa598b7a"],
  ["l3.0a81cf2a.js", "0a81cf2a904bca434d474c9eebca3789338eb00f04cec703e91ba2a57ab856e8"],
  ["l3-compare.6f9619ef.js", "6f9619efe54075aeed1738edf4cfe33e157b9df9fb7e57b3240d5e81decc71ac"],
  ["l3-containers.66131a84.js", "66131a844f2380d0752f0ad92d974e3f1b0c7c9ee16ca265c667006a97eb97b0"],
  ["l3-fold.7352c148.js", "7352c148e1b55d44508300f569e8e1c08e44beba3267c5f750d08ffa9f2dc720"],
  ["l3-layout.9fed8941.js", "9fed894169e99daa15f15e0329db9cc682a8f6f53ad4bdacbb7bed11f622a85e"],
  ["l3-picture.6b51d095.js", "6b51d0957081fb7dd8d2a876de68dcad9e2331361e9f8e8dfcf9416a00afbd5b"],
  ["l3-place.7214486c.js", "7214486ca9158d87ac66d8bec9501440d33b66c246b58bb29aa942b992572d40"],
  ["l3-prefetch.f5e6508b.js", "f5e6508bfb3ab26147cb36f2a6c467db20cb23215744416e861c758667cbdf4b"],
  ["l3-scratch.36262f17.js", "36262f17cdd3c9ebf5b5b9b9a33a47b3dae9b415e3e027bba6cfd755ea5e5fb4"],
  ["l3-stick.ce80bc5a.js", "ce80bc5a11d6c15de82cd25ebf9b7734c6ffb69ef945c5824d091c85389dd7c0"],
  ["l4.ec286f7e.js", "ec286f7ec4152759d559ce8715d29db123d3a2bf0db6e426880588ba7b74ddd2"],
  ["l4-secret.6193fb85.js", "6193fb8538239adfe14debfbaffe88af71a63cbb43594aedd5c434fa9aa25c96"],
  ["l4-timing.fa030e0d.js", "fa030e0de39db3a400793bd3649f9d1b14320e7b2c04cbb4f9d0eec118fac638"],
  ["l5.661cfbbf.js", "661cfbbfe7f6c11bce2b8b7366ca4260b808a3dcc6d64ecc04ba57ef45676f31"],
  ["l5-look.089afbc8.js", "089afbc88697269a94edea6746c324c79fa0e7bf31ca620fe46c38354752d252"],
  ["l6.2e50927e.js", "2e50927e347d3e92b1d4e1d50c7be5e06bbbed8c90cd17e70248293adab17311"],
  ["l6-bars.67b3866c.js", "67b3866cd42cbc693ba00dee38b10735223531aaad7b7c8f88b41e7c5f6ee406"],
  ["l6-charts.de9879d2.js", "de9879d235932f220bca7a50275a293ab2d1ba19e9bb440bc7eb2c7dcc84f97e"],
  ["l6-cycle.9f868ee4.js", "9f868ee4adbb6cad66a46dd1f2ce804cc17fff5fd65d4e462d2c6e023edef4ec"],
  ["l6-progress.ad6bd503.js", "ad6bd503d90cde35c0c6973ce909db67bd33beb894a63623b0450496924e8d97"],
  ["l6-rating.fb43c225.js", "fb43c225b24bd789b95f4bae3660a05e8e7f186bd4b9a5f8dd365bd1f2496087"],
  ["l6-text.9df1ab56.js", "9df1ab56e89a9a2f216ada0b62ca205929c99e7b8e40421353bf433e29e16d14"],
  ["l7.03bc00e8.js", "03bc00e87daba8152b08390102899ee73fd17718bf678b63d1add3b70a6db9a4"],
  ["l7-triggers.5947735f.js", "5947735f11e984e063081c81ed6b289d36a4aff8388fafd27b5d966f572beaee"],
  ["l9.db337250.js", "db3372503f4df3723ed3a80868eb59573893f86e390600722b7a81bb2bd9d689"],
  ["l9-guards.221132dc.js", "221132dcf23fe255e31df11760ba29b81e118715b4d70236aac2cb9369cefa66"],
  ["l9-layout.3602b1ff.js", "3602b1ff78975f1a050e1328602fad199975db95b27301db9289a2d46daca3f9"],
  ["l9-memory.6d034d5b.js", "6d034d5bbcfe6bfe3ed7d8f4aca17b28e6a1b306387afefb456118e2f0a3a159"],
  ["l9-onetap.6818a8da.js", "6818a8dac6fa2feeaeff04d16289bb3e24f7aaa38992eb4e697ecc49e392d228"],
  ["l9-payment.114b5281.js", "114b5281ef34957c061a15421a7e341a2d92609eccede8ff7d788071a59a9dc2"],
  ["legal.474a2848.js", "474a28488f614c4a15ef71977cdb0c8e9ce86798da442041f36b6b6a461375c2"],
  ["loading-steps.daa15f85.js", "daa15f85aedf5fb3562168f6e3384e07f583b4d2c0faa509bdd4a9c206739953"],
  ["plan-stages.c88a5dac.js", "c88a5dacbb6a5c08c918c6181e5c8332c28453c4bda9d9592795400e761fd3b5"],
  ["r6-m08.3789095d.js", "3789095de66f7f097095a4501351adb6fd215830637ccc561af8c62a40510e2e"],
  ["r6-p01.e7a61d4c.js", "e7a61d4c6142902f2721a0b4cfe82480bd06e315be534959ba43b1b05561b246"],
  ["r6-p02-answers.149a75c1.js", "149a75c1da2df5394bfb6649fec7becb6f69b667fdea7a9dc5e99ded54499b4b"],
  ["r6-p02-binary.ba07b7b5.js", "ba07b7b56226ea64286f70c6b96c5a70d3c3ff1a2f5742a2b2186ff2c075e758"],
  ["r6-p02-multi.b085995a.js", "b085995a55cba9276b0baea738fd4d2ffbec643341384888745708d7857b9ba8"],
  ["r6-p03.5fea1709.js", "5fea1709509f3d666ee4fb283a7e7b55333b5072a7a965432e899762b77c56c1"],
  ["r6-p04.0970b0a3.js", "0970b0a36b81a4121abe8af29b7ec0da7d4ada3d75cd24950c3a9fdab096b2da"],
  ["r6-p05-highlight.a346f129.js", "a346f129012201c699e796914aa7bc204b21fe997546eac0ef5e42016755feee"],
  ["r6-p05-iconlist.58613264.js", "58613264ba94b977daf8b23bb94ed962b0513071d8960bb4828e260ffc71e3be"],
  ["r6-p05-picture.a86fb86f.js", "a86fb86f4eb4dff83682092c8c5d339c3acb9e4b742c11a6b1f3209993bbc830"],
  ["r6-p06.64dd3613.js", "64dd3613c31a3ae5a0f99b797a236e3256231f559fa2faa0e27d4b0d4a999f16"],
  ["r6-p06-trust.aea3d1f6.js", "aea3d1f63ac6c34834750fab878923dfb6737375963f122da19dec0be4b319d0"],
  ["r6-p07.fb925783.js", "fb925783da8027a366b3d5e8a3d267b59871003bdc16daa692dff9a50bbd8ab0"],
  ["r6-p08.193d2497.js", "193d24975e4e003f38dfc378b227215644d8f8dc8cd62ac14a2a428a416d1dfd"],
  ["r6-p08-stages.9eebca6a.js", "9eebca6a217f3c00468a775d0e10644481028c4cb4c9c213e7caea339fcf4bf2"],
  ["r6-p08-story.1fc72d16.js", "1fc72d165ea8cfae00ad9d5d1862218b749e4f80320188fcf8a1c88e26e87c9a"],
  ["r6-p09.1b852502.js", "1b8525027e9a86289907768c682cc67283755973acf9da15f67b0e2d70a27a2f"],
  ["r6-p10.8dfe693c.js", "8dfe693cb1b5dab4fd28555a249a78dcb8805988aaaf15cf6505abd2452282e4"],
  ["r6-p11.87822c84.js", "87822c84d86d25be57007b7ebf3930f0c1be06f6ac7d1d9bf5d457dadc6f3067"],
  ["r6-p12.7ffbb6ac.js", "7ffbb6ac16caa6ce54d67dcc7d91639dbca225240e56e634fa81da8cadc9dfb6"],
  ["r6-p13.f824bfc4.js", "f824bfc43a57bc76aecd7f7981c6256454b0391a69efdb4a6714441230852940"],
  ["r6-p14.29024eab.js", "29024eab9a95591c3bc12d8fa281ff7e0f7458c340eb70306584891bf3d9534b"],
  ["reviews.12732e33.js", "12732e332fc301798ece47bcfa80da97d3a73e5d5c0aba5ce8cdca3388012a98"],
  ["story.af7fdfa7.js", "af7fdfa74ccb9377e429a3bf563a05b925f697354d2190b7b2967a894af3f3a2"],
  ["table.c44fa73a.js", "c44fa73aad4eeba274bba5caca28c3c8559a765f3eb53ac3f3f0e9e2f5a5f228"],
  ["timer.dad99700.js", "dad997009f7d9c686110f6929d64221d475b1d922ead417c9b1746335435e15f"],
  ["trust.6679db4f.js", "6679db4f0c09008480b0962ddfd9c665b7cd44b7dd8c4e3ed43756e3fcfa96f1"],
];
const TENS = Array.from({ length: Math.ceil(PACKS.length / 10) }, (_, i) => {
  const files = PACKS.slice(i * 10, i * 10 + 10);
  return { files, first: files[0]![0], last: files.at(-1)![0] };
});

const HOST = "https://thecontentandcareer.com";
const { db } = makeFakeDb([{
  match: "FROM domains d INNER JOIN sites",
  row: { site_id: "site-a", hostname: "thecontentandcareer.com", vertical_slug: "jobs", status: "active",
    content_version: 1, settings_version: 1 },
}]);
const env = buildEnv(db);
const get = async (path: string): Promise<Response> => leadgenPublicRouter.request(HOST + path, {}, env);
const sha256 = (bytes: ArrayBuffer | string) => createHash("sha256").update(typeof bytes === "string" ? bytes : new Uint8Array(bytes)).digest("hex");

/** One line for each name that isn't answered as 84deeef36 answered it. */
async function wrong(base: string, files: readonly Kept[]): Promise<string[]> {
  const lines: string[] = [];
  for (const [name, digest] of files) {
    const res = await get(base + name);
    const type = res.headers.get("Content-Type"), cache = res.headers.get("Cache-Control");
    if (res.status !== 200) lines.push(`${name}: missing, status ${res.status}`);
    else if (sha256(await res.arrayBuffer()) !== digest) lines.push(`${name}: other bytes`);
    else if (type !== "text/javascript; charset=utf-8") lines.push(`${name}: Content-Type ${type}`);
    else if (cache !== "public, max-age=31536000, immutable") lines.push(`${name}: Cache-Control ${cache}`);
  }
  return lines;
}

describe("T455 S0-1081: every script name in the pages of 84deeef36 is still answered with the same bytes", () => {
  it("the list is whole: 93 names under /lg/runtime/dyn/, each once, each carrying the start of its own fingerprint", () => {
    const files = [ENGINE, ...PACKS];
    expect(new Set(files.map(([name]) => name)).size).toBe(93);
    expect(files.filter(([name, digest]) => name.split(".").at(-2) !== digest.slice(0, 8))).toEqual([]);
  });

  // The route also answers from today's build, so the cases below stay green while the kept list has gaps. Each gap becomes a 404 as
  // soon as a later change renames that pack. So the list alone must hold them all. Red here: build-dyn-legacy.ts --from 84deeef36.
  it("the kept list by itself, without today's build, holds all 93 files with the same bytes", () => {
    const lines = [ENGINE, ...PACKS].flatMap(([name, digest]) => {
      if (!Object.hasOwn(LG_DYN_LEGACY_FILES, name)) return [`${name}: not in the kept list`];
      return sha256(LG_DYN_LEGACY_FILES[name]!) === digest ? [] : [`${name}: other bytes in the kept list`];
    });
    expect(lines, lines.join("\n")).toEqual([]);
  });

  it("the page script by number: 25.js as release 1 had it, and 24.js", async () => {
    expect(await wrong("/lg/runtime/", NUMBERED)).toEqual([]);
  });

  it("the engine of the dynamic pages", async () => {
    expect(await wrong("/lg/runtime/dyn/", [ENGINE])).toEqual([]);
  });

  it.each(TENS)("the packs $first to $last", async ({ files }) => {
    expect(await wrong("/lg/runtime/dyn/", files)).toEqual([]);
  });

  it("an unknown name still gives 404 and isn't stored", async () => {
    for (const path of ["/lg/runtime/dyn/engine.00000000.js", "/lg/runtime/dyn/l1.00000000.js", "/lg/runtime/dyn/l1.js", "/lg/runtime/9999.js"]) {
      const res = await get(path);
      expect(res.status, path).toBe(404);
      expect(res.headers.get("Cache-Control"), path).toBe("no-store");
    }
  });
});
