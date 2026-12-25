# The test kit: visitor, partners, funnel

The kit does and writes down; your test judges. Partners are made up, the browser is real, funnels are made by the admin's own routes. It needs Linux with `openssl` and `Xvfb`. **The name of your test file must start with `dyn-`**, otherwise `make` fails with 404.

```ts
import { afterAll, beforeAll, expect, it } from "vitest";
import { END, startFunnels, type Funnel, type Funnels } from "./helpers/kit/funnel";
import { startPartners, type Partners } from "./helpers/kit/partners";
import { startVisitors, type Visitors } from "./helpers/kit/visitor";

let partners: Partners, funnels: Funnels, visitors: Visitors, funnel: Funnel;
beforeAll(async () => {
  partners = await startPartners({ listener: { kind: "moments" }, buyer: { kind: "lead" } });
  funnels = await startFunnels(partners);
  visitors = await startVisitors(partners);
  funnel = await funnels.make({
    first: { name: "GOAL", key: "goal", asks: "choice", choices: ["Stay", "Switch"] },
    funnels: { A: [{ name: "A1", key: "town", asks: "text" }], B: [{ name: "B1", key: "age", asks: "number" }] },
    rules: [{ answer: "Switch", funnel: "B" }]
  });
}, 120_000);
afterAll(async () => { await visitors?.close(); await funnels?.close(); await partners?.close(); }, 60_000);

it("a visitor answers and the buyer gets one lead", async () => {
  const visit = await visitors.open(funnel, { width: 1280 });
  try {
    await visit.tap("Switch"); await visit.tap("Continue"); await visit.untilScreen("B1");
    await visit.type("42"); await visit.tap("Continue"); await visit.untilWords(END); await visit.quiet();
    expect(visit.arrived("buyer").map((line) => JSON.parse(line.body).lead)).toEqual([{ goal: "Switch", age: 42 }]);
    expect(visit.lines().filter((line) => line.what === "still not quiet")).toEqual([]);
  } finally { await visit.close(); }
}, 60_000);
```

**Partners**: `startPartners({ name: { kind, url? } })`. Kinds: `"moments"` is told of every moment of a visit, `"lead"` gets the lead (exactly one), `"other"` is called only if your test makes it so. Without `url`: `https://<name>.example/<kind>`. Each partner needs a host of its own; two on one host: starting throws and names both.
- `tell(name, does)`: from now on the partner `"answers"`, `"breaks off"`, `"never answers"`, or `{ after: ms, status, type, body }` (each optional: late, an error, another answer).
- `arrived(name?)`: the lines of what reached a partner. `lines()`: the whole log. `events()`: the records in the site's event stream. `unknown()`: addresses called that the kit doesn't know, another address of this machine too; nobody answers them.
- `close()`: ends the partners and **throws if an unknown address was called**. Close visitors first, then funnels, then partners. Closed in `afterAll`, as above, this turns the FILE red, not the case that made the call; a case that must be red itself looks at `unknown()`.
- A browser asks a partner before some cross-site calls (CORS). The kit always says yes and writes no line, so a call that a real partner's answer would forbid goes through here.

**A line**: `at` (ms, real clock), `from` (`page`, `server`; `browser` = its own call, not the page's; `kit` = a remark, no call), `to` (a partner's name, `server`, `event stream`, `nobody`), `method`, `url`, `headers`, `body`, `note` (status or error), and `what`. The sender writes `sent`, then `got` or `got nothing`. The receiver writes `arrived`, then `answered`, `answer lost`, `broke off`, `stays silent` or `answered by nobody`. A crash inside a route is caught by the site's router and reads as a plain 500; the note says `the server crashed` only when the router itself throws. Judge a body by the line `arrived`: the browser doesn't show each one it sends. A body that is no text is named, with its bytes in base64. What a page sends while it closes may have only the receiver's lines.

**Funnels**: `startFunnels(partners)`.
- `make({ first, funnels, rules? })`: every visitor starts on `first`; the first funnel is the one without a rule. A screen: `{ name, key, asks: "email" | "text" | "number" | "choice", choices?, skip? }`, name of one word; `skip: true` adds a Skip button. A rule: `{ answer, funnel, number?, key? }`; the smallest number wins; `key` = another screen's question. Gives `{ slug, quote, ids, url, testUrl() }`.
- `connection(does, path?)`: between page and server `"works"`, `"loses the answer"` (the server did it, the page never hears; `path` such as `"/lg/auction"` limits it) or `"is cut"` (nothing gets through).
- `api(method, path, body?)`: one call to the admin below `/api/admin/leadgen`. `db`, `bindings`, `origin`: the site's own. `END`: the words of the last screen.

**Visitor**: `startVisitors(partners)`, then `open(funnel, { width?, testVisit? })`. Width 390 unless you say so. **A visit is a real one; `testVisit: true` opens the test link, and such a visit sends no browser pixels.**
- The browser is a desktop Chrome under its own name at every width, with touch and without a mouse. So this kit can't show what the product does only for phones (device type) or only for a mouse (hovering, leaving the window).
- `screen()`: the name of the screen that shows, `""` if none. `untilScreen(name)`, `untilWords(words)`: wait up to 8 s, then throw.
- `type(value)`: empties the first box and types. `leaveField("Tab" | "a tap beside it")`.
- `tap(words)`: one real tap on the button or choice with exactly these words; gives the time just before. `tapTwice(words)`: two taps 80 ms apart, gives both times. `back()`: the page's Back button.
- `reload()`. `quiet()`: until nothing has moved for a while, counted from the last event or from when you asked, whichever is later: 1.2 s, or 2.5 s when the browser hasn't told the end of some request. In an ordinary visit it is nearly always 2.5 s, because the page never reads some answers; one `quiet()` then takes 2.5 to 3.7 s, a `leave` 3.7 to 5.1 s. It goes on waiting while a call is open at a partner (late or silent) or at the site's own server (until it has answered and its work after the answer is done). That goes for every call that arrived since this visit began, another visit's too if two are open at once. After 20 s it gives up, doesn't throw, and writes a line `still not quiet` whose note names the calls still open; so check that there is no such line, as above. `leave("to another page" | "closes the tab")`. `picture(file)`: the whole page. Call `quiet()` before `close()`: a late call of a closed visit can otherwise land in the next visit's list.
- `arrived(name?)`, `lines()`: the log since this visit began; with two visits open at once both stand in it. `story()`: what the person did, and errors of the page. `began`, `page`: the start time, and Playwright's own page for all else. `close()`: ends the visit without the page noticing.

Making a funnel sends the buyer one sample lead, so ask the visit, not `partners`, for its leads.

Without a case of its own in `dyn-kit.test.ts`: the 2.5 s for a request without an end; that the end of a partner's call starts the pause anew; `answered` for a partner whose caller has gone; the note `the server crashed`.
